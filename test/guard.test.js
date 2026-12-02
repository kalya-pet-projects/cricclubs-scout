const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scout-guard-'));
process.env.DATA_DIR = dir;
const store = require('../lib/store');
const ingest = require('../lib/ingest');
const guard = require('../lib/guard');

const CODE = 'DublinandDanvilleCricketLeague';
const SEASON = { id: 'fall2026', key: 'current', name: 'DDCL Fall 2026', year: 2026, startDate: '09/01/2026' };

function leagueRoot(root) {
  return path.join(root, 'leagues', 'dublinanddanvillecricketleague');
}
function rankingsPath(root) {
  return path.join(leagueRoot(root), 'rankings', 'ddcl-fall-2026.json');
}
function resultsPath(root) {
  return path.join(leagueRoot(root), 'results', 'ddcl-fall-2026.json');
}
function teamPath(root) {
  return path.join(leagueRoot(root), 'teams', 'bay-area-falcons.json');
}
function fingerprint(root) {
  const out = [];
  const walk = d => {
    if (!fs.existsSync(d)) return;
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, ent.name);
      if (ent.isDirectory()) walk(p);
      else out.push(path.relative(root, p) + '\0' + fs.readFileSync(p).toString('base64'));
    }
  };
  walk(root);
  out.sort();
  return out.join('\n');
}
function players(n, teamCount) {
  return Array.from({ length: n }, (_, i) => ({
    playerId: 'p' + i,
    name: 'Player ' + i,
    team: 'Team ' + (i % teamCount),
    matches: 1,
    batting: 1,
    bowling: 0,
    fielding: 0,
    other: 0,
    mom: 0,
    total: n - i
  }));
}
function writeState(root, { playerCount, rankingTeams, leagueTeams, seasonTeams, scoredMatches, teamMatches }) {
  const teams = Array.from({ length: leagueTeams }, (_, i) => 'Team ' + i);
  const seasonTeamMap = {};
  for (let i = 0; i < seasonTeams; i++) seasonTeamMap['Team ' + i] = 'tid' + i;
  const league = {
    code: CODE,
    id: 'league1',
    name: 'DDCL',
    checkedAt: '2026-11-18T00:00:00.000Z',
    seasons: { current: { ...SEASON, teams: seasonTeamMap } },
    teams,
    logos: {}
  };
  store.setStore(root);
  store.writeLeague(league);
  ingest.writeSeason(CODE, 'rankings', SEASON, {
    season: { key: SEASON.key, id: SEASON.id, name: SEASON.name },
    fetchedAt: '2026-11-18T00:00:00.000Z',
    source: 'https://example.test/rankings',
    perTeam: true,
    players: players(playerCount, rankingTeams)
  });
  const matches = Array.from({ length: scoredMatches }, (_, i) => ({
    matchId: 'm' + i,
    date: '2026-10-01',
    teams: ['Team 0', 'Team 1'],
    teamIds: ['tid0', 'tid1'],
    result: 'Team 0 won'
  }));
  ingest.writeSeason(CODE, 'results', SEASON, {
    season: { key: SEASON.key, id: SEASON.id, name: SEASON.name },
    fetchedAt: '2026-11-18T00:00:00.000Z',
    source: 'https://example.test/results',
    total: scoredMatches,
    matches,
    items: matches
  });
  const matchIds = Array.from({ length: teamMatches }, (_, i) => 'm' + i);
  store.writeTeam(CODE, 'Bay Area Falcons', {
    team: 'Bay Area Falcons',
    league: CODE,
    series: { [SEASON.id]: { name: SEASON.name, scrapedAt: '2026-11-18T00:00:00.000Z', matchIds } },
    matches: Object.fromEntries(matchIds.map(id => [id, { id, date: '2026-10-01' }]))
  });
}
function freshStore() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'scout-guard-case-'));
  assert.ok(root.startsWith(os.tmpdir()));
  store.setStore(root);
  return root;
}
const GOOD = { playerCount: 435, rankingTeams: 18, leagueTeams: 18, seasonTeams: 18, scoredMatches: 94, teamMatches: 10 };

test('a 435 to 53 rankings regression is rejected and the stored snapshot stays intact', async () => {
  const root = freshStore();
  writeState(root, GOOD);
  const before = fingerprint(root);
  await assert.rejects(
    () => guard.withStaging(store, async () => {
      writeState(store.STORE, { ...GOOD, playerCount: 53, rankingTeams: 2, leagueTeams: 2, seasonTeams: 2, scoredMatches: 10, teamMatches: 1 });
    }),
    err => {
      assert.equal(err.name, 'GuardError');
      assert.match(err.message, /Partial-scan guard rejected this run/);
      assert.match(err.message, /Existing stored data was left unchanged/);
      assert.match(err.message, /rankings players for DDCL Fall 2026: expected at least 392 \(90% of 435\), got 53/);
      assert.match(err.message, /team count for DDCL Fall 2026: expected at least 18, got 2/);
      assert.match(err.message, /scored matches for DDCL Fall 2026: expected at least 94, got 10/);
      assert.match(err.message, /scored matches for Bay Area Falcons \/ DDCL Fall 2026: expected at least 10, got 1/);
      return true;
    }
  );
  assert.equal(fingerprint(root), before);
  assert.equal(JSON.parse(fs.readFileSync(rankingsPath(root), 'utf8')).players.length, 435);
  assert.equal(JSON.parse(fs.readFileSync(teamPath(root), 'utf8')).series[SEASON.id].matchIds.length, 10);
});

test('rankings player count alone blocks a drop below 90 percent', async () => {
  const root = freshStore();
  writeState(root, GOOD);
  const before = fingerprint(root);
  await assert.rejects(
    () => guard.withStaging(store, async () => writeState(store.STORE, { ...GOOD, playerCount: 53 })),
    /rankings players for DDCL Fall 2026: expected at least 392 \(90% of 435\), got 53/
  );
  assert.equal(fingerprint(root), before);
});

test('a rankings count at the 90 percent floor is promoted and just below it is not', async () => {
  const pass = freshStore();
  writeState(pass, GOOD);
  await guard.withStaging(store, async () => writeState(store.STORE, { ...GOOD, playerCount: 392 }));
  assert.equal(JSON.parse(fs.readFileSync(rankingsPath(pass), 'utf8')).players.length, 392);

  const fail = freshStore();
  writeState(fail, GOOD);
  const before = fingerprint(fail);
  await assert.rejects(
    () => guard.withStaging(store, async () => writeState(store.STORE, { ...GOOD, playerCount: 391 })),
    /expected at least 392 \(90% of 435\), got 391/
  );
  assert.equal(fingerprint(fail), before);
});

test('rankings that cover fewer teams are rejected when the league team list is unchanged', async () => {
  const root = freshStore();
  writeState(root, GOOD);
  const before = fingerprint(root);
  await assert.rejects(
    () => guard.withStaging(store, async () => writeState(store.STORE, { ...GOOD, rankingTeams: 2 })),
    /rankings team count for DDCL Fall 2026: expected at least 18, got 2/
  );
  assert.equal(fingerprint(root), before);
  assert.equal(JSON.parse(fs.readFileSync(rankingsPath(root), 'utf8')).players.length, 435);
});

test('a drop in team count is rejected when rankings player count holds', async () => {
  const root = freshStore();
  writeState(root, GOOD);
  const before = fingerprint(root);
  await assert.rejects(
    () => guard.withStaging(store, async () => writeState(store.STORE, { ...GOOD, rankingTeams: 2, leagueTeams: 2, seasonTeams: 2 })),
    /team count for DDCL Fall 2026: expected at least 18, got 2/
  );
  assert.equal(fingerprint(root), before);
  assert.equal(JSON.parse(fs.readFileSync(rankingsPath(root), 'utf8')).players.length, 435);
});

test('a drop in scored matches for the same season is rejected', async () => {
  const root = freshStore();
  writeState(root, GOOD);
  const before = fingerprint(root);
  await assert.rejects(
    () => guard.withStaging(store, async () => writeState(store.STORE, { ...GOOD, scoredMatches: 50 })),
    /scored matches for DDCL Fall 2026: expected at least 94, got 50/
  );
  assert.equal(fingerprint(root), before);
  assert.equal(JSON.parse(fs.readFileSync(resultsPath(root), 'utf8')).matches.length, 94);
});

test('a failed team attempt does not clobber saved team data or rankings', async () => {
  const root = freshStore();
  writeState(root, GOOD);
  const before = fingerprint(root);
  await assert.rejects(
    () => guard.withStaging(store, async () => {
      writeState(store.STORE, { ...GOOD, teamMatches: 1, playerCount: 53, rankingTeams: 2 });
      throw new Error('team attempt failed');
    }),
    /team attempt failed/
  );
  assert.equal(fingerprint(root), before);
  assert.equal(JSON.parse(fs.readFileSync(rankingsPath(root), 'utf8')).players.length, 435);
  assert.equal(JSON.parse(fs.readFileSync(teamPath(root), 'utf8')).series[SEASON.id].matchIds.length, 10);
});

test('incremental growth promotes rankings, matches, and team data', async () => {
  const root = freshStore();
  writeState(root, GOOD);
  await guard.withStaging(store, async () => {
    writeState(store.STORE, { ...GOOD, playerCount: 440, scoredMatches: 97, teamMatches: 12 });
  });
  assert.equal(JSON.parse(fs.readFileSync(rankingsPath(root), 'utf8')).players.length, 440);
  assert.equal(JSON.parse(fs.readFileSync(resultsPath(root), 'utf8')).matches.length, 97);
  assert.equal(JSON.parse(fs.readFileSync(teamPath(root), 'utf8')).series[SEASON.id].matchIds.length, 12);
});

test('an unchanged rescan promotes without a false shrink failure', async () => {
  const root = freshStore();
  writeState(root, GOOD);
  await guard.withStaging(store, async () => writeState(store.STORE, GOOD));
  assert.equal(JSON.parse(fs.readFileSync(rankingsPath(root), 'utf8')).players.length, 435);
  assert.equal(JSON.parse(fs.readFileSync(resultsPath(root), 'utf8')).matches.length, 94);
});

test('a first scan with no prior snapshot promotes', async () => {
  const root = freshStore();
  assert.equal(fs.existsSync(rankingsPath(root)), false);
  await guard.withStaging(store, async () => writeState(store.STORE, GOOD));
  assert.equal(JSON.parse(fs.readFileSync(rankingsPath(root), 'utf8')).players.length, 435);
  assert.equal(JSON.parse(fs.readFileSync(resultsPath(root), 'utf8')).matches.length, 94);
  assert.equal(store.readLeague(CODE).teams.length, 18);
});

test('a fresh store directory that does not exist yet is created on promotion', async () => {
  const root = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'scout-guard-missing-')), 'store');
  assert.ok(root.startsWith(os.tmpdir()));
  assert.equal(fs.existsSync(root), false);
  store.setStore(root);
  await guard.withStaging(store, async () => writeState(store.STORE, GOOD));
  assert.equal(fs.existsSync(root), true);
  assert.equal(store.STORE, root);
  assert.equal(JSON.parse(fs.readFileSync(rankingsPath(root), 'utf8')).players.length, 435);
  assert.equal(JSON.parse(fs.readFileSync(resultsPath(root), 'utf8')).matches.length, 94);
  assert.equal(store.readLeague(CODE).teams.length, 18);
});

test('--allow-shrink promotes an intentional reduction', async () => {
  const root = freshStore();
  writeState(root, GOOD);
  await guard.withStaging(store, async () => {
    writeState(store.STORE, { ...GOOD, playerCount: 53, rankingTeams: 2, leagueTeams: 2, seasonTeams: 2, scoredMatches: 10, teamMatches: 1 });
  }, { allowShrink: true });
  assert.equal(JSON.parse(fs.readFileSync(rankingsPath(root), 'utf8')).players.length, 53);
  assert.equal(JSON.parse(fs.readFileSync(resultsPath(root), 'utf8')).matches.length, 10);
  assert.equal(JSON.parse(fs.readFileSync(teamPath(root), 'utf8')).series[SEASON.id].matchIds.length, 1);
});

test('allow-shrink is opt-in from the CLI flag or ALLOW_SHRINK', () => {
  assert.equal(guard.allowShrinkFrom(['node', 'cli.js', 'weekly'], {}), false);
  assert.equal(guard.allowShrinkFrom(['node', 'cli.js', 'scan', CODE, 'Bay Area Falcons', '--allow-shrink'], {}), true);
  assert.equal(guard.allowShrinkFrom(['node', 'cli.js', 'weekly'], { ALLOW_SHRINK: '1' }), true);
  assert.equal(guard.allowShrinkFrom(['node', 'cli.js', 'weekly'], { ALLOW_SHRINK: '0' }), false);
});

test('the scanner CLI guards promotion and the workflow will not commit a rejected run', () => {
  const cli = fs.readFileSync(path.join(__dirname, '..', 'cli.js'), 'utf8');
  assert.match(cli, /guard\.withStaging\(store/);
  assert.match(cli, /--allow-shrink/);
  assert.match(cli, /ALLOW_SHRINK/);
  const yml = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'scan.yml'), 'utf8');
  assert.match(yml, /steps\.run\.outputs\.code == '0'/);
  assert.match(yml, /#\s+schedule:/);
  assert.doesNotMatch(yml, /^ {2}schedule:/m);
});
