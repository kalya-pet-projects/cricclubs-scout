// Partial-scan guard. Scan output is staged, then compared with the last good
// store before anything in data/store is replaced. A shrinking run (the 23 Nov
// 2026 DDCL Fall rankings drop, 435 players to 53) is rejected and the stored
// snapshot is left untouched. --allow-shrink / ALLOW_SHRINK=1 opts out.
const fs = require('fs');
const os = require('os');
const path = require('path');

const RANKINGS_RATIO = 0.9;

function readJSON(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}
function rankingsFloor(previous) {
  return Math.ceil(previous * RANKINGS_RATIO - 1e-9);
}
function allowShrinkFrom(argv, env = {}) {
  return argv.includes('--allow-shrink') || env.ALLOW_SHRINK === '1';
}

function blankSeason(id, name, key) {
  return { id, key: key || null, name: name || id, seasonTeams: null, rankingsPlayers: null, rankingsTeams: null, scoredMatches: null };
}
function seasonSlot(seasons, id, name, key) {
  if (!seasons[id]) seasons[id] = blankSeason(id, name, key);
  const slot = seasons[id];
  if (name) slot.name = name;
  if (key) slot.key = key;
  return slot;
}

function census(dir) {
  const leagues = {};
  const root = path.join(dir, 'leagues');
  if (!fs.existsSync(root)) return { leagues };
  for (const ent of fs.readdirSync(root, { withFileTypes: true })) {
    if (!ent.isDirectory()) continue;
    const league = readJSON(path.join(root, ent.name, 'league.json'));
    if (!league || !league.code) continue;
    const seasons = {};
    for (const [key, s] of Object.entries(league.seasons || {})) {
      if (!s || !s.id) continue;
      const slot = seasonSlot(seasons, s.id, s.name, key);
      slot.seasonTeams = s.teams && typeof s.teams === 'object' ? Object.keys(s.teams).length : null;
    }
    const takeDocs = (kind, apply) => {
      const folder = path.join(root, ent.name, kind);
      if (!fs.existsSync(folder)) return;
      for (const file of fs.readdirSync(folder)) {
        if (!file.endsWith('.json')) continue;
        const doc = readJSON(path.join(folder, file));
        if (!doc || !doc.season || !doc.season.id) continue;
        apply(seasonSlot(seasons, doc.season.id, doc.season.name, doc.season.key), doc);
      }
    };
    takeDocs('rankings', (slot, doc) => {
      const list = Array.isArray(doc.players) ? doc.players : [];
      const teams = new Set(list.map(p => String((p && p.team) || '').trim()).filter(Boolean));
      slot.rankingsPlayers = list.length;
      slot.rankingsTeams = teams.size;
    });
    takeDocs('results', (slot, doc) => {
      slot.scoredMatches = Array.isArray(doc.matches) ? doc.matches.length : 0;
    });
    const teams = {};
    const teamDir = path.join(root, ent.name, 'teams');
    if (fs.existsSync(teamDir)) {
      for (const file of fs.readdirSync(teamDir)) {
        if (!file.endsWith('.json')) continue;
        const doc = readJSON(path.join(teamDir, file));
        if (!doc || !doc.team) continue;
        const series = {};
        for (const [sid, s] of Object.entries(doc.series || {})) {
          series[sid] = { name: (s && s.name) || sid, scoredMatches: s && Array.isArray(s.matchIds) ? s.matchIds.length : 0 };
        }
        teams[doc.team] = { name: doc.team, seasons: series };
      }
    }
    leagues[String(league.code).toLowerCase()] = {
      code: league.code,
      name: league.name || league.code,
      teamCount: Array.isArray(league.teams) ? league.teams.length : 0,
      seasons,
      teams
    };
  }
  return { leagues };
}

function evaluate(previousDir, incomingDir, { allowShrink = false } = {}) {
  const failures = [];
  if (allowShrink) return { ok: true, failures, allowShrink: true };
  const previous = census(previousDir);
  const incoming = census(incomingDir);
  for (const [key, prev] of Object.entries(previous.leagues)) {
    const next = incoming.leagues[key];
    if (!next) {
      failures.push({ check: 'league', message: `league ${prev.name} (${prev.code}) is missing from the new scan (expected the stored league to remain)` });
      continue;
    }
    if (next.teamCount < prev.teamCount) {
      failures.push({
        check: 'league-teams',
        expected: prev.teamCount,
        actual: next.teamCount,
        message: `league team count for ${prev.name}: expected at least ${prev.teamCount}, got ${next.teamCount}`
      });
    }
    for (const [sid, ps] of Object.entries(prev.seasons)) {
      const ns = next.seasons[sid];
      if (!ns) {
        failures.push({ check: 'season', season: ps.name, message: `season ${ps.name} is missing from the new scan (expected stored ${ps.name} data to remain)` });
        continue;
      }
      if (ps.seasonTeams != null && ns.seasonTeams != null && ns.seasonTeams < ps.seasonTeams) {
        failures.push({
          check: 'team-count',
          season: ps.name,
          expected: ps.seasonTeams,
          actual: ns.seasonTeams,
          message: `team count for ${ps.name}: expected at least ${ps.seasonTeams}, got ${ns.seasonTeams}`
        });
      }
      if (ps.rankingsPlayers != null) {
        const actual = ns.rankingsPlayers == null ? 0 : ns.rankingsPlayers;
        const minimum = rankingsFloor(ps.rankingsPlayers);
        if (actual < minimum) {
          failures.push({
            check: 'rankings-players',
            season: ps.name,
            expected: ps.rankingsPlayers,
            minimum,
            actual,
            message: `rankings players for ${ps.name}: expected at least ${minimum} (90% of ${ps.rankingsPlayers}), got ${actual}`
          });
        }
      }
      if (ps.rankingsTeams != null && (ns.rankingsTeams == null || ns.rankingsTeams < ps.rankingsTeams)) {
        const actual = ns.rankingsTeams == null ? 0 : ns.rankingsTeams;
        failures.push({
          check: 'rankings-teams',
          season: ps.name,
          expected: ps.rankingsTeams,
          actual,
          message: `rankings team count for ${ps.name}: expected at least ${ps.rankingsTeams}, got ${actual}`
        });
      }
      if (ps.scoredMatches != null && (ns.scoredMatches == null || ns.scoredMatches < ps.scoredMatches)) {
        const actual = ns.scoredMatches == null ? 0 : ns.scoredMatches;
        failures.push({
          check: 'scored-matches',
          season: ps.name,
          expected: ps.scoredMatches,
          actual,
          message: `scored matches for ${ps.name}: expected at least ${ps.scoredMatches}, got ${actual}`
        });
      }
    }
    for (const [teamName, pt] of Object.entries(prev.teams)) {
      const nt = next.teams[teamName];
      if (!nt) {
        failures.push({ check: 'team-data', team: teamName, message: `team ${teamName} is missing from the new scan (expected saved team data to remain)` });
        continue;
      }
      for (const [sid, ps] of Object.entries(pt.seasons)) {
        const ns = nt.seasons[sid];
        const actual = ns ? ns.scoredMatches : 0;
        if (!ns || actual < ps.scoredMatches) {
          failures.push({
            check: 'team-scored-matches',
            team: teamName,
            season: ps.name,
            expected: ps.scoredMatches,
            actual,
            message: `scored matches for ${teamName} / ${ps.name}: expected at least ${ps.scoredMatches}, got ${actual}`
          });
        }
      }
    }
  }
  return { ok: failures.length === 0, failures, allowShrink: false };
}

function formatReport(report) {
  const lines = (report.failures || []).map(f => `- ${f.message}`);
  return [
    'Partial-scan guard rejected this run. Existing stored data was left unchanged.',
    ...lines,
    'Re-run with --allow-shrink only for an intentional correction.'
  ].join('\n');
}

class GuardError extends Error {
  constructor(report) {
    super(formatReport(report));
    this.name = 'GuardError';
    this.code = 'guard_failed';
    this.report = report;
  }
}

function copyOver(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const ent of fs.readdirSync(from, { withFileTypes: true })) {
    const src = path.join(from, ent.name);
    const dest = path.join(to, ent.name);
    if (ent.isDirectory()) copyOver(src, dest);
    else if (ent.isFile()) {
      const tmp = `${dest}.promoting`;
      fs.copyFileSync(src, tmp);
      fs.renameSync(tmp, dest);
    }
  }
}

// Run fn against a copy of the live store. Copy the result back only when the
// guard passes. A throw, including a killed team attempt, leaves the live store
// exactly as it was.
async function withStaging(store, fn, { allowShrink = false } = {}) {
  const real = store.STORE;
  const staging = fs.mkdtempSync(path.join(os.tmpdir(), 'cricscout-stage-'));
  try {
    // A fresh DATA_DIR or a store that has not been created yet must not throw.
    // Promotion below creates `real` only after the guard passes.
    if (fs.existsSync(real)) fs.cpSync(real, staging, { recursive: true });
    store.setStore(staging);
    let value;
    try {
      value = await fn();
    } finally {
      store.setStore(real);
    }
    const report = evaluate(real, staging, { allowShrink });
    if (!report.ok) throw new GuardError(report);
    copyOver(staging, real);
    return value;
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
}

module.exports = {
  RANKINGS_RATIO,
  GuardError,
  census,
  evaluate,
  formatReport,
  withStaging,
  allowShrinkFrom,
  rankingsFloor
};
