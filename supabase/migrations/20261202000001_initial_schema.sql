-- CricScout Sprint 1 canonical schema.
-- Surrogate keys are UUIDs. CricClubs identifiers stay in the cc_* columns.

create table public.leagues (
  id uuid primary key default gen_random_uuid(),
  cc_code text unique not null,
  cc_league_id text,
  name text not null,
  rules jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.seasons (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references public.leagues (id) on delete cascade,
  cc_series_id text not null,
  name text not null,
  slot text check (slot in ('current', 'last', 'prev2')),
  created_at timestamptz not null default now(),
  unique (league_id, cc_series_id)
);

create table public.teams (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references public.leagues (id) on delete cascade,
  cc_team_id text,
  canonical_name text not null,
  slug text not null,
  created_at timestamptz not null default now(),
  unique (league_id, slug)
);

create table public.team_aliases (
  team_id uuid not null references public.teams (id) on delete cascade,
  alias text not null,
  season_id uuid references public.seasons (id) on delete set null,
  primary key (team_id, alias)
);

create table public.players (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references public.leagues (id) on delete cascade,
  cc_player_id text,
  canonical_name text not null,
  created_at timestamptz not null default now(),
  unique (league_id, cc_player_id)
);

create table public.player_aliases (
  player_id uuid not null references public.players (id) on delete cascade,
  alias text not null,
  team_id uuid not null references public.teams (id) on delete cascade,
  source text,
  primary key (player_id, alias, team_id)
);

-- Team and player foreign keys from match rows are deferred so one league
-- delete can cascade through seasons, matches, teams, and players together.
create table public.matches (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null references public.seasons (id) on delete cascade,
  cc_match_id text not null,
  played_on date,
  ground text,
  team_a uuid references public.teams (id) deferrable initially deferred,
  team_b uuid references public.teams (id) deferrable initially deferred,
  stage text check (stage in ('league', 'playoff', 'final')),
  final_label text,
  result_type text check (result_type in ('win', 'tie', 'no_result', 'forfeit', 'abandoned')),
  winner_team_id uuid references public.teams (id) deferrable initially deferred,
  source_url text,
  content_hash text,
  created_at timestamptz not null default now(),
  unique (season_id, cc_match_id)
);

create table public.scorecards (
  match_id uuid primary key references public.matches (id) on delete cascade,
  payload jsonb not null,
  player_of_match uuid references public.players (id) deferrable initially deferred
);

create table public.batting_entries (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.matches (id) on delete cascade,
  innings smallint not null,
  player_id uuid references public.players (id) deferrable initially deferred,
  team_id uuid not null references public.teams (id) deferrable initially deferred,
  runs int not null default 0,
  balls int not null default 0,
  fours int not null default 0,
  sixes int not null default 0,
  dismissal text,
  position smallint
);

create table public.bowling_entries (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.matches (id) on delete cascade,
  innings smallint not null,
  player_id uuid references public.players (id) deferrable initially deferred,
  team_id uuid not null references public.teams (id) deferrable initially deferred,
  balls int not null default 0,
  runs int not null default 0,
  wickets int not null default 0,
  wides int not null default 0,
  no_balls int not null default 0
);

-- scan_runs is created before rankings so source_run_id can reference it.
create table public.scan_runs (
  id uuid primary key default gen_random_uuid(),
  trigger text not null,
  scope jsonb not null default '{}',
  status text not null check (status in ('queued', 'running', 'guard_failed', 'promoted', 'failed')),
  started_at timestamptz,
  finished_at timestamptz,
  guard_report jsonb
);

create table public.rankings (
  season_id uuid not null references public.seasons (id) on delete cascade,
  player_id uuid not null references public.players (id) on delete cascade,
  team_id uuid not null references public.teams (id) on delete cascade,
  batting_pts numeric,
  bowling_pts numeric,
  fielding_pts numeric,
  total_pts numeric,
  mom int,
  source_run_id uuid references public.scan_runs (id),
  primary key (season_id, player_id, team_id)
);

create table public.scan_jobs (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.scan_runs (id) on delete cascade,
  team_id uuid references public.teams (id),
  season_id uuid references public.seasons (id),
  attempt smallint not null default 0,
  status text not null check (status in ('queued', 'running', 'ok', 'failed', 'skipped')),
  duration_ms int,
  error text
);

create table public.raw_captures (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.scan_runs (id) on delete cascade,
  url text not null,
  r2_key text not null,
  sha256 text not null,
  captured_at timestamptz not null default now()
);

create table public.team_scouting_snapshots (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams (id) on delete cascade,
  period text not null,
  view text not null check (view in ('self', 'opponent')),
  version int not null,
  payload jsonb not null,
  r2_key text,
  source_run_id uuid references public.scan_runs (id),
  generated_at timestamptz not null default now(),
  unique (team_id, period, view, version)
);

create table public.users (
  id uuid primary key references auth.users (id) on delete cascade,
  email text unique not null,
  status text not null check (status in ('pending', 'approved', 'revoked')) default 'pending',
  role text not null check (role in ('player', 'admin')) default 'player',
  membership_version int not null default 0,
  requested_name text,
  requested_league text,
  requested_team text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.admin_grants (
  user_id uuid not null references public.users (id) on delete cascade,
  league_id uuid not null references public.leagues (id) on delete cascade,
  team_id uuid not null references public.teams (id) on delete cascade,
  is_tagged boolean not null default false,
  scope text not null check (scope in ('team', 'league')) default 'league',
  granted_by uuid references public.users (id),
  granted_at timestamptz not null default now(),
  primary key (user_id, league_id, team_id)
);

create index seasons_league_id_idx on public.seasons (league_id);
create index teams_league_id_idx on public.teams (league_id);
create index team_aliases_season_id_idx on public.team_aliases (season_id);
create index players_league_id_idx on public.players (league_id);
create index player_aliases_team_id_idx on public.player_aliases (team_id);
create index matches_season_played_on_idx on public.matches (season_id, played_on);
create index matches_team_a_idx on public.matches (team_a);
create index matches_team_b_idx on public.matches (team_b);
create index matches_winner_team_id_idx on public.matches (winner_team_id);
create index scorecards_player_of_match_idx on public.scorecards (player_of_match);
create index batting_entries_match_id_idx on public.batting_entries (match_id);
create index batting_entries_player_id_idx on public.batting_entries (player_id);
create index batting_entries_team_id_idx on public.batting_entries (team_id);
create index bowling_entries_match_id_idx on public.bowling_entries (match_id);
create index bowling_entries_player_id_idx on public.bowling_entries (player_id);
create index bowling_entries_team_id_idx on public.bowling_entries (team_id);
create index rankings_player_id_idx on public.rankings (player_id);
create index rankings_team_id_idx on public.rankings (team_id);
create index rankings_source_run_id_idx on public.rankings (source_run_id);
create index scan_jobs_run_id_idx on public.scan_jobs (run_id);
create index scan_jobs_team_id_idx on public.scan_jobs (team_id);
create index scan_jobs_season_id_idx on public.scan_jobs (season_id);
create index raw_captures_run_id_idx on public.raw_captures (run_id);
create index team_scouting_snapshots_lookup_idx
  on public.team_scouting_snapshots (team_id, period, view, version desc);
create index team_scouting_snapshots_source_run_id_idx
  on public.team_scouting_snapshots (source_run_id);
create index admin_grants_user_id_idx on public.admin_grants (user_id);
create index admin_grants_league_id_idx on public.admin_grants (league_id);
create index admin_grants_team_id_idx on public.admin_grants (team_id);
create index admin_grants_granted_by_idx on public.admin_grants (granted_by);

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = public
as $fn$
begin
  new.updated_at := now();
  return new;
end;
$fn$;

create trigger leagues_touch_updated_at
  before update on public.leagues
  for each row
  execute function public.touch_updated_at();

create trigger users_touch_updated_at
  before update on public.users
  for each row
  execute function public.touch_updated_at();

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
    'pending',
    'player'
  )
  on conflict (id) do nothing;
  return new;
end;
$fn$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row
  execute function public.handle_new_user();

create or replace function public.bump_membership_on_user_access_change()
returns trigger
language plpgsql
set search_path = public
as $fn$
begin
  if new.status is distinct from old.status
     or new.role is distinct from old.role then
    new.membership_version := old.membership_version + 1;
  end if;
  return new;
end;
$fn$;

create trigger users_bump_membership_version
  before update on public.users
  for each row
  execute function public.bump_membership_on_user_access_change();

-- Deferred so a cascade that deletes the user does not update the row mid-delete.
create or replace function public.bump_membership_on_grant_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
declare
  target uuid;
begin
  if tg_op = 'DELETE' then
    target := old.user_id;
  else
    target := new.user_id;
  end if;

  update public.users
    set membership_version = membership_version + 1
    where id = target;

  if tg_op = 'UPDATE' and old.user_id is distinct from new.user_id then
    update public.users
      set membership_version = membership_version + 1
      where id = old.user_id;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$fn$;

create constraint trigger admin_grants_bump_membership_version
  after insert or update or delete on public.admin_grants
  deferrable initially deferred
  for each row
  execute function public.bump_membership_on_grant_change();
