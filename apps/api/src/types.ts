export type AppStatus = 'pending' | 'approved' | 'revoked';
export type AppRole = 'player' | 'admin';
export type GrantScope = 'league' | 'team';
export type TeamView = 'self' | 'opponent';
/** Response view. `anonymous` is a public preview, not a stored snapshot row. */
export type DossierView = TeamView | 'anonymous';
export type ClaimVerificationSource = 'db' | 'live_cricclubs' | 'admin_transfer';
export type ClaimDisputeStatus = 'open' | 'approved' | 'rejected';

/** Grant carried in the access token. `is_tagged` is not a claim; tags live in `tagged_team_ids`. */
export interface Grant {
  league: string;
  team: string;
  scope: GrantScope;
}

/** Grant stored for an admin write. `is_tagged` feeds the next token's `tagged_team_ids`. */
export interface StoredGrant extends Grant {
  is_tagged: boolean;
}

/**
 * Claims written by the Supabase `custom_access_token_hook`.
 * Scouting authorization reads this object and does not query Postgres.
 */
export interface AccessClaims {
  sub: string;
  app_status: AppStatus;
  app_role: AppRole;
  grants: Grant[];
  tagged_team_ids: string[];
  mv: number;
}

/** Dual-variant dossier. The API stores both variants and strips one per view. */
export interface DossierPayload {
  overview?: unknown;
  players?: unknown;
  player_stats?: unknown;
  results?: unknown;
  grounds?: unknown;
  our_strength?: unknown;
  our_weakness?: unknown;
  prepare_next_match?: unknown;
  how_to_beat_them?: unknown;
}

export interface League {
  id: string;
  name: string;
  /** Short code. Same value as `cc_code` when the row has one. */
  code?: string;
  cc_code?: string;
  cc_league_id?: string | null;
}

/** Admin create. `cc_code` is the normalized short code. `cc_league_id` is the club id or slug. */
export interface NewLeague {
  name: string;
  cc_code: string;
  cc_league_id: string;
}

export interface TeamRecord {
  id: string;
  league_id: string;
  name: string;
  /** Absolute logo URL, or null when the team has no logo. */
  logo: string | null;
  /** CricClubs team id when known. */
  cc_team_id?: string | null;
}

export interface DossierSnapshot {
  team_id: string;
  period: string;
  /**
   * Set when the row is one `team_scouting_snapshots.view`.
   * Omitted in-memory fixtures hold both variants in `payload`.
   */
  view?: TeamView;
  version: number;
  payload: DossierPayload;
  /**
   * `team_scouting_snapshots.generated_at` as an ISO timestamp.
   * Null when the row has no usable time. Omitted by in-memory fixtures.
   */
  generated_at?: string | null;
}

export interface UserRecord {
  id: string;
  email?: string;
  status: AppStatus;
  role: AppRole;
  grants: StoredGrant[];
  tagged_team_ids: string[];
  membership_version: number;
  requested_name: string | null;
  requested_league: string | null;
  requested_team: string | null;
  /** Optional FPL entry id from the access request. Null when the user left it blank. */
  requested_fpl_team_id: number | null;
}

export interface RequestPatch {
  requested_name?: string | null;
  requested_league?: string | null;
  requested_team?: string | null;
  requested_fpl_team_id?: number | null;
}

export interface UserIdentity {
  role: AppRole;
  membership_version: number;
  /** Present when the caller knows the auth email. The users row requires one. */
  email?: string;
}

export interface PlayerClaimRecord {
  id: string;
  user_id: string;
  cricclubs_player_id: string;
  player_url: string;
  player_name: string | null;
  league_id: string;
  team_id: string;
  verified_via: ClaimVerificationSource;
  created_at: string;
  updated_at: string;
}

export interface ClaimDisputeRecord {
  id: string;
  cricclubs_player_id: string;
  player_url: string;
  player_name: string | null;
  league_id: string;
  team_id: string;
  existing_holder_user_id: string;
  challenger_user_id: string;
  note: string | null;
  status: ClaimDisputeStatus;
  resolved_by: string | null;
  resolved_at: string | null;
  created_at: string;
  updated_at: string;
}

export type ScanRunStatus = 'queued' | 'running' | 'guard_failed' | 'promoted' | 'failed';

export interface ScanRunRecord {
  id: string;
  trigger: string;
  scope: Record<string, unknown>;
  status: ScanRunStatus;
  started_at: string | null;
  finished_at: string | null;
  guard_report: Record<string, unknown> | null;
}
