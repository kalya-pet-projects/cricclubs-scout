import { describe, expect, it, vi } from 'vitest'
import { createFplApi } from '../api/fpl'

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('FPL API client', () => {
  it('loads and saves a profile and requests a mini-league scout', async () => {
    const seen: Array<{ url: string; method: string; body: string | null; auth: string | null }> = []
    const fetchImpl: typeof fetch = vi.fn(async (input, init) => {
      const url = String(input)
      seen.push({
        url,
        method: init?.method ?? 'GET',
        body: typeof init?.body === 'string' ? init.body : null,
        auth: new Headers(init?.headers).get('Authorization'),
      })
      if (url.endsWith('/api/fpl/profile') && (init?.method ?? 'GET') === 'GET') {
        return json({ linked: false, profile: null, discovered_leagues: [] })
      }
      if (url.endsWith('/api/fpl/profile')) return json({ linked: true, profile: { fpl_team_id: 6981430 }, discovered_leagues: [] })
      return json({ league: { id: 590560 }, standings: [] })
    })
    const api = createFplApi({
      baseUrl: 'http://localhost:8787',
      fetchImpl,
      getToken: () => 'token-1',
      env: { DEV: false, VITE_API_BASE_URL: '' },
    })

    await api.getProfile()
    await api.putProfile({ fpl_team_id: 6981430 })
    await api.putProfile({ fpl_team_id: 6981430, pinned_league_ids: [590560, 222] })
    await api.getScout(590560)
    await api.getScout(590560, { myTeamId: 6981430, rivalTeamId: 101 })
    await api.getStandings(590560, 2)

    expect(seen.map(call => `${call.method} ${call.url}`)).toEqual([
      'GET http://localhost:8787/api/fpl/profile',
      'PUT http://localhost:8787/api/fpl/profile',
      'PUT http://localhost:8787/api/fpl/profile',
      'GET http://localhost:8787/api/fpl/leagues/590560/scout',
      'GET http://localhost:8787/api/fpl/leagues/590560/scout?myTeamId=6981430&rivalTeamId=101',
      'GET http://localhost:8787/api/fpl/leagues/590560/standings?page=2',
    ])
    expect(seen.every(call => call.auth === 'Bearer token-1')).toBe(true)
    expect(seen[1]?.body).toBe('{"fpl_team_id":6981430}')
    expect(seen[2]?.body).toBe('{"fpl_team_id":6981430,"pinned_league_ids":[590560,222]}')
    expect(new Headers((fetchImpl as ReturnType<typeof vi.fn>).mock.calls[1]?.[1]?.headers).get('Content-Type')).toBe('application/json')
  })

  it('surfaces the API error code when a team id is rejected', async () => {
    const fetchImpl: typeof fetch = vi.fn(async () => json({ error: 'unknown_fpl_team' }, 400))
    const api = createFplApi({
      baseUrl: 'http://localhost:8787',
      fetchImpl,
      getToken: () => null,
      env: { DEV: false },
    })
    await expect(api.putProfile({ fpl_team_id: 5 })).rejects.toMatchObject({
      status: 400,
      message: 'unknown_fpl_team',
    })
    expect(new Headers((fetchImpl as ReturnType<typeof vi.fn>).mock.calls[0]?.[1]?.headers).get('Authorization')).toBeNull()
  })
})
