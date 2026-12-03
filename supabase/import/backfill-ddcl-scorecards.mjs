// Upgrade live DDCL scorecard links without a re-scrape.
//
// apps/api serves team_scouting_snapshots.payload as stored. A hashed
// results/<id> URL cannot be turned back into displayMatchId, so the API
// cannot fix rows that are already in Supabase. This script reads the local
// scorecard JSON (it does not write data/store) and updates:
//   public.matches.source_url
//   public.team_scouting_snapshots.payload
//
// Preview:
//   node supabase/import/backfill-ddcl-scorecards.mjs --dry-run
//
// Apply to the cricscout-beta database (Dashboard → Project Settings →
// Database → connection string; use a role that can update those tables):
//   DATABASE_URL='postgresql://...' node supabase/import/backfill-ddcl-scorecards.mjs

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DDCL_CODE, buildScorecardUrl, clubIdFromCard, displayMatchIdFromCard, resultsScorecardUrl } from './scorecard-url.mjs';

const HELP = `Usage: node supabase/import/backfill-ddcl-scorecards.mjs [options]

  --data-dir <path>   Store root (default data/store). Read only.
  --dry-run           Print the rewrite summary and skip the database
  --sql-out <path>    Write the UPDATE script
  --help              Show this help

DATABASE_URL, when set, receives the SQL unless --dry-run is set.
Point it at the cricscout-beta Supabase database to refresh live DDCL
team_scouting_snapshots without a re-scrape.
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

export function collectRewrites(dataDir) {
  const dir = join(dataDir, 'leagues', 'dublinanddanvillecricketleague', 'scorecards');
  const league = { code: DDCL_CODE, clubId: null };
  const rows = [];
  const skipped = [];
  const files = readdirSync(dir).filter((name) => name.endsWith('.json')).sort();
  for (const file of files) {
    const card = JSON.parse(readFileSync(join(dir, file), 'utf8'));
    const ccMatchId = card && card.header && card.header.data && card.header.data.matchId;
    if (ccMatchId == null || String(ccMatchId).trim() === '') continue;
    const id = String(ccMatchId).trim();
    const display = displayMatchIdFromCard(card);
    const club = clubIdFromCard(card, league);
    const to = buildScorecardUrl({
      leagueCode: DDCL_CODE,
      ccMatchId: id,
      displayMatchId: display,
      clubId: club
    });
    if (!display || !club || !to.includes('fullScorecard.do')) {
      skipped.push(id);
      continue;
    }
    rows.push({
      ccMatchId: id,
      displayMatchId: display,
      clubId: club,
      from: resultsScorecardUrl(DDCL_CODE, id),
      to
    });
  }
  return { rows, skipped };
}

export function renderBackfillSql(rewrites) {
  const list = Array.isArray(rewrites) ? rewrites : [];
  if (!list.length) {
    return `-- No DDCL scorecard URLs to upgrade.\nbegin;\ncommit;\n`;
  }
  const ordered = [...list].sort((a, b) => b.from.length - a.from.length || a.ccMatchId.localeCompare(b.ccMatchId));
  const matchValues = ordered
    .map((row) => `  (${sqlText(row.ccMatchId)}, ${sqlText(row.to)})`)
    .join(',\n');
  const urlValues = ordered
    .map((row) => `    (${sqlText(row.from)}, ${sqlText(row.to)})`)
    .join(',\n');
  return `-- Upgrade DDCL results/<hash> scorecard links to fullScorecard.do.
-- Safe to run more than once: rows that already use the new URL are left alone.
begin;

update public.matches as m
set source_url = v.to_url
from (values
${matchValues}
) as v(cc_match_id, to_url)
join public.seasons as s on s.id = m.season_id
join public.leagues as l on l.id = s.league_id
where m.cc_match_id = v.cc_match_id
  and l.cc_code = ${sqlText(DDCL_CODE)}
  and m.source_url is distinct from v.to_url;

do $ddcl$
declare
  rec record;
begin
  for rec in
    select * from (values
${urlValues}
    ) as v(old_url, new_url)
  loop
    update public.team_scouting_snapshots as snap
    set payload = replace(snap.payload::text, rec.old_url, rec.new_url)::jsonb
    from public.teams as t
    join public.leagues as l on l.id = t.league_id
    where snap.team_id = t.id
      and l.cc_code = ${sqlText(DDCL_CODE)}
      and strpos(snap.payload::text, rec.old_url) > 0;
  end loop;
end
$ddcl$;

commit;
`;
}

export async function run(argv = process.argv.slice(2), env = process.env) {
  const args = parseArgs(argv);
  if (args.help) {
    process.stdout.write(HELP);
    return null;
  }
  const { defaultDataDir } = await import('./normalize.mjs');
  const dataDir = args.dataDir || defaultDataDir();
  const { rows, skipped } = collectRewrites(dataDir);
  const sql = renderBackfillSql(rows);
  const dryRun = args.dryRun || !env.DATABASE_URL;
  if (args.sqlOut) writeFileSync(args.sqlOut, sql);
  let applied = false;
  if (env.DATABASE_URL && !args.dryRun && rows.length) {
    const { executeSql } = await import('./cli.mjs');
    executeSql(sql, env.DATABASE_URL);
    applied = true;
  }
  const summary = {
    dataDir,
    rewrites: rows.length,
    skipped: skipped.length,
    skippedMatchIds: skipped,
    sample: rows.find((row) => row.ccMatchId === 'fXYwISd9Yq9bJlwznGVVwA') || rows[0] || null,
    dryRun,
    sqlOut: args.sqlOut || null,
    applied
  };
  process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
  return summary;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run().catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  });
}
