-- Row-level security and the custom access-token hook.
-- Service role bypasses RLS. These policies are the server-side Rule R13 gate.

do $roles$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then
    create role supabase_auth_admin nologin noinherit;
  end if;
end
$roles$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $fn$
  select exists (
    select 1
    from public.users
    where id = auth.uid()
      and role = 'admin'
      and status = 'approved'
  );
$fn$;

create or replace function public.is_approved_user()
returns boolean
language sql
stable
security definer
set search_path = public
as $fn$
  select exists (
    select 1
    from public.users
    where id = auth.uid()
      and status = 'approved'
  );
$fn$;

create or replace function public.is_tagged(p_team uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $fn$
  select public.is_approved_user()
    and exists (
      select 1
      from public.admin_grants g
      where g.user_id = auth.uid()
        and g.team_id = p_team
        and g.is_tagged = true
    );
$fn$;

create or replace function public.has_league_access(p_league uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $fn$
  select public.is_admin()
    or (
      public.is_approved_user()
      and exists (
        select 1
        from public.admin_grants g
        where g.user_id = auth.uid()
          and g.league_id = p_league
      )
    );
$fn$;

create or replace function public.can_view_opponent_team(p_team uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $fn$
  select public.is_approved_user()
    and not public.is_tagged(p_team)
    and exists (
      select 1
      from public.admin_grants g
      join public.teams t on t.id = p_team
      where g.user_id = auth.uid()
        and (
          (g.is_tagged = false and g.team_id = p_team)
          or (g.scope = 'league' and g.league_id = t.league_id)
        )
    );
$fn$;

create or replace function public.non_admin_user_update_ok(
  p_id uuid,
  p_email text,
  p_status text,
  p_role text,
  p_membership_version integer
)
returns boolean
language sql
stable
security definer
set search_path = public
as $fn$
  select public.is_admin()
    or (
      p_id = auth.uid()
      and exists (
        select 1
        from public.users u
        where u.id = p_id
          and u.email is not distinct from p_email
          and u.status is not distinct from p_status
          and u.role is not distinct from p_role
          and u.membership_version is not distinct from p_membership_version
      )
    );
$fn$;

create or replace function public.enforce_user_column_privileges()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
begin
  -- End-user JWTs use the authenticated or anon role. Table owners, the
  -- service role, and security-definer maintenance (grant version bumps)
  -- run as some other current_user and may change protected columns.
  if current_user not in ('authenticated', 'anon')
     or auth.uid() is null
     or public.is_admin() then
    return new;
  end if;

  if new.id is distinct from old.id
     or new.email is distinct from old.email
     or new.status is distinct from old.status
     or new.role is distinct from old.role
     or new.membership_version is distinct from old.membership_version
  then
    raise exception 'non-admin cannot modify status, role, membership_version, or email'
      using errcode = '42501';
  end if;

  if new.id is distinct from auth.uid() then
    raise exception 'non-admin cannot modify another user'
      using errcode = '42501';
  end if;

  return new;
end;
$fn$;

create trigger users_enforce_column_privileges
  before update on public.users
  for each row
  execute function public.enforce_user_column_privileges();

alter table public.leagues enable row level security;
alter table public.seasons enable row level security;
alter table public.teams enable row level security;
alter table public.team_aliases enable row level security;
alter table public.players enable row level security;
alter table public.player_aliases enable row level security;
alter table public.matches enable row level security;
alter table public.scorecards enable row level security;
alter table public.batting_entries enable row level security;
alter table public.bowling_entries enable row level security;
alter table public.rankings enable row level security;
alter table public.scan_runs enable row level security;
alter table public.scan_jobs enable row level security;
alter table public.raw_captures enable row level security;
alter table public.team_scouting_snapshots enable row level security;
alter table public.users enable row level security;
alter table public.admin_grants enable row level security;

create policy leagues_select
  on public.leagues
  for select
  to authenticated
  using (public.is_admin() or public.has_league_access(id));

create policy leagues_admin_write
  on public.leagues
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy seasons_select
  on public.seasons
  for select
  to authenticated
  using (public.is_admin() or public.has_league_access(league_id));

create policy seasons_admin_write
  on public.seasons
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy teams_select
  on public.teams
  for select
  to authenticated
  using (public.is_admin() or public.has_league_access(league_id));

create policy teams_admin_write
  on public.teams
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy team_aliases_select
  on public.team_aliases
  for select
  to authenticated
  using (
    public.is_admin()
    or exists (
      select 1
      from public.teams t
      where t.id = team_id
        and public.has_league_access(t.league_id)
    )
  );

create policy team_aliases_admin_write
  on public.team_aliases
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy players_select
  on public.players
  for select
  to authenticated
  using (public.is_admin() or public.has_league_access(league_id));

create policy players_admin_write
  on public.players
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy player_aliases_select
  on public.player_aliases
  for select
  to authenticated
  using (
    public.is_admin()
    or exists (
      select 1
      from public.players p
      where p.id = player_id
        and public.has_league_access(p.league_id)
    )
  );

create policy player_aliases_admin_write
  on public.player_aliases
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy matches_select
  on public.matches
  for select
  to authenticated
  using (
    public.is_admin()
    or exists (
      select 1
      from public.seasons s
      where s.id = season_id
        and public.has_league_access(s.league_id)
    )
  );

create policy matches_admin_write
  on public.matches
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy scorecards_select
  on public.scorecards
  for select
  to authenticated
  using (
    public.is_admin()
    or exists (
      select 1
      from public.matches m
      join public.seasons s on s.id = m.season_id
      where m.id = match_id
        and public.has_league_access(s.league_id)
    )
  );

create policy scorecards_admin_write
  on public.scorecards
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy batting_entries_select
  on public.batting_entries
  for select
  to authenticated
  using (
    public.is_admin()
    or exists (
      select 1
      from public.matches m
      join public.seasons s on s.id = m.season_id
      where m.id = match_id
        and public.has_league_access(s.league_id)
    )
  );

create policy batting_entries_admin_write
  on public.batting_entries
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy bowling_entries_select
  on public.bowling_entries
  for select
  to authenticated
  using (
    public.is_admin()
    or exists (
      select 1
      from public.matches m
      join public.seasons s on s.id = m.season_id
      where m.id = match_id
        and public.has_league_access(s.league_id)
    )
  );

create policy bowling_entries_admin_write
  on public.bowling_entries
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy rankings_select
  on public.rankings
  for select
  to authenticated
  using (
    public.is_admin()
    or exists (
      select 1
      from public.seasons s
      where s.id = season_id
        and public.has_league_access(s.league_id)
    )
  );

create policy rankings_admin_write
  on public.rankings
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy team_scouting_snapshots_select
  on public.team_scouting_snapshots
  for select
  to authenticated
  using (
    public.is_admin()
    or (view = 'self' and public.is_tagged(team_id))
    or (view = 'opponent' and public.can_view_opponent_team(team_id))
  );

create policy team_scouting_snapshots_admin_write
  on public.team_scouting_snapshots
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy users_select
  on public.users
  for select
  to authenticated
  using (id = auth.uid() or public.is_admin());

create policy users_update_self
  on public.users
  for update
  to authenticated
  using (id = auth.uid() or public.is_admin())
  with check (public.non_admin_user_update_ok(id, email, status, role, membership_version));

create policy users_admin_all
  on public.users
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy admin_grants_select
  on public.admin_grants
  for select
  to authenticated
  using (user_id = auth.uid() or public.is_admin());

create policy admin_grants_admin_all
  on public.admin_grants
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy scan_runs_admin
  on public.scan_runs
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy scan_jobs_admin
  on public.scan_jobs
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy raw_captures_admin
  on public.raw_captures
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create or replace function public.custom_access_token_hook(event jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $fn$
declare
  claims jsonb;
  uid uuid;
  user_status text;
  user_role text;
  user_mv integer;
  user_grants jsonb;
  tagged_ids jsonb;
begin
  uid := nullif(event->>'user_id', '')::uuid;
  claims := coalesce(event->'claims', '{}'::jsonb);

  select u.status, u.role, u.membership_version
    into user_status, user_role, user_mv
  from public.users u
  where u.id = uid;

  if not found then
    user_status := 'pending';
    user_role := 'player';
    user_mv := 0;
    user_grants := '[]'::jsonb;
    tagged_ids := '[]'::jsonb;
  elsif user_status is distinct from 'approved' then
    user_grants := '[]'::jsonb;
    tagged_ids := '[]'::jsonb;
  else
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'league', g.league_id,
          'team', g.team_id,
          'scope', g.scope
        )
        order by g.league_id, g.team_id
      ),
      '[]'::jsonb
    )
      into user_grants
    from public.admin_grants g
    where g.user_id = uid;

    select coalesce(
      jsonb_agg(g.team_id::text order by g.team_id),
      '[]'::jsonb
    )
      into tagged_ids
    from public.admin_grants g
    where g.user_id = uid
      and g.is_tagged = true;
  end if;

  claims := jsonb_set(claims, '{app_status}', to_jsonb(user_status), true);
  claims := jsonb_set(claims, '{app_role}', to_jsonb(user_role), true);
  claims := jsonb_set(claims, '{mv}', to_jsonb(user_mv), true);
  claims := jsonb_set(claims, '{grants}', coalesce(user_grants, '[]'::jsonb), true);
  claims := jsonb_set(claims, '{tagged_team_ids}', coalesce(tagged_ids, '[]'::jsonb), true);

  return jsonb_set(coalesce(event, '{}'::jsonb), '{claims}', claims, true);
end;
$fn$;

grant usage on schema public to supabase_auth_admin;
grant execute on function public.custom_access_token_hook(jsonb) to supabase_auth_admin;
revoke execute on function public.custom_access_token_hook(jsonb) from authenticated, anon, public;
grant select on table public.users, public.admin_grants to supabase_auth_admin;

revoke all on all tables in schema public from anon, public;
grant select, insert, update, delete on all tables in schema public to authenticated;

grant execute on function
  public.is_admin(),
  public.is_approved_user(),
  public.is_tagged(uuid),
  public.has_league_access(uuid),
  public.can_view_opponent_team(uuid),
  public.non_admin_user_update_ok(uuid, text, text, text, integer)
to authenticated;
