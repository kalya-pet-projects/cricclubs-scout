import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseArgs, renderSql, run, summarize } from './cli.mjs';
import { counts, fingerprint, logoUrl, normalizeStore } from './normalize.mjs';
import { AREA_KEYS, buildSnapshots, snapshotFingerprint } from './snapshots.mjs';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const dataDir = join(repo, 'data', 'store');
const SELF_FORBIDDEN = ['how_to_beat_them'];
const OPPONENT_FORBIDDEN = ['our_strength', 'our_weakness', 'prepare_next_match'];
const WEAKNESS_KEYS = [
  'slow_starters',
  'collapse_points',
  'expensive_spells',
  'high_extras',
  'chase_defend_dropoff',
  'last5_slumps'
];

function walkKeys(value, found) {
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    for (const item of value) walkKeys(item, found);
    return;
  }
  for (const key of Object.keys(value)) {
    found.add(key);
    walkKeys(value[key], found);
  }
}

function load() {
  const model = normalizeStore(dataDir);
  const snapshots = buildSnapshots(model);
  return { model, snapshots };
}

const first = load();
const second = load();

test('running the normalizer twice is deterministic', () => {
  assert.deepEqual(counts(first.model), counts(second.model));
  assert.equal(fingerprint(first.model), fingerprint(second.model));
  assert.equal(first.snapshots.length, second.snapshots.length);
  assert.equal(snapshotFingerprint(first.snapshots), snapshotFingerprint(second.snapshots));
  assert.deepEqual(first.snapshots.map((row) => row.id), second.snapshots.map((row) => row.id));
});

test('team logo_url comes from league.logos and stays null when a team has none', () => {
  const { model } = first;
  assert.equal(logoUrl('/documentsRep/teamLogos/a.jpg'), 'https://media.cricclubs.com/documentsRep/teamLogos/a.jpg');
  assert.equal(logoUrl('documentsRep/teamLogos/a.jpg'), 'https://media.cricclubs.com/documentsRep/teamLogos/a.jpg');
  assert.equal(logoUrl('//media.cricclubs.com/documentsRep/teamLogos/a.jpg'), 'https://media.cricclubs.com/documentsRep/teamLogos/a.jpg');
  assert.equal(logoUrl('//static.cricclubs.com/utilsv2/img/icons/no-image-team1.jpg'), 'https://static.cricclubs.com/utilsv2/img/icons/no-image-team1.jpg');
  assert.equal(logoUrl('https://media.cricclubs.com/documentsRep/teamLogos/a.jpg'), 'https://media.cricclubs.com/documentsRep/teamLogos/a.jpg');
  assert.equal(logoUrl(''), null);
  assert.equal(logoUrl('   '), null);
  assert.equal(logoUrl(null), null);

  const leagues = new Map();
  for (const file of [
    'dublinanddanvillecricketleague',
    'srcausa',
    'nacltennisballcricket',
    'mountainhousetracycricketassociationmtca'
  ]) {
    const raw = JSON.parse(readFileSync(join(dataDir, 'leagues', file, 'league.json'), 'utf8'));
    const row = model.records.leagues.find((league) => league.cc_code === raw.code);
    leagues.set(row.id, raw.logos || {});
  }
  let withLogo = 0;
  for (const team of model.records.teams) {
    const logos = leagues.get(team.league_id);
    const expected = logoUrl(logos[team.canonical_name]);
    assert.equal(team.logo_url, expected, team.canonical_name);
    if (team.logo_url != null) {
      withLogo += 1;
      assert.match(team.logo_url, /^https:\/\/(media|static)\.cricclubs\.com\//);
    }
  }
  assert.ok(withLogo > 0);

  const ddcl = model.records.leagues.find((league) => league.cc_code === 'DublinandDanvilleCricketLeague');
  const ddclTeams = Object.fromEntries(
    model.records.teams.filter((team) => team.league_id === ddcl.id).map((team) => [team.canonical_name, team.logo_url])
  );
  assert.equal(ddclTeams.Chhavas, 'https://media.cricclubs.com/documentsRep/teamLogos/b58e53fa-5031-4279-870b-af5a75971dcb.png');
  assert.equal(ddclTeams.Monks, null);
  assert.equal(ddclTeams.OG, null);
  assert.equal(ddclTeams.Dabangg, null);

  const sql = renderSql(first.model, first.snapshots);
  assert.match(sql, /logo_url = excluded\.logo_url/);
  assert.match(sql, /insert into public\.teams \(id, league_id, cc_team_id, canonical_name, slug, logo_url\)/);
});

test('DDCL has 21 unique teams and Fall 2026 rankings stay official', () => {
  const { model } = first;
  assert.equal(model.validation.ddclUniqueTeams, 21);
  assert.equal(model.validation.ddclTeamRows, 21);
  assert.equal(model.validation.fall2026Rankings, 435);
  assert.equal(model.validation.fall2026RankingTotalsMatch, true);
  assert.equal(model.validation.naclCupSeasons, 0);
  assert.ok(model.validation.goldCupFinals >= 1);
  assert.ok(model.validation.silverCupFinals >= 1);
  assert.ok(model.validation.forfeitMatches >= 1);

  const source = JSON.parse(readFileSync(join(dataDir, 'leagues/dublinanddanvillecricketleague/rankings/ddcl-fall-2026.json'), 'utf8'));
  assert.equal(source.players.length, 435);
  const sourceTotal = source.players.reduce((sum, row) => sum + row.total, 0);
  const sourceFielding = source.players.reduce((sum, row) => sum + row.fielding, 0);
  const season = model.records.seasons.find((row) => row.name === 'DDCL Fall 2026');
  const imported = model.records.rankings.filter((row) => row.season_id === season.id);
  assert.equal(imported.length, 435);
  assert.equal(imported.reduce((sum, row) => sum + row.total_pts, 0), sourceTotal);
  assert.equal(imported.reduce((sum, row) => sum + row.fielding_pts, 0), sourceFielding);
  assert.ok(imported.every((row) => row.source_run_id == null));

  const ids = new Set();
  for (const player of model.records.players) {
    if (!player.cc_player_id) continue;
    const key = `${player.league_id}|${player.cc_player_id}`;
    assert.equal(ids.has(key), false, key);
    ids.add(key);
  }

  const stages = new Set(['league', 'playoff', 'final']);
  const results = new Set(['win', 'tie', 'no_result', 'forfeit', 'abandoned']);
  for (const match of model.records.matches) {
    assert.ok(stages.has(match.stage), match.stage);
    assert.ok(results.has(match.result_type), match.result_type);
  }
  const nacl = model.records.leagues.find((row) => row.cc_code === 'nacltennisballcricket');
  assert.equal(nacl.rules.excludeSeries, 'cup');
  const naclSeasons = model.records.seasons.filter((row) => row.league_id === nacl.id);
  assert.ok(naclSeasons.every((row) => !/cup/i.test(row.name)));
  assert.ok(naclSeasons.length >= 1);
});

test('Rule R13 keeps self and opponent payloads apart', () => {
  const { snapshots } = first;
  assert.ok(snapshots.length > 0);
  const periods = new Set(snapshots.map((row) => row.period));
  assert.equal([...periods].some((period) => period === 'Both' || period === 'both' || /both seasons/i.test(period)), false);
  assert.ok(periods.has('last5'));
  assert.equal(snapshots.filter((row) => row.view === 'self').length, snapshots.filter((row) => row.view === 'opponent').length);

  const marks = new Set();
  for (const snap of snapshots) {
    const keys = new Set();
    walkKeys(snap.payload, keys);
    const top = Object.keys(snap.payload);
    for (const key of ['overview', 'players', 'player_stats', 'results', 'grounds']) {
      assert.ok(top.includes(key), key);
    }
    if (snap.view === 'self') {
      for (const key of SELF_FORBIDDEN) assert.equal(keys.has(key), false, key);
      for (const key of OPPONENT_FORBIDDEN) assert.ok(top.includes(key), key);
      assert.deepEqual(snap.payload.our_strength.areas.map((row) => row.key), AREA_KEYS);
      for (const key of WEAKNESS_KEYS) assert.ok(Object.hasOwn(snap.payload.our_weakness, key), key);
      assert.equal(snap.payload.our_weakness.slow_starter_sr, 45);
      assert.ok(snap.payload.prepare_next_match);
      assert.ok(snap.payload.prepare_next_match.opponent_scouting);
    } else {
      for (const key of OPPONENT_FORBIDDEN) assert.equal(keys.has(key), false, key);
      assert.equal(keys.has('how_to_beat_them'), true);
      const areas = snap.payload.how_to_beat_them.areas;
      assert.deepEqual(areas.map((row) => row.key), AREA_KEYS);
      assert.ok(areas.every((row) => typeof row.text === 'string' && row.text.length > 0));
      assert.ok(areas.every((row) => typeof row.thin === 'boolean'));
    }
    for (const row of snap.payload.results) marks.add(row.mark);
    if (snap.period === 'last5') {
      assert.equal(snap.payload.player_stats.minimums.batting_innings, 2);
      assert.equal(snap.payload.player_stats.minimums.batting_balls, 15);
      assert.equal(snap.payload.player_stats.minimums.bowling_overs, 2);
      assert.equal(snap.payload.player_stats.minimums.slow_starter_sr, 45);
    }
    for (const player of snap.payload.players) {
      assert.ok(['hot', 'cold', 'steady', 'insufficient'].includes(player.last5_form.batting));
      assert.ok(['hot', 'cold', 'steady', 'insufficient'].includes(player.last5_form.bowling));
    }
  }
  assert.ok(marks.has('FW'));
  assert.ok(marks.has('FL'));
});

test('the store is not modified', () => {
  const file = join(dataDir, 'leagues/dublinanddanvillecricketleague/league.json');
  const before = statSync(file);
  const hash = createHash('sha256').update(readFileSync(file)).digest('hex');
  normalizeStore(dataDir);
  buildSnapshots(normalizeStore(dataDir));
  const after = statSync(file);
  assert.equal(before.mtimeMs, after.mtimeMs);
  assert.equal(createHash('sha256').update(readFileSync(file)).digest('hex'), hash);
});

test('CLI dry-run prints the summary and can write SQL', () => {
  assert.equal(parseArgs(['--dry-run']).dryRun, true);
  assert.equal(parseArgs(['--data-dir', 'data/store']).dataDir, 'data/store');
  const summary = summarize(first.model, first.snapshots);
  assert.equal(summary.counts.leagues, 4);
  assert.equal(summary.checks.fall2026Rankings, 435);
  assert.equal(summary.counts.team_scouting_snapshots, first.snapshots.length);

  const sql = renderSql(first.model, first.snapshots);
  assert.match(sql, /^-- Idempotent CricScout import/);
  assert.match(sql, /begin;/);
  assert.match(sql, /commit;/);
  assert.match(sql, /on conflict \(cc_code\) do update set/i);
  assert.match(sql, /on conflict \(season_id, player_id, team_id\) do update set/i);
  assert.match(sql, /on conflict \(team_id, period, view, version\) do update set/i);
  assert.equal(renderSql(second.model, second.snapshots), sql);

  const dir = mkdtempSync(join(tmpdir(), 'cricscout-sql-'));
  const out = join(dir, 'import.sql');
  try {
    const cli = spawnSync(process.execPath, [
      join(repo, 'supabase/import/cli.mjs'),
      '--dry-run',
      '--data-dir', dataDir,
      '--sql-out', out
    ], { cwd: repo, encoding: 'utf8' });
    assert.equal(cli.status, 0, cli.stderr);
    const printed = JSON.parse(cli.stdout);
    assert.equal(printed.checks.ddclUniqueTeams, 21);
    assert.equal(printed.dryRun, true);
    assert.equal(printed.applied, false);
    assert.equal(readFileSync(out, 'utf8'), sql);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

function findBin(name) {
  const versions = ['17', '16', '15', '14'];
  for (const version of versions) {
    const candidate = `/usr/lib/postgresql/${version}/bin/${name}`;
    if (existsSync(candidate)) return candidate;
  }
  if (existsSync(`/usr/bin/${name}`)) return `/usr/bin/${name}`;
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

function psql(bin, socketDir, port, sql, file) {
  const args = ['-h', socketDir, '-p', String(port), '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-X', '-q', '-A', '-t'];
  if (file) args.push('-f', file);
  return execFileSync(bin, args, {
    input: file ? undefined : sql,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024
  });
}

test('postgres applies the import twice without changing counts', { timeout: 180_000 }, async (t) => {
  const psqlBin = findBin('psql');
  const initdb = findBin('initdb');
  const pgCtl = findBin('pg_ctl');
  if (!psqlBin || !initdb || !pgCtl) {
    t.skip('psql/PostgreSQL is not available');
    return;
  }

  const cluster = mkdtempSync(join(tmpdir(), 'cricscout-pg-'));
  const sqlFile = join(cluster, 'import.sql');
  const port = await freePort();
  let started = false;
  try {
    execFileSync(initdb, ['-D', cluster, '-U', 'postgres', '--auth=trust', '--no-sync'], { stdio: 'ignore' });
    execFileSync(pgCtl, [
      '-D', cluster,
      '-w',
      '-t', '30',
      '-o', `-k ${cluster} -p ${port} -c listen_addresses= -c fsync=off -c full_page_writes=off`,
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
      returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
      $$;
    `;
    psql(psqlBin, cluster, port, prelude);
    psql(psqlBin, cluster, port, readFileSync(join(repo, 'supabase/migrations/20261202000001_initial_schema.sql'), 'utf8'));
    psql(psqlBin, cluster, port, readFileSync(join(repo, 'supabase/migrations/20261202000002_rls_and_jwt_hook.sql'), 'utf8'));
    psql(psqlBin, cluster, port, readFileSync(join(repo, 'supabase/migrations/20261202000004_team_logo_url.sql'), 'utf8'));
    const sql = renderSql(first.model, first.snapshots);
    writeFileSync(sqlFile, sql);
    psql(psqlBin, cluster, port, null, sqlFile);
    const afterFirst = psql(psqlBin, cluster, port, PROOF_SQL);
    psql(psqlBin, cluster, port, null, sqlFile);
    const afterSecond = psql(psqlBin, cluster, port, PROOF_SQL);
    assert.equal(afterFirst, afterSecond);
    assert.match(afterFirst, /ddcl_teams\|21/);
    assert.match(afterFirst, /fall_rankings\|435/);
    assert.match(afterFirst, /self_how_to_beat\|0/);
    assert.match(afterFirst, /opponent_own_sections\|0/);
    assert.match(afterFirst, /both_periods\|0/);
    assert.match(afterFirst, /gold_finals\|[1-9]/);
    assert.match(afterFirst, /silver_finals\|[1-9]/);
    assert.match(afterFirst, /chhavas_logo\|https:\/\/media\.cricclubs\.com\/documentsRep\/teamLogos\/b58e53fa-5031-4279-870b-af5a75971dcb\.png/);
    assert.match(afterFirst, /ddcl_null_logos\|3/);
    assert.match(afterFirst, /relative_logos\|0/);
  } finally {
    if (started) execFileSync(pgCtl, ['-D', cluster, '-w', '-m', 'immediate', 'stop'], { stdio: 'ignore' });
    rmSync(cluster, { recursive: true, force: true });
  }
});

const PROOF_SQL = `
select 'ddcl_teams', count(*)::text
  from public.teams t
  join public.leagues l on l.id = t.league_id
  where l.cc_code = 'DublinandDanvilleCricketLeague'
union all
select 'fall_rankings', count(*)::text
  from public.rankings r
  join public.seasons s on s.id = r.season_id
  where s.name = 'DDCL Fall 2026'
union all
select 'self_how_to_beat', count(*)::text
  from public.team_scouting_snapshots
  where view = 'self' and payload ? 'how_to_beat_them'
union all
select 'opponent_own_sections', count(*)::text
  from public.team_scouting_snapshots
  where view = 'opponent'
    and (payload ? 'our_strength' or payload ? 'our_weakness' or payload ? 'prepare_next_match')
union all
select 'both_periods', count(*)::text
  from public.team_scouting_snapshots
  where period in ('Both', 'both')
union all
select 'gold_finals', count(*)::text
  from public.matches
  where stage = 'final' and final_label = 'Gold Cup'
union all
select 'silver_finals', count(*)::text
  from public.matches
  where stage = 'final' and final_label = 'Silver Cup'
union all
select 'chhavas_logo', coalesce((
  select t.logo_url
  from public.teams t
  join public.leagues l on l.id = t.league_id
  where l.cc_code = 'DublinandDanvilleCricketLeague'
    and t.canonical_name = 'Chhavas'
), '<null>')
union all
select 'ddcl_null_logos', count(*)::text
  from public.teams t
  join public.leagues l on l.id = t.league_id
  where l.cc_code = 'DublinandDanvilleCricketLeague'
    and t.canonical_name in ('Monks', 'OG', 'Dabangg')
    and t.logo_url is null
union all
select 'relative_logos', count(*)::text
  from public.teams
  where logo_url is not null
    and logo_url !~ '^https://'
union all
select 'players', count(*)::text from public.players
union all
select 'batting', count(*)::text from public.batting_entries
union all
select 'snapshots', count(*)::text from public.team_scouting_snapshots
union all
select 'player_hash', md5(coalesce(string_agg(id::text, ',' order by id), '')) from public.players
order by 1;
`;

test('run() is exported for the dry-run entry point', () => {
  assert.equal(typeof run, 'function');
});
