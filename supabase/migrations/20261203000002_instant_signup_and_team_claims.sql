-- Instant active player signup, self-serve CricClubs team claims,
-- and admin claim dispute escalation / atomic transfer.
--
-- Idempotent where possible so re-running or applying onto cricscout-beta is safe.

-- 1. Instant active signup: new accounts start approved as untagged players.
alter table public.users
  alter column status set default 'approved';

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
begin
  insert into public.users (id, email, status, role)
  values (
    new.id,
    coalesce(nullif(btrim(new.email), ''), new.id::text || '@users.cricscout.invalid'),
    'approved',
    'player'
  )
  on conflict (id) do nothing;
  return new;
end;
$fn$;

-- Promote any existing pending accounts to approved (triggers membership_version bump).
update public.users
  set status = 'approved'
  where status = 'pending';

-- 2. Verified CricClubs player profile claims.
-- cricclubs_player_id is globally unique to one user_id; the same user may claim multiple teams.
create table if not exists public.player_profile_claims (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  cricclubs_player_id text not null unique,
  player_url text not null,
  player_name text,
  league_id uuid not null references public.leagues (id) on delete cascade,
  team_id uuid not null references public.teams (id) on delete cascade,
  verified_via text not null check (verified_via in ('db', 'live_cricclubs', 'admin_transfer')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists player_profile_claims_user_id_idx
  on public.player_profile_claims (user_id);
create index if not exists player_profile_claims_team_id_idx
  on public.player_profile_claims (team_id);
create index if not exists player_profile_claims_league_id_idx
  on public.player_profile_claims (league_id);

drop trigger if exists player_profile_claims_touch_updated_at on public.player_profile_claims;
create trigger player_profile_claims_touch_updated_at
  before update on public.player_profile_claims
  for each row
  execute function public.touch_updated_at();

-- 3. Report-fake claim disputes for Admin Escalations.
create table if not exists public.claim_disputes (
  id uuid primary key default gen_random_uuid(),
  cricclubs_player_id text not null,
  player_url text not null,
  player_name text,
  league_id uuid not null references public.leagues (id) on delete cascade,
  team_id uuid not null references public.teams (id) on delete cascade,
  existing_holder_user_id uuid not null references public.users (id) on delete cascade,
  challenger_user_id uuid not null references public.users (id) on delete cascade,
  note text,
  status text not null check (status in ('open', 'approved', 'rejected')) default 'open',
  resolved_by uuid references public.users (id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists claim_disputes_open_unique_idx
  on public.claim_disputes (cricclubs_player_id, challenger_user_id)
  where status = 'open';
create index if not exists claim_disputes_status_idx
  on public.claim_disputes (status, created_at desc);
create index if not exists claim_disputes_challenger_idx
  on public.claim_disputes (challenger_user_id);
create index if not exists claim_disputes_holder_idx
  on public.claim_disputes (existing_holder_user_id);

drop trigger if exists claim_disputes_touch_updated_at on public.claim_disputes;
create trigger claim_disputes_touch_updated_at
  before update on public.claim_disputes
  for each row
  execute function public.touch_updated_at();

-- 4. Row-level security for the new tables.
alter table public.player_profile_claims enable row level security;
alter table public.claim_disputes enable row level security;

drop policy if exists player_profile_claims_select on public.player_profile_claims;
create policy player_profile_claims_select
  on public.player_profile_claims
  for select
  to authenticated
  using (user_id = auth.uid() or public.is_admin());

drop policy if exists player_profile_claims_admin_write on public.player_profile_claims;
create policy player_profile_claims_admin_write
  on public.player_profile_claims
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists claim_disputes_select on public.claim_disputes;
create policy claim_disputes_select
  on public.claim_disputes
  for select
  to authenticated
  using (challenger_user_id = auth.uid() or public.is_admin());

drop policy if exists claim_disputes_admin_write on public.claim_disputes;
create policy claim_disputes_admin_write
  on public.claim_disputes
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

revoke all on table public.player_profile_claims, public.claim_disputes from anon, public;
grant select, insert, update, delete on table public.player_profile_claims, public.claim_disputes to authenticated;

-- 5. Atomic dispute resolution RPC (service_role only).
create or replace function public.resolve_claim_dispute(
  p_dispute_id uuid,
  p_action text,
  p_admin_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_dispute public.claim_disputes%rowtype;
  v_now timestamptz := now();
begin
  if p_action not in ('approve', 'reject') then
    raise exception 'invalid_action';
  end if;

  select *
    into v_dispute
    from public.claim_disputes
    where id = p_dispute_id
    for update;

  if not found then
    raise exception 'dispute_not_found';
  end if;

  if v_dispute.status <> 'open' then
    raise exception 'dispute_already_resolved';
  end if;

  if p_action = 'reject' then
    update public.claim_disputes
      set status = 'rejected',
          resolved_by = p_admin_id,
          resolved_at = v_now
      where id = p_dispute_id
      returning * into v_dispute;
    return to_jsonb(v_dispute);
  end if;

  -- Approve: transfer claim ownership, remove old holder's team grant,
  -- upsert challenger's tagged team grant, and bump membership_version for both users.
  update public.player_profile_claims
    set user_id = v_dispute.challenger_user_id,
        player_url = v_dispute.player_url,
        player_name = coalesce(v_dispute.player_name, player_name),
        league_id = v_dispute.league_id,
        team_id = v_dispute.team_id,
        verified_via = 'admin_transfer',
        updated_at = v_now
    where cricclubs_player_id = v_dispute.cricclubs_player_id;

  if not found then
    insert into public.player_profile_claims (
      user_id, cricclubs_player_id, player_url, player_name, league_id, team_id, verified_via
    )
    values (
      v_dispute.challenger_user_id,
      v_dispute.cricclubs_player_id,
      v_dispute.player_url,
      v_dispute.player_name,
      v_dispute.league_id,
      v_dispute.team_id,
      'admin_transfer'
    );
  end if;

  delete from public.admin_grants
    where user_id = v_dispute.existing_holder_user_id
      and league_id = v_dispute.league_id
      and team_id = v_dispute.team_id;

  insert into public.admin_grants (user_id, league_id, team_id, is_tagged, scope, granted_by)
  values (
    v_dispute.challenger_user_id,
    v_dispute.league_id,
    v_dispute.team_id,
    true,
    'team',
    p_admin_id
  )
  on conflict (user_id, league_id, team_id) do update
    set is_tagged = true,
        granted_by = excluded.granted_by,
        granted_at = v_now;

  update public.users
    set membership_version = membership_version + 1
    where id in (v_dispute.existing_holder_user_id, v_dispute.challenger_user_id);

  update public.claim_disputes
    set existing_holder_user_id = v_dispute.challenger_user_id
    where cricclubs_player_id = v_dispute.cricclubs_player_id
      and status = 'open'
      and id <> p_dispute_id;

  update public.claim_disputes
    set status = 'approved',
        resolved_by = p_admin_id,
        resolved_at = v_now
    where id = p_dispute_id
    returning * into v_dispute;

  return to_jsonb(v_dispute);
end;
$fn$;

revoke execute on function public.resolve_claim_dispute(uuid, text, uuid) from public, anon, authenticated;
