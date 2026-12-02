import assert from 'node:assert/strict';
import test from 'node:test';
import { auth, claims, createFixture, seedWorld, user } from '../testing/fixture.ts';

test('approve sets status, grants, and tags in one call and bumps membership_version', async () => {
  const { app, store, token } = createFixture();
  seedWorld(store);
  store.upsertUser(user({ id: 'newbie', membership_version: 2, requested_name: 'Kunal', requested_league: 'srca', requested_team: 'Dabangg' }));
  token('admin', claims({ sub: 'admin-1', app_role: 'admin' }));

  const rejected = await app.request('/api/admin/users/newbie/approve', {
    method: 'POST',
    headers: auth('admin', { 'content-type': 'application/json' }),
    body: JSON.stringify({ role: 'admin', grants: [] }),
  });
  assert.equal(rejected.status, 400);
  assert.equal((await store.getUser('newbie'))?.status, 'pending');
  assert.equal((await store.getUser('newbie'))?.role, 'player');

  const res = await app.request('/api/admin/users/newbie/approve', {
    method: 'POST',
    headers: auth('admin', { 'content-type': 'application/json' }),
    body: JSON.stringify({
      grants: [
        { league: 'srca', team: 'dabangg', scope: 'team', is_tagged: true },
        { league: 'srca', team: '', scope: 'league', is_tagged: false },
      ],
    }),
  });
  assert.equal(res.status, 200);
  const body = (await res.json()) as { user: { status: string; tagged_team_ids: string[]; membership_version: number; grants: unknown[]; role: string } };
  assert.equal(body.user.status, 'approved');
  assert.equal(body.user.role, 'player');
  assert.deepEqual(body.user.tagged_team_ids, ['dabangg']);
  assert.equal(body.user.grants.length, 2);
  assert.equal(body.user.membership_version, 3);

  const pending = await app.request('/api/admin/users?status=pending', { headers: auth('admin') });
  const approved = await app.request('/api/admin/users?status=approved', { headers: auth('admin') });
  assert.deepEqual(await pending.json(), { users: [] });
  const approvedBody = (await approved.json()) as { users: Array<{ id: string }> };
  assert.deepEqual(approvedBody.users.map((item) => item.id), ['newbie']);

  const badStatus = await app.request('/api/admin/users?status=nope', { headers: auth('admin') });
  assert.equal(badStatus.status, 400);

  const missing = await app.request('/api/admin/users/missing/approve', {
    method: 'POST',
    headers: auth('admin'),
  });
  assert.equal(missing.status, 404);
});

test('revoke and grant replacement bump membership_version without changing the other', async () => {
  const { app, store, token } = createFixture();
  store.upsertUser(
    user({
      id: 'newbie',
      status: 'approved',
      membership_version: 3,
      grants: [
        { league: 'srca', team: 'dabangg', scope: 'team', is_tagged: true },
        { league: 'srca', team: '', scope: 'league', is_tagged: false },
      ],
      tagged_team_ids: ['dabangg'],
    }),
  );
  token('admin', claims({ sub: 'admin-1', app_role: 'admin' }));

  const revoked = await app.request('/api/admin/users/newbie/revoke', { method: 'POST', headers: auth('admin') });
  assert.equal(revoked.status, 200);
  const revokedUser = (await revoked.json()) as { user: { status: string; membership_version: number; tagged_team_ids: string[] } };
  assert.equal(revokedUser.user.status, 'revoked');
  assert.equal(revokedUser.user.membership_version, 4);
  assert.deepEqual(revokedUser.user.tagged_team_ids, ['dabangg']);

  const grants = await app.request('/api/admin/users/newbie/grants', {
    method: 'PUT',
    headers: auth('admin', { 'content-type': 'application/json' }),
    body: JSON.stringify({ grants: [{ league: 'ddcl', team: 'chhavas', scope: 'team', is_tagged: true }] }),
  });
  assert.equal(grants.status, 200);
  const after = await store.getUser('newbie');
  assert.equal(after?.status, 'revoked');
  assert.equal(after?.membership_version, 5);
  assert.deepEqual(after?.tagged_team_ids, ['chhavas']);
  assert.equal(after?.grants[0]?.scope, 'team');

  const invalid = await app.request('/api/admin/users/newbie/grants', {
    method: 'PUT',
    headers: auth('admin', { 'content-type': 'application/json' }),
    body: JSON.stringify({ grants: [{ league: 'srca', team: '', scope: 'team' }] }),
  });
  assert.equal(invalid.status, 400);
  assert.equal((await store.getUser('newbie'))?.membership_version, 5);
});

test('approve without grants keeps the grants already stored', async () => {
  const { app, store, token } = createFixture();
  store.upsertUser(
    user({
      id: 'newbie',
      grants: [{ league: 'srca', team: 'dabangg', scope: 'team', is_tagged: true }],
      tagged_team_ids: ['dabangg'],
    }),
  );
  token('admin', claims({ sub: 'admin-1', app_role: 'admin' }));
  const res = await app.request('/api/admin/users/newbie/approve', { method: 'POST', headers: auth('admin') });
  assert.equal(res.status, 200);
  const after = await store.getUser('newbie');
  assert.equal(after?.status, 'approved');
  assert.deepEqual(after?.tagged_team_ids, ['dabangg']);
  assert.equal(after?.membership_version, 2);
});
