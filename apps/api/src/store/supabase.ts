import { createClient } from '@supabase/supabase-js';
import { taggedTeamIds } from '../auth/grants.ts';
import { conflictsWithLeague } from '../leagues/input.ts';
import type {
  AppRole,
  AppStatus,
  ClaimDisputeRecord,
  ClaimDisputeStatus,
  ClaimVerificationSource,
  DossierPayload,
  DossierSnapshot,
  League,
  NewLeague,
  PlayerClaimRecord,
  RequestPatch,
  ScanRunRecord,
  ScanRunStatus,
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
  type CreateDisputeInput,
  type CreateScanRunInput,
  type DbClient,
  type DbQuery,
  type DbResult,
  type FplProfile,
  type FplProfileInput,
  type UpsertClaimInput,
} from './types.ts';

/**
 * Service-role adapter for supabase/migrations/*.sql.
 *
 * Authorization does not use the caller's Supabase JWT against RLS.
 * The API checks the access token, then reads/writes with the service role.
 * Triggers own `users.membership_version` (status, role, and admin_grants).
 */
export const TABLES = {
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
} as const;

const USER_COLUMNS =
  'id,email,status,role,membership_version,requested_name,requested_league,requested_team,requested_fpl_team_id,created_at,updated_at';
const GRANT_COLUMNS = 'user_id,league_id,team_id,is_tagged,scope,granted_by,granted_at';
const LEAGUE_COLUMNS = 'id,cc_code,cc_league_id,name,rules';
const TEAM_COLUMNS = 'id,league_id,cc_team_id,canonical_name,slug,logo_url';
const SNAPSHOT_COLUMNS = 'id,team_id,period,view,version,payload,r2_key,source_run_id,generated_at';
const FPL_COLUMNS = 'user_id,fpl_team_id,team_name,manager_name,pinned_league_ids,created_at,updated_at';
const CLAIM_COLUMNS =
  'id,user_id,cricclubs_player_id,player_url,player_name,league_id,team_id,verified_via,created_at,updated_at';
const DISPUTE_COLUMNS =
  'id,cricclubs_player_id,player_url,player_name,league_id,team_id,existing_holder_user_id,challenger_user_id,note,status,resolved_by,resolved_at,created_at,updated_at';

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
    return this.requireUser(userId);
  }

  async findTeamPlayerByCcId(
    leagueId: string,
    teamId: string,
    ccPlayerId: string,
  ): Promise<{ canonical_name: string } | null> {
    const player = await this.maybe(
      this.client
        .from(TABLES.players)
        .select('id,canonical_name')
        .eq('league_id', leagueId)
        .eq('cc_player_id', ccPlayerId)
        .maybeSingle(),
    );
    if (!player) return null;
    const playerId = requiredString(player, 'id');
    const canonicalName = requiredString(player, 'canonical_name');

    // Verify this player is linked to the selected team via aliases, match entries, or rankings.
    const linkTables = [
      TABLES.player_aliases,
      TABLES.batting_entries,
      TABLES.bowling_entries,
      TABLES.rankings,
    ] as const;
    for (const table of linkTables) {
      const hit = await this.maybe(
        this.client
          .from(table)
          .select('player_id')
          .eq('player_id', playerId)
          .eq('team_id', teamId)
          .limit(1)
          .maybeSingle(),
      );
      if (hit) return { canonical_name: canonicalName };
    }
    return null;
  }

  async listTeamAliases(teamId: string): Promise<string[]> {
    const rows = await this.rows(
      this.client.from(TABLES.team_aliases).select('alias').eq('team_id', teamId),
    );
    return rows
      .map((row) => (typeof row.alias === 'string' ? row.alias.trim() : ''))
      .filter((alias) => alias.length > 0);
  }

  async getPlayerClaimByCcId(ccPlayerId: string): Promise<PlayerClaimRecord | null> {
    const row = await this.maybe(
      this.client
        .from(TABLES.player_profile_claims)
        .select(CLAIM_COLUMNS)
        .eq('cricclubs_player_id', ccPlayerId)
        .maybeSingle(),
    );
    return row ? asPlayerClaim(row) : null;
  }

  async listUserClaims(userId: string): Promise<PlayerClaimRecord[]> {
    const rows = await this.rows(
      this.client
        .from(TABLES.player_profile_claims)
        .select(CLAIM_COLUMNS)
        .eq('user_id', userId)
        .order('updated_at', { ascending: false }),
    );
    return rows.map(asPlayerClaim);
  }

  async upsertPlayerClaimAndGrant(input: UpsertClaimInput): Promise<PlayerClaimRecord> {
    const existing = await this.getPlayerClaimByCcId(input.cricclubs_player_id);
    if (existing && existing.user_id !== input.user_id) {
      throw new StoreError('player profile already claimed', 'claim_conflict');
    }

    await this.ok(
      this.client.from(TABLES.player_profile_claims).upsert(
        {
          user_id: input.user_id,
          cricclubs_player_id: input.cricclubs_player_id,
          player_url: input.player_url,
          player_name: input.player_name,
          league_id: input.league_id,
          team_id: input.team_id,
          verified_via: input.verified_via,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'cricclubs_player_id' },
      ),
    );

    // Upsert tagged team grant while preserving any other team grants (multi-team allowed).
    await this.ok(
      this.client.from(TABLES.admin_grants).upsert(
        {
          user_id: input.user_id,
          league_id: input.league_id,
          team_id: input.team_id,
          is_tagged: true,
          scope: 'team',
          granted_by: input.user_id,
          granted_at: new Date().toISOString(),
        },
        { onConflict: 'user_id,league_id,team_id' },
      ),
    );

    const saved = await this.getPlayerClaimByCcId(input.cricclubs_player_id);
    if (!saved) throw new StoreError('player claim missing after upsert');
    return saved;
  }

  async createClaimDispute(input: CreateDisputeInput): Promise<ClaimDisputeRecord> {
    const id = crypto.randomUUID();
    const result = await this.client.from(TABLES.claim_disputes).insert({
      id,
      cricclubs_player_id: input.cricclubs_player_id,
      player_url: input.player_url,
      player_name: input.player_name,
      league_id: input.league_id,
      team_id: input.team_id,
      existing_holder_user_id: input.existing_holder_user_id,
      challenger_user_id: input.challenger_user_id,
      note: input.note,
      status: 'open',
    });
    if (result.error) {
      if (result.error.code === '23505' || /duplicate key/i.test(result.error.message)) {
        throw new StoreError('dispute already open', 'dispute_exists');
      }
      const message = result.error.message || 'supabase request failed';
      console.error(message);
      throw new StoreError(message);
    }
    const row = await this.maybe(
      this.client.from(TABLES.claim_disputes).select(DISPUTE_COLUMNS).eq('id', id).maybeSingle(),
    );
    if (!row) throw new StoreError('claim dispute missing after insert');
    return asClaimDispute(row);
  }

  async listUserDisputes(userId: string): Promise<ClaimDisputeRecord[]> {
    const rows = await this.rows(
      this.client
        .from(TABLES.claim_disputes)
        .select(DISPUTE_COLUMNS)
        .eq('challenger_user_id', userId)
        .order('created_at', { ascending: false }),
    );
    return rows.map(asClaimDispute);
  }

  async listClaimDisputes(status?: ClaimDisputeStatus): Promise<ClaimDisputeRecord[]> {
    let query = this.client
      .from(TABLES.claim_disputes)
      .select(DISPUTE_COLUMNS)
      .order('created_at', { ascending: false });
    if (status) query = query.eq('status', status);
    const rows = await this.rows(query);
    return rows.map(asClaimDispute);
  }

  async resolveClaimDispute(
    disputeId: string,
    action: 'approve' | 'reject',
    adminId: string,
  ): Promise<ClaimDisputeRecord> {
    if (typeof this.client.rpc !== 'function') {
      throw new StoreError('supabase rpc unavailable');
    }
    const result = await this.client.rpc('resolve_claim_dispute', {
      p_dispute_id: disputeId,
      p_action: action,
      p_admin_id: adminId,
    });
    if (result.error) {
      const msg = result.error.message || 'resolve_claim_dispute failed';
      if (/dispute_not_found/i.test(msg)) throw new StoreError('dispute not found', 'not_found');
      if (/dispute_already_resolved/i.test(msg)) {
        throw new StoreError('dispute already resolved', 'dispute_already_resolved');
      }
      console.error(msg);
      throw new StoreError(msg);
    }
    if (!isRecord(result.data)) throw new StoreError('unexpected resolve_claim_dispute response');
    return asClaimDispute(result.data);
  }

  async findLeagueByCodeOrId(ccCode: string, ccLeagueId?: string | null): Promise<League | null> {
    const leagues = await this.listLeagues();
    const upperCode = ccCode.trim().toUpperCase();
    const clubId = (ccLeagueId ?? "").trim();
    for (const league of leagues) {
      const existingCode = (league.cc_code ?? league.code ?? "").trim().toUpperCase();
      if (existingCode.length > 0 && existingCode === upperCode) return league;
      if (clubId.length > 0 && (league.cc_league_id ?? "").trim() === clubId) return league;
    }
    return null;
  }

  async createScanRun(input: CreateScanRunInput): Promise<ScanRunRecord> {
    const id = crypto.randomUUID();
    const row = {
      id,
      trigger: input.trigger,
      scope: input.scope,
      status: input.status ?? "queued",
      started_at: null,
      finished_at: null,
      guard_report: null,
    };
    const result = await this.client.from(TABLES.scan_runs).insert(row);
    if (result.error) {
      const message = result.error.message || "supabase scan_runs insert failed";
      console.error(message);
      throw new StoreError(message);
    }
    const inserted = await this.maybe(
      this.client.from(TABLES.scan_runs).select(SCAN_RUN_COLUMNS).eq("id", id).maybeSingle(),
    );
    if (!inserted) throw new StoreError("scan run missing after insert");
    return asScanRun(inserted);
  }

  async updateScanRunStatus(
    id: string,
    status: ScanRunStatus,
    guardReport?: Record<string, unknown> | null,
  ): Promise<ScanRunRecord | null> {
    const patch: Record<string, unknown> = { status };
    if (status === "running") patch.started_at = new Date().toISOString();
    if (status === "promoted" || status === "failed" || status === "guard_failed") {
      patch.finished_at = new Date().toISOString();
    }
    if (guardReport !== undefined) patch.guard_report = guardReport;
    const result = await this.client.from(TABLES.scan_runs).update(patch).eq("id", id);
    if (result.error) {
      const message = result.error.message || "supabase scan_runs update failed";
      console.error(message);
      throw new StoreError(message);
    }
    const updated = await this.maybe(
      this.client.from(TABLES.scan_runs).select(SCAN_RUN_COLUMNS).eq("id", id).maybeSingle(),
    );
    return updated ? asScanRun(updated) : null;
  }

  async listUserLeagueRequests(userId: string): Promise<ScanRunRecord[]> {
    const rows = await this.rows(
      this.client
        .from(TABLES.scan_runs)
        .select(SCAN_RUN_COLUMNS)
        .eq("trigger", "self_serve_league")
        .order("started_at", { ascending: false }),
    );
    return rows
      .map(asScanRun)
      .filter((run) => run.scope.requested_by === userId)
      .sort((a, b) => {
        const ta = String(a.scope.requested_at ?? a.started_at ?? "");
        const tb = String(b.scope.requested_at ?? b.started_at ?? "");
        return tb.localeCompare(ta);
      })
      .slice(0, 20);
  }

  async findActiveLeagueScanRun(ccCode: string): Promise<ScanRunRecord | null> {
    const upperCode = ccCode.trim().toUpperCase();
    const rows = await this.rows(
      this.client
        .from(TABLES.scan_runs)
        .select(SCAN_RUN_COLUMNS)
        .eq("trigger", "self_serve_league"),
    );
    for (const row of rows) {
      const run = asScanRun(row);
      if (run.status !== "queued" && run.status !== "running") continue;
      if (String(run.scope.cc_code ?? "").trim().toUpperCase() === upperCode) return run;
    }
    return null;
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

function asVerifiedVia(value: unknown): ClaimVerificationSource {
  if (value === 'db' || value === 'live_cricclubs' || value === 'admin_transfer') return value;
  throw new StoreError('invalid verified_via');
}

function asDisputeStatus(value: unknown): ClaimDisputeStatus {
  if (value === 'open' || value === 'approved' || value === 'rejected') return value;
  throw new StoreError('invalid dispute status');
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
  const ccTeamId = optionalText(row.cc_team_id);
  return {
    id: requiredString(row, 'id'),
    league_id: requiredString(row, 'league_id'),
    name: requiredString(row, 'canonical_name'),
    logo: optionalText(row.logo_url),
    ...(ccTeamId ? { cc_team_id: ccTeamId } : {}),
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

function asPlayerClaim(row: Record<string, unknown>): PlayerClaimRecord {
  const created = asTimestamp(row.created_at);
  const updated = asTimestamp(row.updated_at);
  return {
    id: requiredString(row, 'id'),
    user_id: requiredString(row, 'user_id'),
    cricclubs_player_id: requiredString(row, 'cricclubs_player_id'),
    player_url: requiredString(row, 'player_url'),
    player_name: nullableString(row.player_name),
    league_id: requiredString(row, 'league_id'),
    team_id: requiredString(row, 'team_id'),
    verified_via: asVerifiedVia(row.verified_via),
    created_at: created ?? updated ?? new Date(0).toISOString(),
    updated_at: updated ?? created ?? new Date(0).toISOString(),
  };
}

function asClaimDispute(row: Record<string, unknown>): ClaimDisputeRecord {
  const created = asTimestamp(row.created_at);
  const updated = asTimestamp(row.updated_at);
  return {
    id: requiredString(row, 'id'),
    cricclubs_player_id: requiredString(row, 'cricclubs_player_id'),
    player_url: requiredString(row, 'player_url'),
    player_name: nullableString(row.player_name),
    league_id: requiredString(row, 'league_id'),
    team_id: requiredString(row, 'team_id'),
    existing_holder_user_id: requiredString(row, 'existing_holder_user_id'),
    challenger_user_id: requiredString(row, 'challenger_user_id'),
    note: nullableString(row.note),
    status: asDisputeStatus(row.status),
    resolved_by: nullableString(row.resolved_by),
    resolved_at: asTimestamp(row.resolved_at),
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
  const email = optionalText(row.email);
  return {
    id: requiredString(row, 'id'),
    ...(email ? { email } : {}),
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

const SCAN_RUN_COLUMNS = 'id, trigger, scope, status, started_at, finished_at, guard_report';

function asScanRun(row: Record<string, unknown>): ScanRunRecord {
  const status = String(row.status ?? 'queued') as ScanRunStatus;
  return {
    id: String(row.id ?? ''),
    trigger: String(row.trigger ?? ''),
    scope: isRecord(row.scope) ? row.scope : {},
    status,
    started_at: typeof row.started_at === 'string' ? row.started_at : null,
    finished_at: typeof row.finished_at === 'string' ? row.finished_at : null,
    guard_report: isRecord(row.guard_report) ? row.guard_report : null,
  };
}
