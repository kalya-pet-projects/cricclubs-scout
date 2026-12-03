import type {
  AppStatus,
  ClaimDisputeRecord,
  ClaimDisputeStatus,
  ClaimVerificationSource,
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

export type StoreErrorCode =
  | 'not_found'
  | 'not_pending'
  | 'league_exists'
  | 'dispute_exists'
  | 'dispute_already_resolved'
  | 'claim_conflict'
  | 'store_error';

export class StoreError extends Error {
  readonly code: StoreErrorCode;

  constructor(message: string, code: StoreErrorCode = 'store_error') {
    super(message);
    this.name = 'StoreError';
    this.code = code;
  }
}

export interface TeamDirectoryStore {
  listLeagues(): Promise<League[]>;
  listTeams(leagueId: string): Promise<TeamRecord[]>;
  getTeam(teamId: string): Promise<TeamRecord | null>;
}

export interface SnapshotStore {
  /** `view` selects the `team_scouting_snapshots.view` row (`self` or `opponent`). */
  getSnapshot(teamId: string, period: string, view: TeamView): Promise<DossierSnapshot | null>;
  /**
   * Distinct periods for `(team_id, view)`.
   * `last5` is first, then season names most recent first. `"Both"` is never included.
   */
  listPeriods(teamId: string, view: TeamView): Promise<string[]>;
}

export interface AdminStore {
  getUser(userId: string): Promise<UserRecord | null>;
  listUsers(status?: AppStatus): Promise<UserRecord[]>;
  updateRequest(userId: string, patch: RequestPatch, identity?: UserIdentity): Promise<UserRecord>;
  approveUser(userId: string, grants?: StoredGrant[], grantedBy?: string): Promise<UserRecord>;
  revokeUser(userId: string): Promise<UserRecord>;
  setGrants(userId: string, grants: StoredGrant[], grantedBy?: string): Promise<UserRecord>;
  createLeague(input: NewLeague): Promise<League>;
}

export interface FplProfile {
  user_id: string;
  fpl_team_id: number;
  team_name: string | null;
  manager_name: string | null;
  pinned_league_ids: number[];
  created_at: string;
  updated_at: string;
}

export interface FplProfileInput {
  fpl_team_id: number;
  team_name: string | null;
  manager_name: string | null;
  pinned_league_ids: number[];
}

export interface FplProfileStore {
  getFplProfile(userId: string): Promise<FplProfile | null>;
  upsertFplProfile(userId: string, input: FplProfileInput): Promise<FplProfile>;
}

export interface UpsertClaimInput {
  user_id: string;
  cricclubs_player_id: string;
  player_url: string;
  player_name: string | null;
  league_id: string;
  team_id: string;
  verified_via: ClaimVerificationSource;
}

export interface CreateDisputeInput {
  cricclubs_player_id: string;
  player_url: string;
  player_name: string | null;
  league_id: string;
  team_id: string;
  existing_holder_user_id: string;
  challenger_user_id: string;
  note: string | null;
}

export interface TeamClaimStore {
  findTeamPlayerByCcId(leagueId: string, teamId: string, ccPlayerId: string): Promise<{ canonical_name: string } | null>;
  listTeamAliases(teamId: string): Promise<string[]>;
  getPlayerClaimByCcId(ccPlayerId: string): Promise<PlayerClaimRecord | null>;
  listUserClaims(userId: string): Promise<PlayerClaimRecord[]>;
  upsertPlayerClaimAndGrant(input: UpsertClaimInput): Promise<PlayerClaimRecord>;
  createClaimDispute(input: CreateDisputeInput): Promise<ClaimDisputeRecord>;
  listUserDisputes(userId: string): Promise<ClaimDisputeRecord[]>;
  listClaimDisputes(status?: ClaimDisputeStatus): Promise<ClaimDisputeRecord[]>;
  resolveClaimDispute(disputeId: string, action: 'approve' | 'reject', adminId: string): Promise<ClaimDisputeRecord>;
}

export interface CreateScanRunInput {
  trigger: string;
  scope: Record<string, unknown>;
  status?: ScanRunStatus;
}

export interface LeagueScanStore {
  findLeagueByCodeOrId(ccCode: string, ccLeagueId?: string | null): Promise<League | null>;
  createScanRun(input: CreateScanRunInput): Promise<ScanRunRecord>;
  updateScanRunStatus(
    id: string,
    status: ScanRunStatus,
    guardReport?: Record<string, unknown> | null,
  ): Promise<ScanRunRecord | null>;
  listUserLeagueRequests(userId: string): Promise<ScanRunRecord[]>;
  findActiveLeagueScanRun(ccCode: string): Promise<ScanRunRecord | null>;
}

export interface AppStore extends TeamDirectoryStore, SnapshotStore, AdminStore, FplProfileStore, TeamClaimStore, LeagueScanStore {}

export interface DbResult {
  data: unknown;
  error: { message: string; code?: string } | null;
}

export interface DbQuery extends PromiseLike<DbResult> {
  select(columns?: string): DbQuery;
  insert(values: unknown): DbQuery;
  upsert(values: unknown, options?: Record<string, unknown>): DbQuery;
  update(values: Record<string, unknown>): DbQuery;
  delete(): DbQuery;
  eq(column: string, value: unknown): DbQuery;
  order(column: string, options?: { ascending?: boolean }): DbQuery;
  limit(count: number): DbQuery;
  maybeSingle(): DbQuery;
}

/** Minimal surface of a Supabase service-role client. */
export interface DbClient {
  from(table: string): DbQuery;
  rpc?(fn: string, args?: Record<string, unknown>): PromiseLike<DbResult>;
}
