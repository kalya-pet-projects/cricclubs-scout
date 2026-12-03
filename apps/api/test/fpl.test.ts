import assert from 'node:assert/strict';
import test from 'node:test';
import { FPL_USER_AGENT, FplHttpError, FplUnavailable, createFplClient, type FplClient } from '../src/fpl/client.ts';
import {
  averageFdr,
  captainShieldVsSword,
  chipStatus,
  chooseRival,
  classifyPlayer,
  decorateStandings,
  discoveredLeagues,
  effectiveOwnership,
  fixtureSwing,
  SCOUT_COHORT,
  transferAndChipPlan,
  type PlayerMeta,
  type Squad,
} from '../src/fpl/scout.ts';
import { auth, claims, createFixture } from '../testing/fixture.ts';

class ScriptedFpl implements FplClient {
  readonly calls: string[] = [];
  readonly routes: Record<string, unknown>;

  constructor(routes: Record<string, unknown>) {
    this.routes = routes;
  }

  async get(path: string): Promise<unknown> {
    this.calls.push(path);
    if (!Object.hasOwn(this.routes, path)) throw new FplHttpError(404, path);
    const value = this.routes[path];
    if (value instanceof Error) throw value;
    return structuredClone(value);
  }
}

function meta(id: number, name: string, partial: Partial<PlayerMeta> = {}): PlayerMeta {
  return {
    id,
    name,
    teamId: id,
    teamShort: 'ARS',
    position: 'MID',
    form: 5,
    price: 8,
    ...partial,
  };
}

function squad(entryId: number, picks: Squad['picks'], chips: Squad['chips'] = [], activeChip: string | null = null): Squad {
  return { entryId, activeChip, picks, chips };
}

test('effective ownership counts a captain twice and a triple captain three times', () => {
  const players = new Map<number, PlayerMeta>([
    [1, meta(1, 'Salah', { form: 8.5, price: 14.5 })],
    [2, meta(2, 'Bench', { position: 'DEF', form: 1, price: 4 })],
  ]);
  const rows = effectiveOwnership({
    myTeamId: 10,
    players,
    squads: [
      squad(10, [
        { element: 1, multiplier: 2, isCaptain: true },
        { element: 2, multiplier: 0, isCaptain: false },
      ]),
      squad(20, [
        { element: 1, multiplier: 3, isCaptain: true },
        { element: 2, multiplier: 1, isCaptain: false },
      ], [], '3xc'),
    ],
  });

  const salah = rows.find((row) => row.id === 1);
  const bench = rows.find((row) => row.id === 2);
  assert.equal(salah?.ownership_pct, 100);
  assert.equal(salah?.effective_ownership_pct, 250);
  assert.equal(salah?.owned_by_me, true);
  assert.equal(salah?.captained_by_me, true);
  assert.equal(salah?.rival_count, 1);
  assert.equal(salah?.classification, 'shield');
  assert.equal(bench?.ownership_pct, 100);
  assert.equal(bench?.effective_ownership_pct, 50);
  assert.equal(bench?.captained_by_me, false);
  assert.equal(bench?.rival_count, 1);
});

test('player class follows shield, threat, and differential thresholds', () => {
  assert.equal(classifyPlayer({ hasMyTeam: true, ownedByMe: true, ownershipPct: 100, effectiveOwnershipPct: 50 }), 'shield');
  assert.equal(classifyPlayer({ hasMyTeam: true, ownedByMe: true, ownershipPct: 20, effectiveOwnershipPct: 20 }), 'differential');
  assert.equal(classifyPlayer({ hasMyTeam: true, ownedByMe: false, ownershipPct: 80, effectiveOwnershipPct: 40 }), 'threat');
  assert.equal(classifyPlayer({ hasMyTeam: true, ownedByMe: false, ownershipPct: 20, effectiveOwnershipPct: 20 }), 'differential');
  assert.equal(classifyPlayer({ hasMyTeam: true, ownedByMe: false, ownershipPct: 30, effectiveOwnershipPct: 30 }), 'neutral');
  assert.equal(classifyPlayer({ hasMyTeam: true, ownedByMe: true, ownershipPct: 30, effectiveOwnershipPct: 49.9 }), 'neutral');
  assert.equal(classifyPlayer({ hasMyTeam: false, ownedByMe: false, ownershipPct: 20, effectiveOwnershipPct: 55 }), 'differential');
  assert.equal(classifyPlayer({ hasMyTeam: false, ownedByMe: false, ownershipPct: 80, effectiveOwnershipPct: 60 }), 'shield');
  assert.equal(classifyPlayer({ hasMyTeam: false, ownedByMe: false, ownershipPct: 40, effectiveOwnershipPct: 45 }), 'threat');
  assert.equal(classifyPlayer({ hasMyTeam: false, ownedByMe: false, ownershipPct: 40, effectiveOwnershipPct: 30 }), 'neutral');
});

test('standings expose the gap to first and the leader cushion', () => {
  const rows = decorateStandings(
    [
      { entry_id: 2, team_name: 'B', manager_name: 'Bob', rank: 2, last_rank: 1, gw_points: 8, total_points: 980 },
      { entry_id: 1, team_name: 'A', manager_name: 'Alice', rank: 1, last_rank: 2, gw_points: 10, total_points: 1000 },
      { entry_id: 3, team_name: 'C', manager_name: 'Cara', rank: 3, last_rank: 3, gw_points: 6, total_points: 900 },
    ],
    2,
    [],
    new Map(),
    15,
  );
  assert.deepEqual(
    rows.map((row) => ({ id: row.entry_id, gap: row.gap_to_first, cushion: row.cushion_over_second, mine: row.is_my_team })),
    [
      { id: 1, gap: 0, cushion: 20, mine: false },
      { id: 2, gap: 20, cushion: 0, mine: true },
      { id: 3, gap: 100, cushion: 0, mine: false },
    ],
  );
});

test('chips remaining keeps a second wildcard and spends the active chip', () => {
  const active = chipStatus(
    [
      { name: 'wildcard', event: 8 },
      { name: 'bboost', event: 12 },
    ],
    '3xc',
    15,
  );
  assert.deepEqual(active.chips_used, ['wildcard', 'bboost']);
  assert.deepEqual(active.chips_remaining, ['wildcard', 'freehit']);

  const bothWildcards = chipStatus(
    [
      { name: 'wildcard', event: 2 },
      { name: 'wildcard', event: 20 },
    ],
    null,
    15,
  );
  assert.deepEqual(bothWildcards.chips_remaining, ['freehit', 'bboost', '3xc']);

  const playedThisWeek = chipStatus([{ name: '3xc', event: 15 }], '3xc', 15);
  assert.deepEqual(playedThisWeek.chips_used, ['3xc']);
  assert.deepEqual(playedThisWeek.chips_remaining, ['wildcard', 'wildcard', 'freehit', 'bboost']);
});

test('shield versus sword captaincy follows the points gap', () => {
  const salah = meta(101, 'Salah', { form: 8.5, teamId: 1 });
  const palmer = meta(103, 'Palmer', { form: 9.1, teamId: 1 });
  const haaland = meta(102, 'Haaland', { form: 7.5, teamId: 2, position: 'FWD' });
  const behind = captainShieldVsSword({
    myPlayers: [salah, palmer],
    rivalPlayerIds: new Set([salah.id, haaland.id]),
    pointsGap: -10,
  });
  assert.equal(behind.shield_pick?.name, 'Salah');
  assert.equal(behind.sword_pick?.name, 'Palmer');
  assert.equal(
    behind.reasoning,
    'You trail by 10. Palmer is the sword, the captaincy that can close the gap. Salah is the shield if you would rather limit the damage.',
  );

  const ahead = captainShieldVsSword({
    myPlayers: [salah, palmer],
    rivalPlayerIds: new Set([salah.id]),
    pointsGap: 8,
  });
  assert.equal(
    ahead.reasoning,
    'You lead by 8. Salah is the shield, so a shared haul does not erase the lead. Palmer is the sword if you want to pull further clear.',
  );

  const level = captainShieldVsSword({
    myPlayers: [meta(1, 'Keeper', { position: 'GKP', form: 9 })],
    rivalPlayerIds: new Set([1]),
    pointsGap: 0,
  });
  assert.equal(level.shield_pick?.name, 'Keeper');
  assert.equal(level.sword_pick, null);
  assert.equal(
    level.reasoning,
    'You are level on points. There is no differential starter to use as a sword. Keeper is the shield.',
  );
});

test('fixture swing averages home and away difficulty over the next gameweeks', () => {
  const fixtures = [
    { event: 16, teamH: 1, teamA: 2, teamHDifficulty: 2, teamADifficulty: 5 },
    { event: 17, teamH: 2, teamA: 1, teamHDifficulty: 4, teamADifficulty: 2 },
    { event: 18, teamH: 1, teamA: 9, teamHDifficulty: 2, teamADifficulty: 2 },
    { event: 16, teamH: 2, teamA: 1, teamHDifficulty: 5, teamADifficulty: 2 },
  ];
  assert.equal(averageFdr(1, [16, 17, 18], fixtures), 2);
  assert.equal(averageFdr(2, [16, 17, 18], fixtures), 4.5);
  const swing = fixtureSwing({
    mine: [meta(103, 'Palmer', { teamId: 1, form: 9.1 })],
    rival: [meta(102, 'Haaland', { teamId: 2, position: 'FWD' })],
    gameweeks: [16, 17, 18],
    fixtures,
  });
  assert.equal(swing.my_avg_fdr, 2);
  assert.equal(swing.rival_avg_fdr, 4.5);
  assert.equal(swing.advantage, 'mine');
  assert.equal(swing.my_players[0]?.avg_fdr, 2);
});

test('rival selection chases first and defends against second', () => {
  const rows = [
    { entry_id: 1, rank: 1 },
    { entry_id: 2, rank: 2 },
    { entry_id: 3, rank: 3 },
  ];
  assert.equal(chooseRival(rows, 2, null), 1);
  assert.equal(chooseRival(rows, 1, null), 2);
  assert.equal(chooseRival(rows, 3, 2), 2);
  assert.equal(chooseRival(rows, 2, 2), null);
  assert.equal(chooseRival(rows, 9, 1), null);
  assert.equal(chooseRival(rows, 2, 99), null);
});

test('transfer plan changes with the gap and the chips that are left', () => {
  assert.deepEqual(transferAndChipPlan({
    myTeamKnown: false,
    rank: null,
    gapToFirst: null,
    cushionOverSecond: null,
    chipsRemaining: [],
    threatNames: [],
    differentialNames: [],
    fixtureAdvantage: 'unknown',
  }), ['Link an FPL team to get transfer and chip advice for your mini-league rank.']);

  const chasing = transferAndChipPlan({
    myTeamKnown: true,
    rank: 4,
    gapToFirst: 48,
    cushionOverSecond: 0,
    chipsRemaining: ['freehit', 'bboost', '3xc'],
    threatNames: ['Haaland'],
    differentialNames: ['Palmer'],
    fixtureAdvantage: 'rival',
  });
  assert.equal(chasing[0], 'The gap to first is 48. Copying the template will not close it.');
  assert.equal(chasing[1], 'Wildcard is gone. Keep Free Hit for a blank or double gameweek.');
  assert.equal(chasing[2], 'Bench Boost needs fifteen starters. Do not play it with a short bench.');

  const leading = transferAndChipPlan({
    myTeamKnown: true,
    rank: 1,
    gapToFirst: 0,
    cushionOverSecond: 24,
    chipsRemaining: [],
    threatNames: [],
    differentialNames: [],
    fixtureAdvantage: 'even',
  });
  assert.equal(leading[0], 'You lead by 24. Hold the chip and only transfer if a starter is out.');
  assert.equal(leading[1], 'No chips left. Free transfers and the captain pick are the only levers.');
});

test('private classic leagues are discovered and pinned ids outside that list are kept', () => {
  const leagues = discoveredLeagues(
    [
      { id: 314, name: 'Overall', leagueType: 's', entryRank: 10, entryLastRank: 11, rankCount: null, startEvent: 1 },
      { id: 590560, name: 'Office', leagueType: 'x', entryRank: 2, entryLastRank: 4, rankCount: null, startEvent: 1 },
      { id: 111, name: 'Friends', leagueType: 'x', entryRank: 6, entryLastRank: 6, rankCount: null, startEvent: 1 },
    ],
    [590560, 222],
  );
  assert.deepEqual(leagues, [
    { id: 222, name: null, entry_rank: null, entry_last_rank: null, pinned: true },
    { id: 590560, name: 'Office', entry_rank: 2, entry_last_rank: 4, pinned: true },
    { id: 111, name: 'Friends', entry_rank: 6, entry_last_rank: 6, pinned: false },
  ]);
});

test('the FPL client sends a browser user agent and caches a path for five minutes of caller time', async () => {
  let clock = 1_000;
  const calls: Array<{ url: string; userAgent: string | null }> = [];
  const client = createFplClient({
    now: () => clock,
    ttlMs: 5 * 60 * 1000,
    fetchImpl: async (input, init) => {
      const headers = new Headers(init?.headers);
      calls.push({ url: String(input), userAgent: headers.get('user-agent') });
      return new Response(JSON.stringify({ ok: calls.length }), { status: 200 });
    },
  });
  assert.deepEqual(await client.get('/api/bootstrap-static/'), { ok: 1 });
  assert.deepEqual(await client.get('/api/bootstrap-static/'), { ok: 1 });
  clock += 5 * 60 * 1000;
  assert.deepEqual(await client.get('/api/bootstrap-static/'), { ok: 2 });
  assert.equal(calls.length, 2);
  assert.equal(calls[0]?.url, 'https://fantasy.premierleague.com/api/bootstrap-static/');
  assert.equal(calls[0]?.userAgent, FPL_USER_AGENT);

  const missing = createFplClient({
    fetchImpl: async () => new Response('missing', { status: 404 }),
  });
  await assert.rejects(() => missing.get('/api/entry/1/'), (err: unknown) => err instanceof FplHttpError && err.status === 404);

  const down = createFplClient({
    fetchImpl: async () => {
      throw new Error('socket hang up');
    },
  });
  await assert.rejects(() => down.get('/api/fixtures/'), (err: unknown) => err instanceof FplUnavailable);
});

function entryBody(id = 6981430) {
  return {
    id,
    name: 'Kalya19',
    player_first_name: 'Kunal',
    player_last_name: 'Ugale',
    summary_overall_points: 1234,
    summary_overall_rank: 50000,
    current_event: 15,
    leagues: {
      classic: [
        { id: 314, name: 'Overall', league_type: 's', entry_rank: 50000, entry_last_rank: 49000 },
        { id: 590560, name: 'Office', league_type: 'x', entry_rank: 2, entry_last_rank: 4 },
        { id: 111, name: 'Friends', league_type: 'x', entry_rank: 6, entry_last_rank: 6 },
      ],
    },
  };
}

test('profile GET and PUT validate the team, preserve omitted pins, and fall back when FPL is down', async () => {
  const fpl = new ScriptedFpl({
    '/api/entry/6981430/': entryBody(),
    '/api/entry/15/': new FplHttpError(404, '/api/entry/15/'),
    '/api/entry/16/': new FplUnavailable('timeout', '/api/entry/16/'),
  });
  const { app, store, token } = createFixture({ fpl });
  token('kunal', claims({ sub: 'user-1' }));
  token('revoked', claims({ sub: 'user-2', app_status: 'revoked' }));

  const anonymous = await app.request('/api/fpl/profile');
  assert.equal(anonymous.status, 401);

  const empty = await app.request('/api/fpl/profile', { headers: auth('kunal') });
  assert.equal(empty.status, 200);
  assert.deepEqual(await empty.json(), { linked: false, profile: null, discovered_leagues: [] });

  const revoked = await app.request('/api/fpl/profile', {
    method: 'PUT',
    headers: auth('revoked', { 'content-type': 'application/json' }),
    body: JSON.stringify({ fpl_team_id: 6981430 }),
  });
  assert.equal(revoked.status, 403);
  assert.deepEqual(await revoked.json(), { error: 'account_revoked' });

  const badId = await app.request('/api/fpl/profile', {
    method: 'PUT',
    headers: auth('kunal', { 'content-type': 'application/json' }),
    body: JSON.stringify({ fpl_team_id: 0 }),
  });
  assert.equal(badId.status, 400);
  assert.deepEqual(await badId.json(), { error: 'invalid_fpl_team_id' });

  const badPins = await app.request('/api/fpl/profile', {
    method: 'PUT',
    headers: auth('kunal', { 'content-type': 'application/json' }),
    body: JSON.stringify({ fpl_team_id: 6981430, pinned_league_ids: [590560, -1] }),
  });
  assert.equal(badPins.status, 400);
  assert.deepEqual(await badPins.json(), { error: 'invalid_pinned_leagues' });

  const unknown = await app.request('/api/fpl/profile', {
    method: 'PUT',
    headers: auth('kunal', { 'content-type': 'application/json' }),
    body: JSON.stringify({ fpl_team_id: 15 }),
  });
  assert.equal(unknown.status, 400);
  assert.deepEqual(await unknown.json(), { error: 'unknown_fpl_team' });

  const down = await app.request('/api/fpl/profile', {
    method: 'PUT',
    headers: auth('kunal', { 'content-type': 'application/json' }),
    body: JSON.stringify({ fpl_team_id: 16 }),
  });
  assert.equal(down.status, 502);

  const extra = await app.request('/api/fpl/profile', {
    method: 'PUT',
    headers: auth('kunal', { 'content-type': 'application/json' }),
    body: JSON.stringify({ fpl_team_id: 6981430, team_name: 'spoof' }),
  });
  assert.equal(extra.status, 400);

  const saved = await app.request('/api/fpl/profile', {
    method: 'PUT',
    headers: auth('kunal', { 'content-type': 'application/json' }),
    body: JSON.stringify({ fpl_team_id: 6981430, pinned_league_ids: [590560, 590560, 222] }),
  });
  assert.equal(saved.status, 200);
  const linked = await saved.json() as {
    linked: boolean;
    profile: { fpl_team_id: number; team_name: string; manager_name: string; pinned_league_ids: number[]; overall_points: number };
    discovered_leagues: Array<{ id: number; pinned: boolean; name: string | null }>;
  };
  assert.equal(linked.linked, true);
  assert.equal(linked.profile.fpl_team_id, 6981430);
  assert.equal(linked.profile.team_name, 'Kalya19');
  assert.equal(linked.profile.manager_name, 'Kunal Ugale');
  assert.equal(linked.profile.overall_points, 1234);
  assert.deepEqual(linked.profile.pinned_league_ids, [590560, 222]);
  assert.equal(linked.discovered_leagues.some((league) => league.id === 314), false);
  assert.equal(linked.discovered_leagues.find((league) => league.id === 222)?.name, null);

  const stored = await store.getFplProfile('user-1');
  assert.equal(stored?.team_name, 'Kalya19');
  assert.deepEqual(stored?.pinned_league_ids, [590560, 222]);

  const kept = await app.request('/api/fpl/profile', {
    method: 'PUT',
    headers: auth('kunal', { 'content-type': 'application/json' }),
    body: JSON.stringify({ fpl_team_id: 6981430 }),
  });
  assert.equal(kept.status, 200);
  const keptBody = await kept.json() as { profile: { pinned_league_ids: number[] } };
  assert.deepEqual(keptBody.profile.pinned_league_ids, [590560, 222]);

  fpl.routes['/api/entry/6981430/'] = new FplUnavailable('down', '/api/entry/6981430/');
  const fallback = await app.request('/api/fpl/profile', { headers: auth('kunal') });
  assert.equal(fallback.status, 200);
  const fallbackBody = await fallback.json() as {
    linked: boolean;
    profile: { team_name: string; overall_points: null; overall_rank: null; current_event: null };
    discovered_leagues: Array<{ id: number; name: null; pinned: boolean }>;
  };
  assert.equal(fallbackBody.linked, true);
  assert.equal(fallbackBody.profile.team_name, 'Kalya19');
  assert.equal(fallbackBody.profile.overall_points, null);
  assert.equal(fallbackBody.profile.overall_rank, null);
  assert.equal(fallbackBody.profile.current_event, null);
  assert.deepEqual(
    fallbackBody.discovered_leagues.map((league) => league.id),
    [590560, 222],
  );
});

function scoutRoutes(pageTwo = false): Record<string, unknown> {
  const first = {
    league: { id: 7, name: 'Office League' },
    standings: {
      has_next: pageTwo,
      results: pageTwo
        ? [{ entry: 1, entry_name: 'A', player_name: 'Alice', rank: 1, last_rank: 1, event_total: 10, total: 100 }]
        : [
            { entry: 1, entry_name: 'A', player_name: 'Alice', rank: 1, last_rank: 2, event_total: 10, total: 100 },
            { entry: 2, entry_name: 'B', player_name: 'Bob', rank: 2, last_rank: 1, event_total: 8, total: 90 },
            { entry: 3, entry_name: 'C', player_name: 'Cara', rank: 3, last_rank: 3, event_total: 6, total: 80 },
          ],
    },
  };
  return {
    '/api/leagues-classic/7/standings/?page_standings=1': first,
    '/api/leagues-classic/7/standings/?page_standings=2': {
      league: { id: 7, name: 'Office League' },
      standings: {
        has_next: false,
        results: [{ entry: 2, entry_name: 'B', player_name: 'Bob', rank: 21, last_rank: 20, event_total: 4, total: 40 }],
      },
    },
    '/api/bootstrap-static/': {
      teams: [
        { id: 1, short_name: 'ARS' },
        { id: 2, short_name: 'MCI' },
      ],
      elements: [
        { id: 101, web_name: 'Salah', team: 1, element_type: 3, form: '8.5', now_cost: 145 },
        { id: 102, web_name: 'Haaland', team: 2, element_type: 4, form: '7.5', now_cost: 150 },
        { id: 103, web_name: 'Palmer', team: 1, element_type: 3, form: '9.1', now_cost: 108 },
      ],
      events: [
        { id: 15, is_current: true, is_next: false, finished: false },
        { id: 16, is_current: false, is_next: true, finished: false },
        { id: 17, is_current: false, is_next: false, finished: false },
        { id: 18, is_current: false, is_next: false, finished: false },
      ],
    },
    '/api/fixtures/': [
      { event: 16, team_h: 1, team_a: 2, team_h_difficulty: 2, team_a_difficulty: 5 },
      { event: 17, team_h: 2, team_a: 1, team_h_difficulty: 4, team_a_difficulty: 2 },
      { event: 18, team_h: 1, team_a: 9, team_h_difficulty: 2, team_a_difficulty: 2 },
    ],
    '/api/entry/1/event/15/picks/': {
      active_chip: '3xc',
      picks: [
        { element: 101, multiplier: 1, is_captain: false, position: 1 },
        { element: 102, multiplier: 3, is_captain: true, position: 2 },
      ],
    },
    '/api/entry/2/event/15/picks/': {
      active_chip: null,
      picks: [
        { element: 101, multiplier: 2, is_captain: true, position: 1 },
        { element: 103, multiplier: 1, is_captain: false, position: 2 },
      ],
    },
    '/api/entry/3/event/15/picks/': {
      active_chip: null,
      picks: [{ element: 101, multiplier: 1, is_captain: true, position: 1 }],
    },
    '/api/entry/1/history/': { chips: [{ name: 'wildcard', event: 2 }, { name: 'wildcard', event: 20 }] },
    '/api/entry/2/history/': { chips: [{ name: 'bboost', event: 4 }] },
    '/api/entry/3/history/': { chips: [] },
  };
}

test('mini-league scout builds ownership, gaps, and the shield versus sword plan', async () => {
  const fpl = new ScriptedFpl(scoutRoutes());
  const { app, store, token } = createFixture({ fpl });
  token('kunal', claims({ sub: 'user-1', app_status: 'approved' }));
  await store.upsertFplProfile('user-1', {
    fpl_team_id: 2,
    team_name: 'Bob FC',
    manager_name: 'Bob',
    pinned_league_ids: [7],
  });

  const guest = await app.request('/api/fpl/leagues/7/scout');
  assert.equal(guest.status, 200);
  assert.equal(guest.headers.get('cache-control'), 'public, max-age=300');
  assert.match(guest.headers.get('vary') ?? '', /\bAuthorization\b/);
  const guestBody = await guest.json() as {
    access_tier: string;
    league: { my_team_id: null; name: string };
    standings: unknown[];
    effective_ownership: unknown[];
    rival_comparison: null;
    transfer_and_chip_plan: null;
  };
  assert.equal(guestBody.access_tier, 'anonymous');
  assert.equal(guestBody.league.my_team_id, null);
  assert.equal(guestBody.league.name, 'Office League');
  assert.ok(guestBody.standings.length > 0);
  assert.deepEqual(guestBody.effective_ownership, []);
  assert.equal(guestBody.rival_comparison, null);
  assert.equal(guestBody.transfer_and_chip_plan, null);

  const scout = await app.request('/api/fpl/leagues/7/scout', { headers: auth('kunal') });
  assert.equal(scout.status, 200);
  assert.equal(scout.headers.get('cache-control'), 'private, max-age=300');
  assert.match(scout.headers.get('vary') ?? '', /\bAuthorization\b/);
  const body = await scout.json() as {
    access_tier: string;
    league: { id: number; name: string; current_gw: number; next_gw: number; manager_count: number; my_team_id: number };
    standings: Array<{ entry_id: number; gap_to_first: number; cushion_over_second: number; is_my_team: boolean; captain_name: string | null; active_chip: string | null; chips_used: string[]; chips_remaining: string[] }>;
    effective_ownership: Array<{ id: number; name: string; ownership_pct: number; effective_ownership_pct: number; owned_by_me: boolean; captained_by_me: boolean; rival_count: number; classification: string; team_short: string; position: string; price: number }>;
    rival_comparison: {
      points_gap: number;
      my_team: { entry_id: number };
      rival_team: { entry_id: number };
      shared_players: Array<{ name: string }>;
      my_differentials: Array<{ name: string }>;
      rival_differentials: Array<{ name: string }>;
      captain_shield_vs_sword: { shield_pick: { name: string }; sword_pick: { name: string }; reasoning: string };
      fixture_swing: { gameweeks: number[]; my_avg_fdr: number; rival_avg_fdr: number; advantage: string };
    };
    transfer_and_chip_plan: { recommendations: string[] };
  };
  assert.equal(body.access_tier, 'authenticated');
  assert.ok(body.effective_ownership.length > 0);
  assert.ok(body.transfer_and_chip_plan.recommendations.length > 0);
  assert.deepEqual(body.league, {
    id: 7,
    name: 'Office League',
    current_gw: 15,
    next_gw: 16,
    manager_count: 3,
    league_size: 3,
    my_team_id: 2,
  });
  const bob = body.standings.find((row) => row.entry_id === 2);
  const alice = body.standings.find((row) => row.entry_id === 1);
  assert.equal(bob?.gap_to_first, 10);
  assert.equal(bob?.cushion_over_second, 0);
  assert.equal(bob?.is_my_team, true);
  assert.equal(bob?.captain_name, 'Salah');
  assert.deepEqual(bob?.chips_used, ['bboost']);
  assert.deepEqual(bob?.chips_remaining, ['wildcard', 'wildcard', 'freehit', '3xc']);
  assert.equal(alice?.cushion_over_second, 10);
  assert.equal(alice?.active_chip, '3xc');
  assert.deepEqual(alice?.chips_remaining, ['freehit', 'bboost']);

  const salah = body.effective_ownership.find((player) => player.id === 101);
  const haaland = body.effective_ownership.find((player) => player.id === 102);
  assert.equal(salah?.effective_ownership_pct, 133.3);
  assert.equal(salah?.ownership_pct, 100);
  assert.equal(salah?.captained_by_me, true);
  assert.equal(salah?.rival_count, 2);
  assert.equal(salah?.classification, 'shield');
  assert.equal(salah?.team_short, 'ARS');
  assert.equal(salah?.position, 'MID');
  assert.equal(salah?.price, 14.5);
  assert.equal(haaland?.effective_ownership_pct, 100);
  assert.equal(haaland?.owned_by_me, false);
  assert.equal(haaland?.classification, 'threat');

  assert.equal(body.rival_comparison.rival_team.entry_id, 1);
  assert.equal(body.rival_comparison.my_team.entry_id, 2);
  assert.equal(body.rival_comparison.points_gap, -10);
  assert.deepEqual(body.rival_comparison.shared_players.map((player) => player.name), ['Salah']);
  assert.deepEqual(body.rival_comparison.my_differentials.map((player) => player.name), ['Palmer']);
  assert.deepEqual(body.rival_comparison.rival_differentials.map((player) => player.name), ['Haaland']);
  assert.equal(body.rival_comparison.captain_shield_vs_sword.shield_pick.name, 'Salah');
  assert.equal(body.rival_comparison.captain_shield_vs_sword.sword_pick.name, 'Palmer');
  assert.match(body.rival_comparison.captain_shield_vs_sword.reasoning, /You trail by 10/);
  assert.deepEqual(body.rival_comparison.fixture_swing.gameweeks, [16, 17, 18]);
  assert.equal(body.rival_comparison.fixture_swing.my_avg_fdr, 2);
  assert.equal(body.rival_comparison.fixture_swing.rival_avg_fdr, 4.5);
  assert.equal(body.rival_comparison.fixture_swing.advantage, 'mine');
  assert.equal(
    body.transfer_and_chip_plan.recommendations[0],
    'You are 10 behind first. Captain a sword from your differentials (Palmer).',
  );
  assert.ok(body.transfer_and_chip_plan.recommendations.some((line) => line.includes('Triple Captain')));

  const explicitGuest = await app.request('/api/fpl/leagues/7/scout?myTeamId=1&rivalTeamId=3');
  assert.equal(explicitGuest.status, 200);
  assert.match(explicitGuest.headers.get('vary') ?? '', /\bAuthorization\b/);
  const explicitGuestBody = await explicitGuest.json() as {
    access_tier: string;
    league: { my_team_id: number; name: string };
    standings: Array<{ entry_id: number; is_my_team: boolean }>;
    effective_ownership: unknown[];
    rival_comparison: null;
    transfer_and_chip_plan: null;
  };
  assert.equal(explicitGuestBody.access_tier, 'anonymous');
  assert.equal(explicitGuestBody.league.my_team_id, 1);
  assert.equal(explicitGuestBody.league.name, 'Office League');
  assert.equal(explicitGuestBody.standings.find((row) => row.entry_id === 1)?.is_my_team, true);
  assert.deepEqual(explicitGuestBody.effective_ownership, []);
  assert.equal(explicitGuestBody.rival_comparison, null);
  assert.equal(explicitGuestBody.transfer_and_chip_plan, null);

  const explicit = await app.request('/api/fpl/leagues/7/scout?myTeamId=1&rivalTeamId=3', { headers: auth('kunal') });
  assert.equal(explicit.status, 200);
  assert.match(explicit.headers.get('vary') ?? '', /\bAuthorization\b/);
  const explicitBody = await explicit.json() as {
    access_tier: string;
    league: { my_team_id: number };
    effective_ownership: unknown[];
    rival_comparison: { rival_team: { entry_id: number } };
    transfer_and_chip_plan: { recommendations: string[] };
  };
  assert.equal(explicitBody.access_tier, 'authenticated');
  assert.equal(explicitBody.league.my_team_id, 1);
  assert.equal(explicitBody.rival_comparison.rival_team.entry_id, 3);
  assert.ok(explicitBody.effective_ownership.length > 0);
  assert.ok(explicitBody.transfer_and_chip_plan.recommendations.length > 0);

  const same = await app.request('/api/fpl/leagues/7/scout?myTeamId=2&rivalTeamId=2');
  assert.equal(same.status, 400);
  assert.deepEqual(await same.json(), { error: 'invalid_rival' });

  const missingRival = await app.request('/api/fpl/leagues/7/scout?myTeamId=2&rivalTeamId=99');
  assert.equal(missingRival.status, 404);
  assert.deepEqual(await missingRival.json(), { error: 'rival_not_found' });

  const badLeague = await app.request('/api/fpl/leagues/nope/scout');
  assert.equal(badLeague.status, 400);
  const missingLeague = await app.request('/api/fpl/leagues/8/scout');
  assert.equal(missingLeague.status, 404);

  const badToken = await app.request('/api/fpl/leagues/7/scout', { headers: auth('nope') });
  assert.equal(badToken.status, 401);
});

test('pending mini-league reads stay anonymous and revoked reads are blocked', async () => {
  const fpl = new ScriptedFpl(scoutRoutes());
  const { app, store, token } = createFixture({ fpl });
  token('pending', claims({
    sub: 'user-1',
    app_status: 'pending',
    app_role: 'admin',
    grants: [{ league: 'srca', team: 'dabangg', scope: 'team' }],
  }));
  token('revoked', claims({ sub: 'user-2', app_status: 'revoked', app_role: 'admin' }));
  await store.upsertFplProfile('user-1', {
    fpl_team_id: 2,
    team_name: 'Bob FC',
    manager_name: 'Bob',
    pinned_league_ids: [7],
  });

  const before = fpl.calls.length;
  const scout = await app.request('/api/fpl/leagues/7/scout', { headers: auth('pending') });
  assert.equal(scout.status, 200);
  assert.equal(scout.headers.get('cache-control'), 'public, max-age=300');
  const body = await scout.json() as {
    access_tier: string;
    league: { my_team_id: null };
    effective_ownership: unknown[];
    rival_comparison: null;
    transfer_and_chip_plan: null;
  };
  assert.equal(body.access_tier, 'anonymous');
  assert.equal(body.league.my_team_id, null);
  assert.deepEqual(body.effective_ownership, []);
  assert.equal(body.rival_comparison, null);
  assert.equal(body.transfer_and_chip_plan, null);
  assert.equal(fpl.calls.slice(before).includes('/api/entry/2/'), false);

  const guest = await app.request('/api/fpl/leagues/7/scout?myTeamId=1&rivalTeamId=3');
  const explicit = await app.request('/api/fpl/leagues/7/scout?myTeamId=1&rivalTeamId=3', { headers: auth('pending') });
  assert.equal(explicit.status, 200);
  assert.equal(explicit.headers.get('cache-control'), guest.headers.get('cache-control'));
  assert.deepEqual(await explicit.json(), await guest.json());

  const standings = await app.request('/api/fpl/leagues/7/standings', { headers: auth('pending') });
  assert.equal(standings.status, 200);
  assert.equal(standings.headers.get('cache-control'), 'public, max-age=300');

  const profile = await app.request('/api/fpl/profile', { headers: auth('pending') });
  assert.equal(profile.status, 403);
  assert.deepEqual(await profile.json(), { error: 'account_pending' });

  const write = await app.request('/api/fpl/profile', {
    method: 'PUT',
    headers: auth('pending', { 'content-type': 'application/json' }),
    body: JSON.stringify({ fpl_team_id: 6981430 }),
  });
  assert.equal(write.status, 403);
  assert.deepEqual(await write.json(), { error: 'account_pending' });
  assert.equal((await store.getFplProfile('user-1'))?.fpl_team_id, 2);

  for (const path of ['/api/fpl/leagues/7/scout', '/api/fpl/leagues/7/standings', '/api/fpl/profile']) {
    const revoked = await app.request(path, { headers: auth('revoked') });
    assert.equal(revoked.status, 403, path);
    assert.deepEqual(await revoked.json(), { error: 'account_revoked' });
  }

  const revokedWrite = await app.request('/api/fpl/profile', {
    method: 'PUT',
    headers: auth('revoked', { 'content-type': 'application/json' }),
    body: JSON.stringify({ fpl_team_id: 6981430 }),
  });
  assert.equal(revokedWrite.status, 403);
  assert.deepEqual(await revokedWrite.json(), { error: 'account_revoked' });
});

function largeLeagueRoutes(entry: unknown, hasNext = true) {
  return {
    '/api/leagues-classic/77/standings/?page_standings=1': {
      league: { id: 77, name: 'Ipswich Town' },
      standings: {
        has_next: hasNext,
        results: [
          { entry: 1, entry_name: 'Leader', player_name: 'Ada', rank: 1, last_rank: 1, event_total: 80, total: 2000 },
          { entry: 2, entry_name: 'Second', player_name: 'Bea', rank: 2, last_rank: 3, event_total: 70, total: 1900 },
        ],
      },
    },
    '/api/bootstrap-static/': {
      teams: [{ id: 1, short_name: 'IPS' }],
      elements: [{ id: 101, web_name: 'Salah', team: 1, element_type: 3, form: '1.0', now_cost: 100 }],
      events: [
        { id: 13, is_current: true, is_next: false, finished: false },
        { id: 14, is_current: false, is_next: true, finished: false },
      ],
    },
    '/api/fixtures/': [],
    '/api/entry/9001/': entry,
  };
}

type ScriptedLeague = {
  id: number;
  name: string;
  league_type: string;
  entry_rank: number;
  entry_last_rank: number;
  rank_count?: number;
  start_event?: number;
};

function classicMembership(partial: Partial<ScriptedLeague> = {}): {
  id: number;
  name: string;
  player_first_name: string;
  player_last_name: string;
  summary_overall_points: number;
  summary_overall_rank: number;
  current_event: number;
  leagues: { classic: ScriptedLeague[]; h2h: ScriptedLeague[] };
} {
  return {
    id: 9001,
    name: 'Deep XI',
    player_first_name: 'Kunal',
    player_last_name: 'Ugale',
    summary_overall_points: 800,
    summary_overall_rank: 500000,
    current_event: 13,
    leagues: {
      classic: [
        {
          id: 77,
          name: 'Ipswich Town',
          league_type: 'x',
          entry_rank: 4120,
          entry_last_rank: 4300,
          rank_count: 12450,
          start_event: 1,
          ...partial,
        },
      ],
      h2h: [],
    },
  };
}

async function scoutLargeLeague(entry: unknown, hasNext = true) {
  const fpl = new ScriptedFpl(largeLeagueRoutes(entry, hasNext));
  const { app, store, token } = createFixture({ fpl });
  token('kunal', claims({ sub: 'user-1' }));
  await store.upsertFplProfile('user-1', {
    fpl_team_id: 9001,
    team_name: 'Deep XI',
    manager_name: 'Kunal Ugale',
    pinned_league_ids: [77],
  });
  const res = await app.request('/api/fpl/leagues/77/scout', { headers: auth('kunal') });
  assert.equal(res.status, 200);
  const body = await res.json() as {
    league: { league_size: number | null; manager_count: number; my_team_id: number };
    standings: Array<{
      entry_id: number;
      rank: number;
      last_rank: number | null;
      total_points: number | null;
      gap_to_first: number | null;
      is_my_team: boolean;
    }>;
    transfer_and_chip_plan: { recommendations: string[] };
  };
  return { body, calls: fpl.calls };
}

test('scout ranks a manager below the fetched slice from entry.leagues.classic', async () => {
  const { body, calls } = await scoutLargeLeague(classicMembership());
  const mine = body.standings.find((row) => row.is_my_team);
  assert.equal(mine?.entry_id, 9001);
  assert.equal(mine?.rank, 4120);
  assert.equal(mine?.last_rank, 4300);
  assert.equal(mine?.total_points, 800);
  assert.equal(mine?.gap_to_first, 1200);
  assert.equal(body.league.league_size, 12450);
  assert.equal(body.league.my_team_id, 9001);
  assert.ok(calls.includes('/api/entry/9001/'));
  assert.equal(
    body.transfer_and_chip_plan.recommendations.some((line) => /not in this mini-league/i.test(line)),
    false,
  );

  const midSeason = await scoutLargeLeague(classicMembership({ start_event: 8, rank_count: 500000 }));
  const ranked = midSeason.body.standings.find((row) => row.is_my_team);
  assert.equal(ranked?.rank, 4120);
  assert.equal(ranked?.gap_to_first, null);
  assert.equal(ranked?.total_points, null);
  assert.equal(midSeason.body.league.league_size, 500000);
  assert.equal(
    midSeason.body.transfer_and_chip_plan.recommendations.some((line) => /not in this mini-league/i.test(line)),
    false,
  );
});

test('scout ranks a head-to-head member who is outside the classic standings slice', async () => {
  const entry = classicMembership();
  entry.leagues.classic = [
    { id: 314, name: 'Overall', league_type: 's', entry_rank: 500000, entry_last_rank: 490000, rank_count: 11000000, start_event: 1 },
  ];
  entry.leagues.h2h = [
    { id: 77, name: 'Ipswich H2H', league_type: 'x', entry_rank: 500000, entry_last_rank: 480000, rank_count: 250000, start_event: 1 },
  ];
  const { body } = await scoutLargeLeague(entry);
  const mine = body.standings.find((row) => row.is_my_team);
  assert.equal(mine?.rank, 500000);
  assert.equal(mine?.last_rank, 480000);
  assert.equal(mine?.gap_to_first, 1200);
  assert.equal(body.league.league_size, 250000);
  assert.equal(
    body.transfer_and_chip_plan.recommendations.some((line) => /not in this mini-league/i.test(line)),
    false,
  );
});

test('scout reports not in league only when the manager is absent from standings and entry leagues', async () => {
  const entry = classicMembership();
  entry.leagues.classic = [
    { id: 88, name: 'Other League', league_type: 'x', entry_rank: 4, entry_last_rank: 4, rank_count: 30, start_event: 1 },
  ];
  entry.leagues.h2h = [
    { id: 89, name: 'Other H2H', league_type: 'x', entry_rank: 2, entry_last_rank: 2, rank_count: 8, start_event: 1 },
  ];
  const { body } = await scoutLargeLeague(entry);
  const report = body as typeof body & { my_team: { in_league: boolean; rank: number | null } | null };
  assert.equal(report.standings.some((row) => row.is_my_team), false);
  assert.equal(report.my_team?.in_league, false);
  assert.equal(report.my_team?.rank, null);
  assert.equal(report.league.league_size, null);
});

test('league size uses a finished standings list and omits a truncated slice without rank_count', async () => {
  const counted = classicMembership({ rank_count: 999, entry_rank: 2 });
  const preferred = await scoutLargeLeague(counted, false);
  assert.equal(preferred.body.standings.find((row) => row.entry_id === 9001)?.rank, 2);
  assert.equal(preferred.body.league.league_size, 999);

  const entry = classicMembership();
  entry.leagues.classic = [
    { id: 77, name: 'Ipswich Town', league_type: 'x', entry_rank: 2, entry_last_rank: 3, start_event: 1 },
  ];
  const truncated = await scoutLargeLeague(entry, true);
  assert.equal(truncated.body.standings.find((row) => row.entry_id === 9001)?.rank, 2);
  assert.equal(truncated.body.league.league_size, null);

  const complete = await scoutLargeLeague(entry, false);
  assert.equal(complete.body.league.league_size, 2);
});

test('scout ranks a saved team outside page 1 from entry without another standings page', async () => {
  const fpl = new ScriptedFpl(scoutRoutes(true));
  fpl.routes['/api/entry/2/'] = {
    id: 2,
    name: 'B',
    player_first_name: 'Bob',
    player_last_name: '',
    summary_overall_points: 40,
    summary_event_points: 4,
    leagues: {
      classic: [{
        id: 7,
        name: 'Office League',
        league_type: 'x',
        entry_rank: 21,
        entry_last_rank: 20,
        rank_count: 40,
        start_event: 1,
      }],
      h2h: [],
    },
  };
  const { app, store, token } = createFixture({ fpl });
  token('kunal', claims({ sub: 'user-1' }));
  await store.upsertFplProfile('user-1', {
    fpl_team_id: 2,
    team_name: 'Bob FC',
    manager_name: 'Bob',
    pinned_league_ids: [],
  });
  const res = await app.request('/api/fpl/leagues/7/scout', { headers: auth('kunal') });
  assert.equal(res.status, 200);
  const body = await res.json() as {
    standings_page: number;
    standings_has_next: boolean;
    standings_page_size: number;
    league: { manager_count: number };
    standings: Array<{ entry_id: number; is_my_team: boolean; rank: number }>;
  };
  assert.equal(body.standings_page, 1);
  assert.equal(body.standings_has_next, true);
  assert.equal(body.standings_page_size, 50);
  assert.equal(body.league.manager_count, 1);
  assert.equal(body.standings.find((row) => row.is_my_team)?.rank, 21);
  assert.equal(fpl.calls.includes('/api/leagues-classic/7/standings/?page_standings=2'), false);
  assert.ok(fpl.calls.includes('/api/leagues-classic/7/standings/?page_standings=1'));
  assert.ok(fpl.calls.includes('/api/entry/2/event/15/picks/'));
});

function ipswichRoutes(): Record<string, unknown> {
  return {
    '/api/leagues-classic/12/standings/?page_standings=1': {
      league: { id: 12, name: 'Ipswich Town' },
      standings: {
        has_next: false,
        results: [
          { entry: 501, entry_name: 'Town XI', player_name: 'Alex', rank: 1, last_rank: 1, event_total: 70, total: 1600 },
          { entry: 502, entry_name: 'Second XI', player_name: 'Blair', rank: 2, last_rank: 2, event_total: 40, total: 1500 },
        ],
      },
    },
    '/api/bootstrap-static/': {
      teams: [
        { id: 1, short_name: 'ARS' },
        { id: 2, short_name: 'MCI' },
      ],
      elements: [
        { id: 101, web_name: 'Salah', team: 1, element_type: 3, form: '8.5', now_cost: 145 },
        { id: 102, web_name: 'Haaland', team: 2, element_type: 4, form: '7.5', now_cost: 150 },
        { id: 103, web_name: 'Palmer', team: 1, element_type: 3, form: '9.1', now_cost: 108 },
      ],
      events: [
        { id: 15, is_current: true, is_next: false, finished: false },
        { id: 16, is_current: false, is_next: true, finished: false },
        { id: 17, is_current: false, is_next: false, finished: false },
        { id: 18, is_current: false, is_next: false, finished: false },
      ],
    },
    '/api/fixtures/': [
      { event: 16, team_h: 1, team_a: 2, team_h_difficulty: 2, team_a_difficulty: 5 },
      { event: 17, team_h: 2, team_a: 1, team_h_difficulty: 4, team_a_difficulty: 2 },
      { event: 18, team_h: 1, team_a: 9, team_h_difficulty: 2, team_a_difficulty: 2 },
    ],
    '/api/entry/501/event/15/picks/': {
      active_chip: null,
      picks: [
        { element: 101, multiplier: 1, is_captain: false, position: 1 },
        { element: 102, multiplier: 2, is_captain: true, position: 2 },
      ],
    },
    '/api/entry/502/event/15/picks/': {
      active_chip: null,
      picks: [{ element: 101, multiplier: 2, is_captain: true, position: 1 }],
    },
    '/api/entry/501/history/': { chips: [] },
    '/api/entry/502/history/': { chips: [] },
    '/api/entry/6981430/': {
      id: 6981430,
      name: 'Kalya19',
      player_first_name: 'Kunal',
      player_last_name: 'Ugale',
      summary_overall_points: 1400,
      summary_event_points: 55,
      summary_overall_rank: 250000,
    },
    '/api/entry/6981430/event/15/picks/': {
      active_chip: null,
      picks: [
        { element: 101, multiplier: 2, is_captain: true, position: 1 },
        { element: 103, multiplier: 1, is_captain: false, position: 2 },
      ],
    },
    '/api/entry/6981430/history/': { chips: [{ name: 'bboost', event: 4 }] },
  };
}

test('authenticated scout loads myTeamId 6981430 when it is outside league 12', async () => {
  const fpl = new ScriptedFpl(ipswichRoutes());
  const { app, store, token } = createFixture({ fpl });
  token('kunal', claims({ sub: 'user-1' }));
  await store.upsertFplProfile('user-1', {
    fpl_team_id: 6981430,
    team_name: 'Kalya19',
    manager_name: 'Kunal Ugale',
    pinned_league_ids: [12],
  });

  const guest = await app.request('/api/fpl/leagues/12/scout?myTeamId=6981430');
  assert.equal(guest.status, 200);
  const guestBody = await guest.json() as { access_tier: string; my_team: null; rival_comparison: null; standings: Array<{ is_my_team: boolean }> };
  assert.equal(guestBody.access_tier, 'anonymous');
  assert.equal(guestBody.my_team, null);
  assert.equal(guestBody.rival_comparison, null);
  assert.equal(guestBody.standings.some((row) => row.is_my_team), false);
  assert.equal(fpl.calls.some((path) => path.includes('/api/entry/6981430')), false);

  const scout = await app.request('/api/fpl/leagues/12/scout', { headers: auth('kunal') });
  assert.equal(scout.status, 200);
  const body = await scout.json() as {
    access_tier: string;
    league: { id: number; name: string; my_team_id: number; manager_count: number };
    standings: Array<{ entry_id: number; is_my_team: boolean }>;
    my_team: {
      entry_id: number;
      team_name: string;
      manager_name: string;
      in_league: boolean;
      rank: number | null;
      gap_to_first: number | null;
      chips_remaining: string[];
      chips_used: string[];
      captain_name: string | null;
    };
    effective_ownership: Array<{ id: number; name: string; ownership_pct: number; effective_ownership_pct: number; owned_by_me: boolean; captained_by_me: boolean; classification: string }>;
    rival_comparison: {
      points_gap: number;
      my_team: { entry_id: number; in_league?: boolean };
      rival_team: { entry_id: number };
      shared_players: Array<{ name: string }>;
      my_differentials: Array<{ name: string }>;
      rival_differentials: Array<{ name: string }>;
      captain_shield_vs_sword: { shield_pick: { name: string }; sword_pick: { name: string }; reasoning: string };
      fixture_swing: { gameweeks: number[]; my_avg_fdr: number; rival_avg_fdr: number; advantage: string };
    };
    transfer_and_chip_plan: { recommendations: string[] };
  };
  assert.equal(body.access_tier, 'authenticated');
  assert.equal(body.league.id, 12);
  assert.equal(body.league.name, 'Ipswich Town');
  assert.equal(body.league.my_team_id, 6981430);
  assert.equal(body.league.manager_count, 2);
  assert.equal(body.standings.some((row) => row.is_my_team), false);
  assert.equal(body.my_team.entry_id, 6981430);
  assert.equal(body.my_team.team_name, 'Kalya19');
  assert.equal(body.my_team.manager_name, 'Kunal Ugale');
  assert.equal(body.my_team.in_league, false);
  assert.equal(body.my_team.rank, null);
  assert.equal(body.my_team.gap_to_first, null);
  assert.equal(body.my_team.captain_name, 'Salah');
  assert.deepEqual(body.my_team.chips_used, ['bboost']);
  assert.deepEqual(body.my_team.chips_remaining, ['wildcard', 'wildcard', 'freehit', '3xc']);
  assert.ok(fpl.calls.includes('/api/entry/6981430/'));
  assert.ok(fpl.calls.includes('/api/entry/6981430/event/15/picks/'));
  assert.ok(fpl.calls.includes('/api/entry/6981430/history/'));

  const salah = body.effective_ownership.find((player) => player.id === 101);
  const haaland = body.effective_ownership.find((player) => player.id === 102);
  const palmer = body.effective_ownership.find((player) => player.id === 103);
  assert.equal(salah?.ownership_pct, 100);
  assert.equal(salah?.effective_ownership_pct, 150);
  assert.equal(salah?.owned_by_me, true);
  assert.equal(salah?.captained_by_me, true);
  assert.equal(salah?.classification, 'shield');
  assert.equal(haaland?.owned_by_me, false);
  assert.equal(haaland?.classification, 'threat');
  assert.equal(palmer?.owned_by_me, true);
  assert.equal(palmer?.captained_by_me, false);
  assert.equal(palmer?.ownership_pct, 0);

  assert.equal(body.rival_comparison.rival_team.entry_id, 501);
  assert.equal(body.rival_comparison.my_team.entry_id, 6981430);
  assert.equal(body.rival_comparison.my_team.in_league, false);
  assert.equal(body.rival_comparison.points_gap, -200);
  assert.deepEqual(body.rival_comparison.shared_players.map((player) => player.name), ['Salah']);
  assert.deepEqual(body.rival_comparison.my_differentials.map((player) => player.name), ['Palmer']);
  assert.deepEqual(body.rival_comparison.rival_differentials.map((player) => player.name), ['Haaland']);
  assert.equal(body.rival_comparison.captain_shield_vs_sword.shield_pick.name, 'Salah');
  assert.equal(body.rival_comparison.captain_shield_vs_sword.sword_pick.name, 'Palmer');
  assert.match(body.rival_comparison.captain_shield_vs_sword.reasoning, /You trail by 200/);
  assert.deepEqual(body.rival_comparison.fixture_swing.gameweeks, [16, 17, 18]);
  assert.equal(body.rival_comparison.fixture_swing.my_avg_fdr, 2);
  assert.equal(body.rival_comparison.fixture_swing.rival_avg_fdr, 4.5);
  assert.equal(body.rival_comparison.fixture_swing.advantage, 'mine');
  assert.equal(
    body.transfer_and_chip_plan.recommendations[0],
    'Your team is not in this mini-league, so the plan cannot use a rank or a gap.',
  );
  assert.equal(body.transfer_and_chip_plan.recommendations.some((line) => /gap to first/i.test(line)), false);
  assert.ok(body.transfer_and_chip_plan.recommendations.some((line) => line.includes('Triple Captain')));
  assert.ok(body.transfer_and_chip_plan.recommendations.some((line) => line.includes('wildcard, freehit, 3xc')));

  const explicit = await app.request('/api/fpl/leagues/12/scout?rivalTeamId=502', { headers: auth('kunal') });
  assert.equal(explicit.status, 200);
  const explicitBody = await explicit.json() as { rival_comparison: { rival_team: { entry_id: number } } };
  assert.equal(explicitBody.rival_comparison.rival_team.entry_id, 502);
});


function standingResult(entry: number, name: string, manager: string, rank: number, total: number, eventTotal = 10) {
  return {
    entry,
    entry_name: name,
    player_name: manager,
    rank,
    last_rank: rank + 1,
    event_total: eventTotal,
    total,
  };
}

test('scout loads only standings page 1 and reports pagination metadata', async () => {
  const fpl = new ScriptedFpl({
    '/api/leagues-classic/77/standings/?page_standings=1': {
      league: { id: 77, name: 'Ipswich Town' },
      standings: {
        has_next: true,
        results: [
          standingResult(1, 'Leader', 'Ada', 1, 2000, 80),
          standingResult(2, 'Second', 'Bea', 2, 1900, 70),
        ],
      },
    },
    '/api/leagues-classic/77/standings/?page_standings=2': {
      league: { id: 77, name: 'Ipswich Town' },
      standings: { has_next: true, results: [standingResult(51, 'Later', 'Cy', 51, 100)] },
    },
    '/api/leagues-classic/77/standings/?page_standings=3': {
      league: { id: 77, name: 'Ipswich Town' },
      standings: { has_next: true, results: [standingResult(101, 'Third', 'Dee', 101, 50)] },
    },
    '/api/leagues-classic/77/standings/?page_standings=4': {
      league: { id: 77, name: 'Ipswich Town' },
      standings: { has_next: false, results: [standingResult(151, 'Fourth', 'Eve', 151, 10)] },
    },
    '/api/bootstrap-static/': { teams: [], elements: [], events: [{ id: 13, is_current: true, is_next: false, finished: false }] },
    '/api/fixtures/': [],
  });
  const { app } = createFixture({ fpl });
  const res = await app.request('/api/fpl/leagues/77/scout');
  assert.equal(res.status, 200);
  const body = await res.json() as {
    standings_page: number;
    standings_has_next: boolean;
    standings_page_size: number;
    standings: Array<{ entry_id: number }>;
    league: { manager_count: number };
  };
  assert.equal(body.standings_page, 1);
  assert.equal(body.standings_has_next, true);
  assert.equal(body.standings_page_size, 50);
  assert.equal(body.league.manager_count, 2);
  assert.deepEqual(body.standings.map((row) => row.entry_id), [1, 2]);
  assert.deepEqual(
    fpl.calls.filter((path) => path.includes('standings')),
    ['/api/leagues-classic/77/standings/?page_standings=1'],
  );
});

function officePageRoutes(): Record<string, unknown> {
  return {
    '/api/leagues-classic/7/standings/?page_standings=1': {
      league: { id: 7, name: 'Office League' },
      standings: {
        has_next: true,
        results: [
          standingResult(1, 'A', 'Alice', 1, 1000, 10),
          standingResult(2, 'B', 'Bob', 2, 900, 8),
        ],
      },
    },
    '/api/leagues-classic/7/standings/?page_standings=2': {
      league: { id: 7, name: 'Office League' },
      standings: {
        has_next: false,
        results: [standingResult(80, 'Deep FC', 'Dee Long', 80, 700, 4)],
      },
    },
    '/api/bootstrap-static/': {
      teams: [
        { id: 1, short_name: 'ARS' },
        { id: 2, short_name: 'MCI' },
      ],
      elements: [
        { id: 101, web_name: 'Salah', team: 1, element_type: 3, form: '8.5', now_cost: 145 },
        { id: 102, web_name: 'Haaland', team: 2, element_type: 4, form: '7.5', now_cost: 150 },
        { id: 103, web_name: 'Palmer', team: 1, element_type: 3, form: '9.1', now_cost: 108 },
      ],
      events: [
        { id: 15, is_current: true, is_next: false, finished: false },
        { id: 16, is_current: false, is_next: true, finished: false },
      ],
    },
    '/api/fixtures/': [
      { event: 16, team_h: 1, team_a: 2, team_h_difficulty: 2, team_a_difficulty: 4 },
    ],
    '/api/entry/2/event/15/picks/': {
      active_chip: null,
      picks: [
        { element: 101, multiplier: 2, is_captain: true, position: 1 },
        { element: 103, multiplier: 1, is_captain: false, position: 2 },
      ],
    },
    '/api/entry/2/history/': { chips: [] },
    '/api/entry/1/event/15/picks/': { active_chip: null, picks: [{ element: 101, multiplier: 1, is_captain: true, position: 1 }] },
    '/api/entry/1/history/': { chips: [] },
    '/api/entry/80/': {
      id: 80,
      name: 'Deep FC',
      player_first_name: 'Dee',
      player_last_name: 'Long',
      summary_overall_points: 700,
      summary_event_points: 4,
      leagues: {
        classic: [{
          id: 7,
          name: 'Office League',
          league_type: 'x',
          entry_rank: 80,
          entry_last_rank: 81,
          rank_count: 120,
          start_event: 1,
        }],
        h2h: [],
      },
    },
    '/api/entry/80/event/15/picks/': {
      active_chip: null,
      picks: [{ element: 102, multiplier: 2, is_captain: true, position: 1 }],
    },
    '/api/entry/80/history/': { chips: [] },
    '/api/entry/81/': {
      id: 81,
      name: 'Other League FC',
      player_first_name: 'Otto',
      player_last_name: 'Side',
      summary_overall_points: 10,
      leagues: {
        classic: [{
          id: 99,
          name: 'Somewhere Else',
          league_type: 'x',
          entry_rank: 4,
          entry_last_rank: 4,
          rank_count: 10,
          start_event: 1,
        }],
        h2h: [],
      },
    },
  };
}

test('scout compares a rival who is outside standings page 1', async () => {
  const fpl = new ScriptedFpl(officePageRoutes());
  const { app, token } = createFixture({ fpl });
  token('kunal', claims({ sub: 'user-1' }));
  const res = await app.request('/api/fpl/leagues/7/scout?myTeamId=2&rivalTeamId=80', { headers: auth('kunal') });
  assert.equal(res.status, 200);
  const body = await res.json() as {
    standings: Array<{ entry_id: number }>;
    rival_comparison: {
      points_gap: number;
      my_team: { entry_id: number };
      rival_team: { entry_id: number; team_name: string; manager_name: string; rank: number; total_points: number };
      shared_players: Array<{ name: string }>;
      my_differentials: Array<{ name: string }>;
      rival_differentials: Array<{ name: string }>;
    };
  };
  assert.deepEqual(body.standings.map((row) => row.entry_id), [1, 2]);
  assert.equal(body.rival_comparison.my_team.entry_id, 2);
  assert.equal(body.rival_comparison.rival_team.entry_id, 80);
  assert.equal(body.rival_comparison.rival_team.team_name, 'Deep FC');
  assert.equal(body.rival_comparison.rival_team.manager_name, 'Dee Long');
  assert.equal(body.rival_comparison.rival_team.rank, 80);
  assert.equal(body.rival_comparison.rival_team.total_points, 700);
  assert.equal(body.rival_comparison.points_gap, 200);
  assert.deepEqual(body.rival_comparison.shared_players, []);
  assert.deepEqual(body.rival_comparison.my_differentials.map((player) => player.name), ['Palmer', 'Salah']);
  assert.deepEqual(body.rival_comparison.rival_differentials.map((player) => player.name), ['Haaland']);
  assert.equal(fpl.calls.includes('/api/leagues-classic/7/standings/?page_standings=2'), false);
  assert.equal(fpl.calls.includes('/api/entry/80/'), true);
  assert.equal(fpl.calls.includes('/api/entry/80/event/15/picks/'), true);
  assert.equal(fpl.calls.includes('/api/entry/80/history/'), true);

  const outsider = await app.request('/api/fpl/leagues/7/scout?myTeamId=2&rivalTeamId=81', { headers: auth('kunal') });
  assert.equal(outsider.status, 404);
  assert.deepEqual(await outsider.json(), { error: 'rival_not_found' });

  const missing = await app.request('/api/fpl/leagues/7/scout?myTeamId=2&rivalTeamId=99', { headers: auth('kunal') });
  assert.equal(missing.status, 404);
  assert.deepEqual(await missing.json(), { error: 'rival_not_found' });

  const beforeGuest = fpl.calls.length;
  const guest = await app.request('/api/fpl/leagues/7/scout?myTeamId=2&rivalTeamId=80');
  assert.equal(guest.status, 200);
  const guestBody = await guest.json() as { rival_comparison: null; standings: Array<{ entry_id: number }> };
  assert.equal(guestBody.rival_comparison, null);
  assert.equal(guestBody.standings.some((row) => row.entry_id === 80), false);
  const guestCalls = fpl.calls.slice(beforeGuest);
  assert.equal(guestCalls.includes('/api/leagues-classic/7/standings/?page_standings=2'), false);
  assert.equal(guestCalls.includes('/api/entry/80/'), true);
  assert.equal(guestCalls.filter((path) => path === '/api/entry/80/event/15/picks/').length, 1);
  assert.equal(guestCalls.includes('/api/entry/80/history/'), true);
});

test('standings page returns one FPL page in the scout row shape', async () => {
  const fpl = new ScriptedFpl(officePageRoutes());
  const { app, token } = createFixture({ fpl });
  token('kunal', claims({ sub: 'user-1' }));

  const first = await app.request('/api/fpl/leagues/7/standings');
  assert.equal(first.status, 200);
  assert.equal(first.headers.get('cache-control'), 'public, max-age=300');
  const firstBody = await first.json() as {
    league_id: number;
    page: number;
    page_size: number;
    has_next: boolean;
    standings: Array<{ entry_id: number; gap_to_first: number | null; cushion_over_second: number; is_my_team: boolean; captain_name: string | null }>;
  };
  assert.equal(firstBody.league_id, 7);
  assert.equal(firstBody.page, 1);
  assert.equal(firstBody.page_size, 50);
  assert.equal(firstBody.has_next, true);
  assert.equal(firstBody.standings[0]?.entry_id, 1);
  assert.equal(firstBody.standings[0]?.gap_to_first, 0);
  assert.equal(firstBody.standings[0]?.cushion_over_second, 100);
  assert.equal(firstBody.standings[1]?.gap_to_first, 100);
  assert.equal(firstBody.standings[0]?.is_my_team, false);
  assert.equal(firstBody.standings[0]?.captain_name, null);
  assert.deepEqual(fpl.calls, ['/api/leagues-classic/7/standings/?page_standings=1']);

  const second = await app.request('/api/fpl/leagues/7/standings?page=2', { headers: auth('kunal') });
  assert.equal(second.status, 200);
  const secondBody = await second.json() as {
    league_id: number;
    page: number;
    page_size: number;
    has_next: boolean;
    standings: Array<{
      entry_id: number;
      team_name: string;
      manager_name: string;
      rank: number;
      last_rank: number;
      gw_points: number;
      total_points: number;
      gap_to_first: number | null;
      cushion_over_second: number;
      is_my_team: boolean;
      captain_name: string | null;
      active_chip: string | null;
      chips_used: string[];
      chips_remaining: string[];
    }>;
  };
  assert.deepEqual(secondBody, {
    league_id: 7,
    page: 2,
    page_size: 50,
    has_next: false,
    standings: [{
      entry_id: 80,
      team_name: 'Deep FC',
      manager_name: 'Dee Long',
      rank: 80,
      last_rank: 81,
      gw_points: 4,
      total_points: 700,
      gap_to_first: null,
      cushion_over_second: 0,
      is_my_team: false,
      captain_name: null,
      active_chip: null,
      chips_used: [],
      chips_remaining: [],
    }],
  });
  assert.deepEqual(fpl.calls.slice(1), ['/api/leagues-classic/7/standings/?page_standings=2']);

  const explicit = await app.request('/api/fpl/leagues/7/standings?page=1');
  assert.equal(explicit.status, 200);
  const badPage = await app.request('/api/fpl/leagues/7/standings?page=0');
  assert.equal(badPage.status, 400);
  assert.deepEqual(await badPage.json(), { error: 'invalid_page' });
  const badText = await app.request('/api/fpl/leagues/7/standings?page=abc');
  assert.equal(badText.status, 400);
  assert.deepEqual(await badText.json(), { error: 'invalid_page' });
  const badLeague = await app.request('/api/fpl/leagues/nope/standings?page=1');
  assert.equal(badLeague.status, 400);
  assert.deepEqual(await badLeague.json(), { error: 'invalid_league_id' });
  const missing = await app.request('/api/fpl/leagues/8/standings');
  assert.equal(missing.status, 404);
  assert.deepEqual(await missing.json(), { error: 'not_found' });
  const badToken = await app.request('/api/fpl/leagues/7/standings', { headers: auth('nope') });
  assert.equal(badToken.status, 401);

  fpl.routes['/api/leagues-classic/7/standings/?page_standings=1'] = new FplUnavailable('down', '/api/leagues-classic/7/standings/?page_standings=1');
  const down = await app.request('/api/fpl/leagues/7/standings?page=1');
  assert.equal(down.status, 502);
  assert.deepEqual(await down.json(), { error: 'fpl_unavailable' });
});

const WIDE_PAGE_COUNT = 6;
const WIDE_PAGE_SIZE = 50;

type WideEntry = {
  id: number;
  name: string;
  player_first_name: string;
  player_last_name: string;
  summary_overall_points: number;
  summary_event_points: number;
  summary_overall_rank: number;
  current_event: number;
  leagues: { classic: ScriptedLeague[]; h2h: ScriptedLeague[] };
};

type WideComparison = {
  points_gap: number;
  my_team: { entry_id: number; in_league?: boolean; rank: number; gap_to_first: number | null };
  rival_team: { entry_id: number; rank: number };
  shared_players: Array<{ name: string }>;
  my_differentials: Array<{ name: string }>;
  rival_differentials: Array<{ name: string }>;
  captain_shield_vs_sword: {
    shield_pick: { name: string } | null;
    sword_pick: { name: string } | null;
    reasoning: string;
  };
  fixture_swing: {
    gameweeks: number[];
    my_avg_fdr: number | null;
    rival_avg_fdr: number | null;
    advantage: string;
  };
};

type WideReport = {
  league: { manager_count: number; league_size: number | null; my_team_id: number };
  standings: Array<{ entry_id: number; is_my_team: boolean; rank: number; in_league?: boolean; gap_to_first: number | null }>;
  my_team: {
    entry_id: number;
    in_league: boolean;
    rank: number | null;
    gap_to_first: number | null;
    captain_name: string | null;
  };
  rival_comparison: WideComparison | null;
  transfer_and_chip_plan: { recommendations: string[] };
};

function wideEntry(partial: { id: number; points: number; league?: ScriptedLeague }): WideEntry {
  return {
    id: partial.id,
    name: partial.id === 6981430 ? 'Kalya19' : 'Deep XI',
    player_first_name: 'Kunal',
    player_last_name: 'Ugale',
    summary_overall_points: partial.points,
    summary_event_points: 55,
    summary_overall_rank: partial.league?.entry_rank ?? 250000,
    current_event: 15,
    leagues: {
      classic: partial.league ? [partial.league] : [],
      h2h: [],
    },
  };
}

function wideLeagueRoutes(leagueId: number, leagueName: string, entry: WideEntry, rivalRank: number): Record<string, unknown> {
  const rivalId = 1000 + rivalRank;
  const routes: Record<string, unknown> = {
    '/api/bootstrap-static/': {
      teams: [
        { id: 1, short_name: 'ARS' },
        { id: 2, short_name: 'MCI' },
      ],
      elements: [
        { id: 101, web_name: 'Salah', team: 1, element_type: 3, form: '8.5', now_cost: 145 },
        { id: 102, web_name: 'Haaland', team: 2, element_type: 4, form: '7.5', now_cost: 150 },
        { id: 103, web_name: 'Palmer', team: 1, element_type: 3, form: '9.1', now_cost: 108 },
      ],
      events: [
        { id: 15, is_current: true, is_next: false, finished: false },
        { id: 16, is_current: false, is_next: true, finished: false },
        { id: 17, is_current: false, is_next: false, finished: false },
        { id: 18, is_current: false, is_next: false, finished: false },
      ],
    },
    '/api/fixtures/': [
      { event: 16, team_h: 1, team_a: 2, team_h_difficulty: 2, team_a_difficulty: 5 },
      { event: 17, team_h: 2, team_a: 1, team_h_difficulty: 4, team_a_difficulty: 2 },
      { event: 18, team_h: 1, team_a: 9, team_h_difficulty: 2, team_a_difficulty: 2 },
    ],
    [`/api/entry/${entry.id}/`]: entry,
    [`/api/entry/${entry.id}/event/15/picks/`]: {
      active_chip: null,
      picks: [
        { element: 101, multiplier: 2, is_captain: true, position: 1 },
        { element: 103, multiplier: 1, is_captain: false, position: 2 },
      ],
    },
    [`/api/entry/${entry.id}/history/`]: { chips: [{ name: 'bboost', event: 4 }] },
    [`/api/entry/${rivalId}/event/15/picks/`]: {
      active_chip: null,
      picks: [
        { element: 101, multiplier: 1, is_captain: false, position: 1 },
        { element: 102, multiplier: 2, is_captain: true, position: 2 },
      ],
    },
    [`/api/entry/${rivalId}/history/`]: { chips: [] },
  };
  for (let page = 1; page <= WIDE_PAGE_COUNT; page += 1) {
    const results = [];
    for (let offset = 0; offset < WIDE_PAGE_SIZE; offset += 1) {
      const rank = (page - 1) * WIDE_PAGE_SIZE + offset + 1;
      results.push({
        entry: 1000 + rank,
        entry_name: `Team ${rank}`,
        player_name: `Manager ${rank}`,
        rank,
        last_rank: rank,
        event_total: 40,
        total: rank === 1 ? 2000 : 1800,
      });
    }
    routes[`/api/leagues-classic/${leagueId}/standings/?page_standings=${page}`] = {
      league: { id: leagueId, name: leagueName },
      standings: { has_next: page < WIDE_PAGE_COUNT, results },
    };
  }
  return routes;
}

async function scoutWideLeague(leagueId: number, leagueName: string, entry: WideEntry, rivalRank: number) {
  const fpl = new ScriptedFpl(wideLeagueRoutes(leagueId, leagueName, entry, rivalRank));
  const { app, store, token } = createFixture({ fpl });
  token('kunal', claims({ sub: 'user-1' }));
  await store.upsertFplProfile('user-1', {
    fpl_team_id: entry.id,
    team_name: entry.name,
    manager_name: 'Kunal Ugale',
    pinned_league_ids: [leagueId],
  });
  const rivalId = 1000 + rivalRank;
  const res = await app.request(`/api/fpl/leagues/${leagueId}/scout?rivalTeamId=${rivalId}`, { headers: auth('kunal') });
  assert.equal(res.status, 200);
  const body = await res.json() as WideReport;
  return { body, calls: fpl.calls, rivalId };
}

function assertWideBudget(calls: readonly string[], leagueId: number, myTeamId: number, rivalId: number) {
  assert.equal(SCOUT_COHORT, 15);
  assert.equal(calls.length, 38);
  assert.ok(calls.length <= 50, `expected at most 50 subrequests, received ${calls.length}`);
  assert.ok(calls.includes(`/api/leagues-classic/${leagueId}/standings/?page_standings=1`));
  for (let page = 2; page <= WIDE_PAGE_COUNT; page += 1) {
    assert.equal(calls.includes(`/api/leagues-classic/${leagueId}/standings/?page_standings=${page}`), false);
  }
  assert.ok(calls.includes(`/api/entry/${myTeamId}/event/15/picks/`));
  assert.ok(calls.includes(`/api/entry/${myTeamId}/history/`));
  assert.equal(calls.filter((path) => path === `/api/entry/${rivalId}/event/15/picks/`).length, 1);
  assert.ok(calls.includes(`/api/entry/${1000 + SCOUT_COHORT}/event/15/picks/`));
  assert.equal(calls.includes(`/api/entry/${1000 + SCOUT_COHORT + 2}/event/15/picks/`), false);
}

function assertOneToOne(comparison: WideComparison, rivalId: number, pointsGap: number) {
  assert.ok(comparison);
  assert.equal(comparison.rival_team.entry_id, rivalId);
  assert.equal(comparison.rival_team.rank, SCOUT_COHORT + 1);
  assert.equal(comparison.points_gap, pointsGap);
  assert.deepEqual(comparison.shared_players.map((player) => player.name), ['Salah']);
  assert.deepEqual(comparison.my_differentials.map((player) => player.name), ['Palmer']);
  assert.deepEqual(comparison.rival_differentials.map((player) => player.name), ['Haaland']);
  assert.equal(comparison.captain_shield_vs_sword.shield_pick?.name, 'Salah');
  assert.equal(comparison.captain_shield_vs_sword.sword_pick?.name, 'Palmer');
  assert.match(comparison.captain_shield_vs_sword.reasoning, new RegExp(`You trail by ${-pointsGap}`));
  assert.deepEqual(comparison.fixture_swing.gameweeks, [16, 17, 18]);
  assert.equal(comparison.fixture_swing.my_avg_fdr, 2);
  assert.equal(comparison.fixture_swing.rival_avg_fdr, 4.5);
  assert.equal(comparison.fixture_swing.advantage, 'mine');
}

test('large non-member scout stays under the workers subrequest cap and still compares a rival outside the cohort', async () => {
  const rivalRank = SCOUT_COHORT + 1;
  assert.ok(rivalRank > SCOUT_COHORT);
  const entry = wideEntry({ id: 6981430, points: 1400 });
  const { body, calls, rivalId } = await scoutWideLeague(12, 'Ipswich Town', entry, rivalRank);

  assertWideBudget(calls, 12, 6981430, rivalId);
  assert.equal(body.league.my_team_id, 6981430);
  assert.equal(body.league.manager_count, WIDE_PAGE_SIZE);
  assert.equal(body.league.league_size, null);
  assert.equal(body.standings.some((row) => row.is_my_team), false);
  assert.equal(body.my_team.in_league, false);
  assert.equal(body.my_team.rank, null);
  assert.equal(body.my_team.gap_to_first, null);
  assert.equal(body.my_team.captain_name, 'Salah');
  assert.ok(body.rival_comparison);
  assert.equal(body.rival_comparison.my_team.entry_id, 6981430);
  assert.equal(body.rival_comparison.my_team.in_league, false);
  assert.equal(body.rival_comparison.my_team.rank, 0);
  assert.equal(body.rival_comparison.my_team.gap_to_first, null);
  assertOneToOne(body.rival_comparison, rivalId, 1400 - 1800);
  assert.equal(
    body.transfer_and_chip_plan.recommendations[0],
    'Your team is not in this mini-league, so the plan cannot use a rank or a gap.',
  );
});

test('a member outside page 1 keeps rank, gap, and a full rival comparison', async () => {
  const rivalRank = SCOUT_COHORT + 1;
  const cases = [
    { id: 16, name: 'League 16', rank: 314, rankCount: 12450, leagueType: 'x' },
    { id: 314, name: 'Overall', rank: 500000, rankCount: 11000000, leagueType: 's' },
  ];
  for (const league of cases) {
    const entry = wideEntry({
      id: 9001,
      points: 800,
      league: {
        id: league.id,
        name: league.name,
        league_type: league.leagueType,
        entry_rank: league.rank,
        entry_last_rank: league.rank + 20,
        rank_count: league.rankCount,
        start_event: 1,
      },
    });
    const { body, calls, rivalId } = await scoutWideLeague(league.id, league.name, entry, rivalRank);
    assertWideBudget(calls, league.id, 9001, rivalId);
    assert.equal(body.league.manager_count, WIDE_PAGE_SIZE);
    assert.equal(body.league.league_size, league.rankCount);
    assert.equal(body.my_team.in_league, true);
    assert.equal(body.my_team.rank, league.rank);
    assert.equal(body.my_team.gap_to_first, 1200);
    assert.equal(body.my_team.captain_name, 'Salah');
    const mine = body.standings.find((row) => row.is_my_team);
    assert.equal(mine?.rank, league.rank);
    assert.equal(mine?.in_league, true);
    assert.equal(mine?.gap_to_first, 1200);
    assert.ok(body.rival_comparison);
    assert.equal(body.rival_comparison.my_team.in_league, true);
    assert.equal(body.rival_comparison.my_team.rank, league.rank);
    assert.equal(body.rival_comparison.my_team.gap_to_first, 1200);
    assertOneToOne(body.rival_comparison, rivalId, 800 - 1800);
    assert.equal(
      body.transfer_and_chip_plan.recommendations.some((line) => /not in this mini-league/i.test(line)),
      false,
    );
    assert.equal(body.transfer_and_chip_plan.recommendations[0], 'The gap to first is 1200. Copying the template will not close it.');
  }
});
