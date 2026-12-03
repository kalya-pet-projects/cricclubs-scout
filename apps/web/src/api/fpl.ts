import { getAccessToken } from './client'
import { resolveApiBaseUrl, type ApiBaseEnv } from './live'
import { ApiError } from './mock'

export type FplPosition = 'GKP' | 'DEF' | 'MID' | 'FWD'
export type PlayerClass = 'shield' | 'threat' | 'differential' | 'neutral'
export type FixtureAdvantage = 'mine' | 'rival' | 'even' | 'unknown'

/** `GET /api/fpl/profile` and `PUT /api/fpl/profile`. */
export interface FplDiscoveredLeague {
  id: number
  name: string | null
  entry_rank: number | null
  entry_last_rank: number | null
  pinned: boolean
}

export interface FplProfile {
  fpl_team_id: number
  team_name: string | null
  manager_name: string | null
  pinned_league_ids: number[]
  overall_points: number | null
  overall_rank: number | null
  current_event: number | null
}

export interface FplProfileResponse {
  linked: boolean
  profile: FplProfile | null
  discovered_leagues: FplDiscoveredLeague[]
}

export interface FplProfileUpdate {
  fpl_team_id: number
  pinned_league_ids?: number[]
}

export interface StandingRow {
  entry_id: number
  team_name: string
  manager_name: string
  rank: number
  last_rank: number | null
  gw_points: number | null
  total_points: number | null
  gap_to_first: number | null
  cushion_over_second: number
  is_my_team: boolean
  /** False when this row was loaded for a manager who is not in the mini-league. */
  in_league?: boolean
  captain_name: string | null
  active_chip: string | null
  chips_used: string[]
  chips_remaining: string[]
}

export interface ScoutPlayer {
  id: number
  name: string
  team_short: string
  position: FplPosition | null
  form: number | null
  price: number | null
  ownership_pct: number
  effective_ownership_pct: number
  owned_by_me: boolean
  captained_by_me: boolean
  rival_count: number
  classification: PlayerClass
}

export interface PlayerCard {
  id: number
  name: string
  team_short: string
  position: FplPosition | null
  form: number | null
  price: number | null
}

export interface CaptainPick {
  id: number
  name: string
  form: number | null
  position: FplPosition | null
}

export interface FixtureSwingPlayer extends PlayerCard {
  avg_fdr: number | null
}

export interface FixtureSwing {
  gameweeks: number[]
  my_avg_fdr: number | null
  rival_avg_fdr: number | null
  advantage: FixtureAdvantage
  my_players: FixtureSwingPlayer[]
  rival_players: FixtureSwingPlayer[]
}

export interface RivalComparison {
  my_team: StandingRow
  rival_team: StandingRow
  points_gap: number
  shared_players: PlayerCard[]
  my_differentials: PlayerCard[]
  rival_differentials: PlayerCard[]
  captain_shield_vs_sword: {
    shield_pick: CaptainPick | null
    sword_pick: CaptainPick | null
    reasoning: string
  }
  fixture_swing: FixtureSwing
}

/** Signed-in manager, including one scouting a mini-league they have not joined. */
export interface MyTeamSummary {
  entry_id: number
  team_name: string
  manager_name: string
  in_league: boolean
  rank: number | null
  total_points: number | null
  gw_points: number | null
  gap_to_first: number | null
  captain_name: string | null
  active_chip: string | null
  chips_used: string[]
  chips_remaining: string[]
}

export type FplAccessTier = 'authenticated' | 'anonymous'

/** `GET /api/fpl/leagues/:leagueId/scout`. */
export interface ScoutReport {
  access_tier?: FplAccessTier
  league: {
    id: number
    name: string
    current_gw: number | null
    next_gw: number | null
    manager_count: number
    league_size: number | null
    my_team_id: number | null
  }
  standings: StandingRow[]
  /** Present on live scout responses. Page 1 is the only standings page included here. */
  standings_page?: number
  standings_has_next?: boolean
  standings_page_size?: number
  effective_ownership: ScoutPlayer[]
  my_team?: MyTeamSummary | null
  rival_comparison: RivalComparison | null
  transfer_and_chip_plan: { recommendations: string[] } | null
}

export interface FplScoutQuery {
  myTeamId?: number
  rivalTeamId?: number
}

/** `GET /api/fpl/leagues/:leagueId/standings?page=N`. */
export interface StandingsPage {
  league_id: number
  page: number
  page_size: number
  has_next: boolean
  standings: StandingRow[]
}

export interface FplApi {
  getProfile(): Promise<FplProfileResponse>
  putProfile(body: FplProfileUpdate): Promise<FplProfileResponse>
  getScout(leagueId: number, query?: FplScoutQuery): Promise<ScoutReport>
  getStandings(leagueId: number, page?: number): Promise<StandingsPage>
}

export interface FplApiOptions {
  baseUrl?: string
  fetchImpl?: typeof fetch
  getToken?: () => string | null
  env?: ApiBaseEnv
}

export function createFplApi(options: FplApiOptions = {}): FplApi {
  const base = resolveApiBaseUrl(options.baseUrl, options.env ?? {
    VITE_API_BASE_URL: import.meta.env.VITE_API_BASE_URL,
    DEV: import.meta.env.DEV,
  })
  const fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis)
  const getToken = options.getToken ?? getAccessToken

  async function request<T>(path: string, init?: RequestInit): Promise<T> {
    const headers = new Headers(init?.headers)
    if (init?.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
    const token = getToken()
    if (token) headers.set('Authorization', `Bearer ${token}`)
    const response = await fetchImpl(`${base}${path}`, { ...init, headers })
    if (!response.ok) throw new ApiError(response.status, await errorCode(response))
    return response.json() as Promise<T>
  }

  return {
    getProfile() {
      return request<FplProfileResponse>('/api/fpl/profile')
    },
    putProfile(body) {
      const payload: FplProfileUpdate = { fpl_team_id: body.fpl_team_id }
      if (body.pinned_league_ids) payload.pinned_league_ids = body.pinned_league_ids
      return request<FplProfileResponse>('/api/fpl/profile', {
        method: 'PUT',
        body: JSON.stringify(payload),
      })
    },
    getScout(leagueId, query) {
      const params = new URLSearchParams()
      if (query?.myTeamId != null) params.set('myTeamId', String(query.myTeamId))
      if (query?.rivalTeamId != null) params.set('rivalTeamId', String(query.rivalTeamId))
      const suffix = params.toString()
      return request<ScoutReport>(`/api/fpl/leagues/${leagueId}/scout${suffix ? `?${suffix}` : ''}`)
    },
    getStandings(leagueId, page = 1) {
      return request<StandingsPage>(`/api/fpl/leagues/${leagueId}/standings?page=${page}`)
    },
  }
}

export const fplApi = createFplApi()

async function errorCode(response: Response): Promise<string> {
  const detail = await response.text()
  if (!detail) return response.statusText
  try {
    const body = JSON.parse(detail) as { error?: unknown }
    if (typeof body.error === 'string' && body.error.length > 0) return body.error
  } catch {
    return detail
  }
  return detail
}
