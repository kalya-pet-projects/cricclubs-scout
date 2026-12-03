import { ApiError, createDemoApi, createGuestApi } from './mock'
import { createLiveApi as createLiveClient } from './live'
import type { Api, Persona } from './types'

export { ApiError }
export { grantsEnvelope } from './live'
export type { Api } from './types'

export interface ApiOptions {
  demo?: boolean
  persona?: Persona
  baseUrl?: string
  fetchImpl?: typeof fetch
  getToken?: () => string | null
}

export function createLiveApi(options: ApiOptions = {}): Api {
  return createLiveClient({
    baseUrl: options.baseUrl,
    fetchImpl: options.fetchImpl,
    getToken: options.getToken ?? (() => accessToken),
  })
}

export function createApi(options: ApiOptions = {}): Api {
  if (options.demo) return createDemoApi(options.persona ?? 'player')
  return createLiveApi(options)
}

let accessToken: string | null = null
let transport: 'auto' | 'mock' | 'live' = 'auto'
let demoApi: Api = createGuestApi()
const liveApi = createLiveApi({ getToken: () => accessToken })

export function setAccessToken(token: string | null): void {
  accessToken = token
}

export function getAccessToken(): string | null {
  return accessToken
}

export function setApiTransport(mode: 'auto' | 'mock' | 'live'): void {
  transport = mode
}

export function setDemoPersona(persona: Persona): void {
  demoApi = createDemoApi(persona)
}

/** Signed-out demo catalog. Public preview only. */
export function setGuestApi(): void {
  demoApi = createGuestApi()
}

export function supabaseConfigured(): boolean {
  return Boolean(import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY)
}

/** Google and magic-link stay on screen. The role switcher joins them in local demo. */
export function showDemoSwitcher(): boolean {
  return import.meta.env.VITE_DEMO_MODE === 'true' || !supabaseConfigured()
}

export function useMockApi(): boolean {
  if (transport === 'mock') return true
  if (transport === 'live') return false
  if (import.meta.env.VITE_DEMO_MODE === 'true') return true
  if (import.meta.env.VITE_DEMO_MODE === 'false') return false
  return !supabaseConfigured()
}

function activeApi(): Api {
  return useMockApi() ? demoApi : liveApi
}

export const api: Api = {
  getMe: () => activeApi().getMe(),
  patchRequest: body => activeApi().patchRequest(body),
  getLeagues: () => activeApi().getLeagues(),
  getTeams: leagueId => activeApi().getTeams(leagueId),
  getDossier: (teamId, period) => activeApi().getDossier(teamId, period),
  adminList: () => activeApi().adminList(),
  adminApprove: (userId, body) => activeApi().adminApprove(userId, body),
  adminGrants: (userId, body) => activeApi().adminGrants(userId, body),
  adminRevoke: userId => activeApi().adminRevoke(userId),
  adminCreateLeague: body => activeApi().adminCreateLeague(body),
  getCricketClaims: () => activeApi().getCricketClaims(),
  claimTeam: body => activeApi().claimTeam(body),
  reportFakeClaim: body => activeApi().reportFakeClaim(body),
  getCricketLeagueRequests: () => activeApi().getCricketLeagueRequests(),
  requestNewLeague: body => activeApi().requestNewLeague(body),
  adminListEscalations: status => activeApi().adminListEscalations(status),
  adminResolveEscalation: (disputeId, action) => activeApi().adminResolveEscalation(disputeId, action),
}
