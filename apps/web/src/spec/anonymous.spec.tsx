import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App } from '../App'
import { setApiTransport, setGuestApi, createApi, type Api } from '../api/client'
import { normalizeDossier } from '../api/live'
import { createGuestApi } from '../api/mock'
import type { League, TeamSummary } from '../api/types'
import { tabsForView } from '../lib/tabs'
import { ScoutingPage } from '../pages/ScoutingPage'
import { opponentEnvelope } from './fixtures/chhavas-snapshot'

vi.mock('../auth/AuthContext', () => ({
  useAuth: () => ({
    ready: true,
    me: null,
    error: null,
    notice: null,
    demoAvailable: false,
    supabaseReady: false,
    signOut: async () => {},
    refreshMe: async () => {},
    signInGoogle: async () => {},
    signInMagicLink: async () => {},
    signInDemo: async () => {},
    setNotice: () => {},
  }),
}))

afterEach(() => {
  setGuestApi()
  setApiTransport('auto')
})

function anonymousPayload() {
  const raw = opponentEnvelope()
  const points = raw.players
    .filter(row => row.official_points && typeof row.official_points === 'object')
    .map(row => ({ name: row.name, official_points: row.official_points }))
  return {
    ...raw,
    view: 'anonymous' as const,
    players: raw.players,
    player_stats: { ...raw.player_stats, total: points },
    our_strength: { areas: [{ text: 'SECRET strength' }] },
    our_weakness: { collapse_points: { text: 'SECRET weakness' } },
    prepare_next_match: { opponent: { name: 'SECRET opponent' } },
    how_to_beat_them: { areas: [{ title: 'Toss plan', text: 'SECRET beat' }] },
  }
}

describe('anonymous dossier mapping', () => {
  it('keeps Player Stats totals without scouting player cards', () => {
    const dossier = normalizeDossier(anonymousPayload(), 'chhavas')
    expect(dossier.view).toBe('anonymous')
    expect(dossier.players.batters).toEqual([])
    expect(dossier.players.slow).toEqual([])
    expect(dossier.players.expensive).toEqual([])
    expect(dossier.how_to_beat).toBeUndefined()
    expect(dossier.strength).toBeUndefined()
    expect(dossier.weakness).toBeUndefined()
    expect(dossier.prepare).toBeUndefined()
    expect(dossier.grounds).toEqual({ favourite: [], jinxed: [] })
    expect(dossier.stats.batting.rows.find(row => row.name === 'Pradeep Rajagopal')?.cells.runs).toBe('286')
    expect(dossier.stats.total.rows.find(row => row.name === 'Pradeep Rajagopal')?.cells.total).toBe('340')
    expect(dossier.stats.total.rows.find(row => row.name === 'Rajesh Movva')?.cells.total).toBe('202')
    expect(dossier.overview.summary).toBe('8–3 record.')
    expect(dossier.overview.notes.join(' ')).not.toMatch(/get them early/)
    expect(JSON.stringify(dossier)).not.toContain('SECRET')
    expect(dossier.periods.some(period => /both/i.test(period.id) || /both/i.test(period.label))).toBe(false)
  })

  it('opens Overview, Player Stats, and Results, and locks Players, How to Beat Them, and Grounds', () => {
    expect(tabsForView('anonymous').map(tab => `${tab.label}${tab.locked ? '*' : ''}`)).toEqual([
      'Overview',
      'Player Stats',
      'Results',
      'Players*',
      'How to Beat Them*',
      'Grounds*',
    ])
    expect(tabsForView('opponent').map(tab => tab.label)).toEqual([
      'Overview',
      'How to Beat Them',
      'Players',
      'Player Stats',
      'Results',
      'Grounds',
    ])
    expect(tabsForView('opponent').some(tab => tab.locked)).toBe(false)
    expect(tabsForView('self').map(tab => tab.label)).toEqual([
      'Overview',
      'Our Strength',
      'Our Weakness',
      'Prepare Next Match',
      'Players',
      'Player Stats',
      'Results',
      'Grounds',
    ])
    expect(tabsForView('self').some(tab => tab.locked)).toBe(false)
  })
})

describe('guest scouting', () => {
  it('opens the public preview instead of a sign-in wall and returns from sign-in', async () => {
    const user = userEvent.setup()
    setGuestApi()
    setApiTransport('mock')
    render(<App />)

    expect(await screen.findByText(/Guest ·/)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Recent form' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Match-ups & toss' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Strategy notes' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Know your' })).not.toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tab', { name: 'Player Stats' })).not.toHaveClass('locked')
    expect(screen.getByRole('tab', { name: 'Results' })).not.toHaveClass('locked')
    expect(screen.getByRole('tab', { name: 'Grounds' })).toHaveClass('locked')
    expect(screen.getByRole('tab', { name: 'Players' })).toHaveClass('locked')
    expect(screen.getByRole('tab', { name: 'How to Beat Them' })).toHaveClass('locked')
    const periods = [...(screen.getByLabelText('Period') as HTMLSelectElement).options].map(option => option.textContent ?? '')
    expect(periods).toContain('Last 5')
    expect(periods.some(label => /Fall|Summer|Spring/.test(label))).toBe(true)
    expect(periods.some(label => /both/i.test(label))).toBe(false)

    const bar = document.getElementById('bar')
    expect(bar).not.toBeNull()
    const signIn = within(bar as HTMLElement).getByRole('link', { name: 'Sign in' })
    expect(signIn).toHaveAttribute('href', '/signin')
    expect(signIn).not.toHaveClass('btn')
    expect(signIn.querySelector('svg')).not.toBeNull()
    expect(signIn.textContent?.trim()).toBe('')
    expect((bar as HTMLElement).querySelector('a.btn')).toBeNull()
    expect(document.title).toBe('PlayWithIQ · Cricket (Sports)')
    expect((bar as HTMLElement).textContent).toContain('(Sports)')
    expect(document.querySelector('.side-brand')?.textContent).toBe('PlayWithIQ')

    await user.click(screen.getByRole('button', { name: 'Menu' }))
    const nav = screen.getByRole('complementary', { name: 'Primary' })
    expect(within(nav).getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/signin')
    expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('tab', { name: 'Player Stats' }))
    await user.click(screen.getByRole('button', { name: 'Total' }))
    expect(screen.getByText('Pradeep Rajagopal')).toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: 'Results' }))
    expect(screen.getByText('Gold Cup')).toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: 'Grounds' }))
    expect(within(document.getElementById('panel') as HTMLElement).getByRole('link', { name: 'Sign in' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Favourite grounds' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('tab', { name: 'Players' }))
    const panel = document.getElementById('panel')
    expect(panel).not.toBeNull()
    expect(within(panel as HTMLElement).getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/signin')
    expect(screen.getByText(/Sign in to unlock full scouting/i)).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Players to watch' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Weak spots' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('tab', { name: 'How to Beat Them' }))
    expect(screen.queryByRole('heading', { name: 'Toss plan' })).not.toBeInTheDocument()
    expect(within(document.getElementById('panel') as HTMLElement).getByRole('link', { name: 'Sign in' })).toBeInTheDocument()

    await user.click(within(bar as HTMLElement).getByRole('link', { name: 'Sign in' }))
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Continue with Google' })).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Continue as guest' }))
    expect(await screen.findByText(/Guest ·/)).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Sign in' })).not.toBeInTheDocument()
  })

  it('keeps signed-in self and opponent dossiers, and previews an ungranted league as Guest', async () => {
    const user = userEvent.setup()
    const base = createApi({ demo: true, persona: 'player' })
    const me = await base.getMe()
    const extra: League = { id: 'lg-nacl', name: 'NACL', code: 'nacl', seasons: [] }
    const harbor: TeamSummary = {
      id: 'harbor',
      name: 'Harbor Hawks',
      logo: null,
      league_id: extra.id,
      league_name: 'NACL',
      view: 'anonymous',
      group: 'opponent',
      is_tagged: false,
      next_opponent: true,
    }
    const api: Api = {
      ...base,
      async getLeagues() {
        return [...await base.getLeagues(), extra]
      },
      async getTeams(leagueId) {
        if (leagueId === extra.id) return [harbor]
        return base.getTeams(leagueId)
      },
      async getDossier(teamId, period) {
        if (teamId !== harbor.id) return base.getDossier(teamId, period)
        const dossier = normalizeDossier(anonymousPayload(), harbor.id)
        return {
          ...dossier,
          team: { ...dossier.team, id: harbor.id, name: harbor.name, league_id: extra.id, league_name: 'NACL' },
        }
      },
    }
    render(
      <MemoryRouter>
        <ScoutingPage api={api} me={me} />
      </MemoryRouter>,
    )

    expect(await screen.findByText(/Opponent ·/)).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'How to Beat Them' })).not.toHaveClass('locked')
    expect(screen.getByRole('tab', { name: 'Grounds' })).not.toHaveClass('locked')
    expect(screen.getByRole('heading', { name: 'Strategy notes' })).toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: 'Grounds' }))
    expect(screen.getByRole('heading', { name: 'Favourite grounds' })).toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: 'How to Beat Them' }))
    expect(screen.getByRole('heading', { name: 'Toss plan' })).toBeInTheDocument()

    await user.click(screen.getByLabelText('Team'))
    await user.click(screen.getByRole('option', { name: 'Bay Area Falcons' }))
    expect(await screen.findByText(/My Team ·/)).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Our Strength' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Our Weakness' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Prepare Next Match' })).toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'How to Beat Them' })).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Strategy notes' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Grounds' })).not.toHaveClass('locked')
    await user.click(screen.getByRole('tab', { name: 'Grounds' }))
    expect(screen.getByRole('heading', { name: 'Favourite grounds' })).toBeInTheDocument()

    await user.selectOptions(screen.getByLabelText('League'), extra.id)
    expect(await screen.findByText(/Guest ·/)).toBeInTheDocument()
    expect(screen.getByLabelText('Team')).toHaveValue('Harbor Hawks')
    expect(screen.queryByRole('heading', { name: 'Strategy notes' })).not.toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Players' })).toHaveClass('locked')
    expect(screen.getByRole('tab', { name: 'Grounds' })).toHaveClass('locked')
    await user.click(screen.getByRole('tab', { name: 'Grounds' }))
    expect(screen.getByText(/Sign in to unlock full scouting/i)).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Favourite grounds' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: 'Player Stats' }))
    await user.click(screen.getByRole('button', { name: 'Total' }))
    expect(screen.getByText('340')).toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: 'How to Beat Them' }))
    expect(screen.getByText(/Sign in to unlock full scouting/i)).toBeInTheDocument()
    expect(screen.queryByText('SECRET')).not.toBeInTheDocument()
  })
})

describe('guest api', () => {
  it('serves an anonymous dossier directly', async () => {
    const api = createGuestApi()
    const leagues = await api.getLeagues()
    expect(leagues.map(league => league.name)).toContain('DDCL')
    const teams = await api.getTeams(leagues[0].id)
    expect(teams.length).toBeGreaterThan(1)
    expect(teams.every(team => team.view === 'anonymous' && team.is_tagged === false)).toBe(true)
    const dossier = await api.getDossier(teams[0].id)
    expect(dossier.view).toBe('anonymous')
    expect(dossier.how_to_beat).toBeUndefined()
    expect(dossier.strength).toBeUndefined()
    expect(dossier.players.batters).toEqual([])
    expect(dossier.grounds).toEqual({ favourite: [], jinxed: [] })
    expect(dossier.stats.batting.rows.length).toBeGreaterThan(0)
    await expect(api.getMe()).rejects.toThrow(/not signed in/i)
  })
})
