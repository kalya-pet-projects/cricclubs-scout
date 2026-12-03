// Idempotent importer CLI.
//
//   node supabase/import/cli.mjs --dry-run
//   node supabase/import/cli.mjs --data-dir data/store --sql-out import.sql
//   DATABASE_URL=postgres://... node supabase/import/cli.mjs --sql-out import.sql
//
// --dry-run normalizes, builds both snapshot views, and prints the validation
// summary. It does not open a database. --sql-out writes one transaction of
// INSERT ... ON CONFLICT DO UPDATE statements. When DATABASE_URL is set and
// --dry-run is absent, that SQL is applied with psql.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { counts, defaultDataDir, fingerprint, normalizeStore, stableStringify } from './normalize.mjs';
import { buildSnapshots, snapshotFingerprint } from './snapshots.mjs';

const HELP = `Usage: node supabase/import/cli.mjs [options]

  --data-dir <path>   Store root (default data/store)
  --dry-run           Normalize, build snapshots, print the summary, skip the database
  --sql-out <path>    Write idempotent INSERT ... ON CONFLICT SQL
  --help              Show this help

DATABASE_URL, when set, receives the SQL unless --dry-run is set.
`;

export function parseArgs(argv) {
  const args = { dataDir: null, dryRun: false, sqlOut: null, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--dry-run') args.dryRun = true;
    else if (token === '--help' || token === '-h') args.help = true;
    else if (token === '--data-dir') args.dataDir = required(argv, ++i, token);
    else if (token === '--sql-out') args.sqlOut = required(argv, ++i, token);
    else throw new Error(`Unknown argument ${token}`);
  }
  return args;
}

function required(argv, index, flag) {
  const value = argv[index];
  if (!value || value.startsWith('--')) throw new Error(`${flag} needs a value`);
  return value;
}

function sqlText(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

function sqlLiteral(value) {
  if (value == null) return 'null';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'null';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'object') return `${sqlText(stableStringify(value))}::jsonb`;
  return sqlText(value);
}

function insertSql(table, columns, rows, conflict, updates) {
  if (!rows.length) return '';
  const chunks = [];
  const size = table === 'scorecards' || table === 'team_scouting_snapshots' ? 40 : 200;
  for (let i = 0; i < rows.length; i += size) {
    const slice = rows.slice(i, i + size);
    const values = slice.map((row) => `(${columns.map((column) => sqlLiteral(row[column])).join(', ')})`).join(',\n');
    const set = updates.map((column) => `${column} = excluded.${column}`).join(', ');
    chunks.push(
      `insert into public.${table} (${columns.join(', ')})\nvalues\n${values}\non conflict ${conflict} do update set ${set};`
    );
  }
  return chunks.join('\n\n');
}

const TABLE_SQL = [
  ['leagues', ['id', 'cc_code', 'cc_league_id', 'name', 'rules'], '(cc_code)', ['cc_league_id', 'name', 'rules']],
  ['seasons', ['id', 'league_id', 'cc_series_id', 'name', 'slot'], '(league_id, cc_series_id)', ['name', 'slot']],
  ['teams', ['id', 'league_id', 'cc_team_id', 'canonical_name', 'slug', 'logo_url'], '(league_id, slug)', ['cc_team_id', 'canonical_name', 'logo_url']],
  ['team_aliases', ['team_id', 'alias', 'season_id'], '(team_id, alias)', ['season_id']],
  ['players', ['id', 'league_id', 'cc_player_id', 'canonical_name'], '(id)', ['cc_player_id', 'canonical_name']],
  ['player_aliases', ['player_id', 'alias', 'team_id', 'source'], '(player_id, alias, team_id)', ['source']],
  ['matches', ['id', 'season_id', 'cc_match_id', 'played_on', 'ground', 'team_a', 'team_b', 'stage', 'final_label', 'result_type', 'winner_team_id', 'source_url', 'content_hash'], '(season_id, cc_match_id)', ['played_on', 'ground', 'team_a', 'team_b', 'stage', 'final_label', 'result_type', 'winner_team_id', 'source_url', 'content_hash']],
  ['scorecards', ['match_id', 'payload', 'player_of_match'], '(match_id)', ['payload', 'player_of_match']],
  ['batting_entries', ['id', 'match_id', 'innings', 'player_id', 'team_id', 'runs', 'balls', 'fours', 'sixes', 'dismissal', 'position'], '(id)', ['match_id', 'innings', 'player_id', 'team_id', 'runs', 'balls', 'fours', 'sixes', 'dismissal', 'position']],
  ['bowling_entries', ['id', 'match_id', 'innings', 'player_id', 'team_id', 'balls', 'runs', 'wickets', 'wides', 'no_balls'], '(id)', ['match_id', 'innings', 'player_id', 'team_id', 'balls', 'runs', 'wickets', 'wides', 'no_balls']],
  ['rankings', ['season_id', 'player_id', 'team_id', 'batting_pts', 'bowling_pts', 'fielding_pts', 'total_pts', 'mom', 'source_run_id'], '(season_id, player_id, team_id)', ['batting_pts', 'bowling_pts', 'fielding_pts', 'total_pts', 'mom', 'source_run_id']],
  ['team_scouting_snapshots', ['id', 'team_id', 'period', 'view', 'version', 'payload', 'r2_key', 'source_run_id', 'generated_at'], '(team_id, period, view, version)', ['payload', 'r2_key', 'source_run_id', 'generated_at']]
];

export function renderSql(model, snapshots) {
  const tables = {
    ...model.records,
    team_scouting_snapshots: snapshots
  };
  const body = TABLE_SQL.map(([table, columns, conflict, updates]) => insertSql(table, columns, tables[table], conflict, updates))
    .filter(Boolean)
    .join('\n\n');
  return `-- Idempotent CricScout import. Safe to run more than once.\nbegin;\nset constraints all deferred;\n\n${body}\n\ncommit;\n`;
}

export function findPsql() {
  const versions = ['17', '16', '15', '14'];
  const candidates = versions.map((version) => `/usr/lib/postgresql/${version}/bin/psql`);
  candidates.push('/usr/bin/psql');
  for (const candidate of candidates) if (existsSync(candidate)) return candidate;
  try {
    const found = execFileSync('bash', ['-lc', 'command -v psql'], { encoding: 'utf8' }).trim();
    return found || null;
  } catch {
    return null;
  }
}

export function executeSql(sql, databaseUrl) {
  const psql = findPsql();
  if (!psql) throw new Error('psql is not available');
  const dir = mkdtempSync(join(tmpdir(), 'cricscout-import-'));
  const file = join(dir, 'import.sql');
  try {
    writeFileSync(file, sql);
    execFileSync(psql, [databaseUrl, '-v', 'ON_ERROR_STOP=1', '-X', '-q', '-f', file], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe']
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function summarize(model, snapshots) {
  return {
    dataDir: model.dataDir,
    counts: { ...counts(model), team_scouting_snapshots: snapshots.length },
    checks: model.validation,
    fingerprint: fingerprint(model),
    snapshotFingerprint: snapshotFingerprint(snapshots)
  };
}

export function run(argv = process.argv.slice(2), env = process.env) {
  const args = parseArgs(argv);
  if (args.help) {
    process.stdout.write(HELP);
    return null;
  }
  const model = normalizeStore(args.dataDir || defaultDataDir());
  const snapshots = buildSnapshots(model);
  const summary = summarize(model, snapshots);
  summary.dryRun = args.dryRun || !env.DATABASE_URL;
  if (args.sqlOut || (env.DATABASE_URL && !args.dryRun)) {
    const sql = renderSql(model, snapshots);
    if (args.sqlOut) writeFileSync(args.sqlOut, sql);
    if (env.DATABASE_URL && !args.dryRun) executeSql(sql, env.DATABASE_URL);
    summary.sqlOut = args.sqlOut || null;
    summary.applied = !!(env.DATABASE_URL && !args.dryRun);
  } else {
    summary.applied = false;
  }
  process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
  return summary;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    run();
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
