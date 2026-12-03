import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { SupabaseStore, TABLES, createSupabaseStoreFromEnv } from '../src/store/supabase.ts';
import { StoreError, type DbClient, type DbQuery, type DbResult } from '../src/store/types.ts';
import type { StoredGrant } from '../src/types.ts';

type Row = Record<string, unknown>;

type Call = { method: string; args: unknown[] };

interface Harness {
  db: Record<string, Row[]>;
  calls: Call[];
  fault: { message: string; code?: string } | null;
  insertFault: { message: string; code?: string } | null;
}

const USER_COLUMNS =
  'id,email,status,role,membership_version,requested_name,requested_league,requested_team,requested_fpl_team_id,created_at,updated_at';
const GRANT_COLUMNS = 'user_id,league_id,team_id,is_tagged,scope,granted_by,granted_at';
const LEAGUE_COLUMNS = 'id,cc_code,cc_league_id,name,rules';
const TEAM_COLUMNS = 'id,league_id,cc_team_id,canonical_name,slug,logo_url';
const SNAPSHOT_COLUMNS = 'id,team_id,period,view,version,payload,r2_key,source_run_id,generated_at';

const ALLOWED_TABLES = new Set([
  'users',
  'admin_grants',
  'leagues',
  'teams',
  'team_scouting_snapshots',
  'user_fpl_profiles',
]);
const ALLOWED_COLUMNS = new Set([
  'id',
  'email',
  'status',
  'role',
  'membership_version',
  'requested_name',
  'requested_league',
  'requested_team',
  'requested_fpl_team_id',
  'created_at',
  'updated_at',
  'user_id',
  'league_id',
  'team_id',
  'is_tagged',
  'scope',
  'granted_by',
  'granted_at',
  'cc_code',
  'cc_league_id',
  'name',
  'rules',
  'cc_team_id',
  'canonical_name',
  'slug',
  'logo_url',
  'period',
  'view',
  'version',
  'payload',
  'r2_key',
  'source_run_id',
  'generated_at',
  'fpl_team_id',
  'team_name',
  'manager_name',
  'pinned_league_ids',
]);
const RETIRED = ['profiles', 'access_grants', 'dossier_snapshots'];

class FakeQuery implements DbQuery {
  private readonly harness: Harness;
  private readonly table: string;
  private filters: Array<[string, unknown]> = [];
  private op: 'select' | 'insert' | 'update' | 'delete' = 'select';
  private patch: Row | null = null;
  private insertValue: unknown = null;
  private single = false;
  private orderBy: { column: string; ascending: boolean } | null = null;
  private limitCount: number | null = null;
  private conflict: string | null = null;

  constructor(harness: Harness, table: string) {
    this.harness = harness;
    this.table = table;
  }

  select(columns?: string): this {
    this.record('select', [columns]);
    return this;
  }

  insert(values: unknown): this {
    this.record('insert', [values]);
    this.op = 'insert';
    this.insertValue = values;
    return this;
  }

  upsert(values: unknown, options?: Record<string, unknown>): this {
    this.record('upsert', options ? [values, options] : [values]);
    this.op = 'insert';
    this.insertValue = values;
    this.conflict = typeof options?.onConflict === 'string' ? options.onConflict : null;
    return this;
  }

  update(values: Row): this {
    this.record('update', [values]);
    this.op = 'update';
    this.patch = values;
    return this;
  }

  delete(): this {
    this.record('delete', []);
    this.op = 'delete';
    return this;
  }

  eq(column: string, value: unknown): this {
    this.record('eq', [column, value]);
    this.filters.push([column, value]);
    return this;
  }

  order(column: string, options?: { ascending?: boolean }): this {
    this.record('order', [column, options]);
    this.orderBy = { column, ascending: options?.ascending !== false };
    return this;
  }

  limit(count: number): this {
    this.record('limit', [count]);
    this.limitCount = count;
    return this;
  }

  maybeSingle(): this {
    this.record('maybeSingle', []);
    this.single = true;
    return this;
  }

  then<TResult1 = DbResult, TResult2 = never>(
    onfulfilled?: ((value: DbResult) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): PromiseLike<TResult1 | TResult2> {
    return Promise.resolve(this.exec()).then(onfulfilled, onrejected);
  }

  private record(method: string, args: unknown[]): void {
    this.harness.calls.push({ method, args });
  }

  private matches(row: Row): boolean {
    return this.filters.every(([column, value]) => row[column] === value);
  }

  private bumpMembership(userId: unknown): void {
    if (typeof userId !== 'string') return;
    const user = (this.harness.db.users ?? []).find((row) => row.id === userId);
    if (user && typeof user.membership_version === 'number') user.membership_version += 1;
  }

  private exec(): DbResult {
    if (this.harness.fault) {
      const error: { message: string; code?: string } = { message: this.harness.fault.message };
      if (this.harness.fault.code) error.code = this.harness.fault.code;
      return { data: null, error };
    }
    const table = this.harness.db[this.table] ?? (this.harness.db[this.table] = []);
    if (this.op === 'insert') {
      if (this.harness.insertFault) {
        const error: { message: string; code?: string } = { message: this.harness.insertFault.message };
        if (this.harness.insertFault.code) error.code = this.harness.insertFault.code;
        return { data: null, error };
      }
      const rows = Array.isArray(this.insertValue) ? (this.insertValue as Row[]) : [this.insertValue as Row];
      for (const row of rows) {
        const key = this.conflict;
        const existing = key == null ? -1 : table.findIndex((item) => item[key] === row[key]);
        if (existing >= 0) Object.assign(table[existing]!, structuredClone(row));
        else table.push(structuredClone(row));
      }
      if (this.table === 'admin_grants') {
        for (const row of rows) this.bumpMembership(row.user_id);
      }
      return { data: rows, error: null };
    }
    if (this.op === 'delete') {
      const removed = table.filter((row) => this.matches(row));
      this.harness.db[this.table] = table.filter((row) => !this.matches(row));
      if (this.table === 'admin_grants') {
        for (const row of removed) this.bumpMembership(row.user_id);
      }
      return { data: [], error: null };
    }
    let matched = table.filter((row) => this.matches(row));
    if (this.op === 'update') {
      for (const row of matched) {
        const previousVersion = row.membership_version;
        const previousStatus = row.status;
        const previousRole = row.role;
        const patch = this.patch ?? {};
        const statusChanged = Object.hasOwn(patch, 'status') && patch.status !== previousStatus;
        const roleChanged = Object.hasOwn(patch, 'role') && patch.role !== previousRole;
        Object.assign(row, structuredClone(patch));
        if (this.table === 'users' && (statusChanged || roleChanged) && typeof previousVersion === 'number') {
          row.membership_version = previousVersion + 1;
        }
      }
      return { data: matched.map((row) => structuredClone(row)), error: null };
    }
    if (this.orderBy) {
      const { column, ascending } = this.orderBy;
      matched = [...matched].sort((left, right) => {
        const av = left[column];
        const bv = right[column];
        const base = typeof av === 'number' && typeof bv === 'number' ? av - bv : String(av).localeCompare(String(bv));
        return ascending ? base : -base;
      });
    }
    if (this.limitCount != null) matched = matched.slice(0, this.limitCount);
    if (this.single) return { data: matched[0] ? structuredClone(matched[0]) : null, error: null };
    return { data: matched.map((row) => structuredClone(row)), error: null };
  }
}

function harness(db: Record<string, Row[]> = {}): Harness {
  return { db, calls: [], fault: null, insertFault: null };
}

function clientFor(state: Harness): DbClient {
  return {
    from(table: string) {
      state.calls.push({ method: 'from', args: [table] });
      return new FakeQuery(state, table);
    },
  };
}

function storeFor(state: Harness): SupabaseStore {
  return new SupabaseStore(clientFor(state));
}

function userRow(overrides: Row = {}): Row {
  return {
    id: 'user-1',
    email: 'kunal@example.com',
    status: 'pending',
    role: 'player',
    membership_version: 2,
    requested_name: 'Kunal',
    requested_league: 'srca',
    requested_team: 'Dabangg',
    created_at: '2026-12-02T00:00:00.000Z',
    updated_at: '2026-12-02T00:00:00.000Z',
    ...overrides,
  };
}

function grant(partial: Partial<StoredGrant> = {}): StoredGrant {
  return { league: 'league-1', team: 'team-1', scope: 'team', is_tagged: true, ...partial };
}

function objectKeys(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap((item) => objectKeys(item));
  if (value !== null && typeof value === 'object') return Object.keys(value as object);
  return [];
}

function mentionsRetired(value: string, name: string): boolean {
  return new RegExp(`\\b${name}\\b`).test(value);
}

function assertSchema(calls: Call[]): void {
  const serialized = JSON.stringify(calls);
  for (const name of RETIRED) assert.equal(mentionsRetired(serialized, name), false, name);
  for (const call of calls) {
    if (call.method === 'from') assert.ok(ALLOWED_TABLES.has(String(call.args[0])), String(call.args[0]));
    if (call.method === 'select') {
      for (const column of String(call.args[0] ?? '').split(',')) {
        const name = column.trim();
        if (name) assert.ok(ALLOWED_COLUMNS.has(name), name);
      }
    }
    if (call.method === 'eq' || call.method === 'order') {
      assert.ok(ALLOWED_COLUMNS.has(String(call.args[0])), `${call.method} ${String(call.args[0])}`);
    }
    if (call.method === 'insert' || call.method === 'upsert' || call.method === 'update') {
      for (const key of objectKeys(call.args[0])) assert.ok(ALLOWED_COLUMNS.has(key), `${call.method} ${key}`);
    }
  }
}

function groups(calls: Call[]): Call[][] {
  const found: Call[][] = [];
  for (const call of calls) {
    if (call.method === 'from') found.push([call]);
    else found[found.length - 1]?.push(call);
  }
  return found;
}

function updates(calls: Call[]): unknown[] {
  return calls.filter((call) => call.method === 'update').map((call) => call.args[0]);
}

test('service-role factory refuses an empty key and builds a client', () => {
  assert.throws(() => createSupabaseStoreFromEnv('', 'key'), /SUPABASE_URL/);
  const store = createSupabaseStoreFromEnv('http://127.0.0.1:54321', 'service-role-test-key');
  assert.ok(store instanceof SupabaseStore);
});

test('TABLES and the store source use the migration names only', () => {
  assert.deepEqual(TABLES, {
    users: 'users',
    admin_grants: 'admin_grants',
    leagues: 'leagues',
    teams: 'teams',
    team_aliases: 'team_aliases',
    players: 'players',
    player_aliases: 'player_aliases',
    batting_entries: 'batting_entries',
    bowling_entries: 'bowling_entries',
    rankings: 'rankings',
    team_scouting_snapshots: 'team_scouting_snapshots',
    user_fpl_profiles: 'user_fpl_profiles',
    player_profile_claims: 'player_profile_claims',
    claim_disputes: 'claim_disputes',
    scan_runs: 'scan_runs',
  });
  const source = readFileSync(new URL('../src/store/supabase.ts', import.meta.url), 'utf8');
  for (const name of RETIRED) assert.equal(mentionsRetired(source, name), false, name);
});

test('getUser reads users and admin_grants and returns null when the row is missing', async () => {
  const state = harness({
    users: [userRow()],
    admin_grants: [
      {
        user_id: 'user-1',
        league_id: 'league-1',
        team_id: 'team-1',
        is_tagged: true,
        scope: 'team',
        granted_by: 'admin-1',
        granted_at: '2026-12-02T00:00:00.000Z',
      },
      {
        user_id: 'user-1',
        league_id: 'league-1',
        team_id: 'team-2',
        is_tagged: false,
        scope: 'league',
        granted_by: null,
        granted_at: '2026-12-02T00:00:00.000Z',
      },
    ],
  });
  const store = storeFor(state);
  const user = await store.getUser('user-1');
  assert.equal(user?.id, 'user-1');
  assert.equal(user?.status, 'pending');
  assert.equal(user?.membership_version, 2);
  assert.equal(user?.requested_name, 'Kunal');
  assert.deepEqual(user?.grants, [
    { league: 'league-1', team: 'team-1', scope: 'team', is_tagged: true },
    { league: 'league-1', team: 'team-2', scope: 'league', is_tagged: false },
  ]);
  assert.deepEqual(user?.tagged_team_ids, ['team-1']);
  assert.equal(await store.getUser('missing'), null);

  const userReads = groups(state.calls).filter((group) => group[0]?.args[0] === 'users');
  assert.equal(userReads[0]?.[1]?.args[0], USER_COLUMNS);
  assert.deepEqual(userReads[0]?.[2]?.args, ['id', 'user-1']);
  assert.equal(userReads[0]?.[3]?.method, 'maybeSingle');
  const grantReads = groups(state.calls).filter((group) => group[0]?.args[0] === 'admin_grants');
  assert.equal(grantReads.length, 1);
  assert.equal(grantReads[0]?.[1]?.args[0], GRANT_COLUMNS);
  assert.deepEqual(grantReads[0]?.[2]?.args, ['user_id', 'user-1']);
  assertSchema(state.calls);
});

test('missing rows return null and unexpected supabase errors are logged', async () => {
  const logged: unknown[][] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => {
    logged.push(args);
  };
  try {
    const missing = harness({ users: [], teams: [], team_scouting_snapshots: [] });
    const store = storeFor(missing);
    assert.equal(await store.getUser('missing'), null);
    assert.equal(await store.getTeam('missing'), null);
    assert.equal(await store.getSnapshot('missing', 'last5', 'self'), null);
    assert.equal(await store.getSnapshot('missing', 'last5', 'opponent'), null);
    assert.deepEqual(logged, []);
    assertSchema(missing.calls);

    const broken = harness({ users: [userRow()] });
    broken.fault = { message: 'permission denied for table users', code: '42501' };
    await assert.rejects(
      () => storeFor(broken).getUser('user-1'),
      (err: unknown) => err instanceof StoreError && err.code === 'store_error' && err.message === 'permission denied for table users',
    );
    await assert.rejects(
      () => storeFor(broken).listLeagues(),
      (err: unknown) => err instanceof StoreError && err.message === 'permission denied for table users',
    );
    assert.deepEqual(logged, [['permission denied for table users'], ['permission denied for table users']]);
  } finally {
    console.error = original;
  }
});

test('updatePendingRequest writes requested columns on users and inserts a missing row', async () => {
  const state = harness({ users: [userRow()], admin_grants: [] });
  const store = storeFor(state);
  const updated = await store.updateRequest('user-1', { requested_team: 'Goodfellas' });
  assert.equal(updated.requested_team, 'Goodfellas');
  assert.equal(updated.requested_name, 'Kunal');
  assert.equal(updated.status, 'pending');
  assert.equal(updated.membership_version, 2);
  assert.deepEqual(updates(state.calls), [
    {
      requested_name: 'Kunal',
      requested_league: 'srca',
      requested_team: 'Goodfellas',
      requested_fpl_team_id: null,
    },
  ]);
  assert.equal(state.db.users?.[0]?.membership_version, 2);
  assert.equal(state.db.users?.[0]?.status, 'pending');

  state.db.users[0].status = 'approved';
  const before = state.calls.length;
  await assert.rejects(
    () => store.updateRequest('user-1', { requested_name: 'nope' }),
    (err: unknown) => err instanceof StoreError && err.code === 'not_pending',
  );
  assert.equal(updates(state.calls.slice(before)).length, 0);

  const createdState = harness({ users: [], admin_grants: [] });
  const created = await storeFor(createdState).updateRequest(
    'new-user',
    { requested_name: 'Ada' },
    { role: 'admin', membership_version: 4, email: ' ada@example.com ' },
  );
  assert.equal(created.status, 'pending');
  assert.equal(created.role, 'admin');
  assert.equal(created.membership_version, 4);
  assert.equal(created.requested_name, 'Ada');
  assert.equal(created.requested_league, null);
  assert.deepEqual(createdState.calls.find((call) => call.method === 'insert')?.args[0], {
    id: 'new-user',
    email: 'ada@example.com',
    status: 'pending',
    role: 'admin',
    membership_version: 4,
    requested_name: 'Ada',
    requested_league: null,
    requested_team: null,
    requested_fpl_team_id: null,
  });

  const fallback = harness({ users: [], admin_grants: [] });
  await storeFor(fallback).updateRequest('bare-user', { requested_league: 'srca' });
  assert.equal(fallback.db.users?.[0]?.email, 'bare-user@users.cricscout.invalid');
  assertSchema(state.calls);
  assertSchema(createdState.calls);
  assertSchema(fallback.calls);
});

test('listUsers reads users and can filter by status', async () => {
  const state = harness({
    users: [userRow({ id: 'user-b', email: 'b@example.com' }), userRow({ id: 'user-a', email: 'a@example.com', status: 'approved' })],
    admin_grants: [],
  });
  const store = storeFor(state);
  const pending = await store.listUsers('pending');
  assert.deepEqual(pending.map((user) => user.id), ['user-b']);
  const all = await store.listUsers();
  assert.deepEqual(all.map((user) => user.id), ['user-a', 'user-b']);
  const listQueries = groups(state.calls).filter((group) => group[0]?.args[0] === 'users' && group[1]?.method === 'select' && !group.some((call) => call.method === 'maybeSingle'));
  assert.equal(listQueries[0]?.[1]?.args[0], USER_COLUMNS);
  assert.deepEqual(listQueries[0]?.[2]?.args, ['status', 'pending']);
  assert.equal(listQueries[1]?.some((call) => call.method === 'eq'), false);
  assertSchema(state.calls);
});

test('approveUser and revokeUser write status only and let the trigger own membership_version', async () => {
  const state = harness({
    users: [userRow()],
    admin_grants: [
      {
        user_id: 'user-1',
        league_id: 'league-9',
        team_id: 'team-9',
        is_tagged: false,
        scope: 'team',
        granted_by: 'old-admin',
        granted_at: '2026-12-01T00:00:00.000Z',
      },
    ],
  });
  const store = storeFor(state);
  const approved = await store.approveUser(
    'user-1',
    [grant(), grant({ team: 'team-2', scope: 'league', is_tagged: false })],
    'admin-1',
  );
  assert.equal(approved.status, 'approved');
  assert.equal(approved.membership_version, state.db.users?.[0]?.membership_version);
  assert.ok(approved.membership_version > 2);
  assert.deepEqual(approved.tagged_team_ids, ['team-1']);
  assert.deepEqual(approved.grants, [
    { league: 'league-1', team: 'team-1', scope: 'team', is_tagged: true },
    { league: 'league-1', team: 'team-2', scope: 'league', is_tagged: false },
  ]);
  assert.equal(state.db.admin_grants?.length, 2);
  assert.equal(state.db.admin_grants?.[0]?.granted_by, 'admin-1');
  assert.equal(state.db.admin_grants?.[0]?.league_id, 'league-1');
  assert.equal(state.db.admin_grants?.[0]?.team_id, 'team-1');
  assert.deepEqual(updates(state.calls), [{ status: 'approved' }]);
  assert.equal(Object.hasOwn(updates(state.calls)[0] as object, 'membership_version'), false);

  const revoked = await store.revokeUser('user-1');
  assert.equal(revoked.status, 'revoked');
  assert.equal(revoked.membership_version, state.db.users?.[0]?.membership_version);
  assert.ok(revoked.membership_version > approved.membership_version);
  assert.deepEqual(updates(state.calls).at(-1), { status: 'revoked' });

  const absent = harness({ users: [], admin_grants: [] });
  await assert.rejects(
    () => storeFor(absent).approveUser('missing'),
    (err: unknown) => err instanceof StoreError && err.code === 'not_found',
  );
  assert.equal(updates(absent.calls).length, 0);
  assertSchema(state.calls);
  assertSchema(absent.calls);
});

test('replaceGrants rewrites admin_grants and does not clobber the trigger version bump', async () => {
  const state = harness({
    users: [userRow({ status: 'approved', membership_version: 5 })],
    admin_grants: [
      {
        user_id: 'user-1',
        league_id: 'league-1',
        team_id: 'team-1',
        is_tagged: true,
        scope: 'team',
        granted_by: 'admin-1',
        granted_at: '2026-12-02T00:00:00.000Z',
      },
    ],
  });
  const store = storeFor(state);
  const replaced = await store.setGrants('user-1', [grant({ team: 'team-2', is_tagged: false })], 'admin-2');
  assert.deepEqual(replaced.grants, [{ league: 'league-1', team: 'team-2', scope: 'team', is_tagged: false }]);
  assert.deepEqual(replaced.tagged_team_ids, []);
  assert.equal(state.db.admin_grants?.length, 1);
  assert.deepEqual(state.db.admin_grants?.[0], {
    user_id: 'user-1',
    league_id: 'league-1',
    team_id: 'team-2',
    is_tagged: false,
    scope: 'team',
    granted_by: 'admin-2',
  });
  assert.equal(updates(state.calls).length, 0);
  assert.equal(replaced.membership_version, state.db.users?.[0]?.membership_version);
  assert.ok(replaced.membership_version > 5);
  assert.equal(state.calls.some((call) => call.method === 'delete'), true);
  assert.deepEqual(
    state.calls.find((call) => call.method === 'insert')?.args[0],
    [
      {
        user_id: 'user-1',
        league_id: 'league-1',
        team_id: 'team-2',
        is_tagged: false,
        scope: 'team',
        granted_by: 'admin-2',
      },
    ],
  );

  const cleared = await store.setGrants('user-1', []);
  assert.deepEqual(cleared.grants, []);
  assert.equal(state.db.admin_grants?.length, 0);
  assert.equal(updates(state.calls).length, 0);
  assert.ok((state.db.users?.[0]?.membership_version as number) > replaced.membership_version);
  assertSchema(state.calls);
});

test('listLeagues, listTeams, and getTeam map canonical_name to the API team name', async () => {
  const state = harness({
    leagues: [
      { id: 'league-b', cc_code: 'b', cc_league_id: null, name: 'Bravo', rules: {} },
      { id: 'league-a', cc_code: 'a', cc_league_id: '100', name: 'Alpha', rules: { overs: 20 } },
    ],
    teams: [
      { id: 'team-z', league_id: 'league-a', cc_team_id: '9', canonical_name: 'Zulu', slug: 'zulu', logo_url: 'https://media.cricclubs.com/documentsRep/teamLogos/zulu.jpg' },
      { id: 'team-a', league_id: 'league-a', cc_team_id: '1', canonical_name: 'Alpha', slug: 'alpha', logo_url: null },
      { id: 'team-o', league_id: 'league-b', cc_team_id: '3', canonical_name: 'Other', slug: 'other', logo_url: '   ' },
    ],
  });
  const store = storeFor(state);
  assert.deepEqual(await store.listLeagues(), [
    { id: 'league-a', name: 'Alpha', code: 'a', cc_code: 'a', cc_league_id: '100' },
    { id: 'league-b', name: 'Bravo', code: 'b', cc_code: 'b', cc_league_id: null },
  ]);
  assert.deepEqual(await store.listTeams('league-a'), [
    { id: 'team-a', league_id: 'league-a', name: 'Alpha', logo: null, cc_team_id: '1' },
    { id: 'team-z', league_id: 'league-a', name: 'Zulu', logo: 'https://media.cricclubs.com/documentsRep/teamLogos/zulu.jpg', cc_team_id: '9' },
  ]);
  assert.deepEqual(await store.getTeam('team-z'), {
    id: 'team-z',
    league_id: 'league-a',
    name: 'Zulu',
    logo: 'https://media.cricclubs.com/documentsRep/teamLogos/zulu.jpg',
    cc_team_id: '9',
  });
  assert.deepEqual(await store.getTeam('team-o'), { id: 'team-o', league_id: 'league-b', name: 'Other', logo: null, cc_team_id: '3' });
  assert.equal(await store.getTeam('missing'), null);

  const leagueQuery = groups(state.calls).find((group) => group[0]?.args[0] === 'leagues');
  assert.equal(leagueQuery?.[1]?.args[0], LEAGUE_COLUMNS);
  const teamList = groups(state.calls).find((group) => group[0]?.args[0] === 'teams' && group.some((call) => call.args[0] === 'league_id'));
  assert.equal(teamList?.[1]?.args[0], TEAM_COLUMNS);
  assert.deepEqual(teamList?.[2]?.args, ['league_id', 'league-a']);
  const teamGet = groups(state.calls).find((group) => group.some((call) => call.method === 'maybeSingle' && group[0]?.args[0] === 'teams'));
  assert.equal(teamGet?.[1]?.args[0], TEAM_COLUMNS);
  assert.deepEqual(teamGet?.[2]?.args, ['id', 'team-z']);
  assert.equal(JSON.stringify(state.calls).includes('"name"'), false);
  assertSchema(state.calls);
});

test('getSnapshot reads the latest team_scouting_snapshots row for self and opponent', async () => {
  const state = harness({
    team_scouting_snapshots: [
      {
        id: 'snap-old',
        team_id: 'team-1',
        period: 'last5',
        view: 'self',
        version: 2,
        payload: { overview: { name: 'old' }, our_strength: 'OLD' },
        r2_key: null,
        source_run_id: null,
        generated_at: '2026-12-01T00:00:00.000Z',
      },
      {
        id: 'snap-self',
        team_id: 'team-1',
        period: 'last5',
        view: 'self',
        version: 9,
        payload: { overview: { name: 'Dabangg' }, our_strength: 'SELF' },
        r2_key: 'r2/self',
        source_run_id: 'run-1',
        generated_at: '2026-12-02T00:00:00.000Z',
      },
      {
        id: 'snap-opp',
        team_id: 'team-1',
        period: 'last5',
        view: 'opponent',
        version: 4,
        payload: { overview: { name: 'Dabangg' }, how_to_beat_them: 'BEAT' },
        r2_key: 'r2/opp',
        source_run_id: 'run-1',
        generated_at: '2026-12-02T00:00:00.000Z',
      },
      {
        id: 'snap-other',
        team_id: 'team-1',
        period: 'current',
        view: 'self',
        version: 99,
        payload: { overview: { name: 'other period' } },
        r2_key: null,
        source_run_id: null,
        generated_at: '2026-12-02T00:00:00.000Z',
      },
    ],
  });
  const store = storeFor(state);
  const self = await store.getSnapshot('team-1', 'last5', 'self');
  const opponent = await store.getSnapshot('team-1', 'last5', 'opponent');
  assert.equal(self?.version, 9);
  assert.equal(self?.generated_at, '2026-12-02T00:00:00.000Z');
  assert.equal(opponent?.generated_at, '2026-12-02T00:00:00.000Z');
  assert.equal(self?.team_id, 'team-1');
  assert.equal(self?.period, 'last5');
  assert.equal(self?.payload.our_strength, 'SELF');
  assert.equal(self?.payload.how_to_beat_them, undefined);
  assert.equal(opponent?.version, 4);
  assert.equal(opponent?.payload.how_to_beat_them, 'BEAT');
  assert.equal(opponent?.payload.our_strength, undefined);
  assert.equal(await store.getSnapshot('team-1', 'missing', 'self'), null);

  const reads = groups(state.calls).filter((group) => group[0]?.args[0] === 'team_scouting_snapshots');
  assert.equal(reads.length, 3);
  for (const read of reads) {
    assert.deepEqual(read.map((call) => call.method), ['from', 'select', 'eq', 'eq', 'eq', 'order', 'limit', 'maybeSingle']);
    assert.equal(read[1]?.args[0], SNAPSHOT_COLUMNS);
    assert.deepEqual(read[5]?.args, ['version', { ascending: false }]);
    assert.deepEqual(read[6]?.args, [1]);
  }
  assert.deepEqual(reads[0]?.[2]?.args, ['team_id', 'team-1']);
  assert.deepEqual(reads[0]?.[3]?.args, ['period', 'last5']);
  assert.deepEqual(reads[0]?.[4]?.args, ['view', 'self']);
  assert.deepEqual(reads[1]?.[4]?.args, ['view', 'opponent']);
  assertSchema(state.calls);
});

test('listPeriods reads distinct team_scouting_snapshots periods for one view', async () => {
  const state = harness({
    team_scouting_snapshots: [
      snap('team-1', 'DDCL Spring 2026', 'opponent', 1),
      snap('team-1', 'Both', 'opponent', 1),
      snap('team-1', 'last5', 'opponent', 3),
      snap('team-1', 'last5', 'opponent', 1),
      snap('team-1', 'DDCL Fall 2026', 'opponent', 1),
      snap('team-1', 'both seasons', 'opponent', 1),
      snap('team-1', 'DDCL Summer 26', 'opponent', 1),
      snap('team-1', 'DDCL Fall 2026', 'self', 1),
      snap('team-1', 'NACL 2024', 'self', 1),
      snap('team-2', 'DDCL Fall 2026', 'opponent', 1),
    ],
  });
  const store = storeFor(state);
  assert.deepEqual(await store.listPeriods('team-1', 'opponent'), [
    'last5',
    'DDCL Fall 2026',
    'DDCL Summer 26',
    'DDCL Spring 2026',
  ]);
  assert.deepEqual(await store.listPeriods('team-1', 'self'), ['DDCL Fall 2026', 'NACL 2024']);
  assert.deepEqual(await store.listPeriods('team-2', 'self'), []);

  const reads = groups(state.calls).filter((group) => group[0]?.args[0] === 'team_scouting_snapshots');
  assert.equal(reads.length, 3);
  for (const read of reads) {
    assert.deepEqual(read.map((call) => call.method), ['from', 'select', 'eq', 'eq']);
    assert.equal(read[1]?.args[0], 'period');
    assert.equal(read[2]?.args[0], 'team_id');
    assert.equal(read[3]?.args[0], 'view');
  }
  assert.deepEqual(reads[0]?.[2]?.args, ['team_id', 'team-1']);
  assert.deepEqual(reads[0]?.[3]?.args, ['view', 'opponent']);
  assert.deepEqual(reads[1]?.[3]?.args, ['view', 'self']);
  assertSchema(state.calls);
});

test('createLeague inserts canonical columns and rejects duplicates before insert', async () => {
  const state = harness({
    leagues: [
      { id: 'league-b', cc_code: 'ddcl', cc_league_id: '1234', name: 'Existing', rules: {} },
    ],
  });
  const store = storeFor(state);

  await assert.rejects(
    () => store.createLeague({ name: 'Again', cc_code: 'DDCL', cc_league_id: '9999' }),
    (err: unknown) => err instanceof StoreError && err.code === 'league_exists',
  );
  await assert.rejects(
    () => store.createLeague({ name: 'Same club', cc_code: 'NACL', cc_league_id: '1234' }),
    (err: unknown) => err instanceof StoreError && err.code === 'league_exists',
  );
  assert.equal(state.calls.some((call) => call.method === 'insert'), false);

  const created = await store.createLeague({ name: 'Northern Academy', cc_code: 'NACL', cc_league_id: '555' });
  assert.equal(created.name, 'Northern Academy');
  assert.equal(created.code, 'NACL');
  assert.equal(created.cc_code, 'NACL');
  assert.equal(created.cc_league_id, '555');
  assert.match(created.id, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
  const insert = state.calls.find((call) => call.method === 'insert');
  assert.deepEqual(insert?.args[0], {
    id: created.id,
    cc_code: 'NACL',
    cc_league_id: '555',
    name: 'Northern Academy',
    rules: {},
  });
  const lookup = groups(state.calls).find((group) => group[1]?.method === 'select' && group[1]?.args[0] === 'cc_code,cc_league_id');
  assert.equal(lookup?.[0]?.args[0], 'leagues');
  assert.equal(state.db.leagues?.length, 2);
  assertSchema(state.calls);
});

test('createLeague maps a unique violation to league_exists', async () => {
  const state = harness({ leagues: [] });
  state.insertFault = {
    message: 'duplicate key value violates unique constraint "leagues_cc_code_key"',
    code: '23505',
  };
  const store = storeFor(state);
  await assert.rejects(
    () => store.createLeague({ name: 'DDCL', cc_code: 'DDCL', cc_league_id: '1' }),
    (err: unknown) => err instanceof StoreError && err.code === 'league_exists',
  );
  assert.equal(state.db.leagues?.length ?? 0, 0);
  assert.equal(state.calls.some((call) => call.method === 'insert'), true);
  assertSchema(state.calls);
});

test('getSnapshot returns generated_at as ISO and drops an unusable timestamp', async () => {
  const state = harness({
    team_scouting_snapshots: [
      {
        id: 'snap-offset',
        team_id: 'team-1',
        period: 'last5',
        view: 'self',
        version: 1,
        payload: { overview: { matches: 1 } },
        r2_key: null,
        source_run_id: null,
        generated_at: '2026-11-01T12:00:00-08:00',
      },
      {
        id: 'snap-bad',
        team_id: 'team-1',
        period: 'current',
        view: 'self',
        version: 1,
        payload: { overview: { matches: 1 } },
        r2_key: null,
        source_run_id: null,
        generated_at: 'not-a-date',
      },
      {
        id: 'snap-blank',
        team_id: 'team-1',
        period: 'blank',
        view: 'opponent',
        version: 1,
        payload: { overview: { matches: 1 } },
        r2_key: null,
        source_run_id: null,
        generated_at: '   ',
      },
    ],
  });
  const store = storeFor(state);
  assert.equal((await store.getSnapshot('team-1', 'last5', 'self'))?.generated_at, '2026-11-01T20:00:00.000Z');
  assert.equal((await store.getSnapshot('team-1', 'current', 'self'))?.generated_at, null);
  assert.equal((await store.getSnapshot('team-1', 'blank', 'opponent'))?.generated_at, null);
});

test('fpl profiles upsert on user_id and read the saved row', async () => {
  const state = harness();
  const store = storeFor(state);
  assert.equal(await store.getFplProfile('user-1'), null);

  const saved = await store.upsertFplProfile('user-1', {
    fpl_team_id: 6981430,
    team_name: 'Kalya19',
    manager_name: 'Kunal Ugale',
    pinned_league_ids: [590560],
  });
  assert.equal(saved.user_id, 'user-1');
  assert.equal(saved.fpl_team_id, 6981430);
  assert.deepEqual(saved.pinned_league_ids, [590560]);

  const again = await store.upsertFplProfile('user-1', {
    fpl_team_id: 42,
    team_name: 'Next',
    manager_name: 'Kunal Ugale',
    pinned_league_ids: [7, 8],
  });
  assert.equal(again.fpl_team_id, 42);
  assert.deepEqual(again.pinned_league_ids, [7, 8]);
  assert.equal(state.db.user_fpl_profiles?.length, 1);

  const reads = groups(state.calls).filter((group) => group[0]?.args[0] === 'user_fpl_profiles');
  const write = reads.find((group) => group.some((call) => call.method === 'upsert'));
  const payload = write?.find((call) => call.method === 'upsert')?.args[0] as Row;
  assert.equal(payload.user_id, 'user-1');
  assert.equal(payload.fpl_team_id, 6981430);
  assert.equal(payload.team_name, 'Kalya19');
  assert.deepEqual(payload.pinned_league_ids, [590560]);
  assert.equal(typeof payload.updated_at, 'string');
  assert.deepEqual(write?.find((call) => call.method === 'upsert')?.args[1], { onConflict: 'user_id' });
  const read = reads.find((group) => group.some((call) => call.method === 'select'));
  assert.equal(read?.[1]?.args[0], 'user_id,fpl_team_id,team_name,manager_name,pinned_league_ids,created_at,updated_at');
  assertSchema(state.calls);
});

function snap(teamId: string, period: string, view: 'self' | 'opponent', version: number): Row {
  return {
    id: `${teamId}-${view}-${period}-${version}`,
    team_id: teamId,
    period,
    view,
    version,
    payload: { overview: { matches: 1 } },
    r2_key: null,
    source_run_id: null,
    generated_at: '2026-12-02T00:00:00.000Z',
  };
}
