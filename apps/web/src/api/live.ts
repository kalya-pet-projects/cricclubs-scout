import { formatScanLine } from '../lib/scan'
import { isBothPeriod, periodOptions } from '../lib/tabs'
import { ApiError } from './mock'
import {
  arrangePeriods,
  isSnapshotDossier,
  isolateView,
  mapBeat,
  mapGrounds,
  mapInsight,
  mapOverview,
  mapPlayers,
  mapPrepare,
  mapResults,
  mapStats,
  periodChoices,
} from './snapshot'
import type {
  AdminEscalation,
  AdminLists,
  AdminUser,
  Api,
  ClaimTeamBody,
  ClaimTeamResponse,
  CreateLeagueBody,
  CreatedLeague,
  CricketClaimsList,
  CricketLeagueRequestsList,
  RequestNewLeagueBody,
  RequestNewLeagueResponse,
  CricketDispute,
  ReportFakeBody,
  Dossier,
  Grant,
  GrantInput,
  League,
  Me,
  PeriodOption,
  Status,
  TeamSummary,
  View,
} from './types'

export interface LiveApiOptions {
  baseUrl?: string
  fetchImpl?: typeof fetch
  getToken?: () => string | null
}

/** Local split-origin dev server. Production builds do not use this. */
export const DEV_API_ORIGIN = 'http://localhost:8787'

export interface ApiBaseEnv {
  /** `undefined` when the variable was not set. `''` is an explicit same-origin choice. */
  VITE_API_BASE_URL?: string
  DEV: boolean
}

/**
 * Resolve the API origin.
 * An explicit empty string, or an empty `VITE_API_BASE_URL`, is same-origin (`/api/...`).
 * An unset variable uses `http://localhost:8787` only when `DEV` is true.
 * An unset variable in a production build is same-origin too.
 */
export function resolveApiBaseUrl(explicit: string | undefined, env: ApiBaseEnv): string {
  const configured = explicit !== undefined ? explicit : env.VITE_API_BASE_URL
  if (configured !== undefined) return configured.replace(/\/$/, '')
  if (env.DEV) return DEV_API_ORIGIN
  return ''
}

/**
 * Live client for `apps/api`. Responses are envelopes (`{ leagues }`, `{ teams }`, `{ users }`, `{ user }`).
 * Approve and grant writes send only `{ grants: [{ league, team, scope, is_tagged }] }`.
 */
export function createLiveApi(options: LiveApiOptions = {}): Api {
  const base = resolveApiBaseUrl(options.baseUrl, {
    VITE_API_BASE_URL: import.meta.env.VITE_API_BASE_URL,
    DEV: import.meta.env.DEV,
  })
  const fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis)
  const getToken = options.getToken ?? (() => null)

  async function request<T>(path: string, init?: RequestInit): Promise<T> {
    const headers = new Headers(init?.headers)
    if (init?.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
    const token = getToken()
    if (token) headers.set('Authorization', `Bearer ${token}`)
    const response = await fetchImpl(`${base}${path}`, { ...init, headers })
    if (!response.ok) {
      const detail = await response.text()
      let parsed: Record<string, unknown> | undefined
      try {
        const value = JSON.parse(detail) as unknown
        if (value && typeof value === 'object' && !Array.isArray(value)) {
          parsed = value as Record<string, unknown>
        }
      } catch {
        // plain text error body
      }
      const code = typeof parsed?.error === 'string' ? parsed.error : undefined
      const msg = typeof parsed?.message === 'string' ? parsed.message : (detail || response.statusText)
      throw new ApiError(response.status, msg, code, parsed)
    }
    if (response.status === 204) return undefined as T
    return response.json() as Promise<T>
  }

  return {
    async getMe() {
      return normalizeMe(await request<unknown>('/api/me'))
    },
    async patchRequest(body) {
      return normalizeMe(await request<unknown>('/api/me/request', {
        method: 'PATCH',
        body: JSON.stringify({
          requested_name: body.requested_name ?? null,
          requested_league: body.requested_league ?? null,
          requested_team: body.requested_team ?? null,
          requested_fpl_team_id: body.requested_fpl_team_id ?? null,
        }),
      }))
    },
    async getLeagues() {
      const body = await request<unknown>('/api/leagues')
      const leagues = isRecord(body) && Array.isArray(body.leagues) ? body.leagues : []
      return leagues.map(normalizeLeague)
    },
    async getTeams(leagueId) {
      const body = await request<unknown>(`/api/leagues/${encodeURIComponent(leagueId)}/teams`)
      const record = isRecord(body) ? body : {}
      const leagueFromEnvelope = typeof record.league_id === 'string' ? record.league_id : leagueId
      const teams = Array.isArray(record.teams) ? record.teams : []
      return teams.map(team => normalizeTeam(team, leagueFromEnvelope))
    },
    async getDossier(teamId, period) {
      const query = period && !isBothPeriod({ id: period, label: period })
        ? `?period=${encodeURIComponent(period)}`
        : ''
      const body = await request<unknown>(`/api/teams/${encodeURIComponent(teamId)}/dossier${query}`)
      return normalizeDossier(body, teamId)
    },
    async adminList() {
      const body = await request<unknown>('/api/admin/users')
      const users = isRecord(body) && Array.isArray(body.users) ? body.users.map(normalizeMe) : []
      return splitUsers(users)
    },
    async adminApprove(userId, body) {
      const payload = grantsEnvelope(body.grants)
      const raw = await request<unknown>(`/api/admin/users/${encodeURIComponent(userId)}/approve`, {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      return normalizeMe(unwrapUser(raw))
    },
    async adminGrants(userId, body) {
      const payload = grantsEnvelope(body.grants)
      const raw = await request<unknown>(`/api/admin/users/${encodeURIComponent(userId)}/grants`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      })
      return normalizeMe(unwrapUser(raw))
    },
    async adminRevoke(userId) {
      const raw = await request<unknown>(`/api/admin/users/${encodeURIComponent(userId)}/revoke`, { method: 'POST' })
      return normalizeMe(unwrapUser(raw))
    },
    async adminCreateLeague(body) {
      const raw = await request<unknown>('/api/admin/leagues', {
        method: 'POST',
        body: JSON.stringify(leagueEnvelope(body)),
      })
      return normalizeCreatedLeague(raw)
    },
    async getCricketClaims(): Promise<CricketClaimsList> {
      const body = await request<{ claims?: CricketClaimsList['claims']; disputes?: CricketClaimsList['disputes'] }>('/api/cricket/claims')
      return {
        claims: Array.isArray(body.claims) ? body.claims : [],
        disputes: Array.isArray(body.disputes) ? body.disputes : [],
      }
    },
    async claimTeam(body: ClaimTeamBody): Promise<ClaimTeamResponse> {
      return request<ClaimTeamResponse>('/api/cricket/claims', {
        method: 'POST',
        body: JSON.stringify({
          league_id: body.league_id,
          team_id: body.team_id,
          player_url: body.player_url,
        }),
      })
    },
    async getCricketLeagueRequests(): Promise<CricketLeagueRequestsList> {
      const body = await request<{ requests?: CricketLeagueRequestsList["requests"] }>("/api/cricket/league-requests")
      return { requests: Array.isArray(body.requests) ? body.requests : [] }
    },
    async requestNewLeague(body: RequestNewLeagueBody): Promise<RequestNewLeagueResponse> {
      return request<RequestNewLeagueResponse>("/api/cricket/league-requests", {
        method: "POST",
        body: JSON.stringify(body),
      })
    },
    async reportFakeClaim(body: ReportFakeBody): Promise<CricketDispute> {
      const raw = await request<{ dispute: CricketDispute }>('/api/cricket/claims/disputes', {
        method: 'POST',
        body: JSON.stringify({
          league_id: body.league_id,
          team_id: body.team_id,
          player_url: body.player_url,
          ...(body.note ? { note: body.note } : {}),
        }),
      })
      return raw.dispute
    },
    async adminListEscalations(status): Promise<AdminEscalation[]> {
      const q = status ? `?status=${encodeURIComponent(status)}` : ''
      const raw = await request<{ escalations?: AdminEscalation[] }>(`/api/admin/escalations${q}`)
      return Array.isArray(raw.escalations) ? raw.escalations : []
    },
    async adminResolveEscalation(disputeId: string, action: 'approve' | 'reject'): Promise<AdminEscalation> {
      const raw = await request<{ escalation: AdminEscalation }>(`/api/admin/escalations/${encodeURIComponent(disputeId)}/resolve`, {
        method: 'POST',
        body: JSON.stringify({ action }),
      })
      return raw.escalation
    },
  }
}

/** The only object `POST /api/admin/leagues` accepts for the canonical key set. */
export function leagueEnvelope(body: CreateLeagueBody): CreateLeagueBody {
  return {
    name: body.name,
    cc_code: body.cc_code,
    cc_league_id: body.cc_league_id,
  }
}

/** The only object the admin write routes accept. */
export function grantsEnvelope(grants: readonly GrantInput[]): { grants: GrantInput[] } {
  return {
    grants: grants.map(grant => ({
      league: grant.league,
      team: grant.team,
      scope: grant.scope === 'team' ? 'team' : 'league',
      is_tagged: grant.is_tagged === true,
    })),
  }
}

function splitUsers(users: AdminUser[]): AdminLists {
  return {
    pending: users.filter(user => user.status === 'pending'),
    active: users.filter(user => user.status === 'approved'),
  }
}

function unwrapUser(raw: unknown): unknown {
  if (isRecord(raw) && 'user' in raw) return raw.user
  return raw
}

export function normalizeMe(raw: unknown): Me {
  const body = isRecord(raw) ? raw : {}
  const tagged = stringList(body.tagged_team_ids)
  const grants = Array.isArray(body.grants) ? body.grants.map((grant, index) => normalizeGrant(grant, index, tagged)) : []
  const id = text(body.id)
  return {
    id,
    email: text(body.email) || id,
    role: body.role === 'admin' ? 'admin' : 'player',
    status: statusOf(body.status),
    requested_name: nullableText(body.requested_name),
    requested_league: nullableText(body.requested_league),
    requested_team: nullableText(body.requested_team),
    requested_fpl_team_id: nullableTeamId(body.requested_fpl_team_id),
    grants,
  }
}

function normalizeGrant(raw: unknown, index: number, taggedIds: readonly string[]): Grant {
  const grant = isRecord(raw) ? raw : {}
  const league = text(grant.league) || text(grant.league_id)
  const team = text(grant.team) || text(grant.team_id)
  const scope = grant.scope === 'team' ? 'team' : 'league'
  const tagged = typeof grant.is_tagged === 'boolean' ? grant.is_tagged : team.length > 0 && taggedIds.includes(team)
  return {
    id: text(grant.id) || `${league}:${team}:${scope}:${index}`,
    league_id: league,
    league_name: text(grant.league_name) || league,
    team_id: team,
    team_name: text(grant.team_name) || team,
    is_tagged: tagged,
    scope,
  }
}

function normalizeLeague(raw: unknown): League {
  const league = isRecord(raw) ? raw : {}
  const id = text(league.id)
  const seasons = Array.isArray(league.seasons)
    ? league.seasons.filter(isPeriod).map(period => ({ id: period.id, label: period.label }))
    : []
  const code = text(league.cc_code) || text(league.code) || id
  const club = text(league.cc_league_id)
  return {
    id,
    name: text(league.name) || id,
    code,
    cc_code: code,
    cc_league_id: club || null,
    seasons: periodOptions(seasons),
  }
}

function normalizeCreatedLeague(raw: unknown): CreatedLeague {
  const record = isRecord(raw) && isRecord(raw.league) ? raw.league : isRecord(raw) ? raw : {}
  const league = normalizeLeague(record)
  return {
    id: league.id,
    name: league.name,
    code: league.code,
    cc_code: league.cc_code || league.code,
    cc_league_id: league.cc_league_id || '',
  }
}

function normalizeTeam(raw: unknown, leagueId: string): TeamSummary {
  const team = isRecord(raw) ? raw : {}
  const view: View = team.view === 'self'
    ? 'self'
    : team.view === 'anonymous'
      ? 'anonymous'
      : team.view === 'opponent'
        ? 'opponent'
        : team.is_tagged === true
          ? 'self'
          : 'opponent'
  return {
    id: text(team.id),
    name: text(team.name),
    logo: logoUrl(team.logo),
    league_id: text(team.league_id) || leagueId,
    league_name: text(team.league_name),
    view,
    group: view === 'self' ? 'mine' : 'opponent',
    is_tagged: team.is_tagged === true,
    next_opponent: team.next_opponent === true,
  }
}

export function normalizeDossier(raw: unknown, teamId: string): Dossier {
  const body = isRecord(raw) ? raw : {}
  if (isUiDossier(body) && !isSnapshotDossier(body)) {
    const view = body.view === 'self' || body.view === 'opponent' || body.view === 'anonymous' ? body.view : 'opponent'
    const dossier = body as unknown as Dossier
    return isolateView({ ...dossier, view, periods: arrangePeriods(periodOptions(dossier.periods)) }, view)
  }
  const view: View = body.view === 'self' ? 'self' : body.view === 'anonymous' ? 'anonymous' : 'opponent'
  const scoutingPlayers = view === 'anonymous' ? undefined : body.players
  const team = isRecord(body.team) ? body.team : {}
  const periodId = text(body.period) || 'last5'
  const period = { id: isBothPeriod({ id: periodId, label: periodId }) ? 'last5' : periodId, label: periodLabel(periodId) }
  const periods = periodChoices(body.periods, period)
  const teamName = text(team.name) || text(body.team_name) || 'Team'
  const overview = mapOverview(body.overview, scoutingPlayers)
  const matchCount = isRecord(body.overview) && typeof body.overview.matches === 'number'
    ? body.overview.matches
    : typeof body.match_count === 'number'
      ? body.match_count
      : overview.record_w + overview.record_l
  return isolateView({
    view,
    team: {
      id: text(team.id) || text(body.team_id) || teamId,
      name: teamName,
      logo: logoUrl(team.logo) ?? logoUrl(body.logo),
      league_id: text(team.league_id) || text(body.league_id),
      league_name: text(team.league_name) || text(body.league_name) || text(team.league_id) || text(body.league_id),
      league_code: text(body.league_code) || text(team.league_id) || text(body.league_id),
    },
    period,
    periods,
    match_count: matchCount,
    scan_line: formatScanLine(scannedAt(body)),
    overview,
    players: mapPlayers(scoutingPlayers, body.player_stats),
    stats: mapStats(body.player_stats ?? body.stats, scoutingPlayers),
    results: mapResults(body.results),
    grounds: mapGrounds(body.grounds),
    how_to_beat: view === 'opponent' ? mapBeat(body.how_to_beat_them ?? body.how_to_beat) : undefined,
    strength: view === 'self' ? mapInsight(body.our_strength ?? body.strength, 'strength') : undefined,
    weakness: view === 'self' ? mapInsight(body.our_weakness ?? body.weakness, 'weakness') : undefined,
    prepare: view === 'self' ? mapPrepare(body.prepare_next_match ?? body.prepare) : undefined,
  }, view)
}

function isUiDossier(body: Record<string, unknown>): boolean {
  return isRecord(body.team) && typeof body.team.name === 'string' && Array.isArray(body.periods) && isRecord(body.period)
}

function periodLabel(id: string): string {
  if (id === 'last5') return 'Last 5'
  if (isBothPeriod({ id, label: id })) return 'Last 5'
  return id
}

function isPeriod(value: unknown): value is PeriodOption {
  return isRecord(value) && typeof value.id === 'string' && typeof value.label === 'string'
}

function statusOf(value: unknown): Status {
  if (value === 'approved' || value === 'revoked' || value === 'pending') return value
  return 'pending'
}

function scannedAt(body: Record<string, unknown>): string | null {
  for (const key of ['scanned_at', 'generated_at']) {
    const value = body[key]
    if (typeof value !== 'string' || value.trim() === '') continue
    if (Number.isNaN(new Date(value).getTime())) continue
    return value
  }
  return null
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function logoUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : null
}

function nullableText(value: unknown): string | null {
  if (value == null) return null
  return typeof value === 'string' ? value : null
}

function nullableTeamId(value: unknown): number | null {
  if (value == null || value === '') return null
  if (typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 2_147_483_647) return value
  if (typeof value === 'string' && /^[1-9]\d*$/.test(value.trim())) {
    const parsed = Number(value.trim())
    if (Number.isSafeInteger(parsed) && parsed <= 2_147_483_647) return parsed
  }
  return null
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === 'string')
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
