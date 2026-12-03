import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { createApi, type Api } from '../api/client'
import { demoMe } from '../api/mock'
import type { Dossier, League, Me, TeamSummary, View } from '../api/types'
import { pickInitialLeague, teamAfterLeagueChange } from '../lib/league'
import { ScoutingPage } from '../pages/ScoutingPage'

const ALPHA = 'lg-alpha'
const BETA = 'lg-beta'
const SELF_ID = '22222222-2222-4222-8222-222222222222'
const OPP_ID = '33333333-3333-4333-8333-333333333333'

function team(partial: Pick<TeamSummary, 'id' | 'name' | 'league_id'> & Partial<TeamSummary>): TeamSummary {
  const tagged = partial.is_tagged ?? partial.group === 'mine'
  return {
    logo: null,
    league_name: partial.league_id,
    view: tagged ? 'self' : 'opponent',
    group: tagged ? 'mine' : 'opponent',
    is_tagged: Boolean(tagged),
    next_opponent: false,
    ...partial,
  }
}

const falcons = team({
  id: 'falcons',
  name: 'Bay Area Falcons',
  league_id: ALPHA,
  league_name: 'DDCL',
  is_tagged: true,
  group: 'mine',
  view: 'self',
})
const vodoo = team({
  id: 'vodoo',
  name: 'Vodoo Rangers',
  league_id: ALPHA,
  league_name: 'DDCL',
  group: 'opponent',
  view: 'opponent',
  next_opponent: true,
})
const harbor = team({
  id: 'harbor',
  name: 'Harbor Hawks',
  league_id: BETA,
  league_name: 'NACL',
  is_tagged: true,
  group: 'mine',
  view: 'self',
})
const breakers = team({
  id: 'breakers',
  name: 'Bay Breakers',
  league_id: BETA,
  league_name: 'NACL',
  group: 'opponent',
  view: 'opponent',
  next_opponent: true,
})
const stray = team({
  id: 'stray',
  name: 'Stray Side',
  league_id: BETA,
  league_name: 'NACL',
  group: 'opponent',
  view: 'opponent',
})

const leagues: League[] = [
  { id: ALPHA, name: 'DDCL', code: 'ddcl', seasons: [] },
  { id: BETA, name: 'NACL', code: 'nacl', seasons: [] },
]
const squad = [falcons, vodoo, harbor, breakers]

function granted(ids: string[], role: Me['role'] = 'player'): Me {
  const base = demoMe(role === 'admin' ? 'admin' : 'player')
  return {
    ...base,
    role,
    status: 'approved',
    grants: ids.map(id => ({
      id: `grant-${id}`,
      league_id: id,
      league_name: id === ALPHA ? 'DDCL' : 'NACL',
      team_id: id === ALPHA ? falcons.id : harbor.id,
      team_name: id === ALPHA ? falcons.name : harbor.name,
      is_tagged: true,
      scope: 'team' as const,
    })),
  }
}

function retitle(seed: Dossier, item: TeamSummary | undefined, view: View): Dossier {
  return {
    ...seed,
    view,
    team: {
      ...seed.team,
      id: item?.id ?? seed.team.id,
      name: item?.name ?? seed.team.name,
      league_id: item?.league_id ?? seed.team.league_id,
      league_name: item?.league_name ?? seed.team.league_name,
    },
    strength: view === 'self' ? seed.strength : undefined,
    weakness: view === 'self' ? seed.weakness : undefined,
    prepare: view === 'self' ? seed.prepare : undefined,
    how_to_beat: view === 'opponent' ? seed.how_to_beat : undefined,
  }
}

function dossierFor(item: TeamSummary | undefined, period?: string): Promise<Dossier> {
  const view = item?.view ?? 'opponent'
  return createApi({ demo: true, persona: 'admin' })
    .getDossier(view === 'self' ? SELF_ID : OPP_ID, period)
    .then(seed => retitle(seed, item, view))
}

function multiLeagueApi(
  me: Me,
  dossierOf?: (teamId: string, period: string | undefined, dossier: Dossier) => Promise<Dossier>,
): Api {
  const base = createApi({ demo: true, persona: 'admin' })
  return {
    ...base,
    async getMe() { return me },
    async getLeagues() { return leagues },
    async getTeams(leagueId) {
      const own = squad.filter(item => item.league_id === leagueId)
      return leagueId === ALPHA ? [...own, stray] : own
    },
    async getDossier(teamId, period) {
      const item = [...squad, stray].find(teamItem => teamItem.id === teamId)
      const dossier = await dossierFor(item, period)
      return dossierOf ? dossierOf(teamId, period, dossier) : dossier
    },
  }
}

function optionLabels(select: HTMLElement): string[] {
  return [...(select as HTMLSelectElement).options].map(option => option.textContent ?? '')
}

async function listedTeams(user: ReturnType<typeof userEvent.setup>): Promise<string[]> {
  await user.click(screen.getByRole('combobox', { name: 'Team' }))
  const list = screen.getByRole('listbox', { name: 'Teams' })
  const names = [...list.querySelectorAll('[role="option"]')].map(option => option.getAttribute('aria-label') ?? '')
  await user.keyboard('{Escape}')
  return names
}

function renderScout(api: Api, me: Me) {
  return render(
    <MemoryRouter>
      <ScoutingPage api={api} me={me} />
    </MemoryRouter>,
  )
}

function dockNamed(name: string) {
  return screen.getByText((_, element) => element?.className === 'dock-name' && element.textContent === name)
}

describe('league and team selectors', () => {
  it('shows one read-only league and keeps opponent scouting on the tagged league', async () => {
    const user = userEvent.setup()
    renderScout(createApi({ demo: true, persona: 'player' }), demoMe('player'))
    const league = await screen.findByLabelText('League')
    expect(league).toBeDisabled()
    expect((league as HTMLSelectElement).selectedOptions[0]?.textContent).toBe('DDCL')
    const team = screen.getByLabelText('Team')
    expect(team).toHaveValue('Vodoo Rangers')
    expect(await listedTeams(user)).toEqual(expect.arrayContaining(['Bay Area Falcons', 'Vodoo Rangers']))
    expect(screen.getByRole('tab', { name: 'How to Beat Them' })).toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'Our Strength' })).not.toBeInTheDocument()
    expect(optionLabels(screen.getByLabelText('Period')).some(label => /both/i.test(label))).toBe(false)
    expect(sessionStorage.getItem('cric-scout-league')).toBe((league as HTMLSelectElement).value)
  })

  it('filters teams to the selected league and loads that league’s tagged dossier', async () => {
    const user = userEvent.setup()
    const me = granted([ALPHA, BETA])
    renderScout(multiLeagueApi(me), me)

    const league = await screen.findByLabelText('League')
    expect((league as HTMLSelectElement).value).toBe(ALPHA)
    expect(await listedTeams(user)).toEqual(['Bay Area Falcons', 'Vodoo Rangers'])
    expect(screen.getByRole('tab', { name: 'How to Beat Them' })).toBeInTheDocument()

    await user.selectOptions(league, BETA)
    expect(screen.getByLabelText('Team')).toHaveValue('Harbor Hawks')
    expect(await listedTeams(user)).toEqual(['Harbor Hawks', 'Stray Side', 'Bay Breakers'])
    await user.click(screen.getByLabelText('Team'))
    await user.type(screen.getByLabelText('Team'), 'bay')
    const list = screen.getByRole('listbox', { name: 'Teams' })
    expect([...list.querySelectorAll('[role="option"]')].map(option => option.getAttribute('aria-label'))).toEqual(['Bay Breakers'])
    await user.keyboard('{Escape}')
    expect(screen.getByLabelText('Team')).toHaveValue('Harbor Hawks')
    expect(sessionStorage.getItem('cric-scout-league')).toBe(BETA)
    expect(sessionStorage.getItem('cric-scout-team')).toBe('harbor')
    expect(await screen.findByRole('tab', { name: 'Our Strength' })).toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'How to Beat Them' })).not.toBeInTheDocument()
    expect(dockNamed('Harbor Hawks')).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true')
    expect(optionLabels(screen.getByLabelText('Period')).some(label => /both/i.test(label))).toBe(false)
  })

  it('restores the saved league and ignores a stale dossier from the league just left', async () => {
    sessionStorage.setItem('cric-scout-league', BETA)
    sessionStorage.setItem('cric-scout-team', 'breakers')
    const user = userEvent.setup()
    const me = granted([ALPHA, BETA], 'admin')
    const pending: Array<{ id: string; finish: () => void }> = []
    let tickets = 0
    const api = multiLeagueApi(me, (teamId, period, dossier) => {
      void period
      tickets += 1
      if (tickets === 1) return Promise.resolve(dossier)
      return new Promise(resolve => {
        pending.push({ id: teamId, finish: () => resolve(dossier) })
      })
    })
    renderScout(api, me)

    const league = await screen.findByLabelText('League')
    expect((league as HTMLSelectElement).value).toBe(BETA)
    expect(screen.getByLabelText('Team')).toHaveValue('Bay Breakers')
    expect(await listedTeams(user)).toEqual(['Harbor Hawks', 'Stray Side', 'Bay Breakers'])

    await user.selectOptions(league, ALPHA)
    await user.selectOptions(screen.getByLabelText('League'), BETA)
    expect(pending.map(item => item.id)).toEqual(['falcons', 'harbor'])

    await act(async () => { pending[1]?.finish() })
    expect(await screen.findByText((_, element) => element?.className === 'dock-name' && element.textContent === 'Harbor Hawks')).toBeInTheDocument()
    await act(async () => { pending[0]?.finish() })
    expect(screen.getByText((_, element) => element?.className === 'dock-name').textContent).toBe('Harbor Hawks')
    expect(screen.getByLabelText('Team')).toHaveValue('Harbor Hawks')
  })

  it('falls back to grant leagues when the catalog request fails', async () => {
    const me = granted([ALPHA])
    me.grants[0].league_name = 'Alpha League'
    const base = createApi({ demo: true, persona: 'player' })
    const seen: string[] = []
    const api: Api = {
      ...base,
      async getLeagues() { throw new Error('catalog down') },
      async getTeams(leagueId) {
        seen.push(leagueId)
        return leagueId === ALPHA ? [falcons, vodoo] : []
      },
      async getDossier(teamId, period) {
        const item = [falcons, vodoo].find(teamItem => teamItem.id === teamId)
        return dossierFor(item, period)
      },
    }
    const user = userEvent.setup()
    renderScout(api, me)
    const league = await screen.findByLabelText('League')
    expect((league as HTMLSelectElement).selectedOptions[0]?.textContent).toBe('Alpha League')
    expect(seen).toEqual([ALPHA])
    expect(await listedTeams(user)).toEqual(['Bay Area Falcons', 'Vodoo Rangers'])
    expect(screen.getByRole('tab', { name: 'How to Beat Them' })).toBeInTheDocument()
  })

  it('keeps a player inside granted leagues and lets an admin see the full catalog', async () => {
    const player = granted([ALPHA])
    const { unmount } = renderScout(multiLeagueApi(player), player)
    expect(optionLabels(await screen.findByLabelText('League'))).toEqual(['DDCL'])
    unmount()

    sessionStorage.clear()
    const admin = granted([ALPHA], 'admin')
    renderScout(multiLeagueApi(admin), admin)
    expect(optionLabels(await screen.findByLabelText('League'))).toEqual(['DDCL', 'NACL'])
  })
})

describe('league choice helpers', () => {
  const me = demoMe('player')
  const teams = [falcons, vodoo, harbor, breakers]

  it('orders the opening league as saved league, saved team, then tagged team', () => {
    expect(pickInitialLeague(leagues, teams, me, BETA, 'vodoo')).toBe(BETA)
    expect(pickInitialLeague(leagues, teams, me, null, 'harbor')).toBe(BETA)
    expect(pickInitialLeague(leagues, teams, me, null, null)).toBe(ALPHA)
    expect(pickInitialLeague(leagues, teams, me, 'missing', null)).toBe(ALPHA)
  })

  it('picks the tagged team when the league changes', () => {
    expect(teamAfterLeagueChange(teams, BETA)).toBe('harbor')
    expect(teamAfterLeagueChange(teams, ALPHA)).toBe('falcons')
    expect(teamAfterLeagueChange([vodoo, breakers], BETA)).toBe('breakers')
    expect(teamAfterLeagueChange([stray], BETA)).toBe('stray')
  })
})
