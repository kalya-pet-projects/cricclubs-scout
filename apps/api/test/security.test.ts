import assert from 'node:assert/strict';
import test from 'node:test';
import { InMemoryStore } from '../src/store/memory.ts';
import { createApp } from '../src/app.ts';
import type { TokenVerifier } from '../src/auth/jwt.ts';
import type { AccessClaims } from '../src/types.ts';
import { MARKER, SEEDED_PERIODS, auth, claims, createFixture, dossierEtag, hasKey, seedWorld, user, type Fixture } from '../testing/fixture.ts';

function world(): Fixture {
  const fx = createFixture();
  seedWorld(fx.store);
  return fx;
}

async function bodyOf(res: Response): Promise<Record<string, unknown>> {
  return (await res.json()) as Record<string, unknown>;
}

test('GET /health needs no token', async () => {
  const { app } = createFixture();
  const res = await app.request('/health');
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, service: 'cricscout-api' });
});

test('missing or unknown tokens are 401 and scouting does not require a user row', async () => {
  const { app } = world();
  const open = await app.request('/api/teams/dabangg/dossier');
  assert.equal(open.status, 401);
  assert.deepEqual(await open.json(), { error: 'unauthorized' });

  const reads = { users: 0 };
  const counting = new InMemoryStore();
  seedWorld(counting);
  const original = counting.getUser.bind(counting);
  counting.getUser = async (id) => {
    reads.users += 1;
    return original(id);
  };
  const tokens = new Map<string, AccessClaims>();
  const verify: TokenVerifier = async (raw) => {
    const found = tokens.get(raw);
    if (!found) throw new Error('unknown token');
    return found;
  };
  tokens.set('hot', claims({ sub: 'ghost', tagged_team_ids: ['dabangg'] }));
  const hot = createApp({ store: counting, verify });
  const res = await hot.request('/api/teams/dabangg/dossier', { headers: auth('hot') });
  assert.equal(res.status, 200);
  assert.equal((await bodyOf(res)).view, 'self');
  assert.equal(reads.users, 0);
});

test('tagged player dossier is self and ignores ?view=opponent', async () => {
  const { app, token } = world();
  token('tagged', claims({ sub: 'player-1', tagged_team_ids: ['dabangg'], grants: [{ league: 'srca', team: '', scope: 'league' }] }));

  for (const path of ['/api/teams/dabangg/dossier', '/api/teams/dabangg/dossier?view=opponent', '/api/teams/dabangg/dossier?view=self']) {
    const res = await app.request(path, { headers: auth('tagged') });
    assert.equal(res.status, 200, path);
    const body = await bodyOf(res);
    assert.equal(body.view, 'self');
    assert.equal(body.our_strength, MARKER.strength);
    assert.equal(body.our_weakness, MARKER.weakness);
    assert.equal(body.prepare_next_match, MARKER.prepare);
    assert.equal(body.overview && typeof body.overview, 'object');
    assert.ok(body.players);
    assert.ok(body.player_stats);
    assert.ok(body.results);
    assert.ok(body.grounds);
    assert.equal(hasKey(body, 'how_to_beat_them'), false);
    assert.equal(JSON.stringify(body).includes(MARKER.beat), false);
    assert.equal(res.headers.get('etag'), dossierEtag(4, 'dabangg', 'last5', 'self', SEEDED_PERIODS));
  }
});

test('league-scoped player dossier is opponent and ignores ?view=self', async () => {
  const { app, token } = world();
  token('league', claims({ sub: 'player-2', grants: [{ league: 'srca', team: '', scope: 'league' }] }));

  for (const path of ['/api/teams/dabangg/dossier', '/api/teams/dabangg/dossier?view=self', '/api/teams/warriors/dossier?view=self']) {
    const res = await app.request(path, { headers: auth('league') });
    assert.equal(res.status, 200, path);
    const body = await bodyOf(res);
    assert.equal(body.view, 'opponent');
    assert.equal(body.how_to_beat_them, MARKER.beat);
    assert.ok(body.overview);
    assert.ok(body.players);
    assert.ok(body.player_stats);
    assert.ok(body.results);
    assert.ok(body.grounds);
    assert.equal(hasKey(body, 'our_strength'), false);
    assert.equal(hasKey(body, 'our_weakness'), false);
    assert.equal(hasKey(body, 'prepare_next_match'), false);
    assert.equal(JSON.stringify(body).includes(MARKER.strength), false);
    assert.equal(JSON.stringify(body).includes(MARKER.weakness), false);
    assert.equal(JSON.stringify(body).includes(MARKER.prepare), false);
    const teamId = new URL(path, 'http://localhost').pathname.split('/')[3] ?? '';
    assert.equal(res.headers.get('etag'), dossierEtag(4, teamId, 'last5', 'opponent', SEEDED_PERIODS));
  }
});

test('team-scoped player sees only the granted opponent', async () => {
  const { app, token } = world();
  token('team', claims({ sub: 'player-3', grants: [{ league: 'srca', team: 'goodfellas', scope: 'team' }] }));

  const allowed = await app.request('/api/teams/goodfellas/dossier?view=self', { headers: auth('team') });
  assert.equal(allowed.status, 200);
  const allowedBody = await bodyOf(allowed);
  assert.equal(allowedBody.view, 'opponent');
  assert.equal(allowedBody.how_to_beat_them, MARKER.beat);
  assert.equal(hasKey(allowedBody, 'our_strength'), false);

  for (const id of ['dabangg', 'warriors']) {
    const denied = await app.request(`/api/teams/${id}/dossier`, { headers: auth('team') });
    assert.equal(denied.status, 403, id);
    assert.deepEqual(await denied.json(), { error: 'forbidden' });
  }

  const list = await app.request('/api/leagues/srca/teams', { headers: auth('team') });
  assert.equal(list.status, 200);
  const listed = (await bodyOf(list)).teams as Array<{ id: string; view: string; is_tagged: boolean; logo: string | null }>;
  assert.deepEqual(listed.map((team) => team.id), ['goodfellas']);
  assert.equal(listed[0].view, 'opponent');
  assert.equal(listed[0].is_tagged, false);
  assert.equal(listed[0].logo, null);
});

test('a player is forbidden from a team in an ungranted league', async () => {
  const { app, token } = world();
  token('league', claims({ sub: 'player-2', grants: [{ league: 'srca', team: '', scope: 'league' }] }));
  const res = await app.request('/api/teams/chhavas/dossier', { headers: auth('league') });
  assert.equal(res.status, 403);
  assert.deepEqual(await res.json(), { error: 'forbidden' });

  const leagues = await app.request('/api/leagues', { headers: auth('league') });
  assert.equal(leagues.status, 200);
  const ids = ((await bodyOf(leagues)).leagues as Array<{ id: string }>).map((league) => league.id);
  assert.deepEqual(ids, ['srca']);

  const other = await app.request('/api/leagues/ddcl/teams', { headers: auth('league') });
  assert.equal(other.status, 403);
  assert.deepEqual(await other.json(), { error: 'forbidden' });
});

test('league list and team list annotate self versus opponent', async () => {
  const { app, token } = world();
  token(
    'mixed',
    claims({
      sub: 'player-4',
      tagged_team_ids: ['dabangg'],
      grants: [{ league: 'srca', team: '', scope: 'league' }],
    }),
  );
  const res = await app.request('/api/leagues/srca/teams', { headers: auth('mixed') });
  assert.equal(res.status, 200);
  const teams = (await bodyOf(res)).teams as Array<{ id: string; view: string; is_tagged: boolean; logo: string | null }>;
  const byId = Object.fromEntries(teams.map((team) => [team.id, team]));
  assert.equal(byId.dabangg.view, 'self');
  assert.equal(byId.dabangg.is_tagged, true);
  assert.equal(byId.dabangg.logo, 'https://media.cricclubs.com/documentsRep/teamLogos/dabangg.jpg');
  assert.equal(byId.goodfellas.logo, null);
  assert.equal(byId.warriors.logo, null);
  assert.equal(byId.goodfellas.view, 'opponent');
  assert.equal(byId.goodfellas.is_tagged, false);
  assert.equal(byId.warriors.view, 'opponent');
});

test('pending and revoked users are blocked from scouting, leagues, and admin', async () => {
  const { app, store, token } = world();
  store.upsertUser(user({ id: 'pending-user', requested_name: 'Pending' }));
  store.upsertUser(user({ id: 'revoked-user', status: 'revoked' }));
  token('pending', claims({ sub: 'pending-user', app_status: 'pending', app_role: 'admin' }));
  token('revoked', claims({ sub: 'revoked-user', app_status: 'revoked', app_role: 'admin', tagged_team_ids: ['dabangg'] }));

  const paths: Array<[string, string]> = [
    ['GET', '/api/leagues'],
    ['GET', '/api/leagues/srca/teams'],
    ['GET', '/api/leagues/missing/teams'],
    ['GET', '/api/teams/dabangg/dossier'],
    ['GET', '/api/teams/missing/dossier'],
    ['GET', '/api/admin/users'],
    ['POST', '/api/admin/users/pending-user/approve'],
    ['POST', '/api/admin/users/pending-user/revoke'],
    ['PUT', '/api/admin/users/pending-user/grants'],
    ['POST', '/api/admin/leagues'],
  ];

  for (const [method, path] of paths) {
    const pending = await app.request(path, { method, headers: auth('pending'), body: method === 'GET' ? undefined : '{}' });
    assert.equal(pending.status, 403, `pending ${method} ${path}`);
    assert.deepEqual(await pending.json(), { error: 'account_pending' });

    const revoked = await app.request(path, { method, headers: auth('revoked'), body: method === 'GET' ? undefined : '{}' });
    assert.equal(revoked.status, 403, `revoked ${method} ${path}`);
    assert.deepEqual(await revoked.json(), { error: 'account_revoked' });
  }
});

test('a pending user can read /api/me and update only the request fields', async () => {
  const { app, store, token } = world();
  store.upsertUser(user({ id: 'pending-user', membership_version: 3, requested_name: 'Old' }));
  token('pending', claims({ sub: 'pending-user', app_status: 'pending', mv: 3, grants: [{ league: 'srca', team: 'dabangg', scope: 'team' }] }));

  const me = await app.request('/api/me', { headers: auth('pending') });
  assert.equal(me.status, 200);
  assert.deepEqual(await me.json(), {
    id: 'pending-user',
    status: 'pending',
    role: 'player',
    grants: [{ league: 'srca', team: 'dabangg', scope: 'team' }],
    tagged_team_ids: [],
    membership_version: 3,
    requested_name: 'Old',
    requested_league: null,
    requested_team: null,
  });

  const rejected = await app.request('/api/me/request', {
    method: 'PATCH',
    headers: auth('pending', { 'content-type': 'application/json' }),
    body: JSON.stringify({ requested_name: 'Hacker', status: 'approved', role: 'admin', membership_version: 99 }),
  });
  assert.equal(rejected.status, 400);
  const rejectedBody = await bodyOf(rejected);
  assert.equal(rejectedBody.error, 'forbidden_field');
  const stored = await store.getUser('pending-user');
  assert.equal(stored?.status, 'pending');
  assert.equal(stored?.role, 'player');
  assert.equal(stored?.membership_version, 3);
  assert.equal(stored?.requested_name, 'Old');

  const updated = await app.request('/api/me/request', {
    method: 'PATCH',
    headers: auth('pending', { 'content-type': 'application/json' }),
    body: JSON.stringify({ requested_name: '  Kunal  ', requested_league: 'srca', requested_team: 'dabangg' }),
  });
  assert.equal(updated.status, 200);
  const after = await store.getUser('pending-user');
  assert.equal(after?.requested_name, 'Kunal');
  assert.equal(after?.requested_league, 'srca');
  assert.equal(after?.requested_team, 'dabangg');
  assert.equal(after?.status, 'pending');
  assert.equal(after?.membership_version, 3);

  const again = await app.request('/api/me', { headers: auth('pending') });
  const againBody = await bodyOf(again);
  assert.equal(againBody.requested_name, 'Kunal');
  assert.equal(againBody.status, 'pending');
});

test('approved and revoked users cannot patch the access request', async () => {
  const { app, store, token } = world();
  store.upsertUser(user({ id: 'approved-user', status: 'approved', requested_name: 'Keep' }));
  store.upsertUser(user({ id: 'revoked-user', status: 'revoked', requested_name: 'Keep' }));
  token('approved', claims({ sub: 'approved-user', app_status: 'approved' }));
  token('revoked', claims({ sub: 'revoked-user', app_status: 'revoked' }));

  const approved = await app.request('/api/me/request', {
    method: 'PATCH',
    headers: auth('approved', { 'content-type': 'application/json' }),
    body: JSON.stringify({ requested_name: 'Nope' }),
  });
  assert.equal(approved.status, 403);
  assert.deepEqual(await approved.json(), { error: 'not_pending' });

  const revoked = await app.request('/api/me/request', {
    method: 'PATCH',
    headers: auth('revoked', { 'content-type': 'application/json' }),
    body: JSON.stringify({ requested_name: 'Nope' }),
  });
  assert.equal(revoked.status, 403);
  assert.deepEqual(await revoked.json(), { error: 'account_revoked' });
  assert.equal((await store.getUser('approved-user'))?.requested_name, 'Keep');
  assert.equal((await store.getUser('revoked-user'))?.requested_name, 'Keep');

  const me = await app.request('/api/me', { headers: auth('approved') });
  const meBody = await bodyOf(me);
  assert.equal(meBody.status, 'approved');
  assert.equal(Object.hasOwn(meBody, 'requested_name'), false);
});

test('a stale pending token cannot overwrite an already approved profile', async () => {
  const { app, store, token } = world();
  store.upsertUser(user({ id: 'racer', status: 'approved', requested_name: 'Locked', membership_version: 4 }));
  token('stale', claims({ sub: 'racer', app_status: 'pending', mv: 2 }));
  const res = await app.request('/api/me/request', {
    method: 'PATCH',
    headers: auth('stale', { 'content-type': 'application/json' }),
    body: JSON.stringify({ requested_name: 'Overwrite' }),
  });
  assert.equal(res.status, 403);
  assert.equal((await store.getUser('racer'))?.requested_name, 'Locked');
  assert.equal((await store.getUser('racer'))?.status, 'approved');
});

test('a non-admin is forbidden from every admin route', async () => {
  const { app, store, token } = world();
  store.upsertUser(user({ id: 'player-1', status: 'approved' }));
  token('player', claims({ sub: 'player-1', tagged_team_ids: ['dabangg'] }));
  const paths: Array<[string, string, string | undefined]> = [
    ['GET', '/api/admin/users', undefined],
    ['GET', '/api/admin/users?status=pending', undefined],
    ['POST', '/api/admin/users/player-1/approve', JSON.stringify({ grants: [{ league: 'srca', team: 'dabangg', scope: 'team', is_tagged: true }] })],
    ['POST', '/api/admin/users/player-1/revoke', '{}'],
    ['PUT', '/api/admin/users/player-1/grants', JSON.stringify({ grants: [] })],
    ['POST', '/api/admin/leagues', JSON.stringify({ name: 'DDCL', cc_code: 'DDCL', cc_league_id: '1' })],
  ];
  for (const [method, path, body] of paths) {
    const res = await app.request(path, {
      method,
      headers: auth('player', { 'content-type': 'application/json' }),
      body,
    });
    assert.equal(res.status, 403, `${method} ${path}`);
    assert.deepEqual(await res.json(), { error: 'forbidden' });
  }
  assert.equal((await store.getUser('player-1'))?.status, 'approved');
  assert.equal((await store.getUser('player-1'))?.membership_version, 1);
});

test('dossier cache is private, varies on Authorization, and splits self from opponent', async () => {
  const { app, token } = world();
  token('self', claims({ sub: 'player-1', tagged_team_ids: ['dabangg'] }));
  token('opponent', claims({ sub: 'player-2', grants: [{ league: 'srca', team: '', scope: 'league' }] }));

  const selfRes = await app.request('/api/teams/dabangg/dossier?view=opponent', { headers: auth('self') });
  const opponentRes = await app.request('/api/teams/dabangg/dossier?view=self', { headers: auth('opponent') });
  assert.equal(selfRes.status, 200);
  assert.equal(opponentRes.status, 200);
  assert.equal(selfRes.headers.get('cache-control'), 'private, max-age=300');
  assert.equal(opponentRes.headers.get('cache-control'), 'private, max-age=300');
  assert.equal(selfRes.headers.get('vary'), 'Authorization, Origin');
  assert.equal(opponentRes.headers.get('vary'), 'Authorization, Origin');

  const selfTag = selfRes.headers.get('etag');
  const opponentTag = opponentRes.headers.get('etag');
  assert.equal(selfTag, dossierEtag(4, 'dabangg', 'last5', 'self', SEEDED_PERIODS));
  assert.equal(opponentTag, dossierEtag(4, 'dabangg', 'last5', 'opponent', SEEDED_PERIODS));
  assert.notEqual(selfTag, opponentTag);

  const again = await app.request('/api/teams/dabangg/dossier', { headers: auth('self') });
  assert.equal(again.headers.get('etag'), selfTag);

  const current = await app.request('/api/teams/dabangg/dossier?period=current', { headers: auth('self') });
  assert.equal(current.headers.get('etag'), dossierEtag(5, 'dabangg', 'current', 'self', SEEDED_PERIODS));
  assert.equal((await bodyOf(current)).view, 'self');

  const cached = await app.request('/api/teams/dabangg/dossier', {
    headers: auth('self', { 'if-none-match': selfTag ?? '' }),
  });
  assert.equal(cached.status, 304);
  assert.equal(cached.headers.get('etag'), selfTag);
  assert.equal(cached.headers.get('cache-control'), 'private, max-age=300');
  assert.equal(await cached.text(), '');
});

test('reading opponent then self does not strip the stored snapshot', async () => {
  const { app, token } = world();
  token('self', claims({ sub: 'player-1', tagged_team_ids: ['dabangg'] }));
  token('opponent', claims({ sub: 'player-2', grants: [{ league: 'srca', team: '', scope: 'league' }] }));
  const first = await bodyOf(await app.request('/api/teams/dabangg/dossier', { headers: auth('opponent') }));
  const second = await bodyOf(await app.request('/api/teams/dabangg/dossier', { headers: auth('self') }));
  assert.equal(first.how_to_beat_them, MARKER.beat);
  assert.equal(second.our_strength, MARKER.strength);
  assert.equal(hasKey(second, 'how_to_beat_them'), false);
});

test('an approved admin may request either dossier view', async () => {
  const { app, token } = world();
  token('admin', claims({ sub: 'admin-1', app_role: 'admin', tagged_team_ids: ['dabangg'] }));
  const asSelf = await bodyOf(await app.request('/api/teams/warriors/dossier?view=self', { headers: auth('admin') }));
  const asOpponent = await bodyOf(await app.request('/api/teams/dabangg/dossier?view=opponent', { headers: auth('admin') }));
  const defaultTagged = await bodyOf(await app.request('/api/teams/dabangg/dossier', { headers: auth('admin') }));
  assert.equal(asSelf.view, 'self');
  assert.equal(asSelf.our_strength, MARKER.strength);
  assert.equal(hasKey(asSelf, 'how_to_beat_them'), false);
  assert.equal(asOpponent.view, 'opponent');
  assert.equal(asOpponent.how_to_beat_them, MARKER.beat);
  assert.equal(hasKey(asOpponent, 'our_strength'), false);
  assert.equal(defaultTagged.view, 'self');
});
