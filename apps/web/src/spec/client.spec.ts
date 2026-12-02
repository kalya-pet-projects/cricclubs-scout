import { describe, expect, it, vi } from 'vitest'
import { createApi } from '../api/client'

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('live API client', () => {
  it('calls the Sprint 1 endpoints and never requests a Both period', async () => {
    const seen: Array<{ url: string; method: string; body: string | null; auth: string | null }> = []
    const fetchImpl: typeof fetch = vi.fn(async (input, init) => {
      const url = String(input)
      seen.push({
        url,
        method: init?.method ?? 'GET',
        body: typeof init?.body === 'string' ? init.body : null,
        auth: new Headers(init?.headers).get('Authorization'),
      })
      return json({ ok: true })
    })
    const api = createApi({
      demo: false,
      baseUrl: 'http://localhost:8787',
      fetchImpl,
      getToken: () => 'token-1',
    })

    await api.getMe()
    await api.patchRequest({ requested_name: 'Ada', requested_league: 'DDCL', requested_team: 'Falcons' })
    await api.getLeagues()
    await api.getTeams('league-1')
    await api.getDossier('team-1', 'last5')
    await api.getDossier('team-1', 'both')
    await api.adminList()
    await api.adminApprove('user-1', { league_id: 'league-1', team_id: 'team-1', is_tagged: true, scope: 'team' })
    await api.adminGrants('user-1', { grants: [{ league_id: 'league-1', team_id: 'team-1', is_tagged: false, scope: 'league' }] })
    await api.adminRevoke('user-1')

    const urls = seen.map(call => `${call.method} ${call.url}`)
    expect(urls).toContain('GET http://localhost:8787/api/me')
    expect(urls).toContain('PATCH http://localhost:8787/api/me/request')
    expect(urls).toContain('GET http://localhost:8787/api/leagues')
    expect(urls).toContain('GET http://localhost:8787/api/leagues/league-1/teams')
    expect(urls).toContain('GET http://localhost:8787/api/teams/team-1/dossier?period=last5')
    expect(urls).toContain('GET http://localhost:8787/api/admin/users')
    expect(urls).toContain('POST http://localhost:8787/api/admin/users/user-1/approve')
    expect(urls).toContain('PUT http://localhost:8787/api/admin/users/user-1/grants')
    expect(urls).toContain('POST http://localhost:8787/api/admin/users/user-1/revoke')
    expect(seen.every(call => call.auth === 'Bearer token-1')).toBe(true)
    expect(seen.some(call => /both/i.test(call.url))).toBe(false)
    expect(seen[1]?.body).toContain('"requested_name":"Ada"')
  })
})
