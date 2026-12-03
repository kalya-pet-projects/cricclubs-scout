import assert from 'node:assert/strict';
import test from 'node:test';
import { InMemoryStore } from '../src/store/memory.ts';
import { isBothPeriod, orderPeriods } from '../src/store/periods.ts';
import type { DossierSnapshot, TeamView } from '../src/types.ts';
import { MARKER, auth, claims, createFixture, dossierEtag, hasKey } from '../testing/fixture.ts';

const SEASONS = ['DDCL Fall 2026', 'DDCL Summer 26', 'DDCL Spring 2026'] as const;

test('orderPeriods puts last5 first, seasons most recent first, and drops Both', () => {
  assert.equal(isBothPeriod('Both'), true);
  assert.equal(isBothPeriod('both'), true);
  assert.equal(isBothPeriod('Both seasons'), true);
  assert.equal(isBothPeriod('both-seasons'), true);
  assert.equal(isBothPeriod('DDCL Fall 2026'), false);
  assert.deepEqual(
    orderPeriods(['Both', 'DDCL Spring 2026', 'both seasons', 'DDCL Summer 26', 'last5', 'DDCL Fall 2026', 'last5', 'BOTH']),
    ['last5', 'DDCL Fall 2026', 'DDCL Summer 26', 'DDCL Spring 2026'],
  );
});

test('InMemoryStore lists periods per view and prefers the view-specific snapshot', async () => {
  const store = new InMemoryStore();
  store.addLeague({ id: 'ddcl', name: 'DDCL' });
  store.addTeam({ id: 'chhavas', league_id: 'ddcl', name: 'Chhavas', logo: null });
  for (const view of ['self', 'opponent'] as const) {
    store.putSnapshot(row('last5', view, 2));
    store.putSnapshot(row('last5', view, 9));
    for (const period of SEASONS) store.putSnapshot(row(period, view, 1));
    store.putSnapshot(row('Both', view, 1));
    store.putSnapshot(row('both seasons', view, 1));
  }
  store.putSnapshot(row('NACL 2024', 'self', 1));
  store.putSnapshot(shared('last5'));

  assert.deepEqual(await store.listPeriods('chhavas', 'opponent'), ['last5', ...SEASONS]);
  assert.deepEqual(await store.listPeriods('chhavas', 'self'), ['last5', ...SEASONS, 'NACL 2024']);
  assert.deepEqual(await store.listPeriods('other', 'self'), []);

  const self = await store.getSnapshot('chhavas', 'last5', 'self');
  const opponent = await store.getSnapshot('chhavas', 'last5', 'opponent');
  assert.equal(self?.version, 9);
  assert.equal(self?.view, 'self');
  assert.equal(self?.payload.our_strength, MARKER.strength);
  assert.equal(self?.payload.how_to_beat_them, undefined);
  assert.equal(opponent?.payload.how_to_beat_them, MARKER.beat);
  assert.equal(opponent?.payload.our_strength, undefined);
  assert.equal((await store.getSnapshot('chhavas', 'DDCL Fall 2026', 'opponent'))?.period, 'DDCL Fall 2026');
});

test('dossier returns team metadata, ordered periods, and keeps R13 plus cache headers', async () => {
  const { app, store, token } = createFixture();
  store.addLeague({ id: 'ddcl', name: 'DDCL' });
  store.addTeam({
    id: 'chhavas',
    league_id: 'ddcl',
    name: 'Chhavas',
    logo: 'https://media.cricclubs.com/documentsRep/teamLogos/chhavas.png',
  });
  for (const view of ['self', 'opponent'] as const) {
    store.putSnapshot(row('last5', view, 4));
    for (const period of SEASONS) store.putSnapshot(row(period, view, 4));
    store.putSnapshot(row('Both', view, 4));
  }
  token('self', claims({ sub: 'player-1', tagged_team_ids: ['chhavas'] }));
  token('opponent', claims({ sub: 'player-2', grants: [{ league: 'ddcl', team: '', scope: 'league' }] }));

  const selfRes = await app.request('/api/teams/chhavas/dossier?view=opponent', { headers: auth('self') });
  const opponentRes = await app.request('/api/teams/chhavas/dossier?view=self', { headers: auth('opponent') });
  assert.equal(selfRes.status, 200);
  assert.equal(opponentRes.status, 200);
  const listed = ['last5', ...SEASONS];
  assert.equal(selfRes.headers.get('cache-control'), 'private, max-age=300');
  assert.equal(opponentRes.headers.get('cache-control'), 'private, max-age=300');
  assert.equal(selfRes.headers.get('vary'), 'Authorization, Origin');
  assert.equal(selfRes.headers.get('etag'), dossierEtag(4, 'chhavas', 'last5', 'self', listed));
  assert.equal(opponentRes.headers.get('etag'), dossierEtag(4, 'chhavas', 'last5', 'opponent', listed));
  assert.notEqual(selfRes.headers.get('etag'), opponentRes.headers.get('etag'));
  assert.match(selfRes.headers.get('etag') ?? '', /^"r8:v4:chhavas:last5:self:[0-9a-f]{32}"$/);

  const self = await body(selfRes);
  const opponent = await body(opponentRes);
  assert.deepEqual(self.team, {
    id: 'chhavas',
    name: 'Chhavas',
    logo: 'https://media.cricclubs.com/documentsRep/teamLogos/chhavas.png',
    league_id: 'ddcl',
    league_name: 'DDCL',
  });
  assert.deepEqual(opponent.team, self.team);
  assert.deepEqual(self.periods, ['last5', ...SEASONS]);
  assert.deepEqual(opponent.periods, ['last5', ...SEASONS]);
  assert.equal(JSON.stringify(self.periods).toLowerCase().includes('both'), false);
  assert.equal(self.scanned_at, null);
  assert.equal(opponent.scanned_at, null);
  assert.equal(self.view, 'self');
  assert.equal(self.our_strength, MARKER.strength);
  assert.equal(hasKey(self, 'how_to_beat_them'), false);
  assert.equal(opponent.view, 'opponent');
  assert.equal(opponent.how_to_beat_them, MARKER.beat);
  assert.equal(hasKey(opponent, 'our_strength'), false);
  assert.equal(hasKey(opponent, 'our_weakness'), false);
  assert.equal(hasKey(opponent, 'prepare_next_match'), false);

  const season = await app.request(`/api/teams/chhavas/dossier?period=${encodeURIComponent('DDCL Fall 2026')}`, {
    headers: auth('self'),
  });
  assert.equal(season.status, 200);
  assert.equal(season.headers.get('etag'), dossierEtag(4, 'chhavas', 'DDCL Fall 2026', 'self', listed));
  assert.match(season.headers.get('etag') ?? '', /^"[!#-\x7E]+"$/);
  assert.equal((await body(season)).period, 'DDCL Fall 2026');

  for (const period of ['Both', 'both', 'Both seasons', 'both-seasons']) {
    const rejected = await app.request(`/api/teams/chhavas/dossier?period=${encodeURIComponent(period)}`, {
      headers: auth('self'),
    });
    assert.equal(rejected.status, 400, period);
    assert.deepEqual(await rejected.json(), { error: 'invalid_period' });
  }

  const cached = await app.request('/api/teams/chhavas/dossier', {
    headers: auth('self', { 'if-none-match': selfRes.headers.get('etag') ?? '' }),
  });
  assert.equal(cached.status, 304);
  assert.equal(cached.headers.get('etag'), selfRes.headers.get('etag'));
  assert.equal(cached.headers.get('cache-control'), 'private, max-age=300');
  assert.equal(await cached.text(), '');
});

test('dossier etag changes when periods change and the snapshot version does not', async () => {
  const { app, store, token } = createFixture();
  store.addLeague({ id: 'ddcl', name: 'DDCL' });
  store.addTeam({ id: 'chhavas', league_id: 'ddcl', name: 'Chhavas', logo: null });
  for (const view of ['self', 'opponent'] as const) {
    store.putSnapshot(row('last5', view, 4));
    store.putSnapshot(row('DDCL Fall 2026', view, 4));
  }
  token('self', claims({ sub: 'player-1', tagged_team_ids: ['chhavas'] }));
  token('opponent', claims({ sub: 'player-2', grants: [{ league: 'ddcl', team: '', scope: 'league' }] }));

  const first = await app.request('/api/teams/chhavas/dossier', { headers: auth('self') });
  const opponent = await app.request('/api/teams/chhavas/dossier?view=self', { headers: auth('opponent') });
  assert.equal(first.status, 200);
  assert.equal(opponent.status, 200);
  const firstTag = first.headers.get('etag');
  const opponentTag = opponent.headers.get('etag');
  const firstBody = await body(first);
  assert.equal(firstBody.version, 4);
  assert.deepEqual(firstBody.periods, ['last5', 'DDCL Fall 2026']);
  assert.deepEqual((await body(opponent)).periods, ['last5', 'DDCL Fall 2026']);
  assert.match(firstTag ?? '', /^"r8:v4:chhavas:last5:self:[0-9a-f]{32}"$/);
  assert.match(opponentTag ?? '', /^"r8:v4:chhavas:last5:opponent:[0-9a-f]{32}"$/);
  assert.notEqual(firstTag, opponentTag);
  assert.equal(first.headers.get('cache-control'), 'private, max-age=300');
  assert.equal(first.headers.get('vary'), 'Authorization, Origin');

  const legacy = await app.request('/api/teams/chhavas/dossier', {
    headers: auth('self', { 'if-none-match': '"v4:chhavas:last5:self"' }),
  });
  assert.equal(legacy.status, 200);
  assert.deepEqual((await body(legacy)).periods, ['last5', 'DDCL Fall 2026']);

  const fresh = await app.request('/api/teams/chhavas/dossier', {
    headers: auth('self', { 'if-none-match': firstTag ?? '' }),
  });
  assert.equal(fresh.status, 304);
  assert.equal(fresh.headers.get('etag'), firstTag);
  assert.equal(fresh.headers.get('cache-control'), 'private, max-age=300');
  assert.equal(await fresh.text(), '');

  store.putSnapshot(row('DDCL Spring 2027', 'self', 1));

  const stale = await app.request('/api/teams/chhavas/dossier', {
    headers: auth('self', { 'if-none-match': firstTag ?? '' }),
  });
  assert.equal(stale.status, 200);
  assert.equal(stale.headers.get('cache-control'), 'private, max-age=300');
  assert.equal(stale.headers.get('vary'), 'Authorization, Origin');
  const nextTag = stale.headers.get('etag');
  const staleBody = await body(stale);
  assert.equal(staleBody.version, 4);
  assert.equal(staleBody.period, 'last5');
  assert.deepEqual(staleBody.periods, ['last5', 'DDCL Spring 2027', 'DDCL Fall 2026']);
  assert.notEqual(nextTag, firstTag);
  assert.match(nextTag ?? '', /^"[!#-\x7E]+"$/);

  const current = await app.request('/api/teams/chhavas/dossier', {
    headers: auth('self', { 'if-none-match': nextTag ?? '' }),
  });
  assert.equal(current.status, 304);
  assert.equal(current.headers.get('etag'), nextTag);
  assert.equal(await current.text(), '');

  const opponentAgain = await app.request('/api/teams/chhavas/dossier', {
    headers: auth('opponent', { 'if-none-match': opponentTag ?? '' }),
  });
  assert.equal(opponentAgain.status, 304);
  assert.equal(opponentAgain.headers.get('etag'), opponentTag);
  assert.notEqual(opponentTag, nextTag);
});

test('dossier scanned_at is the snapshot generated_at, or null when it is missing', async () => {
  const { app, store, token } = createFixture();
  store.addLeague({ id: 'ddcl', name: 'DDCL' });
  store.addTeam({ id: 'chhavas', league_id: 'ddcl', name: 'Chhavas', logo: null });
  token('self', claims({ sub: 'player-1', tagged_team_ids: ['chhavas'] }));
  store.putSnapshot({ ...row('last5', 'self', 4), generated_at: '2026-11-01T12:00:00-08:00' });

  const stamped = await app.request('/api/teams/chhavas/dossier', { headers: auth('self') });
  assert.equal(stamped.status, 200);
  assert.equal((await body(stamped)).scanned_at, '2026-11-01T20:00:00.000Z');

  store.putSnapshot({ ...row('last5', 'self', 4), generated_at: 'not-a-date' });
  const blank = await app.request('/api/teams/chhavas/dossier', { headers: auth('self') });
  assert.equal(blank.status, 200);
  assert.equal((await body(blank)).scanned_at, null);

  store.putSnapshot(row('last5', 'self', 4));
  const missing = await app.request('/api/teams/chhavas/dossier', { headers: auth('self') });
  assert.equal((await body(missing)).scanned_at, null);
});

function row(period: string, view: TeamView, version: number): DossierSnapshot {
  return {
    team_id: 'chhavas',
    period,
    view,
    version,
    payload: view === 'self'
      ? {
          overview: { matches: 4, wins: 3, losses: 1 },
          our_strength: MARKER.strength,
          our_weakness: MARKER.weakness,
          prepare_next_match: MARKER.prepare,
        }
      : {
          overview: { matches: 4, wins: 3, losses: 1 },
          how_to_beat_them: MARKER.beat,
        },
  };
}

function shared(period: string): DossierSnapshot {
  return {
    team_id: 'chhavas',
    period,
    version: 1,
    payload: {
      overview: { matches: 1 },
      our_strength: 'SHARED',
      how_to_beat_them: 'SHARED_BEAT',
    },
  };
}

async function body(res: Response): Promise<Record<string, unknown>> {
  return (await res.json()) as Record<string, unknown>;
}
