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
import { counts, fingerprint, formatStandingsRow, logoUrl, matchStandingsName, normalizeStore, nrrText, ordinal } from './normalize.mjs';
import { DDCL_CLUB_ID, DDCL_CODE } from './scorecard-url.mjs';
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

function snap(name, period, view = 'self', leagueSeason = period) {
  const row = first.snapshots.find((item) => {
    if (item.payload.team.name !== name || item.period !== period || item.view !== view) return false;
    return first.snapshots.some((other) => other.team_id === item.team_id && other.period === leagueSeason);
  });
  assert.ok(row, `${name} ${period} ${view} ${leagueSeason}`);
  return row;
}

test('standings text matches the prototype and aliases do not create teams', () => {
  assert.equal(ordinal(1), '1st');
  assert.equal(ordinal(2), '2nd');
  assert.equal(ordinal(3), '3rd');
  assert.equal(ordinal(11), '11th');
  assert.equal(ordinal(12), '12th');
  assert.equal(ordinal(13), '13th');
  assert.equal(ordinal(21), '21st');
  assert.equal(nrrText(1.425), '+1.425');
  assert.equal(nrrText(-0.31), '-0.31');
  assert.equal(nrrText(0), '0');
  assert.equal(nrrText(null), '–');
  assert.deepEqual(formatStandingsRow({
    position: 1,
    of: 8,
    group: '',
    played: 4,
    won: 3,
    lost: 1,
    nr: 0,
    points: 6,
    nrr: null,
    playoff: null
  }, 'Series'), {
    position: '1st of 8',
    played: 4,
    won: 3,
    lost: 1,
    nr: 0,
    points: 6,
    nrr: '–',
    playoff: null,
    playoff_muted: false,
    series: 'Series'
  });
  assert.equal(formatStandingsRow({
    position: 4,
    of: 8,
    group: 'Group A',
    played: 1,
    won: 1,
    lost: 0,
    nr: 0,
    points: 2,
    nrr: 0.5,
    playoff: { text: 'Semi-finalist', muted: false }
  }, 'Cup').playoff, 'Semi-finalist');

  const chargers = { name: 'Deccan Chargers', aliases: new Set(['Deccan Chargers', 'Deccan CC']) };
  const league = {
    byExact: new Map([['Deccan Chargers', chargers]]),
    byNorm: new Map([['deccan chargers', [chargers]]]),
    byCc: new Map(),
    ccOwner: new Map(),
    teams: [chargers]
  };
  assert.equal(matchStandingsName(league, 'Deccan Chargers'), 'Deccan Chargers');
  assert.equal(matchStandingsName(league, 'deccan chargers'), 'Deccan Chargers');
  assert.equal(matchStandingsName(league, 'Deccan CC'), 'Deccan Chargers');
  assert.equal(matchStandingsName(league, 'Boulevard Warriors'), null);
  assert.equal(league.teams.length, 1);
});

test('snapshots carry standings and playoff finishes', () => {
  const gold = {
    position: '1st of 9 · Group B',
    played: 10,
    won: 8,
    lost: 2,
    nr: 0,
    points: 16,
    nrr: '+1.2809',
    playoff: 'Winner – Gold Cup',
    playoff_muted: false,
    series: 'DDCL Fall 2026'
  };
  const dublinFall = snap('Dublin Super Kings', 'DDCL Fall 2026');
  const dublinLast5 = snap('Dublin Super Kings', 'last5');
  assert.deepEqual(dublinFall.payload.overview.standings, gold);
  assert.deepEqual(dublinLast5.payload.overview.standings, gold);
  assert.deepEqual(snap('Dublin Super Kings', 'last5', 'opponent').payload.overview.standings, gold);
  assert.notDeepEqual(snap('Dublin Super Kings', 'DDCL Spring 2026').payload.overview.standings, gold);
  assert.deepEqual(snap('Dublin Super Kings', 'DDCL Spring 2026').payload.overview.standings, {
    position: '1st of 9 · Group A',
    played: 9,
    won: 8,
    lost: 1,
    nr: 0,
    points: 16,
    nrr: '+1.4878',
    playoff: 'Winner – Gold Cup',
    playoff_muted: false,
    series: 'DDCL Spring 2026'
  });

  assert.equal(snap('Namma Boys', 'DDCL Fall 2026').payload.overview.standings.playoff, 'Runner-up – Gold Cup');
  assert.equal(snap('Vodoo Rangers', 'DDCL Fall 2026').payload.overview.standings.playoff, 'Winner – Silver Cup');
  assert.equal(snap('Legion Mavericks', 'DDCL Fall 2026').payload.overview.standings.playoff, 'Runner-up – Silver Cup');
  assert.deepEqual(snap('Chhavas', 'last5', 'self', 'DDCL Fall 2026').payload.overview.standings, {
    position: '9th of 9 · Group A',
    played: 10,
    won: 1,
    lost: 9,
    nr: 0,
    points: 2,
    nrr: '-1.3242',
    playoff: 'Did not qualify',
    playoff_muted: true,
    series: 'DDCL Fall 2026'
  });
  assert.equal(snap('Fundoos', 'DDCL Fall 2026').payload.overview.standings.playoff, 'Lost in playoffs (Semi Final)');
  assert.equal(snap('Fundoos', 'DDCL Fall 2026').payload.overview.standings.playoff_muted, false);

  assert.deepEqual(snap('Vikings', 'DDCL Spring 2026').payload.overview.standings, {
    position: '3rd of 9 · Group A',
    played: 9,
    won: 5,
    lost: 4,
    nr: 0,
    points: 10,
    nrr: '-0.0007',
    playoff: 'Runner-up – Silver Cup',
    playoff_muted: false,
    series: 'DDCL Spring 2026'
  });
  assert.equal(snap('Vikings', 'DDCL Fall 2026', 'self', 'DDCL Spring 2026').payload.overview.standings, null);
  assert.equal(snap('Vikings', 'last5', 'self', 'DDCL Spring 2026').payload.overview.standings, null);
  assert.equal(snap('MTCA Singhz', '2026 MTCA Fall League').payload.overview.standings, null);
  assert.equal(snap('MTCA Singhz', 'last5', 'self', '2026 MTCA Fall League').payload.overview.standings, null);

  assert.deepEqual(snap('Chargers', 'Winter 2026-27').payload.overview.standings, {
    position: '7th of 16 · Group Winter 2026-27 - A',
    played: 0,
    won: 0,
    lost: 0,
    nr: 0,
    points: 0,
    nrr: '0',
    playoff: null,
    playoff_muted: false,
    series: 'Winter 2026-27'
  });

  for (let i = 0; i < first.snapshots.length; i += 1) {
    assert.deepEqual(first.snapshots[i].payload.overview.standings, second.snapshots[i].payload.overview.standings);
    const standings = first.snapshots[i].payload.overview.standings;
    assert.ok(standings === null || (typeof standings.position === 'string' && typeof standings.nrr === 'string'));
  }
});

function expectedScorecardUrl(team, scout, ccMatchId) {
  const id = String(ccMatchId);
  const legacy = id.match(/^legacy-(\d+)$/);
  const fromCc = legacy ? legacy[1] : (/^\d+$/.test(id) ? id : '');
  const display = scout && /^\d+$/.test(String(scout.display_match_id || '')) ? String(scout.display_match_id) : '';
  const code = team.league_code;
  let club = '';
  if (/^\d+$/.test(String(team.league_club_id || ''))) club = String(team.league_club_id);
  else if (/^\d+$/.test(String(team.cc_league_id || ''))) club = String(team.cc_league_id);
  else if (scout && /^\d+$/.test(String(scout.scorecard_club_id || ''))) club = String(scout.scorecard_club_id);
  else if (code === DDCL_CODE) club = DDCL_CLUB_ID;
  if (fromCc) {
    const clubQuery = club ? `&clubId=${encodeURIComponent(club)}` : '';
    return `https://cricclubs.com/${encodeURIComponent(code)}/fullScorecard.do?matchId=${encodeURIComponent(fromCc)}${clubQuery}`;
  }
  if (display && club) {
    return `https://cricclubs.com/${encodeURIComponent(code)}/fullScorecard.do?matchId=${encodeURIComponent(display)}&clubId=${encodeURIComponent(club)}`;
  }
  return `https://cricclubs.com/${encodeURIComponent(code)}/results/${encodeURIComponent(id)}`;
}

test('scorecard urls use fullScorecard for numeric ids and DDCL display match ids', () => {
  const byTeam = new Map(first.model.scouting.teams.map((team) => [team.team_id, team]));
  const full = new Set();
  const hashed = new Set();
  for (const snap of first.snapshots) {
    if (snap.view !== 'self' || !snap.payload.results.length) continue;
    const team = byTeam.get(snap.team_id);
    assert.ok(team, snap.team_id);
    assert.ok('cc_league_id' in team);
    assert.ok('league_club_id' in team);
    for (const match of snap.payload.results) {
      const scout = team.matches.find((row) => row.match_id === match.match_id);
      const url = expectedScorecardUrl(team, scout, match.cc_match_id);
      assert.equal(match.scorecard_url, url, `${team.league_code} ${match.cc_match_id}`);
      if (url.includes('fullScorecard.do')) full.add(team.league_code);
      else hashed.add(team.league_code);
      if (team.league_code !== DDCL_CODE) assert.equal(url.includes(DDCL_CLUB_ID), false, url);
    }
  }
  assert.equal(full.has(DDCL_CODE), true);
  assert.ok([...hashed].every((code) => code === DDCL_CODE));
  for (const code of ['SrcaUsa', 'nacltennisballcricket', 'MountainHouseTracyCricketAssociationMTCA']) {
    assert.equal(full.has(code), true, code);
    assert.equal(hashed.has(code), false, code);
  }
  const known = first.snapshots
    .filter((snap) => snap.view === 'self')
    .flatMap((snap) => snap.payload.results)
    .find((match) => match.cc_match_id === 'fXYwISd9Yq9bJlwznGVVwA');
  assert.equal(
    known && known.scorecard_url,
    'https://cricclubs.com/DublinandDanvilleCricketLeague/fullScorecard.do?matchId=1453&clubId=1091324'
  );
  const sample = (code) => first.model.scouting.teams.find((team) => team.league_code === code);
  assert.equal(sample(DDCL_CODE).cc_league_id, '6TN65Mv_isi6tnHzWbYQUA');
  assert.equal(sample(DDCL_CODE).league_club_id, null);
  assert.equal(sample('SrcaUsa').cc_league_id, '3899');
  assert.equal(sample('SrcaUsa').league_club_id, '3899');
  assert.equal(sample('nacltennisballcricket').league_club_id, '27594');
  assert.equal(sample('nacltennisballcricket').cc_league_id, '27594');
  assert.equal(sample('MountainHouseTracyCricketAssociationMTCA').league_club_id, '14653');
  assert.equal(sample('MountainHouseTracyCricketAssociationMTCA').cc_league_id, '14653');
  const legacySources = first.model.records.matches.filter((match) => match.source_url && match.source_url.includes('viewScorecard.do'));
  assert.ok(legacySources.length > 0);
  assert.ok(legacySources.every((match) => !match.source_url.includes(DDCL_CLUB_ID)));
  const ddclMatch = first.model.records.matches.find((match) => match.cc_match_id === 'fXYwISd9Yq9bJlwznGVVwA');
  assert.equal(
    ddclMatch && ddclMatch.source_url,
    'https://cricclubs.com/DublinandDanvilleCricketLeague/fullScorecard.do?matchId=1453&clubId=1091324'
  );
});

test('results carry innings logos, batting order, and scorecard urls', () => {
  const chhavasLogo = 'https://media.cricclubs.com/documentsRep/teamLogos/b58e53fa-5031-4279-870b-af5a75971dcb.png';
  const season = snap('Chhavas', 'DDCL Fall 2026');
  const overview = season.payload.overview;
  let conceded = 0;
  let bowlingInnings = 0;
  let scored = 0;
  let fullCards = 0;
  for (const match of season.payload.results) {
    assert.match(
      match.scorecard_url,
      /^https:\/\/cricclubs\.com\/DublinandDanvilleCricketLeague\/(?:fullScorecard\.do\?matchId=\d+&clubId=1091324|results\/[^/]+)$/
    );
    if (match.scorecard_url.includes('fullScorecard.do?matchId=')) fullCards += 1;
    assert.equal(/^\d+$/.test(String(match.cc_match_id)), false);
    assert.equal(/^legacy-\d+$/.test(String(match.cc_match_id)), false);
    assert.ok(match.batted_first === true || match.batted_first === false || match.batted_first === null);
    assert.ok(match.opponent_logo === null || /^https:\/\/(media|static)\.cricclubs\.com\//.test(match.opponent_logo));
    if (match.forfeit) {
      assert.deepEqual(match.innings, []);
      continue;
    }
    if (!match.innings.length) continue;
    scored += 1;
    if (match.innings.length >= 2 && match.batted_first === true) assert.equal(match.innings[0].team, 'Chhavas');
    if (match.innings.length >= 2 && match.batted_first === false) assert.notEqual(match.innings[0].team, 'Chhavas');
    for (const inn of match.innings) {
      assert.equal(typeof inn.team, 'string');
      assert.ok(inn.team.length > 0);
      assert.equal(typeof inn.runs, 'number');
      assert.equal(typeof inn.wickets, 'number');
      assert.equal(typeof inn.overs, 'string');
      assert.ok(inn.logo === null || /^https:\/\/(media|static)\.cricclubs\.com\//.test(inn.logo));
      if (inn.team === 'Chhavas') assert.equal(inn.logo, chhavasLogo);
      else {
        conceded += inn.runs;
        bowlingInnings += 1;
      }
    }
  }
  assert.ok(scored > 0);
  assert.ok(fullCards > 0);
  assert.equal(overview.runs_conceded, conceded);
  assert.equal(overview.bowling_innings, bowlingInnings);
  assert.ok(overview.bowling_innings > 0);
  assert.ok(overview.runs_conceded > overview.extras_conceded);
  assert.notEqual(overview.runs_conceded, overview.extras_conceded);
  assert.equal(
    overview.avg_runs_conceded,
    Math.round((overview.runs_conceded / overview.bowling_innings) * 10000) / 10000
  );
  for (const key of ['batting_first', 'chasing', 'won_toss', 'lost_toss']) {
    const row = overview[key];
    assert.equal(typeof row.played, 'number', key);
    assert.equal(typeof row.won, 'number', key);
    assert.ok(row.won <= row.played, key);
    assert.ok(row.rate === null || (typeof row.rate === 'number' && row.rate >= 0 && row.rate <= 1), key);
  }
  const decisive = season.payload.results.filter((match) => match.result_type === 'win' || match.result_type === 'tie').length;
  assert.ok(overview.won_toss.played + overview.lost_toss.played <= decisive);
  assert.equal(typeof overview.extras_conceded, 'number');
  assert.equal(typeof overview.runs_scored, 'number');
  assert.equal(typeof overview.wickets_lost, 'number');

  const forfeits = first.snapshots.flatMap((row) => row.payload.results).filter((match) => match.forfeit);
  assert.ok(forfeits.length >= 1);
  assert.ok(forfeits.every((match) => Array.isArray(match.innings) && match.innings.length === 0));

  const innings = first.snapshots
    .filter((row) => row.view === 'self')
    .flatMap((row) => row.payload.results)
    .flatMap((match) => match.innings);
  assert.ok(innings.some((inn) => inn.logo === chhavasLogo && inn.team === 'Chhavas'));
  assert.ok(innings.some((inn) => inn.logo === null && inn.team));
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
