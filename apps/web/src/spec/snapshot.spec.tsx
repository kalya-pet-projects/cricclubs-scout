import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import type { Api, Me } from '../api/types'
import { normalizeDossier } from '../api/live'
import { BEAT_AREAS } from '../lib/tabs'
import { ScoutingPage } from '../pages/ScoutingPage'
import { opponentEnvelope, selfEnvelope } from './fixtures/chhavas-snapshot'

function owns(value: unknown, key: string): boolean {
  if (Array.isArray(value)) return value.some(item => owns(item, key))
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>
    if (Object.hasOwn(record, key)) return true
    return Object.values(record).some(item => owns(item, key))
  }
  return false
}

describe('snapshot dossier contract', () => {
  it('maps an opponent snapshot into the UI dossier', () => {
    const dossier = normalizeDossier(opponentEnvelope(), 'chhavas')
    expect(dossier.view).toBe('opponent')
    expect(dossier.team).toMatchObject({ id: 'chhavas', name: 'Chhavas', league_id: 'lg-ddcl', logo: null })
    expect(dossier.team.name).not.toBe('Team')
    expect(dossier.period).toEqual({ id: 'last5', label: 'Last 5' })
    expect(dossier.periods.map(period => period.label)).toEqual([
      'Last 5',
      'DDCL Fall 2026',
      'DDCL Summer 26',
      'DDCL Spring 2026',
    ])
    expect(dossier.periods.some(period => /both/i.test(period.id) || /both/i.test(period.label))).toBe(false)
    expect(dossier.match_count).toBe(12)
    expect(dossier.overview.record_w).toBe(8)
    expect(dossier.overview.record_l).toBe(3)
    expect(dossier.overview.win_rate).not.toBe('–')
    expect(dossier.overview.win_rate).not.toBe('0%')
    expect(dossier.overview.avg_score).not.toBe('–')
    expect(dossier.overview.form.map(item => item.code)).toEqual(['W', 'FW', 'L', 'FL', 'T', 'W'])
    expect(dossier.overview.matchups.map(row => row.label)).toEqual(['Batting first', 'Chasing'])
    expect(dossier.players.batters[0]?.name).toBe('Pradeep Rajagopal')
    expect(dossier.players.batters[0]?.form).toBe('hot')
    expect(dossier.players.bowlers.map(player => player.name)).toContain('Rajesh Movva')
    expect(dossier.players.bowlers.find(player => player.name === 'Jithendra Motupalli')?.form).toBe('cold')
    expect(dossier.players.economical[0]?.name).toBe('Rajesh Movva')
    expect(dossier.players.slow.map(row => row.name)).toContain('Sumant S')
    expect(dossier.players.expensive.map(row => row.name)).toContain('Jithendra Motupalli')
    expect(dossier.players.fielders.map(row => row.name)).toContain('Mani Janakiraman')
    expect(dossier.players.low.length).toBeGreaterThan(0)
    expect(dossier.stats.batting.rows.find(row => row.name === 'Pradeep Rajagopal')?.cells.runs).toBe('286')
    expect(dossier.stats.bowling.rows.find(row => row.name === 'Rajesh Movva')?.cells.wickets).toBe('11')
    expect(dossier.stats.total.rows.find(row => row.name === 'Pradeep Rajagopal')?.cells.total).toBe('340')
    expect(dossier.results.find(match => match.id === 'forfeit-win')).toMatchObject({ outcome: 'W', forfeit: true })
    expect(dossier.results.find(match => match.id === 'forfeit-loss')).toMatchObject({ outcome: 'L', forfeit: true })
    expect(dossier.results.find(match => match.id === 'final-gold')?.final_badge).toBe('Gold Cup')
    expect(dossier.results.find(match => match.id === 'silver-final')?.final_badge).toBe('Silver Cup')
    expect(dossier.grounds.favourite.map(ground => ground.name)).toContain('Dublin Sports Ground')
    expect(dossier.grounds.favourite.find(ground => ground.name === 'Practice Nets')?.thin).toBe(true)
    expect(dossier.grounds.jinxed.map(ground => ground.name)).toContain('Fallon')
    expect(dossier.how_to_beat?.areas.map(area => area.title)).toEqual([...BEAT_AREAS])
    expect(dossier.how_to_beat?.areas.find(area => area.title === 'Surprise packages')).toMatchObject({
      thin: true,
      body: expect.stringMatching(/Limited data/),
    })
    expect(dossier.strength).toBeUndefined()
    expect(dossier.weakness).toBeUndefined()
    expect(dossier.prepare).toBeUndefined()
    expect(owns(dossier, 'our_strength')).toBe(false)
    expect(owns(dossier, 'our_weakness')).toBe(false)
    expect(owns(dossier, 'prepare_next_match')).toBe(false)
  })

  it('maps a self snapshot and never keeps how to beat them', () => {
    const dossier = normalizeDossier(selfEnvelope(), 'chhavas')
    expect(dossier.view).toBe('self')
    expect(dossier.team.name).toBe('Chhavas')
    expect(dossier.how_to_beat).toBeUndefined()
    expect(owns(dossier, 'how_to_beat_them')).toBe(false)
    expect(dossier.strength?.lead).toMatch(/Winning lever/)
    expect(dossier.strength?.points.length).toBeGreaterThan(0)
    expect(dossier.weakness?.lead).toMatch(/Sumant S/)
    expect(dossier.weakness?.points.some(point => /chase/i.test(point))).toBe(true)
    expect(dossier.weakness?.players.map(player => player.name)).toContain('Sumant S')
    expect(dossier.prepare?.opponent).toBe('Vodoo Rangers')
    expect(dossier.prepare?.when).toBe('2026-11-02')
    expect(dossier.prepare?.toss).toMatch(/Win the toss and bowl/)
    expect(dossier.prepare?.threats.some(item => item.includes('Pradeep Rajagopal'))).toBe(true)
    expect(dossier.prepare?.checklist.some(item => item.includes('Sumant S'))).toBe(true)
    expect(dossier.periods.some(period => /both/i.test(period.label))).toBe(false)
  })

  it('renders the real team, record, seasons, forfeits, and the opponent-only tab', async () => {
    const user = userEvent.setup()
    const me: Me = {
      id: 'player-1',
      email: 'kunal@example.com',
      role: 'player',
      status: 'approved',
      requested_name: 'Kunal',
      requested_league: 'DDCL',
      requested_team: 'Chhavas',
      grants: [{
        id: 'g1',
        league_id: 'lg-ddcl',
        league_name: 'DDCL',
        team_id: 'chhavas',
        team_name: 'Chhavas',
        is_tagged: false,
        scope: 'team',
      }],
    }
    const api: Api = {
      async getMe() { return me },
      async patchRequest() { return me },
      async getLeagues() { return [] },
      async getTeams() {
        return [{
          id: 'chhavas',
          name: 'Chhavas',
          logo: null,
          league_id: 'lg-ddcl',
          league_name: 'DDCL',
          view: 'opponent',
          group: 'opponent',
          is_tagged: false,
          next_opponent: true,
        }]
      },
      async getDossier() { return normalizeDossier(opponentEnvelope(), 'chhavas') },
      async adminList() { return { pending: [], active: [] } },
      async adminApprove() { return me },
      async adminGrants() { return me },
      async adminRevoke() { return me },
      async adminCreateLeague() {
        return { id: 'lg-ddcl', name: 'DDCL', code: 'DDCL', cc_code: 'DDCL', cc_league_id: '1' }
      },
    }
    render(
      <MemoryRouter>
        <ScoutingPage api={api} me={me} />
      </MemoryRouter>,
    )
    const dock = await screen.findByText((_, element) => element?.className === 'dock-sub')
    expect(dock.textContent).toContain('Opponent')
    expect(dock.textContent).toContain('Last 5')
    expect(dock.textContent).toContain('12 matches')
    expect(screen.getAllByText('Chhavas').length).toBeGreaterThan(0)
    expect(screen.getAllByText(/1640 runs scored/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/2 forfeits/).length).toBeGreaterThan(0)
    const period = screen.getByLabelText('Period')
    const labels = [...(period as HTMLSelectElement).options].map(option => option.textContent)
    expect(labels).toEqual(['Last 5', 'DDCL Fall 2026', 'DDCL Summer 26', 'DDCL Spring 2026'])
    expect(screen.getByText((_, element) => element?.className === 'g' && element.textContent === '8')).toBeInTheDocument()
    expect(screen.getByText((_, element) => element?.className === 'r' && element.textContent === '3')).toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'Our Strength' })).not.toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'Our Weakness' })).not.toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'Prepare Next Match' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: 'How to Beat Them' }))
    for (const title of BEAT_AREAS) expect(screen.getByRole('heading', { name: title })).toBeInTheDocument()
    expect(screen.getAllByText(/Limited data/i).length).toBeGreaterThan(0)
    await user.click(screen.getByRole('tab', { name: 'Players' }))
    expect(screen.getAllByText('Hot').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Cold').length).toBeGreaterThan(0)
    await user.click(screen.getByRole('tab', { name: 'Results' }))
    expect(screen.getByText('FW')).toBeInTheDocument()
    expect(screen.getByText('FL')).toBeInTheDocument()
    expect(screen.getByText('Gold Cup')).toBeInTheDocument()
    expect(screen.getByText('Silver Cup')).toBeInTheDocument()
  })
})
