export type Role = 'admin' | 'player'
export type Status = 'pending' | 'approved' | 'revoked'
export type Scope = 'league' | 'team'
export type View = 'self' | 'opponent' | 'anonymous'
export type Persona = 'admin' | 'player' | 'pending'
export type PlayerRole = 'bat' | 'bowl' | 'wk' | 'ar'
export type FormBadge = 'hot' | 'cold' | 'steady'

export interface Grant {
  id: string
  league_id: string
  league_name: string
  team_id: string
  team_name: string
  is_tagged: boolean
  scope: Scope
}

export interface Me {
  id: string
  email: string
  role: Role
  status: Status
  requested_name: string | null
  requested_league: string | null
  requested_team: string | null
  requested_fpl_team_id: number | null
  grants: Grant[]
}

export interface RequestBody {
  requested_name?: string | null
  requested_league?: string | null
  requested_team?: string | null
  requested_fpl_team_id?: number | null
}

export interface PeriodOption {
  id: string
  label: string
}

export interface League {
  id: string
  name: string
  code: string
  cc_code?: string
  cc_league_id?: string | null
  seasons: PeriodOption[]
}

/** Canonical body for `POST /api/admin/leagues`. The club field may be an id or a CricClubs URL. */
export interface CreateLeagueBody {
  name: string
  cc_code: string
  cc_league_id: string
}

export interface CreatedLeague {
  id: string
  name: string
  code: string
  cc_code: string
  cc_league_id: string
}

export interface TeamSummary {
  id: string
  name: string
  logo: string | null
  league_id: string
  league_name: string
  /** Server access view. `self` is tagged, `opponent` is granted, `anonymous` is the public preview. */
  view: View
  /** Derived from `view` for the My Team / Opponents selector. */
  group: 'mine' | 'opponent'
  is_tagged: boolean
  next_opponent: boolean
}

/** One row of `grants` on approve and grant replacement. Field names match the API. */
export interface GrantInput {
  league: string
  team: string
  scope: Scope
  is_tagged: boolean
}

/** `POST /api/admin/users/:id/approve` accepts only this object. Any other top-level key is rejected. */
export interface ApproveBody {
  grants: GrantInput[]
}

export type AdminUser = Me

export interface AdminLists {
  pending: AdminUser[]
  active: AdminUser[]
}

export interface PlayerCard {
  name: string
  roles: PlayerRole[]
  detail: string
  value: string
  unit: string
  bar: number
  form: FormBadge | null
  form_note: string | null
}

export interface BeatArea {
  id: string
  title: string
  body: string
  thin: boolean
  fallback?: string
}

export interface ResultRow {
  id: string
  date: string
  opponent: string
  ground: string | null
  outcome: 'W' | 'L' | 'T' | 'NR'
  forfeit: boolean
  result: string
  scorecard_url: string
  opponent_logo?: string | null
  innings: Array<{ team: string; logo?: string | null; runs: number; wickets: number; overs: string }>
  batted_first: boolean | null
  final_badge: 'Gold Cup' | 'Silver Cup' | null
}

export interface GroundCard {
  name: string
  won: number
  lost: number
  played: number
  rate: string
  thin: boolean
}

export interface StatColumn {
  key: string
  label: string
}

export interface StatRow {
  name: string
  cells: Record<string, string>
  sort: Record<string, number | null>
}

export interface StatTable {
  columns: StatColumn[]
  rows: StatRow[]
  note: string
}

export interface Overview {
  record_w: number
  record_l: number
  win_rate: string
  avg_score: string
  avg_conceded: string
  bat_first: string
  bat_first_detail: string
  chase: string
  chase_detail: string
  tosses: string
  tosses_detail: string
  toss_bat: number
  toss_bowl: number
  form: Array<{ code: string; tip: string }>
  summary: string
  standings: {
    position: string
    played: number
    won: number
    lost: number
    nr: number
    points: number
    nrr: string
    playoff: string | null
    playoff_muted: boolean
    series: string
  } | null
  matchups: Array<{ label: string; won: number; played: number }>
  notes: string[]
}

export interface Insight {
  lead: string
  points: string[]
  players: PlayerCard[]
  thin: boolean
  note: string | null
}

export interface PrepareNext {
  opponent: string
  when: string
  ground: string | null
  toss: string
  threats: string[]
  checklist: string[]
  thin: boolean
  note: string | null
}

export interface Dossier {
  view: View
  team: {
    id: string
    name: string
    logo: string | null
    league_id: string
    league_name: string
    league_code: string
  }
  period: PeriodOption
  periods: PeriodOption[]
  match_count: number
  scan_line: string
  overview: Overview
  players: {
    batters: PlayerCard[]
    bowlers: PlayerCard[]
    economical: PlayerCard[]
    fielders: Array<{ name: string; ct: number; wk: number; ro: number; st: number }>
    slow: Array<{ name: string; sr: string; runs: string; balls: string }>
    expensive: Array<{ name: string; econ: string; overs: string; wickets: string }>
    low: Array<{ name: string; runs: string; inns: string; avg: string; share: string }>
    qualifier_note: string
  }
  stats: {
    batting: StatTable
    bowling: StatTable
    fielding: StatTable
    total: StatTable
  }
  results: ResultRow[]
  grounds: { favourite: GroundCard[]; jinxed: GroundCard[] }
  how_to_beat?: { areas: BeatArea[] }
  strength?: Insight
  weakness?: Insight
  prepare?: PrepareNext
}


export interface CricketClaim {
  id: string
  user_id: string
  cricclubs_player_id: string
  player_url: string
  player_name: string | null
  league_id: string
  league_name: string
  team_id: string
  team_name: string
  verified_via: 'db' | 'live_cricclubs'
  created_at: string
  updated_at: string
}

export interface CricketDispute {
  id: string
  cricclubs_player_id: string
  player_url: string
  player_name: string | null
  league_id: string
  league_name: string
  team_id: string
  team_name: string
  existing_holder_user_id: string
  challenger_user_id: string
  note: string | null
  status: 'open' | 'approved' | 'rejected'
  created_at: string
  resolved_at: string | null
  resolved_by: string | null
}

export interface AdminEscalation extends CricketDispute {
  existing_holder_email: string
  challenger_email: string
}

export interface ClaimTeamBody {
  league_id: string
  team_id: string
  player_url: string
}

export interface ClaimTeamResponse {
  claim: CricketClaim
  granted: boolean
  verified_via: 'db' | 'live_cricclubs'
}

export interface ReportFakeBody {
  league_id: string
  team_id: string
  player_url: string
  note?: string | null
}

export type ScanRunStatus = 'queued' | 'running' | 'guard_failed' | 'promoted' | 'failed'

export interface LeagueRequestRecord {
  id: string
  status: ScanRunStatus
  league_url: string
  cc_code: string
  cc_league_id: string | null
  league_name: string
  requested_at: string | null
  started_at: string | null
  finished_at: string | null
  error: string | null
}

export interface RequestNewLeagueBody {
  league_url: string
  league_name?: string
}

export interface RequestNewLeagueResponse {
  request: LeagueRequestRecord
  dispatched: boolean
}

export interface CricketLeagueRequestsList {
  requests: LeagueRequestRecord[]
}

export interface CricketClaimsList {
  claims: CricketClaim[]
  disputes: CricketDispute[]
}

export interface Api {
  getMe(): Promise<Me>
  patchRequest(body: RequestBody): Promise<Me>
  getLeagues(): Promise<League[]>
  getTeams(leagueId: string): Promise<TeamSummary[]>
  getDossier(teamId: string, period?: string): Promise<Dossier>
  adminList(): Promise<AdminLists>
  adminApprove(userId: string, body: ApproveBody): Promise<AdminUser>
  adminGrants(userId: string, body: { grants: GrantInput[] }): Promise<AdminUser>
  adminRevoke(userId: string): Promise<AdminUser>
  adminCreateLeague(body: CreateLeagueBody): Promise<CreatedLeague>
  getCricketClaims(): Promise<CricketClaimsList>
  claimTeam(body: ClaimTeamBody): Promise<ClaimTeamResponse>
  reportFakeClaim(body: ReportFakeBody): Promise<CricketDispute>
  getCricketLeagueRequests(): Promise<CricketLeagueRequestsList>
  requestNewLeague(body: RequestNewLeagueBody): Promise<RequestNewLeagueResponse>
  adminListEscalations(status?: 'open' | 'approved' | 'rejected'): Promise<AdminEscalation[]>
  adminResolveEscalation(disputeId: string, action: 'approve' | 'reject'): Promise<AdminEscalation>
}
