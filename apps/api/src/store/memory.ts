import { taggedTeamIds } from '../auth/grants.ts';
import { conflictsWithLeague } from '../leagues/input.ts';
import type {
  AppRole,
  AppStatus,
  ClaimDisputeRecord,
  ClaimDisputeStatus,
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
  type FplProfile,
  type FplProfileInput,
  type UpsertClaimInput,
} from './types.ts';

function clone<T>(value: T): T {
  return structuredClone(value);
}

export interface MemoryTeamPlayer {
  league_id: string;
  team_id: string;
  cc_player_id: string;
  canonical_name: string;
}

/**
 * Process-local store for tests and for `node src/server.ts` without Supabase.
 * Returned records are clones, so a caller cannot mutate another view's payload.
 */
export class InMemoryStore implements AppStore {
  private leagues: League[] = [];
  private teams: TeamRecord[] = [];
  private snapshots: DossierSnapshot[] = [];
  private users = new Map<string, UserRecord>();
  private fplProfiles = new Map<string, FplProfile>();
  private teamPlayers: MemoryTeamPlayer[] = [];
  private teamAliases = new Map<string, string[]>();
  private playerClaims = new Map<string, PlayerClaimRecord>();
  private claimDisputes = new Map<string, ClaimDisputeRecord>();
  private scanRuns = new Map<string, ScanRunRecord>();

  addLeague(league: League): void {
    this.leagues = this.leagues.filter((item) => item.id !== league.id);
    this.leagues.push(clone(league));
  }

  addTeam(team: TeamRecord): void {
    this.teams = this.teams.filter((item) => item.id !== team.id);
    this.teams.push(clone(team));
  }

  addTeamPlayer(player: MemoryTeamPlayer): void {
    this.teamPlayers = this.teamPlayers.filter(
      (item) => !(item.league_id === player.league_id && item.team_id === player.team_id && item.cc_player_id === player.cc_player_id),
    );
    this.teamPlayers.push(clone(player));
  }

  addTeamAlias(teamId: string, alias: string): void {
    const existing = this.teamAliases.get(teamId) ?? [];
    if (!existing.includes(alias)) existing.push(alias);
    this.teamAliases.set(teamId, existing);
  }

  putSnapshot(snapshot: DossierSnapshot): void {
    this.snapshots = this.snapshots.filter(
      (item) => !(item.team_id === snapshot.team_id && item.period === snapshot.period && item.view === snapshot.view),
    );
    this.snapshots.push(clone(snapshot));
  }

  upsertUser(user: UserRecord): void {
    const next = clone(user);
    next.tagged_team_ids = taggedTeamIds(next.grants);
    this.users.set(next.id, next);
  }

  async listLeagues(): Promise<League[]> {
    return clone(this.leagues).sort(byName);
  }

  async createLeague(input: NewLeague): Promise<League> {
    if (this.leagues.some((league) => conflictsWithLeague(league, input))) {
      throw new StoreError('league exists', 'league_exists');
    }
    const league: League = {
      id: crypto.randomUUID(),
      name: input.name,
      code: input.cc_code,
      cc_code: input.cc_code,
      cc_league_id: input.cc_league_id,
    };
    this.leagues.push(league);
    return clone(league);
  }

  async listTeams(leagueId: string): Promise<TeamRecord[]> {
    return clone(this.teams.filter((team) => team.league_id === leagueId)).sort(byName);
  }

  async getTeam(teamId: string): Promise<TeamRecord | null> {
    const team = this.teams.find((item) => item.id === teamId);
    return team ? clone(team) : null;
  }

  async getSnapshot(teamId: string, period: string, view?: TeamView): Promise<DossierSnapshot | null> {
    // Postgres stores one row per view. Local fixtures may omit `view` and keep both variants.
    const exact = view
      ? this.snapshots.find((item) => item.team_id === teamId && item.period === period && item.view === view)
      : undefined;
    const shared = this.snapshots.find((item) => item.team_id === teamId && item.period === period && item.view == null);
    const snapshot = exact ?? shared ?? null;
    return snapshot ? clone(snapshot) : null;
  }

  async listPeriods(teamId: string, view: TeamView): Promise<string[]> {
    const periods = this.snapshots
      .filter((item) => item.team_id === teamId && (item.view === view || item.view == null))
      .map((item) => item.period);
    return orderPeriods(periods);
  }

  async getUser(userId: string): Promise<UserRecord | null> {
    const user = this.users.get(userId);
    return user ? clone(user) : null;
  }

  async listUsers(status?: AppStatus): Promise<UserRecord[]> {
    const users = [...this.users.values()].filter((user) => !status || user.status === status);
    users.sort((a, b) => a.id.localeCompare(b.id));
    return clone(users);
  }

  async updateRequest(userId: string, patch: RequestPatch, identity?: UserIdentity): Promise<UserRecord> {
    let user = this.users.get(userId);
    if (!user) {
      user = blankUser(userId, identity);
      this.users.set(userId, user);
    }
    if (user.status !== 'pending') throw new StoreError('account is not pending', 'not_pending');
    if (patch.requested_name !== undefined) user.requested_name = patch.requested_name;
    if (patch.requested_league !== undefined) user.requested_league = patch.requested_league;
    if (patch.requested_team !== undefined) user.requested_team = patch.requested_team;
    if (patch.requested_fpl_team_id !== undefined) user.requested_fpl_team_id = patch.requested_fpl_team_id;
    return clone(user);
  }

  async approveUser(userId: string, grants?: StoredGrant[], _grantedBy?: string): Promise<UserRecord> {
    const user = this.requireUser(userId);
    if (grants) applyGrants(user, grants);
    user.status = 'approved';
    user.membership_version += 1;
    return clone(user);
  }

  async revokeUser(userId: string): Promise<UserRecord> {
    const user = this.requireUser(userId);
    user.status = 'revoked';
    user.membership_version += 1;
    return clone(user);
  }

  async setGrants(userId: string, grants: StoredGrant[], _grantedBy?: string): Promise<UserRecord> {
    const user = this.requireUser(userId);
    applyGrants(user, grants);
    user.membership_version += 1;
    return clone(user);
  }

  async getFplProfile(userId: string): Promise<FplProfile | null> {
    const profile = this.fplProfiles.get(userId);
    return profile ? clone(profile) : null;
  }

  async upsertFplProfile(userId: string, input: FplProfileInput): Promise<FplProfile> {
    const existing = this.fplProfiles.get(userId);
    const now = new Date().toISOString();
    const next: FplProfile = {
      user_id: userId,
      fpl_team_id: input.fpl_team_id,
      team_name: input.team_name,
      manager_name: input.manager_name,
      pinned_league_ids: [...input.pinned_league_ids],
      created_at: existing?.created_at ?? now,
      updated_at: now,
    };
    this.fplProfiles.set(userId, next);
    return clone(next);
  }

  async findTeamPlayerByCcId(leagueId: string, teamId: string, ccPlayerId: string): Promise<{ canonical_name: string } | null> {
    const found = this.teamPlayers.find(
      (item) => item.league_id === leagueId && item.team_id === teamId && item.cc_player_id === ccPlayerId,
    );
    return found ? { canonical_name: found.canonical_name } : null;
  }

  async listTeamAliases(teamId: string): Promise<string[]> {
    return [...(this.teamAliases.get(teamId) ?? [])];
  }

  async getPlayerClaimByCcId(ccPlayerId: string): Promise<PlayerClaimRecord | null> {
    const claim = this.playerClaims.get(ccPlayerId);
    return claim ? clone(claim) : null;
  }

  async listUserClaims(userId: string): Promise<PlayerClaimRecord[]> {
    const list = [...this.playerClaims.values()].filter((claim) => claim.user_id === userId);
    list.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
    return clone(list);
  }

  async upsertPlayerClaimAndGrant(input: UpsertClaimInput): Promise<PlayerClaimRecord> {
    const existing = this.playerClaims.get(input.cricclubs_player_id);
    if (existing && existing.user_id !== input.user_id) {
      throw new StoreError('player profile already claimed', 'claim_conflict');
    }
    const now = new Date().toISOString();
    const record: PlayerClaimRecord = {
      id: existing?.id ?? crypto.randomUUID(),
      user_id: input.user_id,
      cricclubs_player_id: input.cricclubs_player_id,
      player_url: input.player_url,
      player_name: input.player_name ?? existing?.player_name ?? null,
      league_id: input.league_id,
      team_id: input.team_id,
      verified_via: input.verified_via,
      created_at: existing?.created_at ?? now,
      updated_at: now,
    };
    this.playerClaims.set(input.cricclubs_player_id, record);

    const user = this.users.get(input.user_id);
    if (user) {
      const nextGrants = user.grants.filter(
        (grant) => !(grant.league === input.league_id && grant.team === input.team_id),
      );
      nextGrants.push({
        league: input.league_id,
        team: input.team_id,
        scope: 'team',
        is_tagged: true,
      });
      applyGrants(user, nextGrants);
      user.membership_version += 1;
    }

    return clone(record);
  }

  async createClaimDispute(input: CreateDisputeInput): Promise<ClaimDisputeRecord> {
    const duplicate = [...this.claimDisputes.values()].find(
      (item) =>
        item.status === 'open' &&
        item.cricclubs_player_id === input.cricclubs_player_id &&
        item.challenger_user_id === input.challenger_user_id,
    );
    if (duplicate) {
      throw new StoreError('dispute already open', 'dispute_exists');
    }
    const now = new Date().toISOString();
    const record: ClaimDisputeRecord = {
      id: crypto.randomUUID(),
      cricclubs_player_id: input.cricclubs_player_id,
      player_url: input.player_url,
      player_name: input.player_name,
      league_id: input.league_id,
      team_id: input.team_id,
      existing_holder_user_id: input.existing_holder_user_id,
      challenger_user_id: input.challenger_user_id,
      note: input.note,
      status: 'open',
      resolved_by: null,
      resolved_at: null,
      created_at: now,
      updated_at: now,
    };
    this.claimDisputes.set(record.id, record);
    return clone(record);
  }

  async listUserDisputes(userId: string): Promise<ClaimDisputeRecord[]> {
    const list = [...this.claimDisputes.values()].filter((item) => item.challenger_user_id === userId);
    list.sort((a, b) => b.created_at.localeCompare(a.created_at));
    return clone(list);
  }

  async listClaimDisputes(status?: ClaimDisputeStatus): Promise<ClaimDisputeRecord[]> {
    const list = [...this.claimDisputes.values()].filter((item) => !status || item.status === status);
    list.sort((a, b) => b.created_at.localeCompare(a.created_at));
    return clone(list);
  }

  async resolveClaimDispute(
    disputeId: string,
    action: 'approve' | 'reject',
    adminId: string,
  ): Promise<ClaimDisputeRecord> {
    const dispute = this.claimDisputes.get(disputeId);
    if (!dispute) throw new StoreError('dispute not found', 'not_found');
    if (dispute.status !== 'open') throw new StoreError('dispute already resolved', 'dispute_already_resolved');

    const now = new Date().toISOString();
    if (action === 'reject') {
      dispute.status = 'rejected';
      dispute.resolved_by = adminId;
      dispute.resolved_at = now;
      dispute.updated_at = now;
      return clone(dispute);
    }

    // Atomic transfer: update claim owner, remove old holder team grant, upsert challenger team grant, bump mv for both.
    const existingClaim = this.playerClaims.get(dispute.cricclubs_player_id);
    const transferred: PlayerClaimRecord = {
      id: existingClaim?.id ?? crypto.randomUUID(),
      user_id: dispute.challenger_user_id,
      cricclubs_player_id: dispute.cricclubs_player_id,
      player_url: dispute.player_url,
      player_name: dispute.player_name ?? existingClaim?.player_name ?? null,
      league_id: dispute.league_id,
      team_id: dispute.team_id,
      verified_via: 'admin_transfer',
      created_at: existingClaim?.created_at ?? now,
      updated_at: now,
    };
    this.playerClaims.set(dispute.cricclubs_player_id, transferred);

    const oldHolder = this.users.get(dispute.existing_holder_user_id);
    if (oldHolder) {
      applyGrants(
        oldHolder,
        oldHolder.grants.filter((grant) => !(grant.league === dispute.league_id && grant.team === dispute.team_id)),
      );
      oldHolder.membership_version += 1;
    }

    const challenger = this.users.get(dispute.challenger_user_id);
    if (challenger) {
      const nextGrants = challenger.grants.filter(
        (grant) => !(grant.league === dispute.league_id && grant.team === dispute.team_id),
      );
      nextGrants.push({
        league: dispute.league_id,
        team: dispute.team_id,
        scope: 'team',
        is_tagged: true,
      });
      applyGrants(challenger, nextGrants);
      challenger.membership_version += 1;
    }

    for (const other of this.claimDisputes.values()) {
      if (other.id !== dispute.id && other.status === 'open' && other.cricclubs_player_id === dispute.cricclubs_player_id) {
        other.existing_holder_user_id = dispute.challenger_user_id;
        other.updated_at = now;
      }
    }

    dispute.status = 'approved';
    dispute.resolved_by = adminId;
    dispute.resolved_at = now;
    dispute.updated_at = now;
    return clone(dispute);
  }

  async findLeagueByCodeOrId(ccCode: string, ccLeagueId?: string | null): Promise<League | null> {
    const upperCode = ccCode.trim().toUpperCase();
    const clubId = (ccLeagueId ?? "").trim();
    for (const league of this.leagues) {
      const existingCode = (league.cc_code ?? league.code ?? "").trim().toUpperCase();
      if (existingCode.length > 0 && existingCode === upperCode) return clone(league);
      if (clubId.length > 0 && (league.cc_league_id ?? "").trim() === clubId) return clone(league);
    }
    return null;
  }

  async createScanRun(input: CreateScanRunInput): Promise<ScanRunRecord> {
    const record: ScanRunRecord = {
      id: crypto.randomUUID(),
      trigger: input.trigger,
      scope: clone(input.scope),
      status: input.status ?? "queued",
      started_at: null,
      finished_at: null,
      guard_report: null,
    };
    this.scanRuns.set(record.id, record);
    return clone(record);
  }

  async updateScanRunStatus(
    id: string,
    status: ScanRunStatus,
    guardReport?: Record<string, unknown> | null,
  ): Promise<ScanRunRecord | null> {
    const existing = this.scanRuns.get(id);
    if (!existing) return null;
    existing.status = status;
    if (status === "running" && !existing.started_at) {
      existing.started_at = new Date().toISOString();
    }
    if (status === "promoted" || status === "failed" || status === "guard_failed") {
      existing.finished_at = new Date().toISOString();
    }
    if (guardReport !== undefined) {
      existing.guard_report = guardReport ? clone(guardReport) : null;
    }
    return clone(existing);
  }

  async listUserLeagueRequests(userId: string): Promise<ScanRunRecord[]> {
    const out: ScanRunRecord[] = [];
    for (const run of this.scanRuns.values()) {
      if (run.trigger !== "self_serve_league") continue;
      if (run.scope.requested_by !== userId) continue;
      out.push(clone(run));
    }
    return out.sort((a, b) => {
      const ta = String(a.scope.requested_at ?? a.started_at ?? "");
      const tb = String(b.scope.requested_at ?? b.started_at ?? "");
      return tb.localeCompare(ta);
    });
  }

  async findActiveLeagueScanRun(ccCode: string): Promise<ScanRunRecord | null> {
    const upperCode = ccCode.trim().toUpperCase();
    for (const run of this.scanRuns.values()) {
      if (run.trigger !== "self_serve_league") continue;
      if (run.status !== "queued" && run.status !== "running") continue;
      const runCode = String(run.scope.cc_code ?? "").trim().toUpperCase();
      if (runCode === upperCode) return clone(run);
    }
    return null;
  }

  private requireUser(userId: string): UserRecord {
    const user = this.users.get(userId);
    if (!user) throw new StoreError('user not found', 'not_found');
    return user;
  }
}

function applyGrants(user: UserRecord, grants: StoredGrant[]): void {
  user.grants = clone(grants);
  user.tagged_team_ids = taggedTeamIds(user.grants);
}

function blankUser(id: string, identity?: UserIdentity): UserRecord {
  const role: AppRole = identity?.role ?? 'player';
  return {
    id,
    status: 'pending',
    role,
    grants: [],
    tagged_team_ids: [],
    membership_version: identity?.membership_version ?? 1,
    requested_name: null,
    requested_league: null,
    requested_team: null,
    requested_fpl_team_id: null,
  };
}

function byName<T extends { name: string; id: string }>(a: T, b: T): number {
  return a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
}
