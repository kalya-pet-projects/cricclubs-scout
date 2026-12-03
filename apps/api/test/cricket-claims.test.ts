import assert from 'node:assert/strict';
import test from 'node:test';
import { createApp } from '../src/app.ts';
import { parseCricClubsPlayerUrl } from '../src/cricket/claims.ts';
import { InMemoryStore } from '../src/store/memory.ts';
import type { AccessClaims } from '../src/types.ts';
import { claims, dualSnapshot, user } from '../testing/fixture.ts';

function makeHarness(cricketFetch?: typeof fetch) {
  const store = new InMemoryStore();
  store.addLeague({ id: 'ddcl', name: 'DDCL', code: 'DDCL', cc_code: 'DDCL', cc_league_id: '42' });
  store.addTeam({ id: 'bay-area-falcons', league_id: 'ddcl', name: 'Bay Area Falcons', logo: null, cc_team_id: '901' });
  store.addTeam({ id: 'dublin-strikers', league_id: 'ddcl', name: 'Dublin Strikers', logo: null, cc_team_id: '902' });
  store.putSnapshot(dualSnapshot('bay-area-falcons'));
  store.putSnapshot(dualSnapshot('dublin-strikers'));

  store.upsertUser(user({ id: 'player-a', email: 'alice@example.com', status: 'approved', role: 'player' }));
  store.upsertUser(user({ id: 'player-b', email: 'bob@example.com', status: 'approved', role: 'player' }));
  store.upsertUser(user({ id: 'user-admin', email: 'admin@example.com', status: 'approved', role: 'admin' }));

  const tokenUsers = new Map<string, string>([
    ['tok-a', 'player-a'],
    ['tok-b', 'player-b'],
    ['tok-admin', 'user-admin'],
  ]);

  const app = createApp({
    store,
    cricketFetch,
    verify: async (token): Promise<AccessClaims> => {
      const userId = tokenUsers.get(token);
      if (!userId) throw new Error('unknown token');
      const liveUser = await store.getUser(userId);
      if (!liveUser) throw new Error('missing user');
      return claims({
        sub: liveUser.id,
        app_role: liveUser.role,
        app_status: liveUser.status,
        mv: liveUser.membership_version,
        grants: liveUser.grants,
        tagged_team_ids: liveUser.tagged_team_ids,
      });
    },
  });

  return { app, store };
}

async function jsonReq(app: ReturnType<typeof createApp>, method: string, path: string, token: string, body?: unknown) {
  const res = await app.request(path, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: (await res.json()) as Record<string, any> };
}

test('parseCricClubsPlayerUrl handles legacy viewPlayer.do and SPA player URLs', () => {
  const legacy = parseCricClubsPlayerUrl('https://cricclubs.com/DDCL/viewPlayer.do?playerId=123456&clubId=42');
  assert.equal(legacy.cricclubsPlayerId, '123456');

  const spa = parseCricClubsPlayerUrl('https://www.cricclubs.com/DDCL/player/MTIzNDU2');
  assert.equal(spa.cricclubsPlayerId, 'MTIzNDU2');

  const spaStats = parseCricClubsPlayerUrl('https://cricclubs.com/DDCL/player-stats/abc_123-XYZ');
  assert.equal(spaStats.cricclubsPlayerId, 'abc_123-XYZ');

  assert.throws(() => parseCricClubsPlayerUrl('https://example.com/viewPlayer.do?playerId=123'));
  assert.throws(() => parseCricClubsPlayerUrl('https://cricclubs.com/DDCL/viewTeam.do?teamId=123'));
  assert.throws(() => parseCricClubsPlayerUrl('not-a-url'));
});

test('claim verifies against indexed DB roster with 0 external fetches and unlocks self view', async () => {
  let fetchCalls = 0;
  const { app, store } = makeHarness(async () => {
    fetchCalls += 1;
    throw new Error('should not be called');
  });
  store.addTeamPlayer({ league_id: 'ddcl', team_id: 'bay-area-falcons', cc_player_id: '778899', canonical_name: 'Alice Striker' });

  const res = await jsonReq(app, 'POST', '/api/cricket/claims', 'tok-a', {
    league_id: 'ddcl',
    team_id: 'bay-area-falcons',
    player_url: 'https://cricclubs.com/DDCL/viewPlayer.do?playerId=778899',
  });
  assert.equal(res.status, 200);
  assert.equal(fetchCalls, 0);
  assert.equal(res.body.granted, true);
  assert.equal(res.body.verified_via, 'db');
  assert.equal(res.body.claim.player_name, 'Alice Striker');

  const dossier = await jsonReq(app, 'GET', '/api/teams/bay-area-falcons/dossier', 'tok-a');
  assert.equal(dossier.status, 200);
  assert.equal(dossier.body.view, 'self');
});

test('claim falls back to 1-subrequest live CricClubs verification and supports multi-team same user', async () => {
  let fetchCalls = 0;
  const { app, store } = makeHarness(async () => {
    fetchCalls += 1;
    return new Response(
      '<html><head><title>Alice Striker - CricClubs</title></head><body><h1>Alice Striker</h1><a href="viewTeam.do?teamId=901">Bay Area Falcons</a><a href="viewTeam.do?teamId=902">Dublin Strikers</a></body></html>',
      { status: 200, headers: { 'Content-Type': 'text/html' } },
    );
  });

  // First team via live fallback
  const first = await jsonReq(app, 'POST', '/api/cricket/claims', 'tok-a', {
    league_id: 'ddcl',
    team_id: 'bay-area-falcons',
    player_url: 'https://cricclubs.com/DDCL/player/YWxpY2U',
  });
  assert.equal(first.status, 200);
  assert.equal(fetchCalls, 1);
  assert.equal(first.body.verified_via, 'live_cricclubs');

  // Second team with the SAME CricClubs player ID by the SAME user succeeds and keeps both grants
  const second = await jsonReq(app, 'POST', '/api/cricket/claims', 'tok-a', {
    league_id: 'ddcl',
    team_id: 'dublin-strikers',
    player_url: 'https://cricclubs.com/DDCL/player/YWxpY2U',
  });
  assert.equal(second.status, 200);
  assert.equal(fetchCalls, 2);

  const userA = await store.getUser('player-a');
  assert.equal(userA?.tagged_team_ids.length, 2);
  assert.equal(userA?.tagged_team_ids.includes('bay-area-falcons'), true);
  assert.equal(userA?.tagged_team_ids.includes('dublin-strikers'), true);

  const mine = await jsonReq(app, 'GET', '/api/cricket/claims', 'tok-a');
  assert.equal(mine.status, 200);
  assert.equal(mine.body.claims.length, 1);
});

test('claim returns 422 roster_mismatch and 503 cricclubs_unavailable without creating escalations', async () => {
  const mismatchHarness = makeHarness(async () =>
    new Response('<html><title>Random Player</title><body><p>Other Team FC</p></body></html>', { status: 200 }),
  );
  const mismatch = await jsonReq(mismatchHarness.app, 'POST', '/api/cricket/claims', 'tok-a', {
    league_id: 'ddcl',
    team_id: 'bay-area-falcons',
    player_url: 'https://cricclubs.com/DDCL/viewPlayer.do?playerId=111222',
  });
  assert.equal(mismatch.status, 422);
  assert.equal(mismatch.body.error, 'roster_mismatch');
  assert.equal((await mismatchHarness.store.listClaimDisputes()).length, 0);

  const downHarness = makeHarness(async () => new Response('down', { status: 503 }));
  const down = await jsonReq(downHarness.app, 'POST', '/api/cricket/claims', 'tok-a', {
    league_id: 'ddcl',
    team_id: 'bay-area-falcons',
    player_url: 'https://cricclubs.com/DDCL/viewPlayer.do?playerId=111222',
  });
  assert.equal(down.status, 503);
  assert.equal(down.body.error, 'cricclubs_unavailable');
  assert.equal((await downHarness.store.listClaimDisputes()).length, 0);
});

test('already_claimed triggers Report fake dispute, and Admin can Reject or Approve transfer atomically', async () => {
  const { app, store } = makeHarness();
  store.addTeamPlayer({ league_id: 'ddcl', team_id: 'bay-area-falcons', cc_player_id: '555666', canonical_name: 'Kunal Captain' });

  // Alice claims first
  const claimed = await jsonReq(app, 'POST', '/api/cricket/claims', 'tok-a', {
    league_id: 'ddcl',
    team_id: 'bay-area-falcons',
    player_url: 'https://cricclubs.com/DDCL/viewPlayer.do?playerId=555666',
  });
  assert.equal(claimed.status, 200);

  // Bob attempts to claim the same player -> 409 already_claimed
  const blocked = await jsonReq(app, 'POST', '/api/cricket/claims', 'tok-b', {
    league_id: 'ddcl',
    team_id: 'bay-area-falcons',
    player_url: 'https://cricclubs.com/DDCL/viewPlayer.do?playerId=555666',
  });
  assert.equal(blocked.status, 409);
  assert.equal(blocked.body.error, 'already_claimed');

  // Bob files a Report fake dispute
  const disputeRes = await jsonReq(app, 'POST', '/api/cricket/claims/disputes', 'tok-b', {
    league_id: 'ddcl',
    team_id: 'bay-area-falcons',
    player_url: 'https://cricclubs.com/DDCL/viewPlayer.do?playerId=555666',
    note: 'This is my CricClubs profile.',
  });
  assert.equal(disputeRes.status, 201);
  const disputeId = disputeRes.body.dispute.id as string;

  // Duplicate open dispute from Bob -> 409 dispute_exists
  const dup = await jsonReq(app, 'POST', '/api/cricket/claims/disputes', 'tok-b', {
    league_id: 'ddcl',
    team_id: 'bay-area-falcons',
    player_url: 'https://cricclubs.com/DDCL/viewPlayer.do?playerId=555666',
  });
  assert.equal(dup.status, 409);
  assert.equal(dup.body.error, 'dispute_exists');

  // Non-admin cannot access escalations
  const nonAdmin = await jsonReq(app, 'GET', '/api/admin/escalations', 'tok-b');
  assert.equal(nonAdmin.status, 403);

  // Admin lists open escalations
  const list = await jsonReq(app, 'GET', '/api/admin/escalations?status=open', 'tok-admin');
  assert.equal(list.status, 200);
  assert.equal(list.body.escalations.length, 1);
  assert.equal(list.body.escalations[0].existing_holder_email, 'alice@example.com');
  assert.equal(list.body.escalations[0].challenger_email, 'bob@example.com');

  const aliceVersionBefore = (await store.getUser('player-a'))!.membership_version;
  const bobVersionBefore = (await store.getUser('player-b'))!.membership_version;

  // Admin approves transfer -> atomic transfer from Alice to Bob
  const approved = await jsonReq(app, 'POST', `/api/admin/escalations/${disputeId}/resolve`, 'tok-admin', {
    action: 'approve',
  });
  assert.equal(approved.status, 200);
  assert.equal(approved.body.escalation.status, 'approved');

  const aliceAfter = (await store.getUser('player-a'))!;
  const bobAfter = (await store.getUser('player-b'))!;
  assert.equal(aliceAfter.tagged_team_ids.includes('bay-area-falcons'), false);
  assert.equal(bobAfter.tagged_team_ids.includes('bay-area-falcons'), true);
  assert.equal(aliceAfter.membership_version, aliceVersionBefore + 1);
  assert.equal(bobAfter.membership_version, bobVersionBefore + 1);

  // Resolving again -> 409 dispute_already_resolved
  const again = await jsonReq(app, 'POST', `/api/admin/escalations/${disputeId}/resolve`, 'tok-admin', {
    action: 'reject',
  });
  assert.equal(again.status, 409);
  assert.equal(again.body.error, 'dispute_already_resolved');

  // Now Alice challenges Bob and Admin rejects -> Bob keeps ownership
  const dispute2 = await jsonReq(app, 'POST', '/api/cricket/claims/disputes', 'tok-a', {
    league_id: 'ddcl',
    team_id: 'bay-area-falcons',
    player_url: 'https://cricclubs.com/DDCL/viewPlayer.do?playerId=555666',
  });
  assert.equal(dispute2.status, 201);

  const rejected = await jsonReq(
    app,
    'POST',
    `/api/admin/escalations/${dispute2.body.dispute.id}/resolve`,
    'tok-admin',
    { action: 'reject' },
  );
  assert.equal(rejected.status, 200);
  assert.equal(rejected.body.escalation.status, 'rejected');
  const bobStillHas = (await store.getUser('player-b'))!;
  assert.equal(bobStillHas.tagged_team_ids.includes('bay-area-falcons'), true);
});
