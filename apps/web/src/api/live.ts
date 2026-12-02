import { isBothPeriod, periodOptions } from '../lib/tabs'
import { ApiError } from './mock'
import type {
  AdminLists,
  AdminUser,
  Api,
  BeatArea,
  Dossier,
  Grant,
  GrantInput,
  Insight,
  League,
  Me,
  Overview,
  PeriodOption,
  PrepareNext,
  StatTable,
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

const EMPTY_TABLE: StatTable = { columns: [{ key: 'name', label: 'Player' }], rows: [], note: '' }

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
      throw new ApiError(response.status, detail || response.statusText)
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
  return {
    id,
    name: text(league.name) || id,
    code: text(league.code) || id,
    seasons: periodOptions(seasons),
  }
}

function normalizeTeam(raw: unknown, leagueId: string): TeamSummary {
  const team = isRecord(raw) ? raw : {}
  const view: View = team.view === 'self' ? 'self' : team.view === 'opponent' ? 'opponent' : team.is_tagged === true ? 'self' : 'opponent'
  return {
    id: text(team.id),
    name: text(team.name),
    logo: typeof team.logo === 'string' ? team.logo : null,
    league_id: text(team.league_id) || leagueId,
    league_name: text(team.league_name),
    view,
    group: view === 'self' ? 'mine' : 'opponent',
    is_tagged: team.is_tagged === true,
    next_opponent: team.next_opponent === true,
  }
}

function normalizeDossier(raw: unknown, teamId: string): Dossier {
  const body = isRecord(raw) ? raw : {}
  if (isUiDossier(body)) {
    const view = body.view === 'self' || body.view === 'opponent' ? body.view : 'opponent'
    return { ...(body as unknown as Dossier), view, periods: periodOptions((body as unknown as Dossier).periods) }
  }
  const view: View = body.view === 'self' ? 'self' : 'opponent'
  const periodId = text(body.period) || 'last5'
  const period = { id: isBothPeriod({ id: periodId, label: periodId }) ? 'last5' : periodId, label: periodLabel(periodId) }
  const periods = periodOptions([
    { id: 'last5', label: 'Last 5' },
    ...(period.id === 'last5' ? [] : [period]),
  ])
  const teamName = text(body.team_name) || 'Team'
  return {
    view,
    team: {
      id: text(body.team_id) || teamId,
      name: teamName,
      logo: typeof body.logo === 'string' ? body.logo : null,
      league_id: text(body.league_id),
      league_name: text(body.league_name),
      league_code: text(body.league_id),
    },
    period,
    periods,
    match_count: 0,
    scan_line: text(body.scan_line),
    overview: asOverview(body.overview),
    players: asPlayers(body.players),
    stats: asStats(body.player_stats ?? body.stats),
    results: Array.isArray(body.results) ? body.results as Dossier['results'] : [],
    grounds: asGrounds(body.grounds),
    how_to_beat: view === 'opponent' ? asBeat(body.how_to_beat_them ?? body.how_to_beat) : undefined,
    strength: view === 'self' ? asInsight(body.our_strength ?? body.strength) : undefined,
    weakness: view === 'self' ? asInsight(body.our_weakness ?? body.weakness) : undefined,
    prepare: view === 'self' ? asPrepare(body.prepare_next_match ?? body.prepare) : undefined,
  }
}

function isUiDossier(body: Record<string, unknown>): boolean {
  return isRecord(body.team) && typeof body.team.name === 'string' && Array.isArray(body.periods) && isRecord(body.period)
}

function periodLabel(id: string): string {
  if (id === 'last5') return 'Last 5'
  if (isBothPeriod({ id, label: id })) return 'Last 5'
  return id
}

function asOverview(value: unknown): Overview {
  if (!isRecord(value) || !Array.isArray(value.form) || !Array.isArray(value.matchups)) return emptyOverview()
  return value as unknown as Overview
}

function emptyOverview(): Overview {
  return {
    record_w: 0,
    record_l: 0,
    win_rate: '–',
    avg_score: '–',
    avg_conceded: '–',
    bat_first: '–',
    bat_first_detail: '0/0',
    chase: '–',
    chase_detail: '0/0',
    tosses: '–',
    tosses_detail: '0/0',
    toss_bat: 0,
    toss_bowl: 0,
    form: [],
    summary: '',
    standings: null,
    matchups: [],
    notes: [],
  }
}

function asPlayers(value: unknown): Dossier['players'] {
  if (!isRecord(value) || !Array.isArray(value.batters)) return emptyPlayers()
  return value as unknown as Dossier['players']
}

function emptyPlayers(): Dossier['players'] {
  return {
    batters: [],
    bowlers: [],
    economical: [],
    fielders: [],
    slow: [],
    expensive: [],
    low: [],
    qualifier_note: '',
  }
}

function asStats(value: unknown): Dossier['stats'] {
  if (!isRecord(value) || !isRecord(value.batting)) {
    return { batting: EMPTY_TABLE, bowling: EMPTY_TABLE, fielding: EMPTY_TABLE, total: EMPTY_TABLE }
  }
  return value as unknown as Dossier['stats']
}

function asGrounds(value: unknown): Dossier['grounds'] {
  if (!isRecord(value) || !Array.isArray(value.favourite) || !Array.isArray(value.jinxed)) {
    return { favourite: [], jinxed: [] }
  }
  return value as unknown as Dossier['grounds']
}

function asBeat(value: unknown): { areas: BeatArea[] } | undefined {
  if (!isRecord(value) || !Array.isArray(value.areas)) return undefined
  return { areas: value.areas as BeatArea[] }
}

function asInsight(value: unknown): Insight | undefined {
  if (!isRecord(value) || typeof value.lead !== 'string') return undefined
  return value as unknown as Insight
}

function asPrepare(value: unknown): PrepareNext | undefined {
  if (!isRecord(value) || typeof value.opponent !== 'string') return undefined
  return value as unknown as PrepareNext
}

function isPeriod(value: unknown): value is PeriodOption {
  return isRecord(value) && typeof value.id === 'string' && typeof value.label === 'string'
}

function statusOf(value: unknown): Status {
  if (value === 'approved' || value === 'revoked' || value === 'pending') return value
  return 'pending'
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function nullableText(value: unknown): string | null {
  if (value == null) return null
  return typeof value === 'string' ? value : null
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === 'string')
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
