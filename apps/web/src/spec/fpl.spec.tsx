import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactElement } from 'react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import {
  type FplApi,
  type FplPosition,
  type FplProfileResponse,
  type FplProfileUpdate,
  type PlayerCard,
  type ScoutPlayer,
  type ScoutReport,
  type StandingRow,
} from '../api/fpl'
import { createApi } from '../api/client'
import { ApiError, demoMe } from '../api/mock'
import { FplPage } from '../pages/FplPage'
import { ScoutingPage } from '../pages/ScoutingPage'
import { formatLeagueSize, formatRank } from '../lib/fpl'

const LINKED: FplProfileResponse = {
  linked: true,
  profile: {
    fpl_team_id: 6981430,
    team_name: 'Kunal XI',
    manager_name: 'Kunal Ugale',
    pinned_league_ids: [590560],
    overall_points: 1490,
    overall_rank: 250000,
    current_event: 14,
  },
  discovered_leagues: [
    { id: 590560, name: 'RL', entry_rank: 2, entry_last_rank: 1, pinned: true },
    { id: 111, name: 'Friends', entry_rank: 6, entry_last_rank: 6, pinned: false },
  ],
}

function card(id: number, name: string, team: string, position: FplPosition, form: number, price: number): PlayerCard {
  return { id, name, team_short: team, position, form, price }
}

function standing(partial: Partial<StandingRow> & Pick<StandingRow, 'entry_id' | 'team_name' | 'manager_name' | 'rank' | 'total_points'>): StandingRow {
  return {
    last_rank: partial.rank,
    gw_points: 40,
    gap_to_first: 0,
    cushion_over_second: 0,
    is_my_team: false,
    captain_name: null,
    active_chip: null,
    chips_used: [],
    chips_remaining: [],
    ...partial,
  }
}

function scoutPlayer(partial: Partial<ScoutPlayer> & Pick<ScoutPlayer, 'id' | 'name' | 'classification'>): ScoutPlayer {
  return {
    team_short: 'LIV',
    position: 'MID',
    form: 5,
    price: 8,
    ownership_pct: 20,
    effective_ownership_pct: 20,
    owned_by_me: false,
    captained_by_me: false,
    rival_count: 1,
    ...partial,
  }
}

const alpha = standing({
  entry_id: 101,
  team_name: 'Alpha FC',
  manager_name: 'Alex',
  rank: 1,
  last_rank: 3,
  gw_points: 70,
  total_points: 1500,
  cushion_over_second: 10,
  captain_name: 'Haaland',
  chips_remaining: ['bboost'],
})

const mine = standing({
  entry_id: 6981430,
  team_name: 'Kunal XI',
  manager_name: 'Kunal Ugale',
  rank: 2,
  last_rank: 1,
  gw_points: 55,
  total_points: 1490,
  gap_to_first: 10,
  is_my_team: true,
  captain_name: 'Salah',
  chips_remaining: ['wildcard', '3xc'],
})

const beta = standing({
  entry_id: 303,
  team_name: 'Beta FC',
  manager_name: 'Blair',
  rank: 3,
  last_rank: 3,
  gw_points: 42,
  total_points: 1410,
  gap_to_first: 90,
  captain_name: 'Watkins',
  chips_remaining: ['wildcard', 'wildcard'],
})

const salah = card(1, 'Salah', 'LIV', 'MID', 8.2, 14.5)
const palmer = card(2, 'Palmer', 'CHE', 'MID', 7.1, 10.8)
const haaland = card(3, 'Haaland', 'MCI', 'FWD', 7.4, 14.1)
const gabriel = card(4, 'Gabriel', 'ARS', 'DEF', 4.2, 6.1)

function reportFor(leagueId: number, rival: StandingRow, gap: number, reasoning: string, standings: StandingRow[]): ScoutReport {
  return {
    league: {
      id: leagueId,
      name: leagueId === 590560 ? 'RL' : `League ${leagueId}`,
      current_gw: 14,
      next_gw: 15,
      manager_count: standings.length,
      league_size: 15,
      my_team_id: 6981430,
    },
    standings,
    effective_ownership: [
      scoutPlayer({
        id: 1,
        name: 'Salah',
        classification: 'shield',
        ownership_pct: 40,
        effective_ownership_pct: 80,
        owned_by_me: true,
        captained_by_me: true,
        form: 8.2,
        price: 14.5,
      }),
      scoutPlayer({
        id: 3,
        name: 'Haaland',
        team_short: 'MCI',
        position: 'FWD',
        classification: 'threat',
        ownership_pct: 50,
        effective_ownership_pct: 55,
        form: 7.4,
        price: 14.1,
      }),
      scoutPlayer({
        id: 2,
        name: 'Palmer',
        team_short: 'CHE',
        classification: 'differential',
        ownership_pct: 12,
        effective_ownership_pct: 18,
        form: 7.1,
        price: 10.8,
      }),
      scoutPlayer({
        id: 5,
        name: 'Watkins',
        team_short: 'AVL',
        position: 'FWD',
        classification: 'neutral',
        ownership_pct: 30,
        effective_ownership_pct: 30,
        form: 4,
        price: 9,
      }),
    ],
    rival_comparison: {
      my_team: standings.find(row => row.is_my_team) ?? mine,
      rival_team: rival,
      points_gap: gap,
      shared_players: [gabriel],
      my_differentials: [palmer],
      rival_differentials: [haaland],
      captain_shield_vs_sword: {
        shield_pick: { id: salah.id, name: salah.name, form: salah.form, position: salah.position },
        sword_pick: { id: palmer.id, name: palmer.name, form: palmer.form, position: palmer.position },
        reasoning,
      },
      fixture_swing: {
        gameweeks: [15, 16, 17, 18],
        my_avg_fdr: 2.2,
        rival_avg_fdr: 3.6,
        advantage: 'mine',
        my_players: [{ ...palmer, avg_fdr: 2.2 }],
        rival_players: [{ ...haaland, avg_fdr: 3.6 }],
      },
    },
    transfer_and_chip_plan: {
      recommendations: [
        'You are 10 behind first. Captain a sword from your differentials (Palmer).',
        'Triple Captain is still available and your differentials have the easier run.',
        'Chips still available: wildcard, 3xc.',
      ],
    },
  }
}

function alphaReport(leagueId = 590560): ScoutReport {
  return reportFor(
    leagueId,
    alpha,
    -10,
    'You trail by 10. Palmer is the sword, the captaincy that can close the gap. Salah is the shield if you would rather limit the damage.',
    [alpha, mine, beta],
  )
}

function betaReport(leagueId = 590560): ScoutReport {
  return reportFor(
    leagueId,
    beta,
    80,
    'You lead by 80 against Beta.',
    [alpha, mine, beta],
  )
}

function leaderReport(leagueId = 590560): ScoutReport {
  const leader = standing({ ...mine, rank: 1, last_rank: 2, total_points: 1500, gap_to_first: 0, cushion_over_second: 12 })
  const chaser = standing({ ...alpha, rank: 2, last_rank: 1, total_points: 1488, gap_to_first: 12, cushion_over_second: 0 })
  return reportFor(leagueId, chaser, 12, 'You lead by 12. Salah is the shield.', [leader, chaser, beta])
}

function applyUpdate(body: FplProfileUpdate): FplProfileResponse {
  const pins = body.pinned_league_ids ?? LINKED.profile?.pinned_league_ids ?? []
  const known = new Map(LINKED.discovered_leagues.map(league => [league.id, { ...league }]))
  for (const id of pins) {
    if (!known.has(id)) known.set(id, { id, name: null, entry_rank: null, entry_last_rank: null, pinned: true })
  }
  const discovered = [...known.values()].map(league => ({ ...league, pinned: pins.includes(league.id) }))
  discovered.sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.id - b.id)
  return {
    linked: true,
    profile: {
      ...(LINKED.profile ?? {
        fpl_team_id: body.fpl_team_id,
        team_name: null,
        manager_name: null,
        pinned_league_ids: [],
        overall_points: null,
        overall_rank: null,
        current_event: null,
      }),
      fpl_team_id: body.fpl_team_id,
      pinned_league_ids: pins,
    },
    discovered_leagues: discovered,
  }
}

function linkedApi(scout: (leagueId: number, query?: { myTeamId?: number; rivalTeamId?: number }) => ScoutReport | Promise<ScoutReport>): FplApi {
  return {
    getProfile: vi.fn(async () => LINKED),
    putProfile: vi.fn(async (body: FplProfileUpdate) => applyUpdate(body)),
    getScout: vi.fn(async (leagueId: number, query?: { myTeamId?: number; rivalTeamId?: number }) => scout(leagueId, query)),
    getStandings: vi.fn(async (leagueId: number, page = 1) => ({
      league_id: leagueId,
      page,
      page_size: 50,
      has_next: false,
      standings: [],
    })),
  }
}

function renderAt(path: string, ui: ReactElement) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/signin" element={<h1>Sign in page</h1>} />
        <Route path="*" element={ui} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('Premier League sidebar', () => {
  it('promotes Premier League to a live route and leaves the other fantasy leagues soon', async () => {
    const user = userEvent.setup()
    const fplApi: FplApi = {
      getProfile: vi.fn(async () => ({ linked: false, profile: null, discovered_leagues: [] })),
      putProfile: vi.fn(),
      getScout: vi.fn(),
      getStandings: vi.fn(),
    }
    renderAt('/', <ScoutingPage api={createApi({ demo: true, persona: 'player' })} me={demoMe('player')} fplApi={fplApi} />)

    expect(await screen.findByLabelText('Team')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Menu' }))
    const epl = screen.getByRole('link', { name: 'Premier League (EPL)' })
    expect(epl).toHaveAttribute('href', '/fpl')
    expect(epl).not.toHaveAttribute('aria-current')
    expect(screen.getByRole('link', { name: 'Cricket' })).toHaveClass('on')
    expect(screen.getByRole('link', { name: 'Baseball Soon' })).toHaveAttribute('href', '/soon/baseball')
    expect(screen.getByRole('link', { name: 'UEFA Champions League Soon' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'American Football (NFL) Soon' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Premier League (EPL) Soon' })).not.toBeInTheDocument()

    await user.click(epl)
    expect(await screen.findByRole('heading', { name: 'Link your FPL team' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Menu' }))
    expect(screen.getByRole('link', { name: 'Premier League (EPL)' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'Premier League (EPL)' })).toHaveClass('on')
    expect(screen.getByRole('link', { name: 'Cricket' })).not.toHaveAttribute('aria-current')

    await user.click(screen.getByRole('link', { name: 'Cricket' }))
    expect(await screen.findByLabelText('Team')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Link your FPL team' })).not.toBeInTheDocument()
  })

  it('keeps the Premier League link active on the longer fantasy path', async () => {
    const user = userEvent.setup()
    const fplApi: FplApi = {
      getProfile: vi.fn(async () => ({ linked: false, profile: null, discovered_leagues: [] })),
      putProfile: vi.fn(),
      getScout: vi.fn(),
      getStandings: vi.fn(),
    }
    renderAt('/fantasy/premier-league', <ScoutingPage me={demoMe('player')} fplApi={fplApi} />)
    expect(await screen.findByRole('heading', { name: 'Link your FPL team' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Menu' }))
    expect(screen.getByRole('link', { name: 'Premier League (EPL)' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'Premier League (EPL)' })).toHaveClass('on')
  })
})

describe('FPL onboarding and selectors', () => {
  it('links a team id, then loads the first pinned mini-league', async () => {
    const user = userEvent.setup()
    const api = linkedApi((leagueId, query) => (query?.rivalTeamId === 303 ? betaReport(leagueId) : alphaReport(leagueId)))
    api.getProfile = vi.fn(async () => ({ linked: false, profile: null, discovered_leagues: [] }))
    renderAt('/fpl', <FplPage me={demoMe('player')} api={api} />)

    expect(await screen.findByRole('heading', { name: 'Link your FPL team' })).toBeInTheDocument()
    expect(screen.getByText(/fantasy\.premierleague\.com\/entry\/<ID>\/event/)).toBeInTheDocument()
    await user.type(screen.getByLabelText('FPL Team ID'), 'abc')
    await user.click(screen.getByRole('button', { name: 'Save team' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a valid FPL team id.')
    expect(api.putProfile).not.toHaveBeenCalled()

    await user.clear(screen.getByLabelText('FPL Team ID'))
    await user.type(screen.getByLabelText('FPL Team ID'), '6981430')
    await user.click(screen.getByRole('button', { name: 'Save team' }))

    expect(await screen.findByLabelText('Mini-league')).toHaveValue('590560')
    expect(screen.getByRole('option', { name: 'RL · 590560' })).toBeInTheDocument()
    expect(api.putProfile).toHaveBeenCalledWith({ fpl_team_id: 6981430 })
    expect(await screen.findByRole('option', { name: 'My Team · Kunal XI' })).toBeDisabled()
    expect(api.getScout).toHaveBeenCalledWith(590560, {})
    expect(screen.getByLabelText('Manager / Rival')).toHaveValue('101')
    expect(screen.getAllByText('My Team').length).toBeGreaterThan(0)
    expect(screen.getByRole('tab', { name: 'Overview' })).not.toHaveClass('ai')
    expect(screen.getByRole('tab', { name: 'Standings' })).not.toHaveClass('ai')
    expect(screen.getByRole('tab', { name: 'EO & Differentials' })).toHaveClass('ai')
    expect(screen.getByRole('tab', { name: 'Rival Scout' })).toHaveClass('ai')
    expect(screen.getByRole('tab', { name: 'Transfer & Chip Plan' })).toHaveClass('ai')
    expect(screen.getByRole('note', { name: 'Tab colors' })).toHaveTextContent('AI Scout')
  })

  it('defaults the rival to #2 when my team is #1 and refetches the selected rival', async () => {
    const user = userEvent.setup()
    const api = linkedApi((leagueId, query) => (query?.rivalTeamId === 303 ? betaReport(leagueId) : leaderReport(leagueId)))
    renderAt('/fpl', <FplPage me={demoMe('player')} api={api} />)

    expect(await screen.findByRole('option', { name: '#2 Alpha FC — Alex' })).toBeInTheDocument()
    const rival = screen.getByLabelText('Manager / Rival')
    expect(rival).toHaveValue('101')
    expect(api.getScout).toHaveBeenCalledWith(590560, {})
    expect(screen.getByText('Cushion over #2')).toBeInTheDocument()

    await user.selectOptions(rival, '303')
    expect(await screen.findByText('You lead by 80 against Beta.')).toBeInTheDocument()
    expect(api.getScout).toHaveBeenCalledWith(590560, { rivalTeamId: 303 })
    expect(screen.getByRole('tab', { name: 'Rival Scout' })).toHaveAttribute('aria-selected', 'true')
  })

  it('pins a new mini-league id and updates the team from settings', async () => {
    const user = userEvent.setup()
    const api = linkedApi(leagueId => alphaReport(leagueId))
    renderAt('/fpl', <FplPage me={demoMe('player')} api={api} />)
    expect(await screen.findByLabelText('Mini-league')).toHaveValue('590560')

    await user.click(screen.getByRole('button', { name: '+ Add Mini-League ID' }))
    await user.type(screen.getByLabelText('Mini-league ID'), '222')
    await user.click(screen.getByRole('button', { name: 'Add mini-league' }))
    expect(await screen.findByLabelText('Mini-league')).toHaveValue('222')
    expect(api.putProfile).toHaveBeenCalledWith({ fpl_team_id: 6981430, pinned_league_ids: [590560, 222] })
    expect(api.getScout).toHaveBeenCalledWith(222, {})

    await user.click(screen.getByRole('button', { name: 'Team ID / Settings' }))
    const team = screen.getByLabelText('FPL Team ID')
    await user.clear(team)
    await user.type(team, '99')
    await user.click(screen.getByRole('checkbox', { name: 'RL · 590560' }))
    await user.click(screen.getByRole('checkbox', { name: 'Mini-league 222' }))
    await user.click(screen.getByRole('checkbox', { name: 'Friends · 111' }))
    await user.click(screen.getByRole('button', { name: 'Save settings' }))
    expect(api.putProfile).toHaveBeenCalledWith({ fpl_team_id: 99, pinned_league_ids: [111] })
  })
})

describe('FPL guest preview', () => {
  it('previews a public mini-league and offers sign-in to save it', async () => {
    const user = userEvent.setup()
    const api = linkedApi(leagueId => alphaReport(leagueId))
    api.getProfile = vi.fn()
    renderAt('/fpl', <FplPage me={null} api={api} />)

    expect(screen.getByRole('heading', { name: 'Preview a mini-league' })).toBeInTheDocument()
    expect(screen.getByText(/save your team and pinned leagues/i)).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: 'Sign in' }).every(link => link.getAttribute('href') === '/signin')).toBe(true)
    expect(api.getProfile).not.toHaveBeenCalled()

    await user.type(screen.getByLabelText('Mini-league ID'), '590560')
    await user.type(screen.getByLabelText('Team ID'), '6981430')
    await user.click(screen.getByRole('button', { name: 'Preview mini-league' }))

    expect(await screen.findByText('GW 14')).toBeInTheDocument()
    expect(screen.getByText('Current GW')).toBeInTheDocument()
    expect(screen.queryByText('14 / 15')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Mini-league')).toHaveValue('590560')
    expect(api.getScout).toHaveBeenCalledWith(590560, { myTeamId: 6981430 })
    expect(api.putProfile).not.toHaveBeenCalled()
    const bar = document.getElementById('bar') as HTMLElement
    const icon = within(bar).getByRole('link', { name: 'Sign in' })
    expect(icon).not.toHaveClass('btn')
    expect(bar.querySelector('a.btn')).toBeNull()
  })

  it('loads a sample league and locks ownership, rival, and chip tabs', async () => {
    const user = userEvent.setup()
    const api = linkedApi(leagueId => alphaReport(leagueId))
    api.getProfile = vi.fn()
    renderAt('/fpl', <FplPage me={null} api={api} />)

    expect(screen.getByRole('button', { name: 'Try a sample league' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Try a sample league' }))

    expect(await screen.findByText('GW 14')).toBeInTheDocument()
    expect(screen.getByText('Current GW')).toBeInTheDocument()
    expect(api.getScout).toHaveBeenCalledWith(590560, {})
    expect(api.getProfile).not.toHaveBeenCalled()
    expect(screen.getByRole('tab', { name: 'Overview' })).not.toHaveClass('locked')
    expect(screen.getByRole('tab', { name: 'Standings' })).not.toHaveClass('locked')
    expect(screen.getByRole('tab', { name: 'EO & Differentials' })).toHaveClass('locked')
    expect(screen.getByRole('tab', { name: 'Rival Scout' })).toHaveClass('locked')
    expect(screen.getByRole('tab', { name: 'Transfer & Chip Plan' })).toHaveClass('locked')
    expect(screen.getByRole('tab', { name: 'EO & Differentials' }).querySelector('.tab-lock')).toHaveTextContent('🔒')
    expect(screen.queryByRole('table', { name: 'Mini-league standings' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: 'Standings' }))
    expect(screen.getByRole('table', { name: 'Mini-league standings' })).toBeInTheDocument()

    await user.click(screen.getByRole('tab', { name: 'Rival Scout' }))
    const rival = document.getElementById('fpl-panel-rival') as HTMLElement
    expect(within(rival).getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/signin')
    expect(within(rival).getByText(/sign in to unlock effective ownership, rival scouting, and the transfer and chip plan/i)).toBeInTheDocument()
    expect(screen.queryByText('You trail by 10')).not.toBeInTheDocument()

    await user.click(screen.getByRole('tab', { name: 'EO & Differentials' }))
    expect(screen.queryByRole('heading', { name: 'Effective ownership' })).not.toBeInTheDocument()
    expect(within(document.getElementById('fpl-panel-ownership') as HTMLElement).getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/signin')

    await user.click(screen.getByRole('tab', { name: 'Transfer & Chip Plan' }))
    expect(screen.queryByRole('heading', { name: 'Transfer & chip plan' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('tab', { name: 'Overview' }))
    expect(screen.queryByRole('table', { name: 'Mini-league standings' })).not.toBeInTheDocument()
    expect(screen.getByText('Current GW')).toBeInTheDocument()
  })

  it('marks a second wildcard with ×2 on the chips bar and in the standings', async () => {
    const user = userEvent.setup()
    const base = alphaReport()
    const report = {
      ...base,
      standings: base.standings.map(row => (
        row.is_my_team ? { ...row, chips_remaining: ['wildcard', 'wildcard', 'freehit'] } : row
      )),
    }
    renderAt('/fpl', <FplPage me={demoMe('player')} api={linkedApi(() => report)} />)

    expect(await screen.findByText('Wildcard ×2')).toHaveClass('is-available')
    expect(screen.getByText('Free Hit')).toHaveClass('is-available')
    expect(screen.getByText('Bench Boost')).toHaveClass('is-spent')
    await user.click(screen.getByRole('tab', { name: 'Standings' }))
    const table = screen.getByRole('table', { name: 'Mini-league standings' })
    const wildcards = within(table).getAllByTitle('Wildcard')
    expect(wildcards.length).toBeGreaterThan(0)
    expect(wildcards.every(pill => pill.textContent === 'WC ×2')).toBe(true)
    expect(within(table).getByTitle('Free Hit')).toHaveTextContent('FH')
  })
})

describe('FPL scouting tabs', () => {
  it('shows standings, ownership, the rival scout, and the chip plan', async () => {
    const user = userEvent.setup()
    const api = linkedApi((leagueId, query) => (query?.rivalTeamId === 303 ? betaReport(leagueId) : alphaReport(leagueId)))
    renderAt('/fpl', <FplPage me={demoMe('player')} api={api} />)

    expect(await screen.findByText('GW 14')).toBeInTheDocument()
    expect(screen.getByText('Current GW')).toBeInTheDocument()
    expect(screen.queryByText('Current / next GW')).not.toBeInTheDocument()
    expect(screen.queryByText('14 / 15')).not.toBeInTheDocument()
    expect(screen.queryByText(/next GW/i)).not.toBeInTheDocument()
    expect(screen.getByText('My Rank')).toBeInTheDocument()
    expect(screen.getByText('#2 (15)')).toBeInTheDocument()
    expect(screen.getAllByText('Gap to #1').length).toBeGreaterThan(0)
    expect(screen.getByText('Chips Remaining')).toBeInTheDocument()
    const slots = document.querySelector('.chip-slots')
    expect(slots).not.toBeNull()
    expect(slots?.querySelectorAll('.chip-slot')).toHaveLength(4)
    expect(slots).toHaveTextContent('Wildcard')
    expect(slots).toHaveTextContent('Free Hit')
    expect(slots).toHaveTextContent('Bench Boost')
    expect(slots).toHaveTextContent('Triple Captain')
    expect(screen.getAllByRole('tab').map(tab => tab.textContent?.replace('🔒', '').trim())).toEqual([
      'Overview',
      'Standings',
      'EO & Differentials',
      'Rival Scout',
      'Transfer & Chip Plan',
    ])
    const chips = document.querySelector('.chips-remaining') as HTMLElement
    expect(chips.querySelectorAll('.chip-slot')).toHaveLength(4)
    expect(within(chips).getByText('Wildcard')).toHaveClass('is-available')
    expect(within(chips).getByText('Triple Captain')).toHaveClass('is-available')
    expect(within(chips).getByText('Free Hit')).toHaveClass('is-spent')
    expect(within(chips).getByText('Bench Boost')).toHaveClass('is-spent')
    expect(screen.queryByRole('table', { name: 'Mini-league standings' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: 'Standings' }))
    expect(screen.getByRole('table', { name: 'Mini-league standings' })).toBeInTheDocument()
    expect(screen.getByLabelText('Up 2')).toBeInTheDocument()
    expect(screen.getByLabelText('Down 1')).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'EO & Differentials' })).not.toHaveClass('locked')
    expect(screen.getByRole('tab', { name: 'Rival Scout' }).querySelector('.tab-lock')).toBeNull()
    const table = screen.getByRole('table', { name: 'Mini-league standings' })
    expect(within(table).getByText('WC')).toHaveAttribute('title', 'Wildcard')
    expect(within(table).getByText('TC')).toHaveAttribute('title', 'Triple Captain')
    expect(within(table).getByText('BB')).toHaveAttribute('title', 'Bench Boost')
    expect(within(table).queryByText('Wildcard')).not.toBeInTheDocument()
    expect(within(table).getByText('Kunal XI')).toBeInTheDocument()
    expect(within(table).getByText('My Team')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Beta FC' }))
    expect(await screen.findByText('You lead by 80 against Beta.')).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Rival Scout' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByText('You lead by 80')).toBeInTheDocument()
    expect(screen.getAllByText('Kunal XI').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Beta FC').length).toBeGreaterThan(0)
    expect(screen.getByText('Protect the lead with a player you both start.')).toBeInTheDocument()
    expect(screen.getByText('Chase or attack with a differential captain.')).toBeInTheDocument()
    expect(screen.getByText('Your differentials have the easier run')).toBeInTheDocument()
    expect(screen.getByText('2.2')).toBeInTheDocument()
    expect(screen.getByText('3.6')).toBeInTheDocument()
    expect(screen.getByText('GW 15, 16, 17, 18')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'My differentials' }).closest('section')).toHaveTextContent('Palmer')
    expect(screen.getByRole('heading', { name: 'Rival differentials' }).closest('section')).toHaveTextContent('Haaland')
    await user.click(screen.getByRole('button', { name: 'Shared core (1)' }))
    expect(screen.getByText('Gabriel')).toBeInTheDocument()

    await user.click(screen.getByRole('tab', { name: 'EO & Differentials' }))
    expect(screen.getByText('Captain counts as 2× effective ownership. Triple Captain counts as 3×.')).toBeInTheDocument()
    expect(screen.getByText('2×')).toBeInTheDocument()
    expect(screen.getByText('Owned')).toBeInTheDocument()
    expect(screen.getByText('Captained')).toBeInTheDocument()
    expect(screen.getByText('Shield')).toBeInTheDocument()
    expect(screen.getByText('Threat')).toBeInTheDocument()
    expect(screen.getByText('Differential')).toBeInTheDocument()
    expect(screen.getByText('LIV · MID')).toBeInTheDocument()
    expect(screen.getByText('£14.5')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Threats' }))
    expect(screen.getByText('Haaland')).toBeInTheDocument()
    expect(screen.queryByText('Salah')).not.toBeInTheDocument()
    expect(screen.queryByText('Palmer')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'All' }))
    await user.type(screen.getByRole('searchbox', { name: 'Search players' }), 'pal')
    expect(screen.getByText('Palmer')).toBeInTheDocument()
    expect(screen.queryByText('Haaland')).not.toBeInTheDocument()
    await user.clear(screen.getByRole('searchbox', { name: 'Search players' }))
    await user.click(screen.getByRole('button', { name: 'Shields' }))
    expect(screen.getByText('Salah')).toBeInTheDocument()
    expect(screen.queryByText('Palmer')).not.toBeInTheDocument()
    expect(screen.queryByText('Haaland')).not.toBeInTheDocument()

    await user.click(screen.getByRole('tab', { name: 'Transfer & Chip Plan' }))
    const plan = screen.getByRole('heading', { name: 'Transfer & chip plan' }).closest('section')
    expect(plan).toHaveTextContent('Captain a sword from your differentials (Palmer).')
    expect(plan).toHaveTextContent('Triple Captain is still available')
    expect(plan).toHaveTextContent('wildcard, 3xc')
  })

  it('formats a large rank with the league size and keeps four chip slots in one card', async () => {
    const api = linkedApi(() => {
      const report = alphaReport()
      report.league.current_gw = 13
      report.league.league_size = 12_450
      const row = report.standings.find(item => item.is_my_team)
      if (row) {
        row.rank = 4120
        row.gap_to_first = 482
      }
      return report
    })
    renderAt('/fpl', <FplPage me={demoMe('player')} api={api} />)

    const summary = await screen.findByRole('region', { name: 'Mini-league summary' })
    expect(summary).toHaveClass('fpl-summary')
    expect(within(summary).getByText('Current GW')).toBeInTheDocument()
    expect(within(summary).getByText('GW 13')).toBeInTheDocument()
    expect(within(summary).getByText('My Rank')).toBeInTheDocument()
    expect(within(summary).getByText('#4,120 (12,450)')).toBeInTheDocument()
    expect(within(summary).getByText('Gap to #1')).toBeInTheDocument()
    expect(within(summary).getByText('482')).toBeInTheDocument()
    expect(within(summary).getByText('Chips Remaining')).toBeInTheDocument()
    expect(summary.querySelectorAll('.chip-slot')).toHaveLength(4)
    expect(summary.querySelector('.fpl-metrics')?.children).toHaveLength(3)
    expect(summary.querySelector('.chips-remaining')).not.toBeNull()
    expect(summary.querySelectorAll('.tile')).toHaveLength(0)
  })
})

describe('rank formatting', () => {
  it('shows rank and league size, and compacts huge leagues', () => {
    expect(formatRank(3, 15)).toBe('#3 (15)')
    expect(formatRank(4120, 12450)).toBe('#4,120 (12,450)')
    expect(formatRank(4120, null)).toBe('#4,120')
    expect(formatRank(null, 15)).toBe('—')
    expect(formatRank(3658645, 11200000)).toBe('#3,658,645 (11.2M)')
    expect(formatRank(3658, 250000)).toBe('#3,658 (250K)')
    expect(formatRank(100, 100000)).toBe('#100 (100K)')
    expect(formatRank(8, 1000000)).toBe('#8 (1M)')
    expect(formatLeagueSize(1500000)).toBe('1.5M')
    expect(formatLeagueSize(11000000)).toBe('11M')
  })
})

describe('FPL summary layout', () => {
  it('keeps the grouped summary and chip slots from widening the page', () => {
    const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../styles.css'), 'utf8')
    expect(css).toMatch(/\.fpl-summary\{[^}]*min-width:0[^}]*max-width:100%/)
    expect(css).toMatch(/\.fpl-metrics\{[^}]*min-width:0[^}]*max-width:100%/)
    expect(css).toMatch(/\.fpl-metrics\{[^}]*grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/)
    expect(css).toMatch(/\.fpl-metrics\.is-pair\{[^}]*grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/)
    expect(css).toMatch(/\.fpl-metric\{[^}]*min-width:0[^}]*max-width:100%/)
    expect(css).toMatch(/\.chips-remaining\{[^}]*min-width:0[^}]*max-width:100%/)
    expect(css).toMatch(/\.chip-slots\{[^}]*minmax\(0,1fr\)/)
    expect(css).toMatch(/\.chip-slots\{[^}]*grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/)
    expect(css).toMatch(/\.chip-slots\{[^}]*grid-template-columns:repeat\(4,minmax\(0,1fr\)\)/)
    expect(css).toMatch(/\.fpl-metric \.v\{[^}]*clamp\(/)
    expect(css).toMatch(/\.page-tabs\{[^}]*flex-wrap:nowrap[^}]*min-width:0[^}]*max-width:100%[^}]*overflow-x:auto/)
    expect(css).toMatch(/\.page-tabs button\{[^}]*flex-shrink:0[^}]*white-space:nowrap/)
    expect(css).toMatch(/\.fpl-head\{[^}]*min-width:0[^}]*max-width:100%/)
    expect(css).toMatch(/\.fpl-head \.page-tabs\{[^}]*min-width:0[^}]*max-width:100%/)
    expect(css).toMatch(/\.fpl-main\{[^}]*min-width:0[^}]*max-width:1120px/)
  })
})

describe('FPL guest tabs', () => {
  it('leaves Overview and Standings open and locks the other sections', async () => {
    const user = userEvent.setup()
    const api = linkedApi(leagueId => alphaReport(leagueId))
    api.getProfile = vi.fn()
    renderAt('/fpl', <FplPage me={null} api={api} />)

    await user.type(screen.getByLabelText('Mini-league ID'), '590560')
    await user.click(screen.getByRole('button', { name: 'Preview mini-league' }))

    expect(await screen.findByText('GW 14')).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Overview' })).not.toHaveClass('locked')
    expect(screen.getByRole('tab', { name: 'Standings' })).not.toHaveClass('locked')
    expect(screen.getByRole('tab', { name: 'EO & Differentials' })).toHaveClass('ai', 'locked')
    expect(screen.getByRole('tab', { name: 'Rival Scout' })).toHaveClass('ai', 'locked')
    expect(screen.getByRole('tab', { name: 'Transfer & Chip Plan' })).toHaveClass('ai', 'locked')
    expect(screen.getByRole('tab', { name: 'Overview' })).not.toHaveClass('ai')
    expect(screen.getByRole('tab', { name: 'Standings' })).not.toHaveClass('ai')
    expect(screen.getByRole('note', { name: 'Tab colors' })).toHaveTextContent('Stats & Data')
    expect(screen.getByRole('note', { name: 'Tab colors' })).toHaveTextContent('AI Scout')

    await user.click(screen.getByRole('tab', { name: 'Standings' }))
    expect(screen.getByRole('table', { name: 'Mini-league standings' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'EO & Differentials' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('tab', { name: 'EO & Differentials' }))
    const locked = screen.getByRole('heading', { name: 'EO & Differentials' }).closest('section')
    expect(locked).toHaveTextContent('Sign in to unlock')
    expect(within(locked as HTMLElement).getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/signin')
    expect(screen.queryByText('Captain counts as 2× effective ownership. Triple Captain counts as 3×.')).not.toBeInTheDocument()

    await user.click(screen.getByRole('tab', { name: 'Rival Scout' }))
    expect(screen.getByRole('heading', { name: 'Rival Scout' }).closest('section')).toHaveTextContent('Sign in to unlock')
    await user.click(screen.getByRole('tab', { name: 'Transfer & Chip Plan' }))
    expect(screen.getByRole('heading', { name: 'Transfer & Chip Plan' }).closest('section')).toHaveTextContent('Sign in to unlock')
  })
})

function outsideReport(comparison = true): ScoutReport {
  const leader = standing({
    entry_id: 501,
    team_name: 'Town XI',
    manager_name: 'Alex',
    rank: 1,
    total_points: 1600,
    cushion_over_second: 100,
  })
  const chaser = standing({
    entry_id: 502,
    team_name: 'Second XI',
    manager_name: 'Blair',
    rank: 2,
    total_points: 1500,
    gap_to_first: 100,
  })
  const me = standing({
    entry_id: 6981430,
    team_name: 'Kalya19',
    manager_name: 'Kunal Ugale',
    rank: 0,
    total_points: 1400,
    gap_to_first: 200,
    is_my_team: true,
    in_league: false,
    captain_name: 'Salah',
    chips_remaining: ['wildcard', 'wildcard', 'freehit', '3xc'],
  })
  return {
    league: {
      id: 12,
      name: 'Ipswich Town',
      current_gw: 15,
      next_gw: 16,
      manager_count: 2,
      league_size: null,
      my_team_id: 6981430,
    },
    standings: [leader, chaser],
    my_team: {
      entry_id: 6981430,
      team_name: 'Kalya19',
      manager_name: 'Kunal Ugale',
      in_league: false,
      rank: null,
      total_points: 1400,
      gw_points: 55,
      gap_to_first: 200,
      captain_name: 'Salah',
      active_chip: null,
      chips_used: ['bboost'],
      chips_remaining: ['wildcard', 'wildcard', 'freehit', '3xc'],
    },
    effective_ownership: [
      scoutPlayer({
        id: 1,
        name: 'Salah',
        classification: 'shield',
        ownership_pct: 100,
        effective_ownership_pct: 150,
        owned_by_me: true,
        captained_by_me: true,
        form: 8.5,
        price: 14.5,
      }),
      scoutPlayer({
        id: 3,
        name: 'Haaland',
        team_short: 'MCI',
        position: 'FWD',
        classification: 'threat',
        ownership_pct: 50,
        effective_ownership_pct: 100,
        owned_by_me: false,
        form: 7.5,
        price: 15,
      }),
      scoutPlayer({
        id: 2,
        name: 'Palmer',
        team_short: 'CHE',
        classification: 'neutral',
        ownership_pct: 0,
        effective_ownership_pct: 0,
        owned_by_me: true,
        form: 9.1,
        price: 10.8,
      }),
    ],
    rival_comparison: comparison ? {
      my_team: me,
      rival_team: leader,
      points_gap: -200,
      shared_players: [salah],
      my_differentials: [palmer],
      rival_differentials: [haaland],
      captain_shield_vs_sword: {
        shield_pick: { id: salah.id, name: salah.name, form: salah.form, position: salah.position },
        sword_pick: { id: palmer.id, name: palmer.name, form: palmer.form, position: palmer.position },
        reasoning: 'You trail by 200. Palmer is the sword, the captaincy that can close the gap. Salah is the shield if you would rather limit the damage.',
      },
      fixture_swing: {
        gameweeks: [16, 17, 18],
        my_avg_fdr: 2,
        rival_avg_fdr: 4.5,
        advantage: 'mine',
        my_players: [{ ...palmer, avg_fdr: 2 }],
        rival_players: [{ ...haaland, avg_fdr: 4.5 }],
      },
    } : null,
    transfer_and_chip_plan: {
      recommendations: [
        'The gap to first is 200. Copying the template will not close it.',
        'A Wildcard is still available. Use it to rebuild around your differentials and the easier fixtures.',
        'Triple Captain is still available and your differentials have the easier run.',
        'Chips still available: wildcard, freehit, 3xc.',
      ],
    },
  }
}

describe('FPL team outside the mini-league', () => {
  function outsideApi(report: ScoutReport = outsideReport()): FplApi {
    return {
      getProfile: vi.fn(async () => ({
        linked: true,
        profile: {
          fpl_team_id: 6981430,
          team_name: 'Kalya19',
          manager_name: 'Kunal Ugale',
          pinned_league_ids: [12],
          overall_points: 1400,
          overall_rank: 250000,
          current_event: 15,
        },
        discovered_leagues: [{ id: 12, name: 'Ipswich Town', entry_rank: null, entry_last_rank: null, pinned: true }],
      })),
      putProfile: vi.fn(),
      getScout: vi.fn(async () => report),
      getStandings: vi.fn(),
    }
  }

  it('keeps rival scout, chips, and ownership when the linked team is not in league 12', async () => {
    const user = userEvent.setup()
    renderAt('/fpl', <FplPage me={demoMe('player')} api={outsideApi()} />)

    expect(await screen.findByText('GW 15')).toBeInTheDocument()
    expect(screen.getByText('Current GW')).toBeInTheDocument()
    expect(document.querySelector('.fpl-dock .dock-name')).toBeNull()
    expect(document.querySelector('.fpl-dock')).not.toHaveTextContent('managers')
    const head = document.querySelector('.fpl-head') as HTMLElement
    expect(within(head).getByRole('tab', { name: 'Overview' })).toBeInTheDocument()
    expect(within(head).getByRole('button', { name: '+ Add Mini-League ID' })).toBeInTheDocument()
    expect(within(head).getByRole('button', { name: 'Team ID / Settings' })).toBeInTheDocument()

    const summary = screen.getByRole('region', { name: 'Mini-league summary' })
    expect(within(summary).getByText('Current GW')).toBeInTheDocument()
    expect(within(summary).getByText('GW 15')).toBeInTheDocument()
    const rank = within(summary).getByText('Not in league').closest('.fpl-metric') as HTMLElement
    expect(rank).toHaveTextContent('—')
    expect(within(summary).queryByText('Gap to #1')).not.toBeInTheDocument()
    expect(within(summary).queryByText('Cushion over #2')).not.toBeInTheDocument()
    expect(within(summary).queryByText('200')).not.toBeInTheDocument()
    expect(summary.querySelector('.fpl-metrics')).toHaveClass('is-pair')
    expect(summary.querySelector('.fpl-metrics')?.children).toHaveLength(2)
    expect(within(summary).getByText('Chips Remaining')).toBeInTheDocument()
    const chips = document.querySelector('.chips-remaining') as HTMLElement
    expect(within(chips).getByText('Wildcard ×2')).toHaveClass('is-available')
    expect(within(chips).getByText('Free Hit')).toHaveClass('is-available')
    expect(within(chips).getByText('Triple Captain')).toHaveClass('is-available')
    expect(within(chips).getByText('Bench Boost')).toHaveClass('is-spent')
    await user.click(screen.getByRole('tab', { name: 'Standings' }))
    const table = screen.getByRole('table', { name: 'Mini-league standings' })
    expect(within(table).queryByText('My Team')).not.toBeInTheDocument()
    expect(within(table).queryByText('Kalya19')).not.toBeInTheDocument()

    await user.click(screen.getByRole('tab', { name: 'Rival Scout' }))
    const rivalPanel = document.getElementById('fpl-panel-rival') as HTMLElement
    expect(within(rivalPanel).queryByText(/Add your FPL team id/)).not.toBeInTheDocument()
    expect(within(rivalPanel).queryByText('Gap to #1')).not.toBeInTheDocument()
    expect(within(rivalPanel).queryByText('#0')).not.toBeInTheDocument()
    expect(within(rivalPanel).getByText('You trail by 200')).toBeInTheDocument()
    expect(within(rivalPanel).getByText('Kalya19')).toBeInTheDocument()
    expect(within(rivalPanel).getByText(/Kunal Ugale · Not in league/)).toBeInTheDocument()
    expect(within(rivalPanel).getByText('Town XI')).toBeInTheDocument()
    expect(within(rivalPanel).getByRole('button', { name: 'Shared core (1)' })).toBeInTheDocument()
    expect(screen.getAllByText('Salah').length).toBeGreaterThan(0)
    expect(screen.getByRole('heading', { name: 'My differentials' }).closest('section')).toHaveTextContent('Palmer')
    expect(screen.getByText('Your differentials have the easier run')).toBeInTheDocument()
    expect(screen.getByText('GW 16, 17, 18')).toBeInTheDocument()

    await user.click(screen.getByRole('tab', { name: 'EO & Differentials' }))
    const ownership = screen.getByRole('table', { name: 'Effective ownership' })
    const salah = within(ownership).getByText('Salah').closest('tr') as HTMLElement
    expect(within(salah).getByText('Owned')).toBeInTheDocument()
    expect(within(salah).getByText('Captained')).toBeInTheDocument()

    await user.click(screen.getByRole('tab', { name: 'Transfer & Chip Plan' }))
    const plan = screen.getByRole('heading', { name: 'Transfer & chip plan' }).closest('section') as HTMLElement
    expect(plan).toHaveTextContent('The gap to first is 200.')
    expect(plan).toHaveTextContent('Wildcard')
    expect(within(plan).getByText('Wildcard ×2')).toBeInTheDocument()
  })

  it('keeps Gap to #1 when the linked team is in the league', async () => {
    const report = outsideReport()
    report.my_team = report.my_team
      ? { ...report.my_team, in_league: true, rank: 4120, gap_to_first: 482 }
      : report.my_team
    renderAt('/fpl', <FplPage me={demoMe('player')} api={outsideApi(report)} />)

    const summary = await screen.findByRole('region', { name: 'Mini-league summary' })
    expect(within(summary).getByText('My Rank')).toBeInTheDocument()
    expect(within(summary).getByText('#4,120')).toBeInTheDocument()
    expect(within(summary).getByText('Gap to #1')).toBeInTheDocument()
    expect(within(summary).getByText('482')).toBeInTheDocument()
    expect(within(summary).queryByText('Not in league')).not.toBeInTheDocument()
    expect(summary.querySelector('.fpl-metrics')).not.toHaveClass('is-pair')
    expect(summary.querySelector('.fpl-metrics')?.children).toHaveLength(3)
  })

  it('does not ask a linked manager to add a team id when the rival scout is empty', async () => {
    const user = userEvent.setup()
    renderAt('/fpl', <FplPage me={demoMe('player')} api={outsideApi(outsideReport(false))} />)
    expect(await screen.findByText('Not in league')).toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: 'Rival Scout' }))
    expect(screen.getByText('No rival to compare in this mini-league.')).toBeInTheDocument()
    expect(screen.queryByText(/Add your FPL team id/)).not.toBeInTheDocument()
  })
})

describe('FPL dialog dismiss', () => {
  it('closes add and settings from the icon, escape, and the backdrop', async () => {
    const user = userEvent.setup()
    const api = linkedApi(leagueId => alphaReport(leagueId))
    renderAt('/fpl', <FplPage me={demoMe('player')} api={api} />)
    expect(await screen.findByLabelText('Mini-league')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '+ Add Mini-League ID' }))
    const add = screen.getByRole('dialog', { name: 'Add a mini-league' })
    const close = within(add).getByRole('button', { name: 'Close' })
    expect(close).toHaveClass('fpl-dialog-x')
    expect(close).not.toHaveClass('ghost')
    expect(close).not.toHaveClass('btn')
    await user.click(screen.getByLabelText('Mini-league ID'))
    expect(screen.getByRole('dialog', { name: 'Add a mini-league' })).toBeInTheDocument()
    fireEvent.click(add)
    expect(screen.getByRole('dialog', { name: 'Add a mini-league' })).toBeInTheDocument()
    await user.click(close)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '+ Add Mini-League ID' }))
    expect(screen.getByRole('dialog', { name: 'Add a mini-league' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '+ Add Mini-League ID' }))
    const reopened = screen.getByRole('dialog', { name: 'Add a mini-league' })
    fireEvent.click(reopened.parentElement as HTMLElement)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Team ID / Settings' }))
    const settings = screen.getByRole('dialog', { name: 'Team ID / Settings' })
    expect(within(settings).getByRole('button', { name: 'Close' })).toHaveClass('fpl-dialog-x')
    await user.click(screen.getByLabelText('FPL Team ID'))
    expect(screen.getByRole('dialog', { name: 'Team ID / Settings' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})

describe('FPL standings pagination', () => {
  const gamma = standing({
    entry_id: 404,
    team_name: 'Gamma FC',
    manager_name: 'Greta',
    rank: 51,
    total_points: 900,
    gap_to_first: null,
  })
  const deepMine = standing({
    entry_id: 6981430,
    team_name: 'Kunal XI',
    manager_name: 'Kunal Ugale',
    rank: 60,
    total_points: 800,
    is_my_team: false,
  })

  function pagedReport(leagueId: number): ScoutReport {
    const report = alphaReport(leagueId)
    report.standings_page = 1
    report.standings_has_next = leagueId === 590560
    report.standings_page_size = 50
    return report
  }

  function pagedApi() {
    const api = linkedApi(leagueId => pagedReport(leagueId))
    api.getStandings = vi.fn(async (leagueId: number, page = 1) => {
      if (page === 2) {
        return { league_id: leagueId, page, page_size: 50, has_next: true, standings: [gamma, deepMine] }
      }
      return {
        league_id: leagueId,
        page,
        page_size: 50,
        has_next: false,
        standings: [standing({
          entry_id: 505,
          team_name: 'Delta FC',
          manager_name: 'Drew',
          rank: 101,
          total_points: 400,
        })],
      }
    })
    return api
  }

  it('pages standings without reloading scout, caches pages, and keeps a later rival selected', async () => {
    const user = userEvent.setup()
    const api = pagedApi()
    renderAt('/fpl', <FplPage me={demoMe('player')} api={api} />)
    expect(await screen.findByText('GW 14')).toBeInTheDocument()
    const scoutCalls = vi.mocked(api.getScout).mock.calls.length

    await user.click(screen.getByRole('tab', { name: 'Standings' }))
    const pager = screen.getByRole('navigation', { name: 'Standings pages' })
    expect(within(pager).getByRole('button', { name: 'Previous' })).toBeDisabled()
    expect(within(pager).getByRole('button', { name: 'Next' })).toBeEnabled()
    expect(within(pager).getByText('Page 1')).toBeInTheDocument()
    expect(within(pager).getByText('1\u20133')).toBeInTheDocument()

    await user.click(within(pager).getByRole('button', { name: 'Next' }))
    expect(await screen.findByRole('button', { name: 'Gamma FC' })).toBeInTheDocument()
    expect(api.getStandings).toHaveBeenCalledTimes(1)
    expect(api.getStandings).toHaveBeenCalledWith(590560, 2)
    expect(api.getScout).toHaveBeenCalledTimes(scoutCalls)
    const table = screen.getByRole('table', { name: 'Mini-league standings' })
    const mine = within(table).getByText('Kunal XI').closest('tr')
    expect(mine).toHaveClass('fpl-mine')
    expect(within(mine as HTMLElement).getByText('My Team')).toBeInTheDocument()
    expect(within(mine as HTMLElement).queryByRole('button')).not.toBeInTheDocument()
    expect(within(pager).getByText('Page 2')).toBeInTheDocument()
    expect(within(pager).getByText('51\u201352')).toBeInTheDocument()

    await user.click(within(table).getByRole('button', { name: 'Gamma FC' }))
    expect(screen.getByRole('tab', { name: 'Rival Scout' })).toHaveAttribute('aria-selected', 'true')
    const rival = screen.getByLabelText('Manager / Rival')
    expect(rival).toHaveValue('404')
    expect(within(rival).getByRole('option', { name: /Gamma FC/ })).toBeInTheDocument()
    expect(api.getScout).toHaveBeenLastCalledWith(590560, { rivalTeamId: 404 })

    await user.click(screen.getByRole('tab', { name: 'Standings' }))
    await user.click(screen.getByRole('button', { name: 'Previous' }))
    expect(await screen.findByRole('button', { name: 'Alpha FC' })).toBeInTheDocument()
    expect(api.getStandings).toHaveBeenCalledTimes(1)
    await user.click(screen.getByRole('button', { name: 'Next' }))
    expect(await screen.findByRole('button', { name: 'Gamma FC' })).toBeInTheDocument()
    expect(api.getStandings).toHaveBeenCalledTimes(1)

    await user.selectOptions(screen.getByLabelText('Mini-league'), '111')
    await screen.findByRole('tab', { name: 'Standings' })
    expect(vi.mocked(api.getScout).mock.calls.some(call => call[0] === 111)).toBe(true)
    expect(screen.getByText('Page 1')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Gamma FC' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled()
    expect(api.getStandings).toHaveBeenCalledTimes(1)

    await user.selectOptions(screen.getByLabelText('Mini-league'), '590560')
    await user.click(await screen.findByRole('tab', { name: 'Standings' }))
    await user.click(screen.getByRole('button', { name: 'Next' }))
    expect(await screen.findByRole('button', { name: 'Gamma FC' })).toBeInTheDocument()
    expect(api.getStandings).toHaveBeenCalledTimes(1)
  })

  it('shows a loading status, then an inline error, without leaving page 1', async () => {
    const user = userEvent.setup()
    let rejectPage: (error: Error) => void = () => {}
    const api = linkedApi(leagueId => pagedReport(leagueId))
    api.getStandings = vi.fn(() => new Promise<never>((_resolve, reject) => {
      rejectPage = reject
    }))
    renderAt('/fpl', <FplPage me={demoMe('player')} api={api} />)
    expect(await screen.findByText('GW 14')).toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: 'Standings' }))
    await user.click(screen.getByRole('button', { name: 'Next' }))
    expect(screen.getByRole('status')).toHaveTextContent('Loading page 2')
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Alpha FC' })).toBeInTheDocument()
    rejectPage(new ApiError(502, 'fpl_unavailable'))
    const table = await screen.findByRole('table', { name: 'Mini-league standings' })
    const card = table.closest('section') as HTMLElement
    expect(await within(card).findByRole('alert')).toHaveTextContent('Fantasy Premier League is unavailable right now. Try again shortly.')
    expect(within(card).getByRole('button', { name: 'Alpha FC' })).toBeInTheDocument()
    expect(within(card).getByText('Page 1')).toBeInTheDocument()
    expect(within(card).getByRole('button', { name: 'Next' })).toBeEnabled()
    expect(api.getScout).toHaveBeenCalledTimes(1)
  })

  it('keeps the standings pager from widening the page', () => {
    const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../styles.css'), 'utf8')
    expect(css).toMatch(/\.fpl-pager\{[^}]*min-width:0[^}]*max-width:100%/)
    expect(css).toMatch(/\.fpl-pager-label\{[^}]*min-width:0[^}]*overflow:hidden/)
    expect(css).toMatch(/\.fpl-standings\{[^}]*min-width:0[^}]*max-width:100%/)
  })
})
