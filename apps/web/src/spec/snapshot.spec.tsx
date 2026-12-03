import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import type { Api, Me } from '../api/types'
import { normalizeDossier } from '../api/live'
import { mapOverview, mapResults } from '../api/snapshot'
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
    expect(dossier.overview.avg_conceded).toBe('131.5')
    expect(dossier.overview.form.map(item => item.code)).toEqual(['W', 'FW', 'L', 'FL', 'T', 'W'])
    expect(dossier.overview.matchups).toEqual([
      { label: 'Batting first', won: 5, played: 7 },
      { label: 'Chasing', won: 3, played: 5 },
      { label: 'Won toss', won: 4, played: 6 },
      { label: 'Lost toss', won: 4, played: 5 },
    ])
    expect(dossier.overview.summary).toBe('8–3 record. Pradeep Rajagopal leads the runs (286), Rajesh Movva the wickets (11).')
    expect(dossier.overview.notes).toEqual([
      'Win rate batting first 71% vs chasing 60% — stronger setting a total.',
      'Toss winners choose to bowl (4/6).',
      'After winning the toss the record is 4/6; after losing it, 4/5.',
      'Extras conceded: 48 across 10 bowling innings (4.8 a match).',
      'Pradeep Rajagopal and Sumant S make 94% of bat runs — get them early.',
    ])
    expect(dossier.overview.notes.join(' ')).not.toMatch(/1640 runs scored/)
    expect(dossier.overview.summary).not.toMatch(/extras conceded/)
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
    expect(dossier.results.find(match => match.id === 'final-gold')).toMatchObject({
      scorecard_url: 'https://cricclubs.com/nacltennisballcricket/fullScorecard.do?matchId=9001&clubId=27594',
      batted_first: true,
      opponent_logo: null,
      innings: [
        { team: 'Chhavas', logo: 'https://media.cricclubs.com/documentsRep/teamLogos/chhavas.png', runs: 164, wickets: 6, overs: '20' },
        { team: 'Deccan Chargers', logo: null, runs: 146, wickets: 10, overs: '18.4' },
      ],
    })
    expect(dossier.results.find(match => match.id === 'forfeit-win')).toMatchObject({ outcome: 'W', forfeit: true, innings: [] })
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
      requested_fpl_team_id: null,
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
      async getCricketClaims() { return { claims: [], disputes: [] } },
      async claimTeam() { throw new Error('unused') },
      async reportFakeClaim() { throw new Error('unused') },
      async getCricketLeagueRequests() { return { requests: [] } },
      async requestNewLeague() { throw new Error('unused') },
      async adminListEscalations() { return [] },
      async adminResolveEscalation() { throw new Error('unused') },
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
    expect(screen.getByText(/8–3 record\. Pradeep Rajagopal leads the runs \(286\)/)).toBeInTheDocument()
    expect(screen.getByText(/stronger setting a total/)).toBeInTheDocument()
    expect(screen.getByText(/Toss winners choose to bowl/)).toBeInTheDocument()
    expect(screen.getByText('Won toss')).toBeInTheDocument()
    expect(screen.getByText('Lost toss')).toBeInTheDocument()
    expect(screen.queryByText(/1640 runs scored/)).not.toBeInTheDocument()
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
    const scorecard = screen.getByRole('link', { name: 'Scorecard' })
    expect(scorecard).toHaveAttribute('href', 'https://cricclubs.com/nacltennisballcricket/fullScorecard.do?matchId=9001&clubId=27594')
    expect(scorecard).toHaveAttribute('target', '_blank')
    const board = scorecard.closest('.res')
    expect(board?.querySelector('.res-side.is-win .res-name')?.textContent).toBe('Chhavas')
    expect(board?.querySelector('.res-side.is-lose .res-name')?.textContent).toBe('Deccan Chargers')
    const winLogo = board?.querySelector('.res-side.is-win img.res-logo')
    expect(winLogo).toBeInstanceOf(HTMLImageElement)
    if (!(winLogo instanceof HTMLImageElement)) throw new Error('missing innings logo')
    expect(winLogo).toHaveAttribute('src', 'https://media.cricclubs.com/documentsRep/teamLogos/chhavas.png')
    expect(screen.getAllByText('Forfeit – no play').length).toBeGreaterThan(0)
  })
})

describe('overview and results mapping', () => {
  it('averages opponent runs conceded instead of extras', () => {
    const mapped = mapOverview({
      matches: 4,
      wins: 3,
      losses: 1,
      batting_first: { played: 2, won: 2, rate: 1 },
      chasing: { played: 2, won: 1, rate: 0.5 },
      toss: { won: 2, lost: 2, chose_bat: 0, chose_bowl: 2 },
      won_toss: { played: 2, won: 2, rate: 1 },
      lost_toss: { played: 2, won: 1, rate: 0.5 },
      runs_scored: 400,
      wickets_lost: 20,
      extras_conceded: 16,
      runs_conceded: 360,
      bowling_innings: 4,
      form: ['W', 'L'],
    }, [
      { name: 'Asha', batting: { runs: 80 }, bowling: { wickets: 0 } },
      { name: 'Bina', batting: { runs: 40 }, bowling: { wickets: 3 } },
      { name: 'Cara', batting: { runs: 20 }, bowling: { wickets: 1 } },
    ])
    expect(mapped.avg_conceded).toBe('90')
    expect(mapped.matchups).toEqual([
      { label: 'Batting first', won: 2, played: 2 },
      { label: 'Chasing', won: 1, played: 2 },
      { label: 'Won toss', won: 2, played: 2 },
      { label: 'Lost toss', won: 1, played: 2 },
    ])
    expect(mapped.summary).toBe('3–1 record. Asha leads the runs (80), Bina the wickets (3).')
    expect(mapped.notes).toEqual([
      'Win rate batting first 100% vs chasing 50% — stronger setting a total.',
      'Toss winners choose to bowl (2/2).',
      'After winning the toss the record is 2/2; after losing it, 1/2.',
      'Extras conceded: 16 across 4 bowling innings (4 a match).',
      'Asha and Bina make 86% of bat runs — get them early.',
    ])
    expect(mapped.notes.join(' ')).not.toMatch(/400 runs scored/)
    expect(mapped.summary).not.toMatch(/wickets lost/)
  })

  it('falls back to a precomputed average and shows a dash with no bowling innings', () => {
    expect(mapOverview({ matches: 1, wins: 1, losses: 0, avg_runs_conceded: 111.2 }).avg_conceded).toBe('111.2')
    expect(mapOverview({
      matches: 1,
      wins: 0,
      losses: 0,
      bowling_innings: 0,
      runs_conceded: 0,
      extras_conceded: 9,
      avg_runs_conceded: 50,
    }).avg_conceded).toBe('–')
  })

  it('keeps innings logos, wickets, and the scorecard link', () => {
    const [row] = mapResults([{
      match_id: 'm1',
      mark: 'W',
      outcome: 'W',
      result: 'Won by 4 wickets',
      date: '2026-05-01',
      opponent: 'Monks',
      opponent_logo: '  ',
      forfeit: false,
      batted_first: false,
      scorecard_url: 'https://cricclubs.com/SrcaUsa/fullScorecard.do?matchId=4263&clubId=3899',
      innings: [
        { team: 'Monks', logo: null, runs: 90, wkts: 8, overs: 18 },
        { team: 'Chhavas', logo: ' https://media.cricclubs.com/logo.png ', runs: 91, wickets: 6, overs: '16.2' },
      ],
    }])
    expect(row.opponent_logo).toBeNull()
    expect(row.batted_first).toBe(false)
    expect(row.scorecard_url).toBe('https://cricclubs.com/SrcaUsa/fullScorecard.do?matchId=4263&clubId=3899')
    expect(row.innings).toEqual([
      { team: 'Monks', logo: null, runs: 90, wickets: 8, overs: '18' },
      { team: 'Chhavas', logo: 'https://media.cricclubs.com/logo.png', runs: 91, wickets: 6, overs: '16.2' },
    ])
  })
})
