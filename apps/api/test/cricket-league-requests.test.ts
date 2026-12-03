import assert from 'node:assert/strict';
import test from 'node:test';
import { createApp } from '../src/app.ts';
import { parseCricClubsLeagueUrl } from '../src/cricket/leagues.ts';
import { InMemoryStore } from '../src/store/memory.ts';
import type { AccessClaims } from '../src/types.ts';
import { claims, user } from '../testing/fixture.ts';

function makeHarness(options?: { cricketFetch?: typeof fetch; githubFetch?: typeof fetch }) {
  const store = new InMemoryStore();
  store.addLeague({
    id: 'lg-ddcl',
    name: 'Dublin & Danville Cricket League',
    code: 'DDCL',
    cc_code: 'DDCL',
    cc_league_id: '1484',
  });
  store.upsertUser(user({ id: 'u-player', email: 'player@example.com', status: 'approved', role: 'player' }));
  store.upsertUser(user({ id: 'u-other', email: 'other@example.com', status: 'approved', role: 'player' }));
  store.upsertUser(user({ id: 'u-pending', email: 'pending@example.com', status: 'pending', role: 'player' }));

  const tokenUsers = new Map<string, string>([
    ['tok-player', 'u-player'],
    ['tok-other', 'u-other'],
    ['tok-pending', 'u-pending'],
  ]);

  const app = createApp({
    store,
    cricketFetch: options?.cricketFetch,
    githubFetch: options?.githubFetch,
    verify: async (token): Promise<AccessClaims> => {
      const uid = tokenUsers.get(token);
      if (!uid) throw new Error('invalid token');
      const u = await store.getUser(uid);
      if (!u) throw new Error('missing user');
      return claims({
        sub: u.id,
        app_status: u.status,
        app_role: u.role,
        mv: u.membership_version,
        grants: u.grants,
        tagged_team_ids: u.tagged_team_ids,
      });
    },
  });

  return { app, store };
}

test('parseCricClubsLeagueUrl accepts valid CricClubs URLs and rejects invalid ones', () => {
  assert.deepEqual(parseCricClubsLeagueUrl('https://cricclubs.com/NACL'), {
    leagueUrl: 'https://cricclubs.com/NACL',
    ccCode: 'NACL',
    ccLeagueId: null,
  });
  assert.deepEqual(
    parseCricClubsLeagueUrl('https://www.cricclubs.com/BayAreaCricketAlliance/listMatches.do?clubId=9876'),
    {
      leagueUrl: 'https://cricclubs.com/BayAreaCricketAlliance',
      ccCode: 'BayAreaCricketAlliance',
      ccLeagueId: '9876',
    },
  );
  assert.equal(parseCricClubsLeagueUrl('https://example.com/NACL'), null);
  assert.equal(parseCricClubsLeagueUrl('https://cricclubs.com/'), null);
  assert.equal(parseCricClubsLeagueUrl('https://cricclubs.com/login'), null);
  assert.equal(parseCricClubsLeagueUrl('https://cricclubs.com/viewPlayer.do?playerId=123'), null);
  assert.equal(parseCricClubsLeagueUrl('not-a-url'), null);
});

test('POST /api/cricket/league-requests enforces auth and approved status', async () => {
  const { app } = makeHarness();

  const unauth = await app.request('/api/cricket/league-requests', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ league_url: 'https://cricclubs.com/NACL' }),
  });
  assert.equal(unauth.status, 401);

  const pendingRes = await app.request('/api/cricket/league-requests', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer tok-pending' },
    body: JSON.stringify({ league_url: 'https://cricclubs.com/NACL' }),
  });
  assert.equal(pendingRes.status, 403);
});

test('POST /api/cricket/league-requests rejects invalid URLs and duplicate leagues', async () => {
  const { app } = makeHarness();

  const badUrl = await app.request('/api/cricket/league-requests', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer tok-player' },
    body: JSON.stringify({ league_url: 'https://espncricinfo.com/league' }),
  });
  assert.equal(badUrl.status, 400);
  assert.equal((await badUrl.json()).error, 'invalid_league_url');

  // Duplicate by cc_code (case-insensitive)
  const dupCode = await app.request('/api/cricket/league-requests', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer tok-player' },
    body: JSON.stringify({ league_url: 'https://cricclubs.com/ddcl/home' }),
  });
  assert.equal(dupCode.status, 409);
  const dupBody = await dupCode.json();
  assert.equal(dupBody.error, 'league_exists');
  assert.equal(dupBody.existing_league.cc_code, 'DDCL');

  // Duplicate by cc_league_id
  const dupId = await app.request('/api/cricket/league-requests', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer tok-player' },
    body: JSON.stringify({ league_url: 'https://cricclubs.com/SomeAlias/home?clubId=1484' }),
  });
  assert.equal(dupId.status, 409);
  assert.equal((await dupId.json()).error, 'league_exists');
});

test('POST /api/cricket/league-requests validates live CricClubs URL', async () => {
  const { app: app404 } = makeHarness({
    cricketFetch: async () => new Response('Not Found', { status: 404 }),
  });
  const res404 = await app404.request('/api/cricket/league-requests', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer tok-player' },
    body: JSON.stringify({ league_url: 'https://cricclubs.com/NOPE999' }),
  });
  assert.equal(res404.status, 422);
  assert.equal((await res404.json()).error, 'invalid_cricclubs_league');

  const { app: appDown } = makeHarness({
    cricketFetch: async () => {
      throw new Error('network timeout');
    },
  });
  const resDown = await appDown.request('/api/cricket/league-requests', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer tok-player' },
    body: JSON.stringify({ league_url: 'https://cricclubs.com/NACL' }),
  });
  assert.equal(resDown.status, 503);
  assert.equal((await resDown.json()).error, 'cricclubs_unavailable');
});

test('POST /api/cricket/league-requests creates scan_run, dispatches workflow, prevents duplicates, and scopes GET list', async () => {
  const dispatchCalls: Array<{ url: string; body: Record<string, unknown>; auth: string | null }> = [];
  const { app } = makeHarness({
    cricketFetch: async () =>
      new Response(
        '<html><head><title>North America Cricket League - CricClubs</title></head><body><h1>NACL</h1></body></html>',
        { status: 200 },
      ),
    githubFetch: async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const headers = new Headers(init?.headers);
      dispatchCalls.push({
        url,
        auth: headers.get('authorization'),
        body: JSON.parse(String(init?.body ?? '{}')),
      });
      return new Response(null, { status: 204 });
    },
  });

  const envBindings = {
    GITHUB_TOKEN: 'ghp_test_token',
    GITHUB_REPO: 'kalya-pet-projects/cricclubs-scout',
    GITHUB_INGEST_WORKFLOW: 'ingest-league.yml',
  };

  // Happy path
  const res = await app.request(
    '/api/cricket/league-requests',
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer tok-player' },
      body: JSON.stringify({ league_url: 'https://cricclubs.com/NACL' }),
    },
    envBindings,
  );
  assert.equal(res.status, 202);
  const body = await res.json();
  assert.equal(body.dispatched, true);
  assert.equal(body.request.status, 'queued');
  assert.equal(body.request.cc_code, 'NACL');
  assert.equal(body.request.league_name, 'North America Cricket League');

  assert.equal(dispatchCalls.length, 1);
  assert.equal(
    dispatchCalls[0]!.url,
    'https://api.github.com/repos/kalya-pet-projects/cricclubs-scout/actions/workflows/ingest-league.yml/dispatches',
  );
  assert.equal(dispatchCalls[0]!.auth, 'Bearer ghp_test_token');
  assert.deepEqual(dispatchCalls[0]!.body, {
    ref: 'main',
    inputs: {
      league_url: 'https://cricclubs.com/NACL',
      league_code: 'NACL',
      league_name: 'North America Cricket League',
      scan_run_id: body.request.id,
    },
  });

  // Duplicate in-flight scan returns 409 scan_in_progress
  const inFlight = await app.request(
    '/api/cricket/league-requests',
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer tok-player' },
      body: JSON.stringify({ league_url: 'https://cricclubs.com/nacl/home' }),
    },
    envBindings,
  );
  assert.equal(inFlight.status, 409);
  assert.equal((await inFlight.json()).error, 'scan_in_progress');

  // GET /api/cricket/league-requests returns caller requests only
  const listRes = await app.request('/api/cricket/league-requests', {
    headers: { authorization: 'Bearer tok-player' },
  });
  assert.equal(listRes.status, 200);
  const listBody = await listRes.json();
  assert.equal(listBody.requests.length, 1);
  assert.equal(listBody.requests[0].id, body.request.id);

  const otherListRes = await app.request('/api/cricket/league-requests', {
    headers: { authorization: 'Bearer tok-other' },
  });
  assert.equal(otherListRes.status, 200);
  assert.equal((await otherListRes.json()).requests.length, 0);
});

test('POST /api/cricket/league-requests marks scan_run failed when GitHub dispatch fails', async () => {
  const { app } = makeHarness({
    cricketFetch: async () =>
      new Response('<html><head><title>Bay Area League - CricClubs</title></head><body>ok</body></html>', {
        status: 200,
      }),
    githubFetch: async () => new Response('Bad credentials', { status: 401 }),
  });

  const res = await app.request(
    '/api/cricket/league-requests',
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer tok-player' },
      body: JSON.stringify({ league_url: 'https://cricclubs.com/BAL', league_name: 'Bay Area League' }),
    },
    { GITHUB_TOKEN: 'bad_token' },
  );
  assert.equal(res.status, 502);
  const body = await res.json();
  assert.equal(body.error, 'dispatch_failed');
  assert.equal(body.request.status, 'failed');
  assert.equal(body.request.error, 'workflow_dispatch_failed');
});
