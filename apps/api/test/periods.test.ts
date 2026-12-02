import assert from 'node:assert/strict';
import test from 'node:test';
import { InMemoryStore } from '../src/store/memory.ts';
import { isBothPeriod, orderPeriods } from '../src/store/periods.ts';
import type { DossierSnapshot, TeamView } from '../src/types.ts';
import { MARKER, auth, claims, createFixture, hasKey } from '../testing/fixture.ts';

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
  store.addTeam({ id: 'chhavas', league_id: 'ddcl', name: 'Chhavas' });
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
  store.addTeam({ id: 'chhavas', league_id: 'ddcl', name: 'Chhavas' });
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
  assert.equal(selfRes.headers.get('cache-control'), 'private, max-age=300');
  assert.equal(opponentRes.headers.get('cache-control'), 'private, max-age=300');
  assert.equal(selfRes.headers.get('vary'), 'Authorization, Origin');
  assert.equal(selfRes.headers.get('etag'), '"v4:chhavas:last5:self"');
  assert.equal(opponentRes.headers.get('etag'), '"v4:chhavas:last5:opponent"');

  const self = await body(selfRes);
  const opponent = await body(opponentRes);
  assert.deepEqual(self.team, { id: 'chhavas', name: 'Chhavas', league_id: 'ddcl', league_name: 'DDCL' });
  assert.deepEqual(opponent.team, self.team);
  assert.deepEqual(self.periods, ['last5', ...SEASONS]);
  assert.deepEqual(opponent.periods, ['last5', ...SEASONS]);
  assert.equal(JSON.stringify(self.periods).toLowerCase().includes('both'), false);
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
  assert.equal(season.headers.get('etag'), '"v4:chhavas:DDCL Fall 2026:self"');
  assert.equal((await body(season)).period, 'DDCL Fall 2026');

  for (const period of ['Both', 'both', 'Both seasons', 'both-seasons']) {
    const rejected = await app.request(`/api/teams/chhavas/dossier?period=${encodeURIComponent(period)}`, {
      headers: auth('self'),
    });
    assert.equal(rejected.status, 400, period);
    assert.deepEqual(await rejected.json(), { error: 'invalid_period' });
  }

  const cached = await app.request('/api/teams/chhavas/dossier', {
    headers: auth('self', { 'if-none-match': '"v4:chhavas:last5:self"' }),
  });
  assert.equal(cached.status, 304);
  assert.equal(cached.headers.get('cache-control'), 'private, max-age=300');
  assert.equal(await cached.text(), '');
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
