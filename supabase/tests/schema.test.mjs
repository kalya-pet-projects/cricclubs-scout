import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const TABLES = [
  'leagues',
  'seasons',
  'teams',
  'team_aliases',
  'players',
  'player_aliases',
  'matches',
  'scorecards',
  'batting_entries',
  'bowling_entries',
  'rankings',
  'scan_runs',
  'scan_jobs',
  'raw_captures',
  'team_scouting_snapshots',
  'users',
  'admin_grants'
];

const REFERENCE_AND_MATCH = [
  'leagues',
  'seasons',
  'teams',
  'team_aliases',
  'players',
  'player_aliases',
  'matches',
  'scorecards',
  'batting_entries',
  'bowling_entries',
  'rankings'
];

const PIPELINE = ['scan_runs', 'scan_jobs', 'raw_captures'];

const COLUMNS = {
  leagues: ['id', 'cc_code', 'cc_league_id', 'name', 'rules', 'created_at', 'updated_at'],
  seasons: ['id', 'league_id', 'cc_series_id', 'name', 'slot', 'created_at'],
  teams: ['id', 'league_id', 'cc_team_id', 'canonical_name', 'slug', 'created_at'],
  team_aliases: ['team_id', 'alias', 'season_id'],
  players: ['id', 'league_id', 'cc_player_id', 'canonical_name', 'created_at'],
  player_aliases: ['player_id', 'alias', 'team_id', 'source'],
  matches: [
    'id', 'season_id', 'cc_match_id', 'played_on', 'ground', 'team_a', 'team_b',
    'stage', 'final_label', 'result_type', 'winner_team_id', 'source_url',
    'content_hash', 'created_at'
  ],
  scorecards: ['match_id', 'payload', 'player_of_match'],
  batting_entries: [
    'id', 'match_id', 'innings', 'player_id', 'team_id', 'runs', 'balls',
    'fours', 'sixes', 'dismissal', 'position'
  ],
  bowling_entries: [
    'id', 'match_id', 'innings', 'player_id', 'team_id', 'balls', 'runs',
    'wickets', 'wides', 'no_balls'
  ],
  rankings: [
    'season_id', 'player_id', 'team_id', 'batting_pts', 'bowling_pts',
    'fielding_pts', 'total_pts', 'mom', 'source_run_id'
  ],
  scan_runs: ['id', 'trigger', 'scope', 'status', 'started_at', 'finished_at', 'guard_report'],
  scan_jobs: ['id', 'run_id', 'team_id', 'season_id', 'attempt', 'status', 'duration_ms', 'error'],
  raw_captures: ['id', 'run_id', 'url', 'r2_key', 'sha256', 'captured_at'],
  team_scouting_snapshots: [
    'id', 'team_id', 'period', 'view', 'version', 'payload', 'r2_key',
    'source_run_id', 'generated_at'
  ],
  users: [
    'id', 'email', 'status', 'role', 'membership_version', 'requested_name',
    'requested_league', 'requested_team', 'created_at', 'updated_at'
  ],
  admin_grants: [
    'user_id', 'league_id', 'team_id', 'is_tagged', 'scope', 'granted_by', 'granted_at'
  ]
};

function readRepo(name) {
  const path = join(root, name);
  assert.ok(existsSync(path), `missing ${name}`);
  return readFileSync(path, 'utf8');
}

function schemaSql() {
  return readRepo('migrations/20261202000001_initial_schema.sql');
}

function rlsSql() {
  return readRepo('migrations/20261202000002_rls_and_jwt_hook.sql');
}

function hardenSql() {
  return readRepo('migrations/20261202000003_harden_security_definer_execute.sql');
}

function logoSql() {
  return readRepo('migrations/20261202000004_team_logo_url.sql');
}

function requestedFplTeamSql() {
  return readRepo('migrations/20261203000001_users_requested_fpl_team_id.sql');
}

function stripComments(sql) {
  return sql.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--[^\n]*/g, ' ');
}

function norm(sql) {
  return stripComments(sql).replace(/\s+/g, ' ').trim().toLowerCase();
}

function tableBody(sql, table) {
  const match = new RegExp(
    `create table\\s+(if not exists\\s+)?(public\\.)?${table}\\s*\\(`,
    'i'
  ).exec(sql);
  assert.ok(match, `create table ${table} not found`);
  let depth = 1;
  let body = '';
  for (let i = match.index + match[0].length; i < sql.length && depth > 0; i += 1) {
    const ch = sql[i];
    if (ch === '(') depth += 1;
    else if (ch === ')') {
      depth -= 1;
      if (depth === 0) break;
    }
    if (depth > 0) body += ch;
  }
  return body;
}

function hasColumn(body, name) {
  return new RegExp(`(?:^|[,\\n])\\s*${name}\\s+`, 'i').test(body);
}

function policiesFor(sql, table) {
  const re = /create policy\s+\w+\s+on\s+(?:public\.)?([a-z0-9_]+)\b([\s\S]*?);/gi;
  const chunks = [];
  for (const match of sql.matchAll(re)) {
    if (match[1].toLowerCase() === table) chunks.push(match[0]);
  }
  return chunks.join('\n');
}

function functionSource(sql, name) {
  const re = new RegExp(
    `create\\s+(or\\s+replace\\s+)?function\\s+(public\\.)?${name}\\b[\\s\\S]*?\\$\\w*\\$[\\s\\S]*?\\$\\w*\\$`,
    'i'
  );
  const match = re.exec(sql);
  assert.ok(match, `function ${name} not found`);
  return match[0];
}

test('initial migration defines every spec table and column', () => {
  const sql = schemaSql();
  const normalized = norm(sql);
  for (const table of TABLES) {
    const body = tableBody(sql, table);
    for (const column of COLUMNS[table]) {
      assert.ok(hasColumn(body, column), `${table}.${column} missing`);
    }
  }

  assert.match(normalized, /create table\s+(public\.)?leagues\b[\s\S]*cc_code text unique not null/);
  assert.match(normalized, /slot text check \(slot in \('current', 'last', 'prev2'\)\)/);
  assert.match(normalized, /unique \(league_id, cc_series_id\)/);
  assert.match(normalized, /unique \(league_id, slug\)/);
  assert.match(normalized, /unique \(league_id, cc_player_id\)/);
  assert.match(normalized, /primary key \(team_id, alias\)/);
  assert.match(normalized, /primary key \(player_id, alias, team_id\)/);
  assert.match(normalized, /unique \(season_id, cc_match_id\)/);
  assert.match(normalized, /stage text check \(stage in \('league', 'playoff', 'final'\)\)/);
  assert.match(normalized, /result_type text check \(result_type in \('win', 'tie', 'no_result', 'forfeit', 'abandoned'\)\)/);
  assert.match(normalized, /status text not null check \(status in \('queued', 'running', 'guard_failed', 'promoted', 'failed'\)\)/);
  assert.match(normalized, /status text not null check \(status in \('queued', 'running', 'ok', 'failed', 'skipped'\)\)/);
  assert.match(normalized, /view text not null check \(view in \('self', 'opponent'\)\)/);
  assert.match(normalized, /unique \(team_id, period, view, version\)/);
  assert.match(normalized, /status text not null check \(status in \('pending', 'approved', 'revoked'\)\) default 'pending'/);
  assert.match(normalized, /role text not null check \(role in \('player', 'admin'\)\) default 'player'/);
  assert.match(normalized, /membership_version int not null default 0/);
  assert.match(normalized, /references auth\.users \(id\) on delete cascade/);
  assert.match(normalized, /is_tagged boolean not null default false/);
  assert.match(normalized, /scope text not null check \(scope in \('team', 'league'\)\) default 'league'/);
  assert.match(normalized, /primary key \(user_id, league_id, team_id\)/);
  assert.match(normalized, /primary key \(season_id, player_id, team_id\)/);
  assert.match(normalized, /source_run_id uuid[\s\S]*references (public\.)?scan_runs \(id\)/);
  assert.match(normalized, /on public\.seasons \(league_id\)/);
  assert.match(normalized, /on public\.teams \(league_id\)/);
  assert.match(normalized, /on public\.matches \(season_id, played_on\)/);
  assert.match(normalized, /on public\.batting_entries \(match_id\)/);
  assert.match(normalized, /on public\.bowling_entries \(match_id\)/);
  assert.match(normalized, /on public\.team_scouting_snapshots \(team_id, period, view, version desc\)/);
  assert.match(normalized, /on public\.admin_grants \(user_id\)/);

  const newUser = norm(functionSource(sql, 'handle_new_user'));
  assert.match(newUser, /on conflict \(id\) do nothing/);
  assert.match(newUser, /'pending'/);
  assert.match(newUser, /'player'/);
  assert.match(normalized, /after insert on auth\.users/);
  assert.match(normalized, /before update on public\.leagues/);
  assert.match(normalized, /before update on public\.users/);
  assert.match(normalized, /membership_version = (public\.)?users\.membership_version \+ 1|membership_version := old\.membership_version \+ 1|membership_version = membership_version \+ 1/);
});

test('instant signup and team claims migration sets approved default, adds claim/dispute tables with RLS, and hardens resolve RPC', () => {
  const sql = readRepo('migrations/20261203000002_instant_signup_and_team_claims.sql');
  const normalized = norm(sql);
  assert.match(normalized, /alter table public\.users alter column status set default 'approved'/);
  assert.match(normalized, /update public\.users set status = 'approved' where status = 'pending'/);
  const newUser = norm(functionSource(sql, 'handle_new_user'));
  assert.match(newUser, /'approved'/);
  assert.match(newUser, /'player'/);
  assert.match(normalized, /create table if not exists public\.player_profile_claims/);
  assert.match(normalized, /cricclubs_player_id text not null unique/);
  assert.match(normalized, /create table if not exists public\.claim_disputes/);
  assert.match(normalized, /create unique index if not exists claim_disputes_open_unique_idx on public\.claim_disputes \(cricclubs_player_id, challenger_user_id\) where status = 'open'/);
  assert.match(normalized, /alter table public\.player_profile_claims enable row level security/);
  assert.match(normalized, /alter table public\.claim_disputes enable row level security/);
  const resolveFn = norm(functionSource(sql, 'resolve_claim_dispute'));
  assert.match(resolveFn, /security definer/);
  assert.match(resolveFn, /set search_path = public/);
  assert.match(resolveFn, /for update/);
  assert.match(normalized, /revoke execute on function public\.resolve_claim_dispute\(uuid, text, uuid\) from public, anon, authenticated/);
});

test('team logo migration adds logo_url and leaves RLS and privileges alone', () => {
  const sql = logoSql();
  const normalized = norm(sql);
  assert.match(normalized, /alter table (public\.)?teams add column if not exists logo_url text/);
  assert.doesNotMatch(normalized, /policy|row level security|security definer|grant |revoke |execute/);
});

test('requested fpl team id migration is idempotent and positive', () => {
  const sql = requestedFplTeamSql();
  const normalized = norm(sql);
  assert.match(normalized, /alter table (public\.)?users add column if not exists requested_fpl_team_id integer/);
  assert.match(normalized, /users_requested_fpl_team_id_positive/);
  assert.match(normalized, /check \(requested_fpl_team_id > 0\)/);
  assert.match(normalized, /if not exists/);
  assert.doesNotMatch(normalized, /policy|row level security|grant |revoke /);
});

test('every public table enables row level security and has a policy', () => {
  const sql = rlsSql();
  const normalized = norm(sql);
  for (const table of TABLES) {
    assert.match(
      normalized,
      new RegExp(`alter table (public\\.)?${table} enable row level security`),
      `${table} must enable row level security`
    );
    const policies = policiesFor(sql, table);
    assert.ok(policies.length > 0, `${table} has no create policy`);
  }
});

test('reference data is readable with league access and writable by admins', () => {
  const sql = rlsSql();
  for (const table of REFERENCE_AND_MATCH) {
    const policies = norm(policiesFor(sql, table));
    assert.match(policies, /is_admin\s*\(\s*\)/, `${table} select/write must allow admins`);
    assert.match(policies, /has_league_access\s*\(/, `${table} select must check league access`);
    assert.match(policies, /for all\b/, `${table} writes must be admin-only via for all`);
  }
  for (const table of PIPELINE) {
    const policies = norm(policiesFor(sql, table));
    assert.match(policies, /for all\b/);
    assert.match(policies, /is_admin\s*\(\s*\)/);
    assert.doesNotMatch(policies, /has_league_access|is_approved_user|is_tagged|auth\.uid\s*\(/);
  }
});

test('R13 keeps self and opponent scouting snapshots apart', () => {
  const sql = rlsSql();
  const policies = norm(policiesFor(sql, 'team_scouting_snapshots'));
  assert.match(policies, /is_admin\s*\(\s*\)/);
  assert.match(policies, /view = 'self' and public\.is_tagged\s*\(\s*team_id\s*\)/);
  assert.match(policies, /view = 'opponent' and public\.can_view_opponent_team\s*\(\s*team_id\s*\)/);
  assert.match(policies, /for all\b[\s\S]*is_admin\s*\(\s*\)/);

  const opponent = norm(functionSource(sql, 'can_view_opponent_team'));
  assert.match(opponent, /is_approved_user\s*\(\s*\)/);
  assert.match(opponent, /not public\.is_tagged\s*\(\s*p_team\s*\)/);
  assert.match(opponent, /is_tagged = false and g\.team_id = p_team/);
  assert.match(opponent, /g\.scope = 'league' and g\.league_id = t\.league_id/);

  for (const name of ['is_admin', 'is_approved_user', 'is_tagged', 'has_league_access', 'can_view_opponent_team']) {
    const source = norm(functionSource(sql, name));
    assert.match(source, /security definer/);
    assert.match(source, /set search_path = public/);
    assert.match(source, /\bstable\b/);
  }
});

test('non-admins cannot escalate users privileges', () => {
  const sql = rlsSql();
  const policies = norm(policiesFor(sql, 'users'));
  assert.match(policies, /id = auth\.uid\(\)/);
  assert.match(policies, /is_admin\s*\(\s*\)/);
  assert.match(policies, /non_admin_user_update_ok\s*\(/);

  const guard = norm(functionSource(sql, 'enforce_user_column_privileges'));
  for (const column of ['status', 'role', 'membership_version', 'email']) {
    assert.match(guard, new RegExp(column), `guard must mention ${column}`);
  }
  assert.match(guard, /is_admin\s*\(\s*\)/);
  assert.match(guard, /raise exception 'non-admin cannot modify status, role, membership_version, or email'/);
  assert.match(norm(sql), /before update on public\.users/);

  const grants = norm(policiesFor(sql, 'admin_grants'));
  assert.match(grants, /user_id = auth\.uid\(\)/);
  assert.match(grants, /is_admin\s*\(\s*\)/);
  assert.match(grants, /for all\b/);
});

test('custom access token hook is locked to supabase_auth_admin', () => {
  const sql = rlsSql();
  const hook = norm(functionSource(sql, 'custom_access_token_hook'));
  assert.match(hook, /language plpgsql/);
  assert.match(hook, /\bstable\b/);
  assert.match(hook, /security definer/);
  assert.match(hook, /set search_path = public/);
  assert.match(hook, /event jsonb/);
  assert.match(hook, /returns jsonb/);
  for (const claim of ['app_status', 'app_role', 'mv', 'grants', 'tagged_team_ids']) {
    assert.match(hook, new RegExp(`'\\{${claim}\\}'|\\{${claim}\\}`), `hook must write ${claim}`);
  }
  assert.match(hook, /'pending'/);
  assert.match(hook, /'player'/);
  assert.match(hook, /membership_version/);
  assert.match(hook, /'league'/);
  assert.match(hook, /'team'/);
  assert.match(hook, /'scope'/);

  const normalized = norm(sql);
  assert.match(normalized, /grant usage on schema public to supabase_auth_admin/);
  assert.match(
    normalized,
    /grant execute on function public\.custom_access_token_hook\s*\(\s*jsonb\s*\) to supabase_auth_admin/
  );
  assert.match(
    normalized,
    /revoke execute on function public\.custom_access_token_hook\s*\(\s*jsonb\s*\) from authenticated, anon, public/
  );
});

const TRIGGER_EXECUTE = [
  'public.bump_membership_on_grant_change()',
  'public.enforce_user_column_privileges()',
  'public.handle_new_user()',
  'public.rls_auto_enable()'
];

const HELPER_EXECUTE = [
  'public.can_view_opponent_team(uuid)',
  'public.has_league_access(uuid)',
  'public.is_admin()',
  'public.is_approved_user()',
  'public.is_tagged(uuid)',
  'public.non_admin_user_update_ok(uuid, text, text, text, integer)'
];

test('hardening migration locks security-definer execute on all 10 functions', () => {
  const sql = norm(hardenSql());
  assert.equal(TRIGGER_EXECUTE.length + HELPER_EXECUTE.length, 10);
  assert.match(sql, /if not exists \(select 1 from pg_roles where rolname = 'anon'\)/);
  assert.match(sql, /if not exists \(select 1 from pg_roles where rolname = 'authenticated'\)/);
  assert.match(sql, /to_regprocedure\('public\.rls_auto_enable\(\)'\) is not null/);

  for (const signature of TRIGGER_EXECUTE) {
    const pattern = signature.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    assert.match(
      sql,
      new RegExp(`revoke execute on function ${pattern} from authenticated, anon, public`),
      `${signature} must revoke execute from authenticated, anon, and public`
    );
  }

  for (const signature of HELPER_EXECUTE) {
    const pattern = signature.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    assert.match(
      sql,
      new RegExp(`revoke execute on function ${pattern} from anon, public`),
      `${signature} must revoke execute from anon and public`
    );
    assert.match(
      sql,
      new RegExp(`grant execute on function ${pattern} to authenticated`),
      `${signature} must keep execute for authenticated`
    );
    assert.doesNotMatch(
      sql,
      new RegExp(`revoke execute on function ${pattern} from [^;]*\\bauthenticated\\b`),
      `${signature} must not revoke execute from authenticated`
    );
  }
});

test('local config enables the custom access token hook', () => {
  const toml = readRepo('config.toml');
  assert.match(toml, /\[auth\.hook\.custom_access_token\]/);
  assert.match(toml, /enabled\s*=\s*true/);
  assert.match(toml, /uri\s*=\s*"pg-functions:\/\/postgres\/public\/custom_access_token_hook"/);
});

test('readme explains migrations, the dashboard hook, and the test command', () => {
  const readme = readRepo('README.md');
  assert.match(readme, /supabase (db push|migration up)/);
  assert.match(readme, /Authentication -> Hooks/);
  assert.match(readme, /public\.custom_access_token_hook/);
  assert.match(readme, /node --test supabase\/tests\/schema\.test\.mjs/);
});

function findBin(name) {
  const versions = ['17', '16', '15', '14'];
  const candidates = [
    ...versions.map((version) => `/usr/lib/postgresql/${version}/bin/${name}`),
    `/usr/bin/${name}`
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  try {
    return execFileSync('bash', ['-lc', `command -v ${name}`], { encoding: 'utf8' }).trim() || null;
  } catch {
    return null;
  }
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

function psql(bin, socketDir, port, sql) {
  return execFileSync(bin, [
    '-h', socketDir,
    '-p', String(port),
    '-U', 'postgres',
    '-d', 'postgres',
    '-v', 'ON_ERROR_STOP=1',
    '-X',
    '-q',
    '-A',
    '-t'
  ], {
    input: sql,
    encoding: 'utf8',
    env: {
      ...process.env,
      PGHOST: socketDir,
      PGPORT: String(port),
      PGUSER: 'postgres',
      PGDATABASE: 'postgres',
      PGOPTIONS: ''
    }
  });
}

const LIVE_SQL = `
do $$
declare
  fn text;
  security_definer_fns text[] := array[
    'public.handle_new_user()',
    'public.bump_membership_on_grant_change()',
    'public.enforce_user_column_privileges()',
    'public.is_admin()',
    'public.is_approved_user()',
    'public.is_tagged(uuid)',
    'public.has_league_access(uuid)',
    'public.can_view_opponent_team(uuid)',
    'public.non_admin_user_update_ok(uuid, text, text, text, integer)',
    'public.custom_access_token_hook(jsonb)'
  ];
  trigger_fns text[] := array[
    'public.handle_new_user()',
    'public.bump_membership_on_grant_change()',
    'public.enforce_user_column_privileges()'
  ];
  helper_fns text[] := array[
    'public.is_admin()',
    'public.is_approved_user()',
    'public.is_tagged(uuid)',
    'public.has_league_access(uuid)',
    'public.can_view_opponent_team(uuid)',
    'public.non_admin_user_update_ok(uuid, text, text, text, integer)'
  ];
begin
  foreach fn in array security_definer_fns loop
    if has_function_privilege('anon', fn, 'execute') then
      raise exception 'anon must not execute %', fn;
    end if;
  end loop;

  foreach fn in array trigger_fns loop
    if has_function_privilege('authenticated', fn, 'execute') then
      raise exception 'authenticated must not execute trigger function %', fn;
    end if;
  end loop;

  foreach fn in array helper_fns loop
    if not has_function_privilege('authenticated', fn, 'execute') then
      raise exception 'authenticated must execute rls helper %', fn;
    end if;
  end loop;
end $$;

insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 'tagged@example.com'),
  ('22222222-2222-2222-2222-222222222222', 'scout@example.com'),
  ('33333333-3333-3333-3333-333333333333', 'admin@example.com'),
  ('44444444-4444-4444-4444-444444444444', 'pending@example.com'),
  ('55555555-5555-5555-5555-555555555555', 'revoked@example.com');

do $$
begin
  if (select count(*) from public.users where status = 'pending' and role = 'player' and membership_version = 0) <> 5 then
    raise exception 'handle_new_user did not create pending players';
  end if;
end $$;

update public.users
  set status = 'approved', role = 'admin'
  where id = '33333333-3333-3333-3333-333333333333';
update public.users set status = 'approved' where id = '11111111-1111-1111-1111-111111111111';
update public.users set status = 'approved' where id = '22222222-2222-2222-2222-222222222222';
update public.users set status = 'revoked' where id = '55555555-5555-5555-5555-555555555555';

do $$
declare
  admin_mv int;
  tagged_mv int;
begin
  select membership_version into admin_mv from public.users where id = '33333333-3333-3333-3333-333333333333';
  select membership_version into tagged_mv from public.users where id = '11111111-1111-1111-1111-111111111111';
  if admin_mv <> 1 then
    raise exception 'status and role change must bump membership_version once, got %', admin_mv;
  end if;
  if tagged_mv <> 1 then
    raise exception 'status change must bump membership_version once, got %', tagged_mv;
  end if;
end $$;

insert into public.leagues (id, cc_code, name) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'ddcl', 'Dublin and Danville');
update public.leagues
  set name = 'DDCL', updated_at = '2000-01-01'
  where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
do $$
begin
  if (select updated_at > timestamptz '2020-01-01' from public.leagues where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa') is not true then
    raise exception 'leagues.updated_at trigger did not overwrite a stale timestamp';
  end if;
end $$;

insert into public.seasons (id, league_id, cc_series_id, name, slot) values
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'series-1', 'Summer', 'current');
insert into public.teams (id, league_id, cc_team_id, canonical_name, slug) values
  ('cccccccc-cccc-cccc-cccc-cccccccccccc', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'team-a', 'Falcons', 'falcons'),
  ('dddddddd-dddd-dddd-dddd-dddddddddddd', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'team-b', 'Monks', 'monks');
insert into public.players (id, league_id, cc_player_id, canonical_name) values
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'player-1', 'A Batter');
insert into public.matches (
  id, season_id, cc_match_id, played_on, team_a, team_b, stage, result_type, winner_team_id
) values (
  'ffffffff-ffff-ffff-ffff-ffffffffffff',
  'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
  'match-1',
  '2026-06-01',
  'cccccccc-cccc-cccc-cccc-cccccccccccc',
  'dddddddd-dddd-dddd-dddd-dddddddddddd',
  'league',
  'win',
  'cccccccc-cccc-cccc-cccc-cccccccccccc'
);
insert into public.scorecards (match_id, payload) values
  ('ffffffff-ffff-ffff-ffff-ffffffffffff', '{"overs": 20}'::jsonb);
insert into public.batting_entries (match_id, innings, player_id, team_id, runs, balls) values
  ('ffffffff-ffff-ffff-ffff-ffffffffffff', 1, 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 'cccccccc-cccc-cccc-cccc-cccccccccccc', 35, 24);
insert into public.bowling_entries (match_id, innings, player_id, team_id, balls, runs, wickets) values
  ('ffffffff-ffff-ffff-ffff-ffffffffffff', 2, 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 'cccccccc-cccc-cccc-cccc-cccccccccccc', 24, 30, 2);
insert into public.scan_runs (id, trigger, status) values
  ('abababab-abab-abab-abab-abababababab', 'manual', 'promoted');
insert into public.rankings (season_id, player_id, team_id, total_pts, source_run_id) values
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 'cccccccc-cccc-cccc-cccc-cccccccccccc', 10, 'abababab-abab-abab-abab-abababababab');
insert into public.team_scouting_snapshots (id, team_id, period, view, version, payload, source_run_id) values
  ('66666666-6666-6666-6666-666666666666', 'cccccccc-cccc-cccc-cccc-cccccccccccc', 'current', 'self', 1, '{}'::jsonb, 'abababab-abab-abab-abab-abababababab'),
  ('77777777-7777-7777-7777-777777777777', 'cccccccc-cccc-cccc-cccc-cccccccccccc', 'current', 'opponent', 1, '{}'::jsonb, 'abababab-abab-abab-abab-abababababab'),
  ('88888888-8888-8888-8888-888888888888', 'dddddddd-dddd-dddd-dddd-dddddddddddd', 'current', 'self', 1, '{}'::jsonb, 'abababab-abab-abab-abab-abababababab'),
  ('99999999-9999-9999-9999-999999999999', 'dddddddd-dddd-dddd-dddd-dddddddddddd', 'current', 'opponent', 1, '{}'::jsonb, 'abababab-abab-abab-abab-abababababab');

insert into public.admin_grants (user_id, league_id, team_id, is_tagged, scope) values
  ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'cccccccc-cccc-cccc-cccc-cccccccccccc', true, 'team'),
  ('22222222-2222-2222-2222-222222222222', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'dddddddd-dddd-dddd-dddd-dddddddddddd', false, 'league'),
  ('44444444-4444-4444-4444-444444444444', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'cccccccc-cccc-cccc-cccc-cccccccccccc', true, 'team'),
  ('55555555-5555-5555-5555-555555555555', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'cccccccc-cccc-cccc-cccc-cccccccccccc', true, 'league');

do $$
declare
  tagged_mv int;
begin
  select membership_version into tagged_mv from public.users where id = '11111111-1111-1111-1111-111111111111';
  if tagged_mv <> 2 then
    raise exception 'admin_grants insert must bump membership_version, got %', tagged_mv;
  end if;
end $$;

do $$
begin
  begin
    insert into public.seasons (league_id, cc_series_id, name, slot)
    values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'bad', 'Bad', 'nope');
    raise exception 'invalid season slot was accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.matches (season_id, cc_match_id, result_type)
    values ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'bad-result', 'draw');
    raise exception 'invalid result_type was accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.teams (league_id, canonical_name, slug)
    values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Other Falcons', 'falcons');
    raise exception 'duplicate team slug was accepted';
  exception when unique_violation then null;
  end;
end $$;

do $$
declare
  n int;
  role text;
begin
  perform set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);
  execute 'set role authenticated';
  select count(*) into n from public.team_scouting_snapshots
    where team_id = 'cccccccc-cccc-cccc-cccc-cccccccccccc' and view = 'self';
  if n <> 1 then
    raise exception 'tagged player must select view=self for their team, got %', n;
  end if;
  select count(*) into n from public.team_scouting_snapshots
    where team_id = 'cccccccc-cccc-cccc-cccc-cccccccccccc' and view = 'opponent';
  if n <> 0 then
    raise exception 'tagged player must not select view=opponent for their own team, got %', n;
  end if;
  select count(*) into n from public.team_scouting_snapshots
    where team_id = 'dddddddd-dddd-dddd-dddd-dddddddddddd' and view = 'self';
  if n <> 0 then
    raise exception 'tagged player must not select view=self for another team, got %', n;
  end if;
  select count(*) into n from public.leagues;
  if n <> 1 then
    raise exception 'approved grant holder must select the league, got %', n;
  end if;
  select count(*) into n from public.matches;
  if n <> 1 then
    raise exception 'approved grant holder must select matches, got %', n;
  end if;
  select count(*) into n from public.scan_runs;
  if n <> 0 then
    raise exception 'player must not select scan_runs, got %', n;
  end if;
  begin
    insert into public.matches (season_id, cc_match_id) values
      ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'player-insert');
    raise exception 'player insert into matches was accepted';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.team_scouting_snapshots (team_id, period, view, version, payload) values
      ('cccccccc-cccc-cccc-cccc-cccccccccccc', 'current', 'self', 2, '{}'::jsonb);
    raise exception 'player insert into snapshots was accepted';
  exception when insufficient_privilege then null;
  end;
  update public.users set requested_name = 'Kunal' where id = '11111111-1111-1111-1111-111111111111';
  begin
    update public.users set role = 'admin' where id = '11111111-1111-1111-1111-111111111111';
    raise exception 'privilege escalation succeeded';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.users set status = 'revoked' where id = '11111111-1111-1111-1111-111111111111';
    raise exception 'status change by non-admin succeeded';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.users set email = 'hack@example.com' where id = '11111111-1111-1111-1111-111111111111';
    raise exception 'email change by non-admin succeeded';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.users set membership_version = 100 where id = '11111111-1111-1111-1111-111111111111';
    raise exception 'membership_version change by non-admin succeeded';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';
  select public.users.role into role from public.users where id = '11111111-1111-1111-1111-111111111111';
  if role <> 'player' then
    raise exception 'role changed to %', role;
  end if;
  if (select requested_name from public.users where id = '11111111-1111-1111-1111-111111111111') <> 'Kunal' then
    raise exception 'requested_name update did not persist';
  end if;
  if (select membership_version from public.users where id = '11111111-1111-1111-1111-111111111111') <> 2 then
    raise exception 'membership_version changed during profile edit';
  end if;
end $$;

do $$
declare
  n int;
begin
  perform set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', false);
  execute 'set role authenticated';
  select count(*) into n from public.team_scouting_snapshots
    where team_id = 'cccccccc-cccc-cccc-cccc-cccccccccccc' and view = 'self';
  if n <> 0 then
    raise exception 'untagged player must not select view=self for an opponent team, got %', n;
  end if;
  select count(*) into n from public.team_scouting_snapshots
    where team_id = 'cccccccc-cccc-cccc-cccc-cccccccccccc' and view = 'opponent';
  if n <> 1 then
    raise exception 'league-scoped untagged player must select view=opponent, got %', n;
  end if;
  select count(*) into n from public.team_scouting_snapshots
    where team_id = 'dddddddd-dddd-dddd-dddd-dddddddddddd' and view = 'self';
  if n <> 0 then
    raise exception 'untagged player must not select view=self, got %', n;
  end if;
  select count(*) into n from public.team_scouting_snapshots
    where team_id = 'dddddddd-dddd-dddd-dddd-dddddddddddd' and view = 'opponent';
  if n <> 1 then
    raise exception 'league-scoped player must select opponent view of a team they are not tagged on, got %', n;
  end if;
  execute 'reset role';
end $$;

do $$
declare
  n int;
begin
  perform set_config('request.jwt.claim.sub', '33333333-3333-3333-3333-333333333333', false);
  execute 'set role authenticated';
  select count(*) into n from public.team_scouting_snapshots;
  if n <> 4 then
    raise exception 'admin must select every snapshot, got %', n;
  end if;
  select count(*) into n from public.scan_runs;
  if n <> 1 then
    raise exception 'admin must select scan_runs, got %', n;
  end if;
  execute 'reset role';
end $$;

do $$
declare
  n int;
begin
  perform set_config('request.jwt.claim.sub', '44444444-4444-4444-4444-444444444444', false);
  execute 'set role authenticated';
  select count(*) into n from public.leagues;
  if n <> 0 then
    raise exception 'pending user must not select leagues, got %', n;
  end if;
  select count(*) into n from public.team_scouting_snapshots;
  if n <> 0 then
    raise exception 'pending user must not select snapshots, got %', n;
  end if;
  select count(*) into n from public.users;
  if n <> 1 then
    raise exception 'pending user must select only their own row, got %', n;
  end if;
  execute 'reset role';

  perform set_config('request.jwt.claim.sub', '55555555-5555-5555-5555-555555555555', false);
  execute 'set role authenticated';
  select count(*) into n from public.team_scouting_snapshots;
  if n <> 0 then
    raise exception 'revoked user must not select snapshots, got %', n;
  end if;
  execute 'reset role';
end $$;

do $$
declare
  event jsonb;
  claims jsonb;
begin
  execute 'set role supabase_auth_admin';
  event := public.custom_access_token_hook(jsonb_build_object(
    'user_id', '11111111-1111-1111-1111-111111111111',
    'claims', jsonb_build_object('sub', '11111111-1111-1111-1111-111111111111', 'role', 'authenticated')
  ));
  claims := event->'claims';
  if claims->>'sub' is distinct from '11111111-1111-1111-1111-111111111111' then
    raise exception 'hook dropped existing claims';
  end if;
  if claims->>'app_status' is distinct from 'approved' or claims->>'app_role' is distinct from 'player' then
    raise exception 'tagged claims status/role wrong: %', claims;
  end if;
  if (claims->>'mv')::int <> 2 then
    raise exception 'tagged mv wrong: %', claims->>'mv';
  end if;
  if jsonb_array_length(claims->'grants') <> 1
     or claims->'grants'->0->>'league' <> 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
     or claims->'grants'->0->>'team' <> 'cccccccc-cccc-cccc-cccc-cccccccccccc'
     or claims->'grants'->0->>'scope' <> 'team' then
    raise exception 'tagged grants wrong: %', claims->'grants';
  end if;
  if claims->'tagged_team_ids' <> jsonb_build_array('cccccccc-cccc-cccc-cccc-cccccccccccc') then
    raise exception 'tagged_team_ids wrong: %', claims->'tagged_team_ids';
  end if;

  claims := (public.custom_access_token_hook(jsonb_build_object(
    'user_id', '22222222-2222-2222-2222-222222222222',
    'claims', '{}'::jsonb
  )))->'claims';
  if jsonb_array_length(claims->'tagged_team_ids') <> 0
     or claims->'grants'->0->>'scope' is distinct from 'league' then
    raise exception 'scout claims wrong: %', claims;
  end if;

  claims := (public.custom_access_token_hook(jsonb_build_object(
    'user_id', '55555555-5555-5555-5555-555555555555',
    'claims', '{}'::jsonb
  )))->'claims';
  if claims->>'app_status' is distinct from 'revoked'
     or claims->'grants' <> '[]'::jsonb
     or claims->'tagged_team_ids' <> '[]'::jsonb then
    raise exception 'revoked user must not receive grants: %', claims;
  end if;

  claims := (public.custom_access_token_hook(jsonb_build_object(
    'user_id', '99999999-9999-9999-9999-999999999999',
    'claims', '{}'::jsonb
  )))->'claims';
  if claims->>'app_status' is distinct from 'pending'
     or claims->>'app_role' is distinct from 'player'
     or (claims->>'mv')::int <> 0
     or claims->'grants' <> '[]'::jsonb
     or claims->'tagged_team_ids' <> '[]'::jsonb then
    raise exception 'missing user claims wrong: %', claims;
  end if;
  execute 'reset role';
end $$;

do $$
begin
  begin
    execute 'set role authenticated';
    perform public.custom_access_token_hook('{}'::jsonb);
    raise exception 'authenticated was allowed to execute the hook';
  exception when insufficient_privilege then
    execute 'reset role';
  end;
  begin
    execute 'set role anon';
    perform public.custom_access_token_hook('{}'::jsonb);
    raise exception 'anon was allowed to execute the hook';
  exception when insufficient_privilege then
    execute 'reset role';
  end;
end $$;

do $$
declare
  unprotected text;
  missing_policy text;
begin
  select string_agg(c.relname, ', ' order by c.relname) into unprotected
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relkind = 'r'
    and not c.relrowsecurity;
  if unprotected is not null then
    raise exception 'tables without rls: %', unprotected;
  end if;

  select string_agg(c.relname, ', ' order by c.relname) into missing_policy
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relkind = 'r'
    and not exists (select 1 from pg_policy p where p.polrelid = c.oid);
  if missing_policy is not null then
    raise exception 'tables without policies: %', missing_policy;
  end if;

  if not has_function_privilege('supabase_auth_admin', 'public.custom_access_token_hook(jsonb)', 'execute') then
    raise exception 'supabase_auth_admin cannot execute the hook';
  end if;
  if has_function_privilege('authenticated', 'public.custom_access_token_hook(jsonb)', 'execute')
     or has_function_privilege('anon', 'public.custom_access_token_hook(jsonb)', 'execute')
     or has_function_privilege('public', 'public.custom_access_token_hook(jsonb)', 'execute') then
    raise exception 'hook execute was not revoked from authenticated, anon, and public';
  end if;
  if not has_schema_privilege('supabase_auth_admin', 'public', 'usage') then
    raise exception 'supabase_auth_admin lacks usage on schema public';
  end if;
end $$;

delete from auth.users where id = '44444444-4444-4444-4444-444444444444';
do $$
begin
  if exists (select 1 from public.users where id = '44444444-4444-4444-4444-444444444444') then
    raise exception 'deleting auth.users did not cascade to public.users';
  end if;
end $$;

delete from public.leagues where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
`;

test('postgres applies the schema, rls, and execute hardening and enforces R13', { timeout: 120_000 }, async (t) => {
  const psqlBin = findBin('psql');
  const initdb = findBin('initdb');
  const pgCtl = findBin('pg_ctl');
  if (!psqlBin || !initdb || !pgCtl) {
    t.skip('psql/PostgreSQL is not available; static checks already ran');
    return;
  }

  const dataDir = mkdtempSync(join(tmpdir(), 'cricscout-pg-'));
  const port = await freePort();
  let started = false;
  try {
    execFileSync(initdb, ['-D', dataDir, '-U', 'postgres', '--auth=trust', '--no-sync'], {
      stdio: 'ignore'
    });
    execFileSync(pgCtl, [
      '-D', dataDir,
      '-w',
      '-t', '30',
      '-o', `-k ${dataDir} -p ${port} -c listen_addresses= -c fsync=off -c full_page_writes=off`,
      'start'
    ], { stdio: 'ignore' });
    started = true;

    const prelude = `
      create schema if not exists auth;
      create table if not exists auth.users (
        id uuid primary key,
        email text
      );
      create or replace function auth.uid()
      returns uuid
      language sql
      stable
      as $$
        select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
      $$;
    `;
    psql(psqlBin, dataDir, port, prelude);
    psql(psqlBin, dataDir, port, schemaSql());
    psql(psqlBin, dataDir, port, rlsSql());
    psql(psqlBin, dataDir, port, hardenSql());
    const policiesBefore = psql(psqlBin, dataDir, port, `
      select count(*)::text
      from pg_policy p
      join pg_class c on c.oid = p.polrelid
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = 'teams';
    `).trim();
    psql(psqlBin, dataDir, port, logoSql());
    const column = psql(psqlBin, dataDir, port, `
      select data_type || '|' || is_nullable
      from information_schema.columns
      where table_schema = 'public' and table_name = 'teams' and column_name = 'logo_url';
    `).trim();
    const policiesAfter = psql(psqlBin, dataDir, port, `
      select count(*)::text
      from pg_policy p
      join pg_class c on c.oid = p.polrelid
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = 'teams';
    `).trim();
    assert.equal(column, 'text|YES');
    assert.equal(policiesAfter, policiesBefore);
    assert.notEqual(policiesAfter, '0');
    psql(psqlBin, dataDir, port, LIVE_SQL);
    psql(psqlBin, dataDir, port, `
      create or replace function public.rls_auto_enable()
      returns event_trigger
      language plpgsql
      security definer
      set search_path = public
      as $fn$
      begin
      end;
      $fn$;
    `);
    psql(psqlBin, dataDir, port, hardenSql());
    psql(psqlBin, dataDir, port, `
      do $$
      begin
        if has_function_privilege('anon', 'public.rls_auto_enable()', 'execute')
           or has_function_privilege('authenticated', 'public.rls_auto_enable()', 'execute')
           or has_function_privilege('public', 'public.rls_auto_enable()', 'execute') then
          raise exception 'rls_auto_enable execute was not revoked from anon, authenticated, and public';
        end if;
      end $$;
    `);
  } finally {
    if (started) {
      execFileSync(pgCtl, ['-D', dataDir, '-w', '-m', 'immediate', 'stop'], { stdio: 'ignore' });
    }
    rmSync(dataDir, { recursive: true, force: true });
  }
});
