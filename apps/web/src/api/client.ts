import { isBothPeriod } from '../lib/tabs'
import { ApiError, createDemoApi } from './mock'
import type { Api, Persona } from './types'

export { ApiError }
export type { Api } from './types'

const DEFAULT_BASE = 'http://localhost:8787'

export interface ApiOptions {
  demo?: boolean
  persona?: Persona
  baseUrl?: string
  fetchImpl?: typeof fetch
  getToken?: () => string | null
}

export function createApi(options: ApiOptions = {}): Api {
  if (options.demo) return createDemoApi(options.persona ?? 'player')
  return createLiveApi(options)
}

function createLiveApi(options: ApiOptions): Api {
  const base = (options.baseUrl ?? import.meta.env.VITE_API_BASE_URL ?? DEFAULT_BASE).replace(/\/$/, '')
  const fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis)
  const getToken = options.getToken ?? (() => accessToken)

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
    return response.json() as Promise<T>
  }

  return {
    getMe: () => request('/api/me'),
    patchRequest: body => request('/api/me/request', { method: 'PATCH', body: JSON.stringify(body) }),
    getLeagues: () => request('/api/leagues'),
    getTeams: leagueId => request(`/api/leagues/${encodeURIComponent(leagueId)}/teams`),
    getDossier: (teamId, period) => {
      const query = period && !isBothPeriod({ id: period, label: period })
        ? `?period=${encodeURIComponent(period)}`
        : ''
      return request(`/api/teams/${encodeURIComponent(teamId)}/dossier${query}`)
    },
    adminList: () => request('/api/admin/users'),
    adminApprove: (userId, body) => request(`/api/admin/users/${encodeURIComponent(userId)}/approve`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
    adminGrants: (userId, body) => request(`/api/admin/users/${encodeURIComponent(userId)}/grants`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
    adminRevoke: userId => request(`/api/admin/users/${encodeURIComponent(userId)}/revoke`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),
  }
}

let accessToken: string | null = null
let transport: 'auto' | 'mock' | 'live' = 'auto'
let demoApi: Api = createDemoApi('player')
const liveApi = createLiveApi({ getToken: () => accessToken })

export function setAccessToken(token: string | null): void {
  accessToken = token
}

export function setApiTransport(mode: 'auto' | 'mock' | 'live'): void {
  transport = mode
}

export function setDemoPersona(persona: Persona): void {
  demoApi = createDemoApi(persona)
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
}
