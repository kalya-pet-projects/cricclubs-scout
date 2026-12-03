import { createClient } from '@supabase/supabase-js';
import { taggedTeamIds } from '../auth/grants.ts';
import { conflictsWithLeague } from '../leagues/input.ts';
import type {
  AppRole,
  AppStatus,
  DossierPayload,
  DossierSnapshot,
  League,
  NewLeague,
  RequestPatch,
  StoredGrant,
  TeamRecord,
  TeamView,
  UserIdentity,
  UserRecord,
} from '../types.ts';
import { orderPeriods } from './periods.ts';
import {
  StoreError,
  type AppStore,
  type DbClient,
  type DbQuery,
  type DbResult,
  type FplProfile,
  type FplProfileInput,
} from './types.ts';

/**
 * Service-role adapter for supabase/migrations/20261202000001_initial_schema.sql.
 *
 * users(id, email, status, role, membership_version, requested_name,
 *   requested_league, requested_team, requested_fpl_team_id, created_at, updated_at)
 * admin_grants(user_id, league_id, team_id, is_tagged, scope, granted_by, granted_at)
 * leagues(id, cc_code, cc_league_id, name, rules)
 * teams(id, league_id, cc_team_id, canonical_name, slug, logo_url)
 * team_scouting_snapshots(id, team_id, period, view, version, payload, r2_key,
 *   source_run_id, generated_at)
 * user_fpl_profiles(user_id, fpl_team_id, team_name, manager_name,
 *   pinned_league_ids, created_at, updated_at)
 *
 * API grants stay `{ league, team, scope, is_tagged }`. `league` is `league_id`
 * and `team` is `team_id`. `teams.canonical_name` is the API team `name`.
 * `teams.logo_url` is the API team `logo`.
 *
 * Authorization does not use the caller's Supabase JWT against RLS.
 * The API checks the access token, then reads with the service role.
 * Public league, team, and anonymous dossier reads use this same service-role
 * client. The route sanitizes those dossiers. No anon key and no RLS change.
 * Each snapshot row is one view; the highest version is the current payload.
 * Triggers own `users.membership_version` (status, role, and admin_grants).
 */
export const TABLES = {
  users: 'users',
  admin_grants: 'admin_grants',
  leagues: 'leagues',
  teams: 'teams',
  team_scouting_snapshots: 'team_scouting_snapshots',
  user_fpl_profiles: 'user_fpl_profiles',
} as const;

const USER_COLUMNS =
  'id,email,status,role,membership_version,requested_name,requested_league,requested_team,requested_fpl_team_id,created_at,updated_at';
const GRANT_COLUMNS = 'user_id,league_id,team_id,is_tagged,scope,granted_by,granted_at';
const LEAGUE_COLUMNS = 'id,cc_code,cc_league_id,name,rules';
const TEAM_COLUMNS = 'id,league_id,cc_team_id,canonical_name,slug,logo_url';
const SNAPSHOT_COLUMNS = 'id,team_id,period,view,version,payload,r2_key,source_run_id,generated_at';
const FPL_COLUMNS = 'user_id,fpl_team_id,team_name,manager_name,pinned_league_ids,created_at,updated_at';

export function createSupabaseStoreFromEnv(url: string, serviceRoleKey: string): SupabaseStore {
  if (!url || !serviceRoleKey) {
    throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required');
  }
  const client = createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return new SupabaseStore(client as unknown as DbClient);
}

export class SupabaseStore implements AppStore {
  private readonly client: DbClient;

  constructor(client: DbClient) {
    this.client = client;
  }

  async listLeagues(): Promise<League[]> {
    const data = await this.rows(this.client.from(TABLES.leagues).select(LEAGUE_COLUMNS));
    return data.map(asLeague).sort(byName);
  }

  async createLeague(input: NewLeague): Promise<League> {
    const existing = await this.rows(this.client.from(TABLES.leagues).select('cc_code,cc_league_id'));
    if (existing.some((row) => conflictsWithLeague({
      cc_code: typeof row.cc_code === 'string' ? row.cc_code : null,
      cc_league_id: typeof row.cc_league_id === 'string' ? row.cc_league_id : null,
    }, input))) {
      throw new StoreError('league exists', 'league_exists');
    }

    const id = crypto.randomUUID();
    await this.insertLeague({
      id,
      cc_code: input.cc_code,
      cc_league_id: input.cc_league_id,
      name: input.name,
      rules: {},
    });
    return {
      id,
      name: input.name,
      code: input.cc_code,
      cc_code: input.cc_code,
      cc_league_id: input.cc_league_id,
    };
  }

  async listTeams(leagueId: string): Promise<TeamRecord[]> {
    const data = await this.rows(
      this.client.from(TABLES.teams).select(TEAM_COLUMNS).eq('league_id', leagueId),
    );
    return data.map(asTeam).sort(byName);
  }

  async getTeam(teamId: string): Promise<TeamRecord | null> {
    const row = await this.maybe(
      this.client.from(TABLES.teams).select(TEAM_COLUMNS).eq('id', teamId).maybeSingle(),
    );
    return row ? asTeam(row) : null;
  }

  async listPeriods(teamId: string, view: TeamView): Promise<string[]> {
    const rows = await this.rows(
      this.client
        .from(TABLES.team_scouting_snapshots)
        .select('period')
        .eq('team_id', teamId)
        .eq('view', view),
    );
    const periods: string[] = [];
    for (const row of rows) {
      if (typeof row.period === 'string') periods.push(row.period);
    }
    return orderPeriods(periods);
  }

  async getSnapshot(teamId: string, period: string, view: TeamView): Promise<DossierSnapshot | null> {
    const row = await this.maybe(
      this.client
        .from(TABLES.team_scouting_snapshots)
        .select(SNAPSHOT_COLUMNS)
        .eq('team_id', teamId)
        .eq('period', period)
        .eq('view', view)
        .order('version', { ascending: false })
        .limit(1)
        .maybeSingle(),
    );
    return row ? asSnapshot(row) : null;
  }

  async getUser(userId: string): Promise<UserRecord | null> {
    const row = await this.maybe(
      this.client.from(TABLES.users).select(USER_COLUMNS).eq('id', userId).maybeSingle(),
    );
    if (!row) return null;
    const grants = await this.rows(
      this.client.from(TABLES.admin_grants).select(GRANT_COLUMNS).eq('user_id', userId),
    );
    return toUser(row, grants);
  }

  async listUsers(status?: AppStatus): Promise<UserRecord[]> {
    let query = this.client.from(TABLES.users).select(USER_COLUMNS);
    if (status) query = query.eq('status', status);
    const listed = await this.rows(query);
    const users: UserRecord[] = [];
    for (const row of listed) {
      const user = await this.getUser(requiredString(row, 'id'));
      if (user) users.push(user);
    }
    users.sort((a, b) => a.id.localeCompare(b.id));
    return users;
  }

  async updateRequest(userId: string, patch: RequestPatch, identity?: UserIdentity): Promise<UserRecord> {
    const existing = await this.getUser(userId);
    if (!existing) {
      await this.ok(
        this.client.from(TABLES.users).insert({
          id: userId,
          email: userEmail(userId, identity),
          status: 'pending',
          role: identity?.role ?? 'player',
          membership_version: identity?.membership_version ?? 1,
          requested_name: patch.requested_name ?? null,
          requested_league: patch.requested_league ?? null,
          requested_team: patch.requested_team ?? null,
          requested_fpl_team_id: patch.requested_fpl_team_id ?? null,
        }),
      );
      return this.requireUser(userId);
    }
    if (existing.status !== 'pending') throw new StoreError('account is not pending', 'not_pending');
    await this.ok(
      this.client
        .from(TABLES.users)
        .update({
          requested_name: patch.requested_name !== undefined ? patch.requested_name : existing.requested_name,
          requested_league: patch.requested_league !== undefined ? patch.requested_league : existing.requested_league,
          requested_team: patch.requested_team !== undefined ? patch.requested_team : existing.requested_team,
          requested_fpl_team_id: patch.requested_fpl_team_id !== undefined ? patch.requested_fpl_team_id : existing.requested_fpl_team_id,
        })
        .eq('id', userId),
    );
    return this.requireUser(userId);
  }

  async approveUser(userId: string, grants?: StoredGrant[], grantedBy?: string): Promise<UserRecord> {
    await this.requireUser(userId);
    if (grants) await this.replaceGrants(userId, grants, grantedBy);
    // Status change bumps membership_version in the BEFORE UPDATE trigger.
    // Grant writes bump it again. Re-read whatever the trigger stored.
    await this.ok(this.client.from(TABLES.users).update({ status: 'approved' }).eq('id', userId));
    return this.requireUser(userId);
  }

  async revokeUser(userId: string): Promise<UserRecord> {
    await this.requireUser(userId);
    await this.ok(this.client.from(TABLES.users).update({ status: 'revoked' }).eq('id', userId));
    return this.requireUser(userId);
  }

  async getFplProfile(userId: string): Promise<FplProfile | null> {
    const row = await this.maybe(
      this.client.from(TABLES.user_fpl_profiles).select(FPL_COLUMNS).eq('user_id', userId).maybeSingle(),
    );
    return row ? asFplProfile(row) : null;
  }

  async upsertFplProfile(userId: string, input: FplProfileInput): Promise<FplProfile> {
    await this.ok(
      this.client.from(TABLES.user_fpl_profiles).upsert(
        {
          user_id: userId,
          fpl_team_id: input.fpl_team_id,
          team_name: input.team_name,
          manager_name: input.manager_name,
          pinned_league_ids: [...input.pinned_league_ids],
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id' },
      ),
    );
    const saved = await this.getFplProfile(userId);
    if (!saved) throw new StoreError('fpl profile missing after upsert');
    return saved;
  }

  async setGrants(userId: string, grants: StoredGrant[], grantedBy?: string): Promise<UserRecord> {
    await this.requireUser(userId);
    await this.replaceGrants(userId, grants, grantedBy);
    // admin_grants insert/delete already bumps users.membership_version.
    // Writing it here would clobber that trigger with a stale increment.
    return this.requireUser(userId);
  }

  private async replaceGrants(userId: string, grants: StoredGrant[], grantedBy?: string): Promise<void> {
    await this.ok(this.client.from(TABLES.admin_grants).delete().eq('user_id', userId));
    if (grants.length === 0) return;
    await this.ok(
      this.client.from(TABLES.admin_grants).insert(grants.map((grant) => grantRow(userId, grant, grantedBy))),
    );
  }

  private async insertLeague(row: Record<string, unknown>): Promise<void> {
    const result = await this.client.from(TABLES.leagues).insert(row);
    if (!result.error) return;
    if (result.error.code === '23505' || /duplicate key/i.test(result.error.message)) {
      throw new StoreError(result.error.message || 'league exists', 'league_exists');
    }
    const message = result.error.message || 'supabase request failed';
    console.error(message);
    throw new StoreError(message);
  }

  private async requireUser(userId: string): Promise<UserRecord> {
    const user = await this.getUser(userId);
    if (!user) throw new StoreError('user not found', 'not_found');
    return user;
  }

  private async rows(query: DbQuery): Promise<Record<string, unknown>[]> {
    const result = await this.checked(query);
    if (!Array.isArray(result.data)) return [];
    return result.data.filter(isRecord);
  }

  private async maybe(query: DbQuery): Promise<Record<string, unknown> | null> {
    const result = await this.checked(query);
    if (result.data == null) return null;
    if (!isRecord(result.data)) throw new StoreError('unexpected row');
    return result.data;
  }

  private async ok(query: DbQuery): Promise<void> {
    await this.checked(query);
  }

  private async checked(query: DbQuery): Promise<DbResult> {
    const result = await query;
    if (result.error) {
      const message = result.error.message || 'supabase request failed';
      console.error(message);
      throw new StoreError(message);
    }
    return result;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requiredString(row: Record<string, unknown>, key: string): string {
  const value = row[key];
  if (typeof value !== 'string' || value.length === 0) throw new StoreError(`missing ${key}`);
  return value;
}

function asStatus(value: unknown): AppStatus {
  if (value === 'pending' || value === 'approved' || value === 'revoked') return value;
  throw new StoreError('invalid status');
}

function asRole(value: unknown): AppRole {
  if (value === 'player' || value === 'admin') return value;
  throw new StoreError('invalid role');
}

function asLeague(row: Record<string, unknown>): League {
  const ccCode = requiredString(row, 'cc_code');
  return {
    id: requiredString(row, 'id'),
    name: requiredString(row, 'name'),
    code: ccCode,
    cc_code: ccCode,
    cc_league_id: optionalText(row.cc_league_id),
  };
}

function asTeam(row: Record<string, unknown>): TeamRecord {
  return {
    id: requiredString(row, 'id'),
    league_id: requiredString(row, 'league_id'),
    name: requiredString(row, 'canonical_name'),
    logo: optionalText(row.logo_url),
  };
}

function asSnapshot(row: Record<string, unknown>): DossierSnapshot {
  const version = row.version;
  if (typeof version !== 'number' || !Number.isFinite(version)) throw new StoreError('invalid snapshot version');
  const view = row.view === 'self' || row.view === 'opponent' ? row.view : undefined;
  return {
    team_id: requiredString(row, 'team_id'),
    period: requiredString(row, 'period'),
    ...(view ? { view } : {}),
    version,
    payload: asPayload(row.payload),
    generated_at: asTimestamp(row.generated_at),
  };
}

function asTimestamp(value: unknown): string | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  if (typeof value !== 'string' || value.trim() === '') return null;
  const parsed = new Date(value.trim());
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function asPayload(value: unknown): DossierPayload {
  if (!isRecord(value)) throw new StoreError('invalid snapshot payload');
  const payload: DossierPayload = {};
  const keys = [
    'overview',
    'players',
    'player_stats',
    'results',
    'grounds',
    'our_strength',
    'our_weakness',
    'prepare_next_match',
    'how_to_beat_them',
  ] as const;
  for (const key of keys) {
    if (value[key] !== undefined) payload[key] = value[key];
  }
  return payload;
}

function asGrant(row: Record<string, unknown>): StoredGrant {
  const scope = row.scope;
  if (scope !== 'league' && scope !== 'team') throw new StoreError('invalid grant scope');
  return {
    league: requiredString(row, 'league_id'),
    team: requiredString(row, 'team_id'),
    scope,
    is_tagged: row.is_tagged === true,
  };
}

function grantRow(userId: string, grant: StoredGrant, grantedBy?: string): Record<string, unknown> {
  const row: Record<string, unknown> = {
    user_id: userId,
    league_id: grant.league,
    team_id: grant.team,
    is_tagged: grant.is_tagged,
    scope: grant.scope,
  };
  if (typeof grantedBy === 'string' && grantedBy.length > 0) row.granted_by = grantedBy;
  return row;
}

function asFplProfile(row: Record<string, unknown>): FplProfile {
  const created = asTimestamp(row.created_at);
  const updated = asTimestamp(row.updated_at);
  return {
    user_id: requiredString(row, 'user_id'),
    fpl_team_id: requiredInt(row.fpl_team_id),
    team_name: nullableString(row.team_name),
    manager_name: nullableString(row.manager_name),
    pinned_league_ids: asIntList(row.pinned_league_ids),
    created_at: created ?? updated ?? new Date(0).toISOString(),
    updated_at: updated ?? created ?? new Date(0).toISOString(),
  };
}

function requiredInt(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value)) throw new StoreError('invalid integer');
  return value;
}

function asIntList(value: unknown): number[] {
  if (!Array.isArray(value)) throw new StoreError('invalid pinned_league_ids');
  return value.map((item) => requiredInt(item));
}

function toUser(row: Record<string, unknown>, grantRows: Record<string, unknown>[]): UserRecord {
  const grants = grantRows.map(asGrant);
  return {
    id: requiredString(row, 'id'),
    status: asStatus(row.status),
    role: asRole(row.role),
    grants,
    tagged_team_ids: taggedTeamIds(grants),
    membership_version: typeof row.membership_version === 'number' ? row.membership_version : 0,
    requested_name: nullableString(row.requested_name),
    requested_league: nullableString(row.requested_league),
    requested_team: nullableString(row.requested_team),
    requested_fpl_team_id: nullableInt(row.requested_fpl_team_id),
  };
}

function nullableInt(value: unknown): number | null {
  if (value == null || value === '') return null;
  if (typeof value === 'number' && Number.isInteger(value)) return value;
  if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) {
    const parsed = Number(value.trim());
    if (Number.isSafeInteger(parsed)) return parsed;
  }
  throw new StoreError('invalid integer');
}

function optionalText(value: unknown): string | null {
  if (value == null) return null;
  if (typeof value !== 'string') throw new StoreError('invalid text column');
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

function nullableString(value: unknown): string | null {
  if (value == null) return null;
  if (typeof value !== 'string') throw new StoreError('invalid text column');
  return value;
}

function userEmail(userId: string, identity?: UserIdentity): string {
  const email = identity?.email?.trim();
  if (email) return email;
  return `${userId}@users.cricscout.invalid`;
}

function byName<T extends { name: string; id: string }>(a: T, b: T): number {
  return a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
}
