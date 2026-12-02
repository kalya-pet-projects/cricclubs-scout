import assert from 'node:assert/strict';
import test from 'node:test';
import { SupabaseStore, TABLES, createSupabaseStoreFromEnv } from '../src/store/supabase.ts';
import { StoreError, type DbClient, type DbQuery, type DbResult } from '../src/store/types.ts';

type Row = Record<string, unknown>;

class FakeQuery implements DbQuery {
  private readonly db: Record<string, Row[]>;
  private readonly table: string;
  private filters: Array<[string, unknown]> = [];
  private op: 'select' | 'insert' | 'update' | 'delete' = 'select';
  private patch: Row | null = null;
  private insertValue: unknown = null;
  private single = false;

  constructor(db: Record<string, Row[]>, table: string) {
    this.db = db;
    this.table = table;
  }

  select(): this {
    return this;
  }

  insert(values: unknown): this {
    this.op = 'insert';
    this.insertValue = values;
    return this;
  }

  update(values: Row): this {
    this.op = 'update';
    this.patch = values;
    return this;
  }

  delete(): this {
    this.op = 'delete';
    return this;
  }

  eq(column: string, value: unknown): this {
    this.filters.push([column, value]);
    return this;
  }

  maybeSingle(): this {
    this.single = true;
    return this;
  }

  then<TResult1 = DbResult, TResult2 = never>(
    onfulfilled?: ((value: DbResult) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): PromiseLike<TResult1 | TResult2> {
    return Promise.resolve(this.exec()).then(onfulfilled, onrejected);
  }

  private matches(row: Row): boolean {
    return this.filters.every(([column, value]) => row[column] === value);
  }

  private exec(): DbResult {
    const table = this.db[this.table] ?? (this.db[this.table] = []);
    if (this.op === 'insert') {
      const rows = Array.isArray(this.insertValue) ? (this.insertValue as Row[]) : [this.insertValue as Row];
      for (const row of rows) table.push(structuredClone(row));
      return { data: rows, error: null };
    }
    if (this.op === 'delete') {
      this.db[this.table] = table.filter((row) => !this.matches(row));
      return { data: [], error: null };
    }
    const matched = table.filter((row) => this.matches(row));
    if (this.op === 'update') {
      for (const row of matched) Object.assign(row, structuredClone(this.patch));
      return { data: matched.map((row) => structuredClone(row)), error: null };
    }
    if (this.single) return { data: matched[0] ? structuredClone(matched[0]) : null, error: null };
    return { data: matched.map((row) => structuredClone(row)), error: null };
  }
}

function clientFor(db: Record<string, Row[]>): DbClient {
  return {
    from(table: string) {
      return new FakeQuery(db, table);
    },
  };
}

test('service-role factory refuses an empty key and builds a client', () => {
  assert.throws(() => createSupabaseStoreFromEnv('', 'key'), /SUPABASE_URL/);
  const store = createSupabaseStoreFromEnv('http://127.0.0.1:54321', 'service-role-test-key');
  assert.ok(store instanceof SupabaseStore);
});

test('supabase adapter reads dual-variant snapshots and derives tags from is_tagged', async () => {
  const db: Record<string, Row[]> = {
    [TABLES.profiles]: [
      {
        id: 'user-1',
        status: 'pending',
        role: 'player',
        membership_version: 2,
        requested_name: 'Kunal',
        requested_league: 'srca',
        requested_team: 'Dabangg',
      },
    ],
    [TABLES.grants]: [],
    [TABLES.leagues]: [{ id: 'srca', name: 'SRCA USA' }],
    [TABLES.teams]: [{ id: 'dabangg', league_id: 'srca', name: 'Dabangg' }],
    [TABLES.snapshots]: [
      {
        team_id: 'dabangg',
        period: 'last5',
        version: 8,
        payload: { overview: { name: 'Dabangg' }, our_strength: 'SECRET_SELF', how_to_beat_them: 'SECRET_BEAT' },
      },
    ],
  };
  const store = new SupabaseStore(clientFor(db));
  const snapshot = await store.getSnapshot('dabangg', 'last5');
  assert.equal(snapshot?.version, 8);
  assert.equal(snapshot?.payload.our_strength, 'SECRET_SELF');
  assert.equal(snapshot?.payload.how_to_beat_them, 'SECRET_BEAT');

  const updated = await store.updateRequest('user-1', { requested_team: 'Goodfellas' });
  assert.equal(updated.requested_team, 'Goodfellas');
  assert.equal(updated.status, 'pending');
  assert.equal(updated.membership_version, 2);
  assert.equal(db[TABLES.profiles][0].membership_version, 2);
  assert.equal(db[TABLES.profiles][0].status, 'pending');

  db[TABLES.profiles][0].status = 'approved';
  await assert.rejects(
    () => store.updateRequest('user-1', { requested_name: 'nope' }),
    (err: unknown) => err instanceof StoreError && err.code === 'not_pending',
  );
  db[TABLES.profiles][0].status = 'pending';
  const approved = await store.approveUser('user-1', [
    { league: 'srca', team: 'dabangg', scope: 'team', is_tagged: true },
    { league: 'srca', team: '', scope: 'league', is_tagged: false },
  ]);
  assert.equal(approved.status, 'approved');
  assert.equal(approved.membership_version, 3);
  assert.deepEqual(approved.tagged_team_ids, ['dabangg']);
  assert.equal(db[TABLES.grants].length, 2);
  assert.equal(db[TABLES.profiles][0].status, 'approved');

  const revoked = await store.revokeUser('user-1');
  assert.equal(revoked.status, 'revoked');
  assert.equal(revoked.membership_version, 4);

  const replaced = await store.setGrants('user-1', [{ league: 'srca', team: 'warriors', scope: 'team', is_tagged: false }]);
  assert.deepEqual(replaced.tagged_team_ids, []);
  assert.equal(replaced.membership_version, 5);
  assert.equal(db[TABLES.grants].length, 1);

  assert.equal((await store.listLeagues())[0]?.id, 'srca');
  assert.equal((await store.listTeams('srca'))[0]?.name, 'Dabangg');
  assert.equal(await store.getTeam('missing'), null);
});
