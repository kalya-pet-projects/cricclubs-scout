// Canonical normalizer: data/store JSON -> rows for
// supabase/migrations/20261202000001_initial_schema.sql
// and 20261202000004_team_logo_url.sql.
//
// Team logos come from league.json `logos`, the same map site/app.js teamLogo()
// reads. Relative CricClubs paths (logo_file_path / logoPath) expand to
// https://media.cricclubs.com the way lib/cc.js does. A missing logo stays null.
//
// Identity rules:
// - A CricClubs player id is one player inside a league. Two different ids are
//   never merged, even when the names match. Name variants land in player_aliases.
// - Rows with no id attach to an existing id only when that team has exactly
//   one id for the same normalised name. Otherwise they stay a separate player
//   with a null cc_player_id.
// - Rankings points are copied from the official files. Totals are not recomputed
//   and "other" points are not folded into fielding.
//
// DDCL cups follow the group table (places 1–2 Gold, 3–4 Silver), same rule as
// lib/standings.js. NACL seasons whose names match league.excludeSeries ("cup")
// are skipped. Forfeits stay result_type "forfeit" so snapshots can mark FW/FL.
//
// Each standings file is matched onto existing teams by canonical name, the
// same normalised-name lookup as lookupTeam, or a stored alias. A table name
// that matches nobody does not create a team. Snapshots read the formatted
// row from the scouting team. last5 uses the current season, as site/app.js does.

import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DDCL_CODE, buildScorecardUrl, clubIdFromCard, displayMatchIdFromCard } from './scorecard-url.mjs';

const require = createRequire(import.meta.url);
const { ddclFinalCup } = require('../../lib/standings.js');

const NAMESPACE = '8f1b6a2e-3c44-4b1a-9e2d-0a7c5e91b4d2';
const SEASON_SLOTS = ['current', 'last', 'prev2'];
const MEDIA = 'https://media.cricclubs.com';
const CRICCLUBS_HOST = /^(media|static)\.cricclubs\.com$/i;

export function uuidv5(name, namespace = NAMESPACE) {
  const ns = Buffer.from(namespace.replace(/-/g, ''), 'hex');
  const hash = createHash('sha1').update(ns).update(String(name), 'utf8').digest();
  hash[6] = (hash[6] & 0x0f) | 0x50;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  const hex = hash.subarray(0, 16).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function idFor(key) {
  return uuidv5(key);
}

export function slug(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

export function normName(value) {
  return String(value || '').toLowerCase().replace(/\(.*?\)/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
}

export function cleanName(value) {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

/** Same ordinal as site/app.js: 1st, 2nd, 3rd, 11th, 12th, 13th, 21st. */
export function ordinal(n) {
  const v = n % 100;
  const suf = (v >= 11 && v <= 13) ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th');
  return `${n}${suf}`;
}

/**
 * Signed NRR the way site/app.js nrrText() prints it.
 * null and other non-finite values are an en dash. Zero stays "0".
 */
export function nrrText(n) {
  if (n == null || n === '') return '–';
  const x = Number(n);
  if (!Number.isFinite(x)) return '–';
  return (x > 0 ? '+' : '') + x.toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
}

/** One standings row in the shape overview.standings stores. */
export function formatStandingsRow(row, seriesName) {
  if (!row || typeof row !== 'object') return null;
  const group = row.group ? ` · ${row.group}` : '';
  const playoff = row.playoff && typeof row.playoff === 'object' ? row.playoff : null;
  return {
    position: `${ordinal(row.position)} of ${row.of}${group}`,
    played: num(row.played),
    won: num(row.won),
    lost: num(row.lost),
    nr: num(row.nr),
    points: num(row.points),
    nrr: nrrText(row.nrr),
    playoff: playoff ? (playoff.text ?? null) : null,
    playoff_muted: Boolean(playoff && playoff.muted),
    series: seriesName || ''
  };
}

/** Absolute CricClubs logo URL, or null when the team has none. */
export function logoUrl(value) {
  if (typeof value !== 'string') return null;
  const raw = value.trim();
  if (!raw) return null;
  if (/^https?:\/\//i.test(raw)) return raw;
  if (raw.startsWith('//')) {
    const host = raw.slice(2).split('/')[0];
    if (!CRICCLUBS_HOST.test(host)) return null;
    return `https:${raw}`;
  }
  if (raw.startsWith('/')) return MEDIA + raw;
  if (/^documentsRep\//i.test(raw)) return `${MEDIA}/${raw}`;
  return null;
}

function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

export function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
}

function num(value, fallback = 0) {
  if (value == null || value === '') return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function numOrNull(value) {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function intOrNull(value) {
  const n = numOrNull(value);
  return n == null ? null : Math.trunc(n);
}

function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

function listJson(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((name) => name.endsWith('.json')).sort().map((name) => join(dir, name));
}

function mode(values) {
  const counts = new Map();
  for (const value of values) {
    if (!value) continue;
    counts.set(value, (counts.get(value) || 0) + 1);
  }
  const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return ranked.length ? ranked[0][0] : '';
}

const SOURCE_RANK = { scorecard: 1, team: 2, rankings: 3, nickname: 4 };

function parseFow(list) {
  const out = [];
  for (const row of list || []) {
    const match = String(row.total || '').match(/(\d+)-(\d+)\s*\((\d+)(?:\.(\d+))?\s*ov\)/i);
    if (match) out.push({ w: Number(match[2]), over: Number(match[3]) + (match[4] ? Number(match[4]) / 6 : 0) });
  }
  return out;
}

function parseSummary(summary) {
  const out = [];
  const re = /([^:]+):\s*(\d+)\/(\d+)\(([\d.]+)\)/g;
  let match;
  while ((match = re.exec(String(summary || '')))) {
    out.push({ team: cleanName(match[1]), runs: Number(match[2]), wickets: Number(match[3]), overs: match[4] });
  }
  return out;
}

function winnerFromText(result) {
  const text = String(result || '').trim();
  const forfeited = text.match(/winner:\s*(.+)$/i);
  if (forfeited && /forfeit/i.test(text)) return cleanName(forfeited[1]);
  const won = text.match(/^(.+?)\s+won\b/i);
  if (won) return cleanName(won[1]);
  return '';
}

function stageFromType(type) {
  const text = String(type || '').toLowerCase().replace(/\s+/g, ' ').trim();
  if (!text || text === 'league') return 'league';
  if (text === 'practice' || text === 'friendly') return 'skip';
  if (text === 'final') return 'final';
  if (/semi|quarter|playoff|knockout/.test(text)) return 'playoff';
  return 'league';
}

function resultTypeOf({ result, abandoned, abandonedType, winner, teamFileForfeit }) {
  const text = String(result || '');
  const kind = String(abandonedType || '');
  if (/forfeit/i.test(text) || /forfeit/i.test(kind)) return 'forfeit';
  if (teamFileForfeit && !/tie/i.test(text)) return 'forfeit';
  if (/tie/i.test(text)) return 'tie';
  if (abandoned) return 'abandoned';
  if (!winner) return 'no_result';
  return 'win';
}

function didBat(row) {
  const balls = num(row.ballsFaced ?? row.b);
  const runs = num(row.runsScored ?? row.r);
  const out = row.isOut === '1' || row.isOut === 1 || row.isOut === true || row.out === true;
  return balls > 0 || runs > 0 || out;
}

function bowlName(row) {
  return cleanName(row.playerName || `${row.firstName || ''} ${row.lastName || ''}`);
}

export function defaultDataDir() {
  const fromCwd = join(process.cwd(), 'data', 'store');
  if (existsSync(fromCwd)) return fromCwd;
  return join(fileUrlDir(), '..', '..', 'data', 'store');
}

function fileUrlDir() {
  return decodeURIComponent(new URL('.', import.meta.url).pathname);
}

export function normalizeStore(dataDir = defaultDataDir()) {
  if (!existsSync(dataDir)) throw new Error(`DATA_DIR not found: ${dataDir}`);
  const leagues = [];
  for (const leaguePath of leagueFiles(dataDir)) {
    leagues.push(ingestLeague(leaguePath));
  }
  leagues.sort((a, b) => a.raw.code.localeCompare(b.raw.code));

  const model = {
    dataDir,
    records: {
      leagues: [],
      seasons: [],
      teams: [],
      team_aliases: [],
      players: [],
      player_aliases: [],
      matches: [],
      scorecards: [],
      batting_entries: [],
      bowling_entries: [],
      rankings: []
    },
    scouting: { teams: [], scales: {} },
    validation: {}
  };

  for (const league of leagues) {
    pushLeague(model, league);
  }
  sortRecords(model);
  model.validation = validate(model, leagues);
  assertInvariants(model.validation);
  return model;
}

function leagueFiles(dataDir) {
  const root = join(dataDir, 'leagues');
  if (!existsSync(root)) return [];
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => join(root, entry.name, 'league.json'))
    .filter((file) => existsSync(file))
    .sort();
}

function ingestLeague(leaguePath) {
  const raw = readJson(leaguePath);
  const dir = join(leaguePath, '..');
  const exclude = raw.excludeSeries ? new RegExp(raw.excludeSeries, 'i') : null;
  const leagueId = idFor(`league:${raw.code}`);
  const league = {
    id: leagueId,
    raw,
    dir,
    exclude,
    byExact: new Map(),
    byNorm: new Map(),
    byCc: new Map(),
    ccOwner: new Map(),
    slugs: new Set(),
    seasons: [],
    seasonBySeries: new Map(),
    teams: [],
    playersByKey: new Map(),
    nameIndex: new Map(),
    matches: new Map(),
    skippedMatchKeys: new Set(),
    rankingSources: [],
    skippedCupSeasons: 0,
    practiceSkipped: 0
  };

  for (const slot of SEASON_SLOTS) {
    const season = raw.seasons && raw.seasons[slot];
    if (!season || !season.id || !season.name) continue;
    if (exclude && exclude.test(season.name)) {
      league.skippedCupSeasons += 1;
      continue;
    }
    const row = {
      id: idFor(`season:${leagueId}:${season.id}`),
      league_id: leagueId,
      cc_series_id: String(season.id),
      name: season.name,
      slot,
      ccTeams: season.teams || {}
    };
    league.seasons.push(row);
    league.seasonBySeries.set(String(season.id), row);
    for (const [name, ccId] of Object.entries(season.teams || {})) {
      const team = ensureTeam(league, name, ccId);
      if (team && ccId) team.ccBySlot.set(slot, String(ccId));
    }
  }
  for (const name of raw.teams || []) ensureTeam(league, name, null);

  loadResults(league);
  loadScorecards(league);
  loadTeamFiles(league);
  loadRankings(league);
  finalizeLeague(league);
  assignLogos(league);
  attachStandings(league);
  return league;
}

function assignLogos(league) {
  const logos = league.raw.logos && typeof league.raw.logos === 'object' ? league.raw.logos : {};
  const exact = new Map();
  const byNorm = new Map();
  for (const [name, value] of Object.entries(logos)) {
    const url = logoUrl(value);
    const cleaned = cleanName(name);
    if (!cleaned || !url) continue;
    if (!exact.has(cleaned)) exact.set(cleaned, url);
    const key = normName(cleaned);
    const prev = byNorm.get(key);
    if (!prev) byNorm.set(key, { url, ambiguous: false });
    else if (prev.url !== url) prev.ambiguous = true;
  }
  for (const team of league.teams) {
    let found = null;
    for (const name of [team.name, ...team.aliases]) {
      const hit = exact.get(cleanName(name));
      if (hit) {
        found = hit;
        break;
      }
    }
    if (!found) {
      const hit = byNorm.get(normName(team.name));
      if (hit && !hit.ambiguous) found = hit.url;
    }
    team.logo = found;
  }
}

function ensureTeam(league, name, ccId) {
  const cleaned = cleanName(name);
  if (!cleaned) return null;
  let team = league.byExact.get(cleaned);
  if (!team) {
    const hits = league.byNorm.get(normName(cleaned)) || [];
    if (hits.length === 1 && normName(hits[0].name) === normName(cleaned) && hits[0].name === cleaned) {
      team = hits[0];
    }
  }
  if (!team) {
    const base = slug(cleaned) || 'team';
    let teamSlug = base;
    let n = 2;
    while (league.slugs.has(teamSlug)) {
      teamSlug = `${base}-${n}`;
      n += 1;
    }
    league.slugs.add(teamSlug);
    team = {
      id: idFor(`team:${league.id}:${teamSlug}`),
      league_id: league.id,
      name: cleaned,
      slug: teamSlug,
      ccBySlot: new Map(),
      ccIds: new Set(),
      aliases: new Set([cleaned]),
      logo: null
    };
    league.teams.push(team);
    league.byExact.set(cleaned, team);
    const key = normName(cleaned);
    const list = league.byNorm.get(key) || [];
    list.push(team);
    league.byNorm.set(key, list);
  } else if (cleaned !== team.name) {
    team.aliases.add(cleaned);
  }
  rememberCc(league, team, ccId);
  return team;
}

function rememberCc(league, team, ccId) {
  if (ccId == null || ccId === '') return;
  const id = String(ccId);
  team.ccIds.add(id);
  const owner = league.ccOwner.get(id);
  if (!owner) {
    league.ccOwner.set(id, team);
    league.byCc.set(id, team);
  } else if (owner !== team) {
    league.byCc.delete(id);
  }
}

/**
 * Resolve a standings name to a team already in the league.
 * Exact canonical name wins, then the unique normalised-name hit lookupTeam
 * uses, then a stored alias. Nothing here creates a team.
 */
export function matchStandingsName(league, name) {
  const cleaned = cleanName(name);
  if (!cleaned) return null;
  if (league.byExact.has(cleaned)) return league.byExact.get(cleaned).name;
  const hits = league.byNorm.get(normName(cleaned)) || [];
  if (hits.length === 1) return lookupTeam(league, cleaned, null).name;
  const pool = hits.length ? hits : league.teams;
  const aliasHits = pool.filter((team) => [...team.aliases].some((alias) => cleanName(alias) === cleaned));
  return aliasHits.length === 1 ? aliasHits[0].name : null;
}

function listedTeam(league, name) {
  const matched = matchStandingsName(league, name);
  if (!matched) return null;
  return league.byExact.get(matched) || league.teams.find((team) => team.name === matched) || null;
}

function lookupTeam(league, name, ccId) {
  const cleaned = cleanName(name);
  if (cleaned && league.byExact.has(cleaned)) {
    const team = league.byExact.get(cleaned);
    rememberCc(league, team, ccId);
    return team;
  }
  if (ccId != null && ccId !== '' && league.byCc.has(String(ccId))) {
    const team = league.byCc.get(String(ccId));
    if (cleaned && cleaned !== team.name) team.aliases.add(cleaned);
    return team;
  }
  const hits = cleaned ? league.byNorm.get(normName(cleaned)) || [] : [];
  if (hits.length === 1) {
    if (cleaned !== hits[0].name) hits[0].aliases.add(cleaned);
    rememberCc(league, hits[0], ccId);
    return hits[0];
  }
  if (!cleaned) return null;
  return ensureTeam(league, cleaned, ccId);
}

function seasonCcId(team, season) {
  if (!team || !season) return null;
  return team.ccBySlot.get(season.slot) || null;
}

function skipMatch(league, season, ccMatchId) {
  if (!season || !ccMatchId) return;
  const key = `${season.id}|${ccMatchId}`;
  league.skippedMatchKeys.add(key);
  const existing = league.matches.get(key);
  if (existing) existing.skip = true;
}

function getMatch(league, season, ccMatchId) {
  if (!season || !ccMatchId) return null;
  const key = `${season.id}|${ccMatchId}`;
  if (league.skippedMatchKeys.has(key)) return null;
  let match = league.matches.get(key);
  if (!match) {
    match = {
      id: idFor(`match:${season.id}:${ccMatchId}`),
      season,
      cc_match_id: String(ccMatchId),
      date: null,
      ground: null,
      result: null,
      source_url: null,
      display_match_id: null,
      scorecard_club_id: null,
      abandoned: false,
      abandonedType: null,
      teamFileForfeit: false,
      winner: null,
      winnerPriority: 0,
      teams: [],
      teamPriority: 0,
      stage: 'league',
      stageLocked: false,
      stagePriority: 0,
      final_label: null,
      notes: '',
      tossWinner: null,
      tossDecision: null,
      battingFirst: null,
      innings: [],
      batLines: [],
      bowlLines: [],
      dismissals: [],
      hasScorecard: false,
      momId: null,
      pending: []
    };
    league.matches.set(key, match);
  }
  return match;
}

function setTeams(match, teams, priority) {
  if (!teams || teams.length < 2 || teams.some((team) => !team)) return;
  if (priority < match.teamPriority) return;
  match.teams = teams.slice(0, 2);
  match.teamPriority = priority;
}

function noteWinner(match, team, priority) {
  if (!team) return;
  if (priority < match.winnerPriority) return;
  match.winner = team;
  match.winnerPriority = priority;
}

function noteStage(match, stage, priority, locked) {
  if (!stage || priority < match.stagePriority) return;
  match.stage = stage;
  match.stagePriority = priority;
  if (locked) match.stageLocked = true;
}

function loadResults(league) {
  for (const file of listJson(join(league.dir, 'results'))) {
    const doc = readJson(file);
    const season = doc.season && league.seasonBySeries.get(String(doc.season.id));
    if (!season) {
      if (league.exclude && doc.season && league.exclude.test(doc.season.name || '')) league.skippedCupSeasons += 1;
      continue;
    }
    const notesById = new Map();
    for (const item of doc.items || []) {
      const id = item.scoreSummary && item.scoreSummary.matchId;
      if (id) notesById.set(id, item);
    }
    for (const row of doc.matches || []) {
      const stage = stageFromType(row.type);
      if (stage === 'skip') {
        league.practiceSkipped += 1;
        skipMatch(league, season, row.matchId);
        continue;
      }
      const match = getMatch(league, season, row.matchId);
      if (!match || match.skip) continue;
      const item = notesById.get(row.matchId);
      if (item && stageFromType(item.matchType) === 'skip') {
        league.practiceSkipped += 1;
        skipMatch(league, season, row.matchId);
        continue;
      }
      const teamA = lookupTeam(league, row.teams && row.teams[0], row.teamIds && row.teamIds[0]);
      const teamB = lookupTeam(league, row.teams && row.teams[1], row.teamIds && row.teamIds[1]);
      setTeams(match, [teamA, teamB], 2);
      if (row.date) match.date = String(row.date).slice(0, 10);
      if (row.ground) match.ground = cleanName(row.ground);
      if (row.result) match.result = row.result;
      if (row.scorecard) match.source_url = row.scorecard;
      noteStage(match, stage, 2, true);
      const notes = `${(item && item.publicNotes) || ''} ${(item && item.privateNotes) || ''}`.trim();
      if (notes) match.notes = notes;
      const winnerName = winnerFromText(row.result);
      if (winnerName) noteWinner(match, lookupTeam(league, winnerName, null), 2);
      if ((!match.innings || !match.innings.length) && row.summary) {
        match.innings = parseSummary(row.summary).map((inn) => ({
          team: lookupTeam(league, inn.team, null),
          runs: inn.runs,
          wickets: inn.wickets,
          overs: inn.overs
        })).filter((inn) => inn.team);
      }
    }
  }
}

function loadScorecards(league) {
  for (const file of listJson(join(league.dir, 'scorecards'))) {
    const card = readJson(file);
    applyScorecard(league, card);
  }
}

function applyScorecard(league, card) {
  const header = (card.header && card.header.data) || {};
  const data = (card.scorecard && card.scorecard.data) || {};
  const seriesId = header.series && header.series.id;
  const season = seriesId && league.seasonBySeries.get(String(seriesId));
  if (!season) {
    const seriesName = (header.series && header.series.name) || data.seriesName || '';
    if (league.exclude && league.exclude.test(seriesName)) league.skippedCupSeasons += 1;
    return;
  }
  const matchType = header.matchType || '';
  if (stageFromType(matchType) === 'skip') {
    league.practiceSkipped += 1;
    skipMatch(league, season, header.matchId);
    return;
  }
  const match = getMatch(league, season, header.matchId);
  if (!match || match.skip) return;
  match.hasScorecard = true;
  match.rawCard = { header, data };
  const teamA = lookupTeam(league, header.teamOne && header.teamOne.name, header.teamOne && header.teamOne.id);
  const teamB = lookupTeam(league, header.teamTwo && header.teamTwo.name, header.teamTwo && header.teamTwo.id);
  setTeams(match, [teamA, teamB], 3);
  if (header.matchDateTime) match.date = String(header.matchDateTime).slice(0, 10);
  if (header.result) match.result = header.result;
  match.abandoned = !!(header.isAbandoned || data.isAbandoned);
  match.abandonedType = header.abandonedType || data.abandoneType || null;
  assignScorecardUrl(league, match, card);
  const toss = String(header.tossDetails || '');
  const tossMatch = toss.match(/^(.+) won the toss and elected to (bat|bowl)/i);
  if (tossMatch) {
    match.tossWinner = lookupTeam(league, tossMatch[1], header.tossWon);
    match.tossDecision = tossMatch[2].toLowerCase();
  } else if (header.tossWon) {
    match.tossWinner = league.byCc.get(String(header.tossWon)) || match.tossWinner;
  }
  if (header.battingFirst) {
    match.battingFirst = league.byCc.get(String(header.battingFirst))
      || [teamA, teamB].find((team) => team && seasonCcId(team, season) === String(header.battingFirst))
      || null;
  }
  if (data.playerOfTheMatch) match.momId = String(data.playerOfTheMatch);
  const winner = data.winner || header.winner;
  if (winner) noteWinner(match, league.byCc.get(String(winner)) || null, 3);
  if (!match.winner && header.result) {
    const winnerName = winnerFromText(header.result);
    if (winnerName) noteWinner(match, lookupTeam(league, winnerName, null), 3);
  }
  const inns = [data.innings1, data.innings2, data.innings3, data.innings4];
  match.innings = [];
  match.batLines = [];
  match.bowlLines = [];
  match.dismissals = [];
  inns.forEach((inn, index) => {
    if (!inn) return;
    const battingTeam = lookupTeam(league, inn.teamName, inn.teamId);
    if (!battingTeam) return;
    const bowlingTeam = [teamA, teamB].find((team) => team && team !== battingTeam) || null;
    match.innings.push({
      team: battingTeam,
      runs: num(inn.total),
      wickets: num(inn.wickets),
      overs: inn.overs == null ? null : String(inn.overs),
      extras: inn.extras || null,
      fow: parseFow(inn.fallOfWickets)
    });
    (inn.batting || []).forEach((row, position) => {
      if (!didBat(row)) return;
      const name = cleanName(row.playerName || bowlName(row));
      const ccId = row.playerID ? String(row.playerID) : '';
      const line = {
        innings: index + 1,
        team: battingTeam,
        name,
        ccId,
        nickname: cleanName(row.nickName || ''),
        runs: num(row.runsScored),
        balls: num(row.ballsFaced),
        fours: num(row.fours),
        sixes: num(row.sixers),
        out: row.isOut === '1' || row.isOut === 1 || row.isOut === true,
        how: row.howOut || null,
        position: position + 1
      };
      if (ccId) line.player = ensurePlayer(league, ccId, name, battingTeam, 'scorecard');
      match.batLines.push(line);
      if (line.out && row.outStringNoLink) {
        match.dismissals.push({
          battingTeam,
          how: row.howOut || '',
          text: cleanName(String(row.outStringNoLink).replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n)).replace(/&amp;/g, '&'))
        });
      }
      if (line.nickname && normName(line.nickname) && normName(line.nickname) !== normName(name) && line.player) {
        observe(line.player, line.nickname, battingTeam, 'nickname');
      }
    });
    (inn.bowling || []).forEach((row) => {
      const balls = num(row.balls);
      const runs = num(row.runs);
      const wickets = num(row.wickets);
      if (!balls && !runs && !wickets) return;
      const name = bowlName(row);
      const ccId = row.playerID ? String(row.playerID) : '';
      const line = {
        innings: index + 1,
        team: bowlingTeam,
        name,
        ccId,
        balls,
        runs,
        wickets,
        wides: num(row.wides),
        noBalls: num(row.noBalls),
        dots: num(row.dotBalls)
      };
      if (!bowlingTeam) return;
      if (ccId) line.player = ensurePlayer(league, ccId, name, bowlingTeam, 'scorecard');
      match.bowlLines.push(line);
    });
  });
}

function usesHashedResultsUrl(url) {
  return /\/results\/[^/?#]+$/.test(String(url || ''));
}

function assignScorecardUrl(league, match, card) {
  const display = displayMatchIdFromCard(card);
  if (display) match.display_match_id = display;
  const club = clubIdFromCard(card, league.raw);
  if (club) match.scorecard_club_id = club;
  const built = buildScorecardUrl({
    leagueCode: league.raw.code,
    ccMatchId: match.cc_match_id,
    displayMatchId: match.display_match_id,
    clubId: match.scorecard_club_id
  });
  if (!built) return;
  // Results files already stored the broken /results/<hash> link. Replace that
  // when the scorecard knows a numeric match id. Leave viewScorecard.do alone.
  if (!match.source_url || usesHashedResultsUrl(match.source_url)) match.source_url = built;
}

function loadTeamFiles(league) {
  for (const file of listJson(join(league.dir, 'teams'))) {
    const doc = readJson(file);
    const team = lookupTeam(league, doc.team, null);
    if (!team) continue;
    for (const row of Object.values(doc.matches || {})) {
      const season = row.seriesId && league.seasonBySeries.get(String(row.seriesId));
      if (!season) {
        if (league.exclude && league.exclude.test(row.series || '')) league.skippedCupSeasons += 1;
        continue;
      }
      const match = getMatch(league, season, row.id);
      if (!match || match.skip) continue;
      const opponent = lookupTeam(league, row.opponent, null);
      if (match.teamPriority < 1 && team && opponent) {
        const ordered = [team, opponent].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
        setTeams(match, ordered, 1);
      }
      if (!match.date && row.date) match.date = String(row.date).slice(0, 10);
      if (!match.ground && row.ground) match.ground = cleanName(row.ground);
      if (!match.result && row.result) match.result = row.result;
      if (row.forfeit) match.teamFileForfeit = true;
      if (!match.source_url) match.source_url = `https://cricclubs.com/${league.raw.code}/results/${row.id}`;
      if (row.outcome === 'W') noteWinner(match, team, 1);
      else if (row.outcome === 'L') noteWinner(match, opponent, 1);
      if (row.battedFirst === true && !match.battingFirst) match.battingFirst = team;
      else if (row.battedFirst === false && !match.battingFirst) match.battingFirst = opponent;
      if (row.tossWonByUs === true && !match.tossWinner) match.tossWinner = team;
      else if (row.tossWonByUs === false && !match.tossWinner) match.tossWinner = opponent;
      if (!match.tossDecision && (row.tossDecision === 'bat' || row.tossDecision === 'bowl')) {
        match.tossDecision = row.tossDecision;
      }
      if ((!match.innings || !match.innings.length) && Array.isArray(row.innings)) {
        match.innings = row.innings.map((inn) => ({
          team: lookupTeam(league, inn.team, null),
          runs: num(inn.runs),
          wickets: num(inn.wkts),
          overs: inn.overs == null ? null : String(inn.overs),
          extras: null,
          fow: []
        })).filter((inn) => inn.team);
      }
      if (match.hasScorecard) continue;
      const battedFirst = row.battedFirst === true ? true : row.battedFirst === false ? false : null;
      if (battedFirst == null || row.forfeit) continue;
      const batInnings = battedFirst ? 1 : 2;
      const bowlInnings = battedFirst ? 2 : 1;
      (row.batting || []).forEach((batter, index) => {
        if (!didBat({ ballsFaced: batter.b, runsScored: batter.r, isOut: batter.out ? '1' : '0' })) return;
        match.batLines.push({
          innings: batInnings,
          team,
          name: cleanName(batter.name),
          ccId: '',
          runs: num(batter.r),
          balls: num(batter.b),
          fours: num(batter.f),
          sixes: num(batter.s),
          out: !!batter.out,
          how: batter.how || null,
          position: batter.pos || index + 1
        });
      });
      (row.bowling || []).forEach((bowler) => {
        if (!num(bowler.balls) && !num(bowler.r) && !num(bowler.w)) return;
        match.bowlLines.push({
          innings: bowlInnings,
          team,
          name: cleanName(bowler.name),
          ccId: '',
          balls: num(bowler.balls),
          runs: num(bowler.r),
          wickets: num(bowler.w),
          wides: num(bowler.wd),
          noBalls: num(bowler.nb),
          dots: num(bowler.dots)
        });
      });
      for (const dismissal of row.dismissals || []) {
        match.dismissals.push({ battingTeam: opponent, how: dismissal.how || '', text: cleanName(dismissal.text || '') });
      }
      if (Array.isArray(row.fow) && row.fow.length) {
        const inn = match.innings.find((item) => item.team === team);
        if (inn && (!inn.fow || !inn.fow.length)) inn.fow = row.fow.map((item) => ({ w: num(item.w), over: num(item.over) }));
      }
      if (row.extrasBowled) {
        const theirs = match.innings.find((item) => item.team && item.team !== team);
        if (theirs && !theirs.extras) theirs.extras = { wd: num(row.extrasBowled.wd), nb: num(row.extrasBowled.nb), b: num(row.extrasBowled.b), lb: num(row.extrasBowled.lb) };
      }
    }
  }
}

function loadRankings(league) {
  for (const file of listJson(join(league.dir, 'rankings'))) {
    const doc = readJson(file);
    const season = doc.season && league.seasonBySeries.get(String(doc.season.id));
    if (!season) continue;
    const rows = [];
    const seen = new Set();
    for (const row of doc.players || []) {
      const team = lookupTeam(league, row.team, row.teamId);
      if (!team) continue;
      const key = `${row.playerId || ''}|${team.id}|${normName(row.name)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const player = row.playerId
        ? ensurePlayer(league, String(row.playerId), cleanName(row.name), team, 'rankings')
        : null;
      rows.push({
        team,
        player,
        name: cleanName(row.name),
        ccId: row.playerId ? String(row.playerId) : '',
        batting: numOrNull(row.batting),
        bowling: numOrNull(row.bowling),
        fielding: numOrNull(row.fielding),
        total: numOrNull(row.total),
        mom: intOrNull(row.mom)
      });
    }
    league.rankingSources.push({ season, rows, sourceCount: (doc.players || []).length });
  }
}

function ensurePlayer(league, ccId, name, team, source) {
  const key = `id:${ccId}`;
  let player = league.playersByKey.get(key);
  if (!player) {
    player = {
      id: idFor(`player:${league.id}:${ccId}`),
      league_id: league.id,
      cc_player_id: ccId,
      observed: [],
      name: cleanName(name) || ccId
    };
    league.playersByKey.set(key, player);
  }
  observe(player, name, team, source);
  indexPlayerName(league, player, team, name);
  return player;
}

function ensureAnon(league, team, name, source = 'team') {
  const cleaned = cleanName(name) || 'Unknown';
  const key = `anon:${team.id}:${normName(cleaned)}`;
  let player = league.playersByKey.get(key);
  if (!player) {
    player = {
      id: idFor(`player:${league.id}:anon:${team.id}:${normName(cleaned)}`),
      league_id: league.id,
      cc_player_id: null,
      observed: [],
      name: cleaned
    };
    league.playersByKey.set(key, player);
  }
  observe(player, cleaned, team, source);
  return player;
}

function observe(player, name, team, source) {
  const cleaned = cleanName(name);
  if (!cleaned || !team) return;
  player.observed.push({ name: cleaned, teamId: team.id, source });
}

function indexPlayerName(league, player, team, name) {
  if (!player.cc_player_id || !team) return;
  const key = `${team.id}|${normName(name)}`;
  if (!key.endsWith('|') && normName(name)) {
    let set = league.nameIndex.get(key);
    if (!set) {
      set = new Set();
      league.nameIndex.set(key, set);
    }
    set.add(player);
  }
}

function resolveLinePlayer(league, line) {
  if (line.player) return line.player;
  const key = `${line.team.id}|${normName(line.name)}`;
  const hits = league.nameIndex.get(key);
  if (hits && hits.size === 1) {
    const player = [...hits][0];
    observe(player, line.name, line.team, line.ccId ? 'scorecard' : 'team');
    line.player = player;
    return player;
  }
  const player = ensureAnon(league, line.team, line.name, line.ccId ? 'scorecard' : 'team');
  line.player = player;
  return player;
}

function finalizeLeague(league) {
  for (const row of league.rankingSources) {
    for (const ranking of row.rows) {
      if (ranking.player) continue;
      const key = `${ranking.team.id}|${normName(ranking.name)}`;
      const hits = league.nameIndex.get(key);
      ranking.player = hits && hits.size === 1
        ? [...hits][0]
        : ensureAnon(league, ranking.team, ranking.name);
      observe(ranking.player, ranking.name, ranking.team, 'rankings');
    }
  }

  const matches = [...league.matches.values()].filter((match) => !match.skip && match.teams.length === 2);
  for (const match of matches) {
    for (const line of match.batLines.concat(match.bowlLines)) {
      if (!line.team) continue;
      resolveLinePlayer(league, line);
      if (line.nickname && line.player && normName(line.nickname) !== normName(line.name)) {
        observe(line.player, line.nickname, line.team, 'nickname');
      }
    }
  }

  for (const player of league.playersByKey.values()) {
    player.canonical_name = canonicalName(player);
    player.name = player.canonical_name;
  }

  applyCups(league, matches);

  for (const match of matches) {
    const type = resultTypeOf({
      result: match.result,
      abandoned: match.abandoned,
      abandonedType: match.abandonedType,
      winner: match.winner,
      teamFileForfeit: match.teamFileForfeit && !match.hasScorecard
    });
    // A scorecard that says forfeited wins over the team-file flag. A team file
    // without a card still uses the stored forfeit flag (FW/FL, not an empty score).
    let resultType = type;
    if (match.hasScorecard) {
      resultType = resultTypeOf({
        result: match.result,
        abandoned: match.abandoned,
        abandonedType: match.abandonedType,
        winner: match.winner,
        teamFileForfeit: false
      });
    }
    if ((resultType === 'forfeit' || resultType === 'abandoned') && resultType === 'forfeit') {
      match.batLines = [];
      match.bowlLines = [];
      match.dismissals = [];
    }
    match.result_type = resultType;
    if (resultType === 'tie' || resultType === 'no_result' || resultType === 'abandoned') {
      if (resultType !== 'abandoned') match.winner = resultType === 'tie' ? null : match.winner;
    }
    if (resultType === 'tie' || resultType === 'no_result') match.winner = null;
    if (resultType === 'abandoned' && !/forfeit/i.test(match.result || '')) {
      // Abandoned with no winner stays winner-less.
      if (!winnerFromText(match.result || '')) match.winner = null;
    }
  }

  league.emittedMatches = matches;
  league.perspectives = buildPerspectives(league, matches);
}

function attachStandings(league) {
  const docs = listJson(join(league.dir, 'standings')).map(readJson);
  for (const doc of docs) {
    const season = doc && doc.series && league.seasonBySeries.get(String(doc.series.id));
    if (!season) continue;
    const seriesName = (doc.series && doc.series.name) || season.name;
    const names = Object.keys(doc.teams || {}).sort((a, b) => a.localeCompare(b));
    const chosen = new Map();
    for (const name of names) {
      const team = listedTeam(league, name);
      if (!team) continue;
      const exact = cleanName(name) === team.name ? 0 : 1;
      const prev = chosen.get(team.id);
      if (prev && prev.exact <= exact) continue;
      chosen.set(team.id, { exact, row: formatStandingsRow(doc.teams[name], seriesName) });
    }
    for (const team of league.teams) {
      const pick = chosen.get(team.id);
      if (!pick) continue;
      if (!team.standingsBySeason) team.standingsBySeason = new Map();
      if (!team.standingsBySeason.has(season.id)) team.standingsBySeason.set(season.id, pick.row);
    }
  }
}

function standingsByName(team, league) {
  const out = {};
  const rows = team.standingsBySeason;
  if (!rows) return out;
  for (const season of league.seasons) {
    const row = rows.get(season.id);
    if (row) out[season.name] = row;
  }
  return out;
}

function applyCups(league, matches) {
  if (league.raw.code !== DDCL_CODE) return;
  const docs = listJson(join(league.dir, 'standings')).map(readJson);
  for (const doc of docs) {
    const season = doc.series && league.seasonBySeries.get(String(doc.series.id));
    if (!season) continue;
    const table = pointsTable(league, season, doc);
    const pairings = cupPairings(doc);
    for (const cup of ['Gold Cup', 'Silver Cup']) {
      const pair = pairings[cup];
      if (!pair) continue;
      const winner = lookupTeam(league, pair.winner, null);
      const runner = lookupTeam(league, pair.runnerUp, null);
      if (!winner || !runner) continue;
      const between = matches.filter((match) => match.season === season && samePair(match, winner, runner));
      if (!between.length) continue;
      between.sort((a, b) => String(a.date).localeCompare(String(b.date)) || a.cc_match_id.localeCompare(b.cc_match_id));
      const final = between[between.length - 1];
      const fromTable = ddclFinalCup(table, [seasonCcId(winner, season), seasonCcId(runner, season)].filter(Boolean));
      final.stage = 'final';
      final.final_label = fromTable || cup;
      final.stageLocked = true;
    }
    for (const match of matches) {
      if (match.season !== season || match.stage !== 'final' || match.final_label) continue;
      const fromTable = ddclFinalCup(table, match.teams.map((team) => seasonCcId(team, season)).filter(Boolean));
      const fromNotes = (match.notes.match(/Gold Cup|Silver Cup/i) || [])[0];
      match.final_label = fromTable || (fromNotes ? titleCup(fromNotes) : null);
    }
  }
}

function titleCup(value) {
  return /silver/i.test(value) ? 'Silver Cup' : 'Gold Cup';
}

function pointsTable(league, season, doc) {
  const groups = new Map();
  for (const [name, row] of Object.entries(doc.teams || {})) {
    const team = lookupTeam(league, name, null);
    const group = row.group || '';
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push({
      team: name,
      teamId: team ? seasonCcId(team, season) : null,
      position: row.position
    });
  }
  return { groups: [...groups.values()].map((rows) => ({ rows })) };
}

function cupPairings(doc) {
  const cups = {};
  for (const [name, row] of Object.entries(doc.teams || {})) {
    const text = (row.playoff && row.playoff.text) || '';
    const match = text.match(/^(Winner|Runner-up)\s*[–-]\s*(Gold Cup|Silver Cup)\s*$/);
    if (!match) continue;
    const cup = match[2];
    cups[cup] = cups[cup] || {};
    cups[cup][match[1] === 'Winner' ? 'winner' : 'runnerUp'] = name;
  }
  const out = {};
  for (const [cup, pair] of Object.entries(cups)) {
    if (pair.winner && pair.runnerUp) out[cup] = pair;
  }
  return out;
}

function samePair(match, a, b) {
  const ids = new Set(match.teams.map((team) => team.id));
  return ids.has(a.id) && ids.has(b.id);
}

function buildPerspectives(league, matches) {
  const byTeam = new Map();
  for (const team of league.teams) {
    byTeam.set(team.id, { team, matches: [] });
  }
  for (const match of matches) {
    for (const team of match.teams) {
      const bucket = byTeam.get(team.id);
      if (!bucket) continue;
      const opponent = match.teams.find((other) => other !== team);
      const ownInns = match.innings.find((inn) => inn.team === team);
      const theirInns = match.innings.find((inn) => inn.team && inn.team !== team);
      let outcome = 'NR';
      if (match.result_type === 'tie') outcome = 'T';
      else if (match.winner === team) outcome = 'W';
      else if (match.winner && match.winner !== team) outcome = 'L';
      bucket.matches.push({
        match_id: match.id,
        cc_match_id: match.cc_match_id,
        display_match_id: match.display_match_id || null,
        scorecard_club_id: match.scorecard_club_id || null,
        season_id: match.season.id,
        season_name: match.season.name,
        season_slot: match.season.slot,
        date: match.date,
        ground: match.ground,
        opponent: opponent ? opponent.name : '',
        opponent_id: opponent ? opponent.id : null,
        result: match.result || '',
        result_type: match.result_type,
        forfeit: match.result_type === 'forfeit',
        outcome,
        stage: match.stage,
        final_label: match.final_label,
        tossWonByUs: match.tossWinner ? match.tossWinner === team : null,
        tossDecision: match.tossDecision,
        battedFirst: match.battingFirst ? match.battingFirst === team : null,
        innings: match.innings.map((inn) => ({
          team: inn.team.name,
          team_id: inn.team.id,
          runs: inn.runs,
          wkts: inn.wickets,
          overs: inn.overs
        })),
        batting: match.batLines.filter((line) => line.team === team && line.player).map(publicBat),
        bowling: match.bowlLines.filter((line) => line.team === team && line.player).map(publicBowl),
        dismissals: match.dismissals.filter((row) => row.battingTeam && row.battingTeam !== team),
        fow: (ownInns && ownInns.fow) || [],
        extrasBowled: theirInns && theirInns.extras
          ? { wd: num(theirInns.extras.wd), nb: num(theirInns.extras.nb) }
          : null,
        runs: ownInns ? ownInns.runs : null,
        wickets: ownInns ? ownInns.wickets : null
      });
    }
  }
  for (const bucket of byTeam.values()) {
    const names = new Set();
    for (const match of bucket.matches) {
      for (const row of match.batting) names.add(row.name);
      for (const row of match.bowling) names.add(row.name);
    }
    for (const match of bucket.matches) {
      match.fielding = fieldingRows(names, match.dismissals, bucket.team, league);
      delete match.dismissals;
    }
    bucket.matches.sort((a, b) => String(b.date).localeCompare(String(a.date)) || b.cc_match_id.localeCompare(a.cc_match_id));
  }
  return byTeam;
}

function publicBat(line) {
  return {
    player_id: line.player.id,
    name: line.player.name,
    r: line.runs,
    b: line.balls,
    f: line.fours,
    s: line.sixes,
    out: line.out,
    how: line.how,
    pos: line.position
  };
}

function publicBowl(line) {
  return {
    player_id: line.player.id,
    name: line.player.name,
    balls: line.balls,
    r: line.runs,
    w: line.wickets,
    dots: line.dots,
    wd: line.wides,
    nb: line.noBalls
  };
}

function fieldingRows(names, dismissals, team, league) {
  const resolve = (raw) => {
    const alias = String(raw || '').replace(/[†\u2020]/g, '').trim();
    if (names.has(alias)) return alias;
    const parts = alias.split(/\s+/);
    const hits = [...names].filter((name) => {
      const tokens = name.split(/\s+/);
      return tokens[0] === parts[0] && (parts.length < 2 || tokens.slice(1).some((token) => token.startsWith(parts[parts.length - 1])));
    });
    return hits.length === 1 ? hits[0] : null;
  };
  const totals = new Map();
  for (const dismissal of dismissals || []) {
    let events = [];
    const text = dismissal.text || '';
    if (dismissal.how === 'ct' || dismissal.how === 'ctw') {
      const caught = text.match(/^c\s*&\s*b\s+(.+)$/) || text.match(/^c (.+?) b /);
      if (caught) events.push([caught[1], dismissal.how === 'ct' ? 'c' : 'k']);
    } else if (dismissal.how === 'ro' || dismissal.how === 'mk') {
      const run = text.match(/\((.*?)\)/);
      if (run) events = run[1].split('/').filter((part) => part.trim()).map((part) => [part, 'r']);
    } else if (dismissal.how === 'st') {
      const stumped = text.match(/^st (.+?) b /);
      if (stumped) events.push([stumped[1], 's']);
    }
    for (const [alias, kind] of events) {
      const name = resolve(alias);
      if (!name) continue;
      const row = totals.get(name) || { c: 0, k: 0, r: 0, s: 0 };
      row[kind] += 1;
      totals.set(name, row);
    }
  }
  const index = league.nameIndex;
  return [...totals.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([name, row]) => {
    const hits = index.get(`${team.id}|${normName(name)}`);
    const player = hits && hits.size === 1 ? [...hits][0] : null;
    return {
      player_id: player ? player.id : null,
      name,
      catches: row.c,
      keeper: row.k,
      run_outs: row.r,
      stumpings: row.s
    };
  });
}

function canonicalName(player) {
  const ranking = player.observed.filter((row) => row.source === 'rankings').map((row) => row.name);
  const picked = mode(ranking) || mode(player.observed.map((row) => row.name)) || player.name;
  return picked;
}

function pushLeague(model, league) {
  const ccLeagueId = league.raw.id || (league.raw.clubId != null ? String(league.raw.clubId) : null);
  model.records.leagues.push({
    id: league.id,
    cc_code: league.raw.code,
    cc_league_id: ccLeagueId,
    name: league.raw.name,
    rules: {
      legacy: !!league.raw.legacy,
      excludeSeries: league.raw.excludeSeries || null,
      clubId: league.raw.clubId != null ? String(league.raw.clubId) : null
    }
  });
  for (const season of league.seasons) {
    model.records.seasons.push({
      id: season.id,
      league_id: season.league_id,
      cc_series_id: season.cc_series_id,
      name: season.name,
      slot: season.slot
    });
  }
  for (const team of league.teams) {
    const cc = team.ccBySlot.get('current') || team.ccBySlot.get('last') || team.ccBySlot.get('prev2') || [...team.ccIds][0] || null;
    model.records.teams.push({
      id: team.id,
      league_id: team.league_id,
      cc_team_id: cc,
      canonical_name: team.name,
      slug: team.slug,
      logo_url: team.logo || null
    });
    const aliases = [...team.aliases].sort((a, b) => a.localeCompare(b));
    for (const alias of aliases) {
      model.records.team_aliases.push({ team_id: team.id, alias, season_id: null });
    }
  }

  const players = [...league.playersByKey.values()];
  for (const player of players) {
    player.canonical_name = canonicalName(player);
    // Display names on scouting lines follow the chosen canonical name.
    player.name = player.canonical_name;
    model.records.players.push({
      id: player.id,
      league_id: player.league_id,
      cc_player_id: player.cc_player_id,
      canonical_name: player.canonical_name
    });
    const aliasSeen = new Map();
    for (const row of player.observed) {
      const key = `${row.name}|${row.teamId}`;
      const rank = SOURCE_RANK[row.source] || 9;
      const prev = aliasSeen.get(key);
      if (!prev || rank < prev.rank) aliasSeen.set(key, { ...row, rank });
    }
    for (const row of aliasSeen.values()) {
      model.records.player_aliases.push({
        player_id: player.id,
        alias: row.name,
        team_id: row.teamId,
        source: row.source
      });
    }
  }

  for (const match of league.emittedMatches) {
    const date = match.date && /^\d{4}-\d{2}-\d{2}$/.test(match.date) ? match.date : null;
    const record = {
      id: match.id,
      season_id: match.season.id,
      cc_match_id: match.cc_match_id,
      played_on: date,
      ground: match.ground || null,
      team_a: match.teams[0].id,
      team_b: match.teams[1].id,
      stage: match.stage === 'final' || match.stage === 'playoff' ? match.stage : 'league',
      final_label: match.stage === 'final' ? match.final_label : null,
      result_type: match.result_type,
      winner_team_id: match.winner ? match.winner.id : null,
      source_url: match.source_url,
      content_hash: sha256(stableStringify({
        id: match.cc_match_id,
        season: match.season.cc_series_id,
        date,
        ground: match.ground,
        teams: match.teams.map((team) => team.name),
        result: match.result,
        result_type: match.result_type,
        stage: match.stage,
        final_label: match.final_label,
        winner: match.winner ? match.winner.name : null
      }))
    };
    model.records.matches.push(record);
    if (match.hasScorecard) {
      const mom = match.momId && league.playersByKey.get(`id:${match.momId}`);
      model.records.scorecards.push({
        match_id: match.id,
        payload: scorecardPayload(match),
        player_of_match: mom ? mom.id : null
      });
    }
    const batOrdinal = new Map();
    for (const line of match.batLines) {
      if (!line.player || !line.team) continue;
      const ordKey = `${line.innings}|${line.player.id}|${line.position}`;
      const ordinal = batOrdinal.get(ordKey) || 0;
      batOrdinal.set(ordKey, ordinal + 1);
      model.records.batting_entries.push({
        id: idFor(`batting:${match.id}:${line.innings}:${line.player.id}:${line.position}:${ordinal}`),
        match_id: match.id,
        innings: line.innings,
        player_id: line.player.id,
        team_id: line.team.id,
        runs: line.runs,
        balls: line.balls,
        fours: line.fours,
        sixes: line.sixes,
        dismissal: line.out ? (line.how || null) : null,
        position: line.position
      });
    }
    const bowlOrdinal = new Map();
    for (const line of match.bowlLines) {
      if (!line.player || !line.team) continue;
      const ordKey = `${line.innings}|${line.player.id}`;
      const ordinal = bowlOrdinal.get(ordKey) || 0;
      bowlOrdinal.set(ordKey, ordinal + 1);
      model.records.bowling_entries.push({
        id: idFor(`bowling:${match.id}:${line.innings}:${line.player.id}:${ordinal}`),
        match_id: match.id,
        innings: line.innings,
        player_id: line.player.id,
        team_id: line.team.id,
        balls: line.balls,
        runs: line.runs,
        wickets: line.wickets,
        wides: line.wides,
        no_balls: line.noBalls
      });
    }
  }

  for (const source of league.rankingSources) {
    for (const row of source.rows) {
      if (!row.player) continue;
      model.records.rankings.push({
        season_id: source.season.id,
        player_id: row.player.id,
        team_id: row.team.id,
        batting_pts: row.batting,
        bowling_pts: row.bowling,
        fielding_pts: row.fielding,
        total_pts: row.total,
        mom: row.mom,
        source_run_id: null
      });
    }
  }

  const scale = beatScale(league);
  model.scouting.scales[league.id] = scale;
  const checkedAt = league.raw.checkedAt || '1970-01-01T00:00:00.000Z';
  for (const bucket of [...league.perspectives.values()].sort((a, b) => a.team.id.localeCompare(b.team.id))) {
    const clubId = league.raw.clubId != null && String(league.raw.clubId).trim() !== ''
      ? String(league.raw.clubId).trim()
      : null;
    model.scouting.teams.push({
      team_id: bucket.team.id,
      league_id: league.id,
      league_code: league.raw.code,
      cc_league_id: ccLeagueId,
      league_club_id: clubId,
      name: bucket.team.name,
      checked_at: checkedAt,
      scale,
      seasons: league.seasons.map((season) => ({ id: season.id, name: season.name, slot: season.slot })),
      standings: standingsByName(bucket.team, league),
      matches: bucket.matches
    });
  }

  league.rankingAudit = league.rankingSources.map((source) => ({
    name: source.season.name,
    source: source.rows.length,
    imported: source.rows.length,
    batting: sum(source.rows.map((row) => row.batting)),
    bowling: sum(source.rows.map((row) => row.bowling)),
    fielding: sum(source.rows.map((row) => row.fielding)),
    total: sum(source.rows.map((row) => row.total)),
    mom: sum(source.rows.map((row) => row.mom))
  }));
  league.skippedCups = league.skippedCupSeasons;
}

function sum(values) {
  let total = 0;
  for (const value of values) if (value != null) total += value;
  return total;
}

function scorecardPayload(match) {
  const byInnings = new Map();
  for (const inn of match.innings) {
    byInnings.set(inn.team.id, {
      team_id: inn.team.id,
      team: inn.team.name,
      runs: inn.runs,
      wickets: inn.wickets,
      overs: inn.overs,
      extras: inn.extras,
      fall_of_wickets: inn.fow || [],
      batting: [],
      bowling: []
    });
  }
  for (const line of match.batLines) {
    const inn = [...byInnings.values()].find((item) => item.team_id === line.team.id);
    if (!inn || !line.player) continue;
    inn.batting.push({
      player_id: line.player.id,
      name: line.player.canonical_name || line.player.name,
      runs: line.runs,
      balls: line.balls,
      fours: line.fours,
      sixes: line.sixes,
      out: line.out,
      how: line.how,
      position: line.position
    });
  }
  for (const line of match.bowlLines) {
    const batting = match.innings.find((inn) => inn.team !== line.team);
    const slot = batting && byInnings.get(batting.team.id);
    if (!slot || !line.player) continue;
    slot.bowling.push({
      player_id: line.player.id,
      name: line.player.canonical_name || line.player.name,
      balls: line.balls,
      runs: line.runs,
      wickets: line.wickets,
      wides: line.wides,
      no_balls: line.noBalls,
      dots: line.dots
    });
  }
  return {
    match_id: match.cc_match_id,
    result: match.result,
    result_type: match.result_type,
    teams: match.teams.map((team) => ({ id: team.id, name: team.name })),
    innings: [...byInnings.values()]
  };
}

function beatScale(league) {
  if (league.raw.code === DDCL_CODE) return { sr: 1, econ: 1, extras: 1 };
  let runs = 0;
  let balls = 0;
  let bowlRuns = 0;
  let bowlBalls = 0;
  let extras = 0;
  let inns = 0;
  for (const bucket of league.perspectives.values()) {
    for (const match of bucket.matches) {
      if (match.forfeit || match.result_type === 'abandoned' || match.result_type === 'no_result') continue;
      inns += 1;
      for (const row of match.batting) {
        runs += row.r || 0;
        balls += row.b || 0;
      }
      for (const row of match.bowling) {
        bowlRuns += row.r || 0;
        bowlBalls += row.balls || 0;
      }
      if (match.extrasBowled) extras += (match.extrasBowled.wd || 0) + (match.extrasBowled.nb || 0);
    }
  }
  const DDCL_SR = 64.42884569234461;
  const DDCL_ECON = 4.36366880799429;
  const DDCL_EXTRAS = 11.287581699346406;
  return {
    sr: balls ? (100 * runs / balls) / DDCL_SR : 1,
    econ: bowlBalls ? (6 * bowlRuns / bowlBalls) / DDCL_ECON : 1,
    extras: inns ? (extras / inns) / DDCL_EXTRAS : 1
  };
}

function validate(model, leagues) {
  const ddcl = model.records.leagues.find((league) => league.cc_code === DDCL_CODE);
  const ddclTeams = ddcl ? model.records.teams.filter((team) => team.league_id === ddcl.id) : [];
  const fall = model.records.seasons.find((season) => season.name === 'DDCL Fall 2026');
  const fallRows = fall ? model.records.rankings.filter((row) => row.season_id === fall.id) : [];
  const audits = [];
  let fallMatch = false;
  for (const league of leagues) {
    for (const audit of league.rankingAudit || []) {
      const season = model.records.seasons.find((row) => row.league_id === league.id && row.name === audit.name);
      const imported = season ? model.records.rankings.filter((row) => row.season_id === season.id) : [];
      const row = {
        league: league.raw.code,
        name: audit.name,
        source: audit.source,
        imported: imported.length,
        totalsMatch: sum(imported.map((item) => item.total_pts)) === audit.total
          && sum(imported.map((item) => item.batting_pts)) === audit.batting
          && sum(imported.map((item) => item.bowling_pts)) === audit.bowling
          && sum(imported.map((item) => item.fielding_pts)) === audit.fielding
          && sum(imported.map((item) => item.mom)) === audit.mom
      };
      audits.push(row);
      if (audit.name === 'DDCL Fall 2026') fallMatch = row.totalsMatch && row.imported === 435;
    }
  }
  const nacl = model.records.leagues.find((league) => league.rules && league.rules.excludeSeries === 'cup');
  const naclSeasons = nacl ? model.records.seasons.filter((season) => season.league_id === nacl.id) : [];
  const cupSeasons = naclSeasons.filter((season) => /cup/i.test(season.name)).length;
  return {
    ddclUniqueTeams: new Set(ddclTeams.map((team) => team.canonical_name)).size,
    ddclTeamRows: ddclTeams.length,
    fall2026Rankings: fallRows.length,
    fall2026RankingTotalsMatch: fallMatch,
    rankingSeasons: audits,
    naclCupSeasons: cupSeasons,
    goldCupFinals: model.records.matches.filter((match) => match.stage === 'final' && match.final_label === 'Gold Cup').length,
    silverCupFinals: model.records.matches.filter((match) => match.stage === 'final' && match.final_label === 'Silver Cup').length,
    forfeitMatches: model.records.matches.filter((match) => match.result_type === 'forfeit').length,
    periods: [...new Set(leagues.flatMap((league) => league.seasons.map((season) => season.name)).concat(['last5']))],
    bothPeriods: 0
  };
}

function assertInvariants(validation) {
  const problems = [];
  if (validation.ddclUniqueTeams !== 21 || validation.ddclTeamRows !== 21) {
    problems.push(`DDCL unique teams ${validation.ddclTeamRows}, expected 21`);
  }
  if (validation.fall2026Rankings !== 435 || !validation.fall2026RankingTotalsMatch) {
    problems.push(`Fall 2026 rankings ${validation.fall2026Rankings}, totals match ${validation.fall2026RankingTotalsMatch}`);
  }
  if (validation.naclCupSeasons !== 0) problems.push('NACL Cup season was imported');
  if (validation.goldCupFinals < 1 || validation.silverCupFinals < 1) {
    problems.push(`cup finals gold ${validation.goldCupFinals} silver ${validation.silverCupFinals}`);
  }
  for (const season of validation.rankingSeasons) {
    if (!season.totalsMatch || season.source !== season.imported) {
      problems.push(`rankings mismatch ${season.league} ${season.name}`);
    }
  }
  if (problems.length) {
    const error = new Error(`Import invariants failed: ${problems.join('; ')}`);
    error.validation = validation;
    throw error;
  }
}

export function counts(model) {
  const out = {};
  for (const [key, rows] of Object.entries(model.records)) out[key] = rows.length;
  return out;
}

export function fingerprint(model) {
  return sha256(stableStringify({
    records: model.records,
    teams: model.scouting.teams.map((team) => ({
      id: team.team_id,
      matches: team.matches.map((match) => [match.cc_match_id, match.outcome, match.mark || match.result_type, match.batting.length, match.bowling.length])
    }))
  }));
}

export function sortRecords(model) {
  const by = (rows, fn) => rows.sort((a, b) => fn(a).localeCompare(fn(b)));
  by(model.records.leagues, (row) => row.id);
  by(model.records.seasons, (row) => row.id);
  by(model.records.teams, (row) => row.id);
  by(model.records.team_aliases, (row) => `${row.team_id}|${row.alias}`);
  by(model.records.players, (row) => row.id);
  by(model.records.player_aliases, (row) => `${row.player_id}|${row.alias}|${row.team_id}`);
  by(model.records.matches, (row) => row.id);
  by(model.records.scorecards, (row) => row.match_id);
  by(model.records.batting_entries, (row) => row.id);
  by(model.records.bowling_entries, (row) => row.id);
  by(model.records.rankings, (row) => `${row.season_id}|${row.player_id}|${row.team_id}`);
  return model;
}
