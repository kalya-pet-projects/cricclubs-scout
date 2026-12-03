import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { mapOverview } from '../api/snapshot'
import type { Dossier, StatTable } from '../api/types'
import { ReportView } from '../components/ReportView'

function table(): StatTable {
  return { columns: [], rows: [], note: '' }
}

function dossier(standings: unknown, periodLabel = 'Last 5'): Dossier {
  return {
    view: 'opponent',
    team: {
      id: 'dsk',
      name: 'Dublin Super Kings',
      logo: null,
      league_id: 'ddcl',
      league_name: 'DDCL',
      league_code: 'DDCL',
    },
    period: { id: 'last5', label: periodLabel },
    periods: [{ id: 'last5', label: 'Last 5' }],
    match_count: 10,
    scan_line: '',
    overview: mapOverview({
      matches: 10,
      wins: 8,
      losses: 2,
      ties: 0,
      no_results: 0,
      forfeits: 0,
      win_rate: 0.8,
      batting_first: { played: 4, won: 3 },
      chasing: { played: 6, won: 5 },
      toss: { won: 6, lost: 4, chose_bat: 2, chose_bowl: 4 },
      runs_scored: 1400,
      wickets_lost: 60,
      extras_conceded: 30,
      form: ['W', 'L'],
      standings,
    }),
    players: {
      batters: [],
      bowlers: [],
      economical: [],
      fielders: [],
      slow: [],
      expensive: [],
      low: [],
      qualifier_note: '',
    },
    stats: { batting: table(), bowling: table(), fielding: table(), total: table() },
    results: [],
    grounds: { favourite: [], jinxed: [] },
  }
}

describe('standings mapping', () => {
  it('maps an already formatted winner and leaves a missing table null', () => {
    const winner = mapOverview({
      matches: 10,
      wins: 8,
      losses: 2,
      standings: {
        position: '1st of 9 · Group B',
        played: 10,
        won: 8,
        lost: 2,
        nr: 0,
        points: 16,
        nrr: '+1.2809',
        playoff: 'Winner – Gold Cup',
        playoff_muted: false,
        series: 'DDCL Fall 2026',
      },
    })
    expect(winner.standings).toEqual({
      position: '1st of 9 · Group B',
      played: 10,
      won: 8,
      lost: 2,
      nr: 0,
      points: 16,
      nrr: '+1.2809',
      playoff: 'Winner – Gold Cup',
      playoff_muted: false,
      series: 'DDCL Fall 2026',
    })
    expect(mapOverview({ matches: 1, wins: 0, losses: 1 }).standings).toBeNull()
    expect(mapOverview({ matches: 1, wins: 0, losses: 1, standings: null }).standings).toBeNull()
  })

  it('formats numeric rows for runner-up, did not qualify, and a null NRR', () => {
    const runner = mapOverview({
      matches: 9,
      wins: 5,
      losses: 4,
      standings: {
        position: 2,
        of: 8,
        group: '',
        played: 9,
        won: 5,
        lost: 4,
        nr: 0,
        points: 10,
        nrr: -0.31,
        playoff: 'Runner-up – Silver Cup',
        playoff_muted: false,
        series: 'DDCL Spring 2026',
      },
    })
    expect(runner.standings).toEqual({
      position: '2nd of 8',
      played: 9,
      won: 5,
      lost: 4,
      nr: 0,
      points: 10,
      nrr: '-0.31',
      playoff: 'Runner-up – Silver Cup',
      playoff_muted: false,
      series: 'DDCL Spring 2026',
    })

    const missed = mapOverview({
      matches: 7,
      wins: 2,
      losses: 4,
      standings: {
        position: 11,
        of: 16,
        group: 'Group A',
        played: 7,
        won: 2,
        lost: 4,
        nr: 1,
        points: 5,
        nrr: 1.425,
        playoff: { text: 'Did not qualify', muted: true },
        series: 'DDCL Fall 2025',
      },
    })
    expect(missed.standings).toMatchObject({
      position: '11th of 16 · Group A',
      nrr: '+1.425',
      playoff: 'Did not qualify',
      playoff_muted: true,
      series: 'DDCL Fall 2025',
    })

    const blank = mapOverview({
      matches: 1,
      wins: 0,
      losses: 0,
      standings: {
        position: 13,
        of: 16,
        played: 0,
        won: 0,
        lost: 0,
        nr: 0,
        points: 0,
        nrr: null,
        playoff: null,
        series: 'Winter 2026-27',
      },
    })
    expect(blank.standings).toMatchObject({
      position: '13th of 16',
      nrr: '–',
      playoff: null,
      playoff_muted: false,
    })

    const twentyFirst = mapOverview({
      matches: 1,
      wins: 1,
      losses: 0,
      standings: {
        position: 21,
        of: 22,
        group: 'Plate',
        played: 1,
        won: 1,
        lost: 0,
        nr: 0,
        points: 2,
        nrr: 0,
        playoff: null,
        series: 'Plate',
      },
    })
    expect(twentyFirst.standings?.position).toBe('21st of 22 · Plate')
    expect(twentyFirst.standings?.nrr).toBe('0')
  })
})

describe('standings card', () => {
  it('renders the winner and a muted did-not-qualify finish', () => {
    const winner = dossier({
      position: '1st of 9 · Group B',
      played: 10,
      won: 8,
      lost: 2,
      nr: 0,
      points: 16,
      nrr: '+1.2809',
      playoff: 'Winner – Gold Cup',
      playoff_muted: false,
      series: 'DDCL Fall 2026',
    })
    const { unmount } = render(<ReportView dossier={winner} tab="overview" />)
    expect(screen.getByRole('heading', { name: 'Standings' })).toBeInTheDocument()
    expect(screen.getByText('1st of 9 · Group B')).toBeInTheDocument()
    expect(screen.getByText('+1.2809')).toBeInTheDocument()
    expect(screen.getByText('Winner – Gold Cup')).toBeInTheDocument()
    expect(screen.getByText('Winner – Gold Cup')).not.toHaveClass('muted')
    expect(screen.getByText('DDCL Fall 2026')).toBeInTheDocument()
    unmount()

    const missed = dossier({
      position: 12,
      of: 16,
      group: 'League Points Table',
      played: 7,
      won: 0,
      lost: 7,
      nr: 0,
      points: 0,
      nrr: null,
      playoff: { text: 'Did not qualify', muted: true },
      series: 'DDCL Fall 2025',
    })
    render(<ReportView dossier={missed} tab="overview" />)
    const card = screen.getByRole('heading', { name: 'Standings' }).closest('section')
    expect(card).not.toBeNull()
    const standings = within(card as HTMLElement)
    expect(standings.getByText('12th of 16 · League Points Table')).toBeInTheDocument()
    expect(standings.getByText('–')).toBeInTheDocument()
    expect(standings.getByText('Did not qualify')).toHaveClass('st-po', 'muted')
  })

  it('omits the standings card when the team has no row', () => {
    render(<ReportView dossier={dossier(null)} tab="overview" />)
    expect(screen.queryByRole('heading', { name: 'Standings' })).not.toBeInTheDocument()
  })
})
