import { describe, expect, it, vi } from 'vitest'
import { createLiveApi } from '../api/client'
import { resolveApiBaseUrl } from '../api/live'

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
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
      if (url.endsWith('/api/leagues')) return json({ leagues: [] })
      if (url.includes('/teams')) return json({ league_id: 'league-1', teams: [] })
      if (url.endsWith('/api/admin/users')) return json({ users: [] })
      if (url.endsWith('/approve') || url.endsWith('/grants') || url.endsWith('/revoke')) {
        return json({ user: { id: 'user-1', status: 'approved', role: 'player', grants: [], tagged_team_ids: [] } })
      }
      return json({ id: 'me', status: 'pending', role: 'player', grants: [], tagged_team_ids: [] })
    })
    const api = createLiveApi({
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
    await api.adminApprove('user-1', { grants: [{ league: 'league-1', team: 'team-1', is_tagged: true, scope: 'team' }] })
    await api.adminGrants('user-1', { grants: [{ league: 'league-1', team: 'team-1', is_tagged: false, scope: 'league' }] })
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
    expect(seen[1]?.body).toBe('{"requested_name":"Ada","requested_league":"DDCL","requested_team":"Falcons","requested_fpl_team_id":null}')
    const revoke = seen.find(call => call.url.endsWith('/revoke'))
    expect(revoke?.body ?? null).toBeNull()
  })

  it('unwraps live envelopes and keeps view plus is_tagged on teams', async () => {
    const fetchImpl: typeof fetch = vi.fn(async (input) => {
      const url = String(input)
      if (url.endsWith('/api/me')) {
        return json({
          id: 'player-1',
          status: 'approved',
          role: 'player',
          grants: [{ league: 'lg-ddcl', team: 'falcons', scope: 'team' }],
          tagged_team_ids: ['falcons'],
          membership_version: 3,
        })
      }
      if (url.endsWith('/api/leagues')) {
        return json({ leagues: [{ id: 'lg-ddcl', name: 'DDCL' }] })
      }
      if (url.endsWith('/api/leagues/lg-ddcl/teams')) {
        return json({
          league_id: 'lg-ddcl',
          teams: [
            { id: 'falcons', name: 'Bay Area Falcons', logo: 'https://media.cricclubs.com/documentsRep/teamLogos/falcons.jpg', league_id: 'lg-ddcl', view: 'self', is_tagged: true },
            { id: 'vodoo', name: 'Vodoo Rangers', logo: '   ', league_id: 'lg-ddcl', view: 'opponent', is_tagged: false },
          ],
        })
      }
      if (url.endsWith('/api/admin/users')) {
        return json({
          users: [
            { id: 'pending-1', status: 'pending', role: 'player', grants: [], tagged_team_ids: [], requested_name: 'Kakashi', requested_league: 'DDCL', requested_team: 'Bay Area Falcons', requested_fpl_team_id: 6981430 },
            { id: 'admin-1', status: 'approved', role: 'admin', grants: [{ league: 'lg-ddcl', team: 'falcons', scope: 'league', is_tagged: false }], tagged_team_ids: [], requested_name: null, requested_league: null, requested_team: null },
            { id: 'revoked-1', status: 'revoked', role: 'player', grants: [], tagged_team_ids: [], requested_name: null, requested_league: null, requested_team: null },
          ],
        })
      }
      if (url.includes('/dossier')) {
        return json({
          team_id: 'vodoo',
          league_id: 'lg-ddcl',
          team: {
            id: 'vodoo',
            name: 'Vodoo Rangers',
            logo: 'https://media.cricclubs.com/documentsRep/teamLogos/vodoo.jpg',
            league_id: 'lg-ddcl',
            league_name: 'DDCL',
          },
          period: 'last5',
          view: 'opponent',
          version: 4,
          how_to_beat_them: { areas: [{ id: 'toss', title: 'Toss plan', body: 'Bowl.', thin: false }] },
        })
      }
      if (url.endsWith('/revoke')) {
        return json({ user: { id: 'admin-1', status: 'revoked', role: 'admin', grants: [], tagged_team_ids: [], requested_name: null, requested_league: null, requested_team: null } })
      }
      return json({})
    })
    const api = createLiveApi({ baseUrl: 'http://localhost:8787', fetchImpl, getToken: () => 'token' })

    const me = await api.getMe()
    expect(me.id).toBe('player-1')
    expect(me.grants[0]).toMatchObject({ league_id: 'lg-ddcl', team_id: 'falcons', scope: 'team', is_tagged: true })

    const leagues = await api.getLeagues()
    expect(leagues).toEqual([{ id: 'lg-ddcl', name: 'DDCL', code: 'lg-ddcl', cc_code: 'lg-ddcl', cc_league_id: null, seasons: [] }])

    const teams = await api.getTeams('lg-ddcl')
    expect(teams.map(team => ({ id: team.id, logo: team.logo, view: team.view, is_tagged: team.is_tagged, group: team.group }))).toEqual([
      { id: 'falcons', logo: 'https://media.cricclubs.com/documentsRep/teamLogos/falcons.jpg', view: 'self', is_tagged: true, group: 'mine' },
      { id: 'vodoo', logo: null, view: 'opponent', is_tagged: false, group: 'opponent' },
    ])

    const dossier = await api.getDossier('vodoo', 'last5')
    expect(dossier.view).toBe('opponent')
    expect(dossier.team.id).toBe('vodoo')
    expect(dossier.team.logo).toBe('https://media.cricclubs.com/documentsRep/teamLogos/vodoo.jpg')
    expect(dossier.period).toEqual({ id: 'last5', label: 'Last 5' })
    expect(dossier.periods.some(period => /both/i.test(period.label) || /both/i.test(period.id))).toBe(false)
    expect(dossier.how_to_beat?.areas[0]?.title).toBe('Toss plan')
    expect(dossier.strength).toBeUndefined()

    const queue = await api.adminList()
    expect(queue.pending.map(user => user.id)).toEqual(['pending-1'])
    expect(queue.pending[0]?.requested_name).toBe('Kakashi')
    expect(queue.pending[0]?.requested_fpl_team_id).toBe(6981430)
    expect(queue.active.map(user => user.id)).toEqual(['admin-1'])
    expect(queue.active[0]?.grants[0]).toMatchObject({ league_id: 'lg-ddcl', scope: 'league', is_tagged: false })

    const revoked = await api.adminRevoke('admin-1')
    expect(revoked.status).toBe('revoked')
    expect(revoked).not.toHaveProperty('user')
  })

  it('sends approve and grants with only the API grant fields', async () => {
    const bodies: string[] = []
    const fetchImpl: typeof fetch = vi.fn(async (_input, init) => {
      bodies.push(typeof init?.body === 'string' ? init.body : '')
      return json({
        user: {
          id: 'user-1',
          status: 'approved',
          role: 'player',
          grants: [{ league: 'lg-ddcl', team: 'falcons', scope: 'team', is_tagged: true }],
          tagged_team_ids: ['falcons'],
          requested_name: null,
          requested_league: null,
          requested_team: null,
        },
      })
    })
    const api = createLiveApi({ baseUrl: 'http://localhost:8787', fetchImpl, getToken: () => 'token' })

    await api.adminApprove('user-1', {
      grants: [{ league: 'lg-ddcl', team: 'falcons', scope: 'team', is_tagged: true }],
    })
    await api.adminGrants('user-1', {
      grants: [
        { league: 'lg-ddcl', team: 'falcons', scope: 'team', is_tagged: true },
        { league: 'lg-ddcl', team: '', scope: 'league', is_tagged: false },
      ],
    })

    expect(JSON.parse(bodies[0] ?? '{}')).toEqual({
      grants: [{ league: 'lg-ddcl', team: 'falcons', scope: 'team', is_tagged: true }],
    })
    expect(JSON.parse(bodies[1] ?? '{}')).toEqual({
      grants: [
        { league: 'lg-ddcl', team: 'falcons', scope: 'team', is_tagged: true },
        { league: 'lg-ddcl', team: '', scope: 'league', is_tagged: false },
      ],
    })
    expect(Object.keys(JSON.parse(bodies[0] ?? '{}'))).toEqual(['grants'])
    expect(Object.keys(JSON.parse(bodies[1] ?? '{}').grants[0])).toEqual(['league', 'team', 'scope', 'is_tagged'])
  })

  it('calls relative /api URLs in same-origin mode', async () => {
    const seen: string[] = []
    const fetchImpl: typeof fetch = vi.fn(async (input) => {
      seen.push(String(input))
      const url = String(input)
      if (url.endsWith('/api/leagues/league%201/teams')) return json({ league_id: 'league 1', teams: [] })
      return json({ id: 'me', status: 'pending', role: 'player', grants: [], tagged_team_ids: [] })
    })
    const api = createLiveApi({ baseUrl: '', fetchImpl, getToken: () => null })

    await api.getMe()
    await api.getTeams('league 1')

    expect(seen).toEqual(['/api/me', '/api/leagues/league%201/teams'])
    expect(seen.every(url => url.startsWith('/api/'))).toBe(true)
    expect(seen.some(url => url.startsWith('http'))).toBe(false)
  })

  it('calls the explicit origin when baseUrl is http://localhost:8787', async () => {
    const seen: string[] = []
    const fetchImpl: typeof fetch = vi.fn(async (input) => {
      seen.push(String(input))
      return json({ id: 'me', status: 'pending', role: 'player', grants: [], tagged_team_ids: [] })
    })
    const api = createLiveApi({ baseUrl: 'http://localhost:8787', fetchImpl, getToken: () => 'token-1' })

    await api.getMe()

    expect(seen).toEqual(['http://localhost:8787/api/me'])
  })

  it('strips a trailing slash from an explicit origin before joining /api', async () => {
    const seen: string[] = []
    const fetchImpl: typeof fetch = vi.fn(async (input) => {
      seen.push(String(input))
      return json({ leagues: [] })
    })
    const api = createLiveApi({ baseUrl: 'http://localhost:8787/', fetchImpl })
    await api.getLeagues()
    expect(seen).toEqual(['http://localhost:8787/api/leagues'])
  })

  it('posts a league with canonical keys and unwraps the created league', async () => {
    const fetchImpl: typeof fetch = vi.fn(async (input, init) => {
      expect(String(input)).toBe('http://localhost:8787/api/admin/leagues')
      expect(init?.method).toBe('POST')
      expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer token')
      expect(init?.body).toBe(JSON.stringify({
        name: 'Dublin & Danville Cricket League',
        cc_code: 'DDCL',
        cc_league_id: 'https://cricclubs.com/DDCL',
      }))
      return json({
        league: {
          id: 'lg-1',
          name: 'Dublin & Danville Cricket League',
          code: 'DDCL',
          cc_code: 'DDCL',
          cc_league_id: 'DDCL',
        },
      }, 201)
    })
    const api = createLiveApi({ baseUrl: 'http://localhost:8787', fetchImpl, getToken: () => 'token' })
    await expect(api.adminCreateLeague({
      name: 'Dublin & Danville Cricket League',
      cc_code: 'DDCL',
      cc_league_id: 'https://cricclubs.com/DDCL',
    })).resolves.toEqual({
      id: 'lg-1',
      name: 'Dublin & Danville Cricket League',
      code: 'DDCL',
      cc_code: 'DDCL',
      cc_league_id: 'DDCL',
    })
  })
})

describe('resolveApiBaseUrl', () => {
  it('uses localhost only in dev when the API base is unset', () => {
    expect(resolveApiBaseUrl(undefined, { DEV: true })).toBe('http://localhost:8787')
    expect(resolveApiBaseUrl(undefined, { DEV: false })).toBe('')
  })

  it('treats an explicit empty string as same-origin, including in dev', () => {
    expect(resolveApiBaseUrl('', { DEV: true })).toBe('')
    expect(resolveApiBaseUrl(undefined, { DEV: true, VITE_API_BASE_URL: '' })).toBe('')
    expect(resolveApiBaseUrl(undefined, { DEV: false, VITE_API_BASE_URL: '' })).toBe('')
  })

  it('keeps a configured absolute origin', () => {
    expect(resolveApiBaseUrl(undefined, { DEV: false, VITE_API_BASE_URL: 'https://api.example/' })).toBe('https://api.example')
    expect(resolveApiBaseUrl('http://localhost:8787/', { DEV: false })).toBe('http://localhost:8787')
  })
})
