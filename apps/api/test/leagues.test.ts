import assert from 'node:assert/strict';
import test from 'node:test';
import { auth, claims, createFixture, seedWorld } from '../testing/fixture.ts';

const LEAGUE_KEYS = ['cc_code', 'cc_league_id', 'code', 'id', 'name'];

function adminFixture() {
  const fixture = createFixture();
  fixture.token('admin', claims({ sub: 'admin-1', app_role: 'admin' }));
  fixture.token('player', claims({ sub: 'player-1', app_role: 'player' }));
  fixture.token('pending', claims({ sub: 'pending-1', app_status: 'pending', app_role: 'admin' }));
  fixture.token('revoked', claims({ sub: 'revoked-1', app_status: 'revoked', app_role: 'admin' }));
  return fixture;
}

function postLeague(app: ReturnType<typeof createFixture>['app'], token: string | null, body: unknown) {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (token) Object.assign(headers, auth(token));
  return app.request('/api/admin/leagues', {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
}

test('an approved admin creates a league and the catalog returns its code and CricClubs id', async () => {
  const { app } = adminFixture();
  const created = await postLeague(app, 'admin', {
    name: '  Dublin & Danville Cricket League  ',
    cc_code: '  ddcl  ',
    cc_league_id: ' https://cricclubs.com/DDCL/viewTeam.do?teamId=9&clubId=1842 ',
  });
  assert.equal(created.status, 201);
  const body = (await created.json()) as { league: Record<string, unknown> };
  assert.deepEqual(Object.keys(body.league).sort(), LEAGUE_KEYS);
  assert.equal(body.league.name, 'Dublin & Danville Cricket League');
  assert.equal(body.league.code, 'DDCL');
  assert.equal(body.league.cc_code, 'DDCL');
  assert.equal(body.league.cc_league_id, '1842');
  assert.match(String(body.league.id), /^[0-9a-f-]{36}$/i);

  const alias = await postLeague(app, 'admin', {
    name: 'Northern Academy Cricket League',
    code: 'nacl',
    cricclubs_url_or_id: 'https://www.cricclubs.com/NACL/home',
  });
  assert.equal(alias.status, 201);
  const aliasBody = (await alias.json()) as { league: { code: string; cc_league_id: string } };
  assert.equal(aliasBody.league.code, 'NACL');
  assert.equal(aliasBody.league.cc_league_id, 'NACL');

  const raw = await postLeague(app, 'admin', {
    name: 'Skippers',
    cc_code: 'skip',
    cc_league_id: 'clubId=99',
  });
  assert.equal(raw.status, 201);
  assert.equal(((await raw.json()) as { league: { cc_league_id: string } }).league.cc_league_id, '99');

  const slug = await postLeague(app, 'admin', {
    name: 'Path slug',
    code: 'path',
    cricclubs_url_or_id: 'cricclubs.com/my-club_1/',
  });
  assert.equal(slug.status, 201);
  assert.equal(((await slug.json()) as { league: { cc_code: string; cc_league_id: string } }).league.cc_league_id, 'my-club_1');

  const listed = await app.request('/api/leagues', { headers: auth('admin') });
  assert.equal(listed.status, 200);
  const leagues = ((await listed.json()) as { leagues: Array<Record<string, unknown>> }).leagues;
  assert.deepEqual(
    leagues.map((league) => ({ name: league.name, code: league.code, cc_code: league.cc_code, cc_league_id: league.cc_league_id })),
    [
      { name: 'Dublin & Danville Cricket League', code: 'DDCL', cc_code: 'DDCL', cc_league_id: '1842' },
      { name: 'Northern Academy Cricket League', code: 'NACL', cc_code: 'NACL', cc_league_id: 'NACL' },
      { name: 'Path slug', code: 'PATH', cc_code: 'PATH', cc_league_id: 'my-club_1' },
      { name: 'Skippers', code: 'SKIP', cc_code: 'SKIP', cc_league_id: '99' },
    ],
  );
  for (const league of leagues) assert.deepEqual(Object.keys(league).sort(), LEAGUE_KEYS);
});

test('duplicate short codes and CricClubs ids conflict without creating another row', async () => {
  const { app } = adminFixture();
  const first = await postLeague(app, 'admin', { name: 'DDCL', cc_code: 'DDCL', cc_league_id: '1234' });
  assert.equal(first.status, 201);

  const sameCode = await postLeague(app, 'admin', { name: 'Other', code: 'ddcl', cricclubs_url_or_id: '555' });
  assert.equal(sameCode.status, 409);
  assert.deepEqual(await sameCode.json(), { error: 'league_exists' });

  const sameClub = await postLeague(app, 'admin', {
    name: 'Other',
    cc_code: 'NACL',
    cc_league_id: 'https://cricclubs.com/somewhere?clubId=1234',
  });
  assert.equal(sameClub.status, 409);
  assert.deepEqual(await sameClub.json(), { error: 'league_exists' });

  const seeded = createFixture();
  seedWorld(seeded.store);
  seeded.token('admin', claims({ sub: 'admin-1', app_role: 'admin' }));
  const againstSeed = await postLeague(seeded.app, 'admin', { name: 'Copy', code: 'ddcl', cricclubs_url_or_id: '999' });
  assert.equal(againstSeed.status, 409);

  const listed = await app.request('/api/leagues', { headers: auth('admin') });
  const leagues = ((await listed.json()) as { leagues: Array<{ cc_code: string }> }).leagues;
  assert.deepEqual(leagues.map((league) => league.cc_code), ['DDCL']);
});

test('invalid league input and unknown fields are rejected', async () => {
  const { app } = adminFixture();
  const cases: Array<{ body: unknown; status: number; error: string; fields?: string[] }> = [
    { body: {}, status: 400, error: 'invalid_field', fields: ['name', 'cc_code', 'cc_league_id'] },
    { body: { name: '   ', cc_code: 'DDCL', cc_league_id: '1' }, status: 400, error: 'invalid_field', fields: ['name'] },
    { body: { name: 'x'.repeat(121), cc_code: 'DDCL', cc_league_id: '1' }, status: 400, error: 'invalid_field', fields: ['name'] },
    { body: { name: 1, cc_code: 'DDCL', cc_league_id: '1' }, status: 400, error: 'invalid_field', fields: ['name'] },
    { body: { name: 'Ok', cc_code: 'bad code', cc_league_id: '1' }, status: 400, error: 'invalid_field', fields: ['cc_code'] },
    { body: { name: 'Ok', code: '', cricclubs_url_or_id: '1' }, status: 400, error: 'invalid_field', fields: ['code'] },
    { body: { name: 'Ok', cc_code: 'A'.repeat(33), cc_league_id: '1' }, status: 400, error: 'invalid_field', fields: ['cc_code'] },
    { body: { name: 'Ok', cc_code: '!!!', cc_league_id: '1' }, status: 400, error: 'invalid_field', fields: ['cc_code'] },
    { body: { name: 'Ok', cc_code: 'DDCL', cc_league_id: '   ' }, status: 400, error: 'invalid_field', fields: ['cc_league_id'] },
    { body: { name: 'Ok', cc_code: 'DDCL', cc_league_id: 'https://example.com/DDCL' }, status: 400, error: 'invalid_field', fields: ['cc_league_id'] },
    { body: { name: 'Ok', cc_code: 'DDCL', cc_league_id: 'https://cricclubs.com/' }, status: 400, error: 'invalid_field', fields: ['cc_league_id'] },
    { body: { name: 'Ok', cc_code: 'DDCL', cc_league_id: 'https://cricclubs.com.evil.com/DDCL' }, status: 400, error: 'invalid_field', fields: ['cc_league_id'] },
    { body: { name: 'Ok', cc_code: 'DDCL', cc_league_id: 'not an id' }, status: 400, error: 'invalid_field', fields: ['cc_league_id'] },
    { body: { name: 'Ok', code: 'DDCL', cc_code: 'DDCL', cc_league_id: '1' }, status: 400, error: 'forbidden_field', fields: ['cc_code', 'cc_league_id', 'code'] },
    { body: { name: 'Ok', cc_code: 'DDCL', cc_league_id: '1', rules: {} }, status: 400, error: 'forbidden_field', fields: ['rules'] },
    { body: { name: 'Ok', cc_code: 'DDCL', cc_league_id: '1', role: 'admin' }, status: 400, error: 'forbidden_field', fields: ['role'] },
  ];

  for (const item of cases) {
    const res = await postLeague(app, 'admin', item.body);
    assert.equal(res.status, item.status, JSON.stringify(item.body));
    const body = (await res.json()) as { error: string; fields?: string[] };
    assert.equal(body.error, item.error, JSON.stringify(item.body));
    if (item.fields) assert.deepEqual(body.fields, item.fields, JSON.stringify(item.body));
  }

  const invalid = await app.request('/api/admin/leagues', {
    method: 'POST',
    headers: auth('admin', { 'content-type': 'application/json' }),
    body: 'not-json',
  });
  assert.equal(invalid.status, 400);
  assert.deepEqual(await invalid.json(), { error: 'invalid_json' });

  const listed = await app.request('/api/leagues', { headers: auth('admin') });
  assert.deepEqual(await listed.json(), { leagues: [] });
});

test('players, pending, revoked, and anonymous callers cannot add a league', async () => {
  const { app } = adminFixture();
  const body = { name: 'DDCL', cc_code: 'DDCL', cc_league_id: '1' };

  const player = await postLeague(app, 'player', body);
  assert.equal(player.status, 403);
  assert.deepEqual(await player.json(), { error: 'forbidden' });

  const pending = await postLeague(app, 'pending', body);
  assert.equal(pending.status, 403);
  assert.deepEqual(await pending.json(), { error: 'account_pending' });

  const revoked = await postLeague(app, 'revoked', body);
  assert.equal(revoked.status, 403);
  assert.deepEqual(await revoked.json(), { error: 'account_revoked' });

  const anonymous = await postLeague(app, null, body);
  assert.equal(anonymous.status, 401);
  assert.deepEqual(await anonymous.json(), { error: 'unauthorized' });

  const listed = await app.request('/api/leagues', { headers: auth('admin') });
  assert.deepEqual(await listed.json(), { leagues: [] });
});

test('seeded leagues expose code and CricClubs id on GET /api/leagues', async () => {
  const { app, store, token } = createFixture();
  seedWorld(store);
  token('admin', claims({ sub: 'admin-1', app_role: 'admin' }));
  const listed = await app.request('/api/leagues', { headers: auth('admin') });
  const leagues = ((await listed.json()) as { leagues: Array<Record<string, string | null>> }).leagues;
  assert.deepEqual(
    leagues.map((league) => ({ id: league.id, code: league.code, cc_code: league.cc_code, cc_league_id: league.cc_league_id })),
    [
      { id: 'ddcl', code: 'DDCL', cc_code: 'DDCL', cc_league_id: 'ddcl' },
      { id: 'srca', code: 'SRCA', cc_code: 'SRCA', cc_league_id: 'srca' },
    ],
  );
});
