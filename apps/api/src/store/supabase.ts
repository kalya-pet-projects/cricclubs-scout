import { createClient } from '@supabase/supabase-js';
import { taggedTeamIds } from '../auth/grants.ts';
import type {
  AppRole,
  AppStatus,
  DossierPayload,
  DossierSnapshot,
  League,
  RequestPatch,
  StoredGrant,
  TeamRecord,
  UserIdentity,
  UserRecord,
} from '../types.ts';
import { StoreError, type AppStore, type DbClient, type DbQuery, type DbResult } from './types.ts';

/**
 * Tables the service-role adapter expects. The access-token hook reads the
 * same profiles and access_grants rows when it stamps the next JWT.
 *
 * profiles(id, status, role, membership_version, requested_name, requested_league, requested_team)
 * access_grants(user_id, league, team, scope, is_tagged)
 * leagues(id, name)
 * teams(id, league_id, name)
 * dossier_snapshots(team_id, period, version, payload)
 *
 * Authorization does not use the caller's Supabase JWT against RLS.
 * The API checks the access token, then reads with the service role.
 * Snapshots are the data fallback for the hot path: claims decide the view,
 * and this table supplies the dual-variant payload.
 */
export const TABLES = {
  profiles: 'profiles',
  grants: 'access_grants',
  leagues: 'leagues',
  teams: 'teams',
  snapshots: 'dossier_snapshots',
} as const;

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
    const data = await this.rows(this.client.from(TABLES.leagues).select('id,name'));
    return data.map(asLeague).sort(byName);
  }

  async listTeams(leagueId: string): Promise<TeamRecord[]> {
    const data = await this.rows(this.client.from(TABLES.teams).select('id,league_id,name').eq('league_id', leagueId));
    return data.map(asTeam).sort(byName);
  }

  async getTeam(teamId: string): Promise<TeamRecord | null> {
    const row = await this.maybe(this.client.from(TABLES.teams).select('id,league_id,name').eq('id', teamId).maybeSingle());
    return row ? asTeam(row) : null;
  }

  async getSnapshot(teamId: string, period: string): Promise<DossierSnapshot | null> {
    const row = await this.maybe(
      this.client
        .from(TABLES.snapshots)
        .select('team_id,period,version,payload')
        .eq('team_id', teamId)
        .eq('period', period)
        .maybeSingle(),
    );
    return row ? asSnapshot(row) : null;
  }

  async getUser(userId: string): Promise<UserRecord | null> {
    const profile = await this.maybe(
      this.client.from(TABLES.profiles).select('*').eq('id', userId).maybeSingle(),
    );
    if (!profile) return null;
    const grants = await this.rows(
      this.client.from(TABLES.grants).select('league,team,scope,is_tagged').eq('user_id', userId),
    );
    return toUser(profile, grants);
  }

  async listUsers(status?: AppStatus): Promise<UserRecord[]> {
    let query = this.client.from(TABLES.profiles).select('*');
    if (status) query = query.eq('status', status);
    const profiles = await this.rows(query);
    const users: UserRecord[] = [];
    for (const profile of profiles) {
      const id = requiredString(profile, 'id');
      const user = await this.getUser(id);
      if (user) users.push(user);
    }
    users.sort((a, b) => a.id.localeCompare(b.id));
    return users;
  }

  async updateRequest(userId: string, patch: RequestPatch, identity?: UserIdentity): Promise<UserRecord> {
    const existing = await this.getUser(userId);
    if (!existing) {
      await this.ok(
        this.client.from(TABLES.profiles).insert({
          id: userId,
          status: 'pending',
          role: identity?.role ?? 'player',
          membership_version: identity?.membership_version ?? 1,
          requested_name: patch.requested_name ?? null,
          requested_league: patch.requested_league ?? null,
          requested_team: patch.requested_team ?? null,
        }),
      );
      return this.requireUser(userId);
    }
    if (existing.status !== 'pending') throw new StoreError('account is not pending', 'not_pending');
    await this.ok(
      this.client
        .from(TABLES.profiles)
        .update({
          requested_name: patch.requested_name !== undefined ? patch.requested_name : existing.requested_name,
          requested_league: patch.requested_league !== undefined ? patch.requested_league : existing.requested_league,
          requested_team: patch.requested_team !== undefined ? patch.requested_team : existing.requested_team,
        })
        .eq('id', userId),
    );
    return this.requireUser(userId);
  }

  async approveUser(userId: string, grants?: StoredGrant[]): Promise<UserRecord> {
    const existing = await this.requireUser(userId);
    if (grants) await this.replaceGrants(userId, grants);
    await this.ok(
      this.client
        .from(TABLES.profiles)
        .update({ status: 'approved', membership_version: existing.membership_version + 1 })
        .eq('id', userId),
    );
    return this.requireUser(userId);
  }

  async revokeUser(userId: string): Promise<UserRecord> {
    const existing = await this.requireUser(userId);
    await this.ok(
      this.client
        .from(TABLES.profiles)
        .update({ status: 'revoked', membership_version: existing.membership_version + 1 })
        .eq('id', userId),
    );
    return this.requireUser(userId);
  }

  async setGrants(userId: string, grants: StoredGrant[]): Promise<UserRecord> {
    const existing = await this.requireUser(userId);
    await this.replaceGrants(userId, grants);
    await this.ok(
      this.client
        .from(TABLES.profiles)
        .update({ membership_version: existing.membership_version + 1 })
        .eq('id', userId),
    );
    return this.requireUser(userId);
  }

  private async replaceGrants(userId: string, grants: StoredGrant[]): Promise<void> {
    await this.ok(this.client.from(TABLES.grants).delete().eq('user_id', userId));
    if (grants.length === 0) return;
    await this.ok(
      this.client.from(TABLES.grants).insert(
        grants.map((grant) => ({
          user_id: userId,
          league: grant.league,
          team: grant.team,
          scope: grant.scope,
          is_tagged: grant.is_tagged,
        })),
      ),
    );
  }

  private async requireUser(userId: string): Promise<UserRecord> {
    const user = await this.getUser(userId);
    if (!user) throw new StoreError('user not found', 'not_found');
    return user;
  }

  private async rows(query: DbQuery): Promise<Record<string, unknown>[]> {
    const { data, error } = await query;
    if (error) throw new StoreError(error.message);
    if (!Array.isArray(data)) return [];
    return data.filter(isRecord);
  }

  private async maybe(query: DbQuery): Promise<Record<string, unknown> | null> {
    const result: DbResult = await query;
    if (result.error) throw new StoreError(result.error.message);
    if (result.data == null) return null;
    if (!isRecord(result.data)) throw new StoreError('unexpected row');
    return result.data;
  }

  private async ok(query: DbQuery): Promise<void> {
    const { error } = await query;
    if (error) throw new StoreError(error.message);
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
  return { id: requiredString(row, 'id'), name: requiredString(row, 'name') };
}

function asTeam(row: Record<string, unknown>): TeamRecord {
  return {
    id: requiredString(row, 'id'),
    league_id: requiredString(row, 'league_id'),
    name: requiredString(row, 'name'),
  };
}

function asSnapshot(row: Record<string, unknown>): DossierSnapshot {
  const version = row.version;
  if (typeof version !== 'number' || !Number.isFinite(version)) throw new StoreError('invalid snapshot version');
  return {
    team_id: requiredString(row, 'team_id'),
    period: requiredString(row, 'period'),
    version,
    payload: asPayload(row.payload),
  };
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
    league: requiredString(row, 'league'),
    team: typeof row.team === 'string' ? row.team : '',
    scope,
    is_tagged: row.is_tagged === true,
  };
}

function toUser(profile: Record<string, unknown>, grantRows: Record<string, unknown>[]): UserRecord {
  const grants = grantRows.map(asGrant);
  return {
    id: requiredString(profile, 'id'),
    status: asStatus(profile.status),
    role: asRole(profile.role),
    grants,
    tagged_team_ids: taggedTeamIds(grants),
    membership_version: typeof profile.membership_version === 'number' ? profile.membership_version : 0,
    requested_name: nullableString(profile.requested_name),
    requested_league: nullableString(profile.requested_league),
    requested_team: nullableString(profile.requested_team),
  };
}

function nullableString(value: unknown): string | null {
  if (value == null) return null;
  if (typeof value !== 'string') throw new StoreError('invalid text column');
  return value;
}

function byName<T extends { name: string; id: string }>(a: T, b: T): number {
  return a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
}
