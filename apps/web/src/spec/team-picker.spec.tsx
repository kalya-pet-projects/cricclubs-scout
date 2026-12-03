import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { createApi } from '../api/client'
import type { TeamSummary } from '../api/types'
import { TeamPicker } from '../components/TeamPicker'
import { ScoutingPage } from '../pages/ScoutingPage'

function names(): string[] {
  const list = screen.getByRole('listbox', { name: 'Teams' })
  return [...list.querySelectorAll('[role="option"]')].map(option => option.getAttribute('aria-label') ?? '')
}

describe('type-to-search team picker', () => {
  it('filters My Team and Opponents, then restores the selected team', async () => {
    const user = userEvent.setup()
    render(
      <MemoryRouter>
        <ScoutingPage api={createApi({ demo: true, persona: 'player' })} />
      </MemoryRouter>,
    )
    const team = await screen.findByRole('combobox', { name: 'Team' })
    expect(team).toHaveValue('Vodoo Rangers')
    expect(team).toHaveAttribute('aria-expanded', 'false')
    expect(team).toHaveAttribute('aria-controls', 'team-list')

    await user.click(team)
    expect(team).toHaveValue('')
    expect(team).toHaveAttribute('aria-expanded', 'true')
    expect(within(screen.getByRole('group', { name: 'My Team' })).getByRole('option', { name: 'Bay Area Falcons' })).toBeInTheDocument()
    expect(within(screen.getByRole('group', { name: 'Opponents' })).getByRole('option', { name: 'Vodoo Rangers' })).toBeInTheDocument()
    const falcons = screen.getByRole('option', { name: 'Bay Area Falcons' })
    expect(falcons.querySelector('img')).toHaveAttribute('src', expect.stringContaining('teamLogos'))

    await user.type(team, 'baf')
    expect(names()).toEqual(['Bay Area Falcons'])
    await user.clear(team)
    await user.type(team, 'vOd')
    expect(names()).toEqual(['Vodoo Rangers'])
    await user.clear(team)
    await user.type(team, 'zzzz')
    expect(screen.getByRole('status')).toHaveTextContent('No teams match')
    expect(names()).toEqual([])

    await user.keyboard('{Escape}')
    expect(team).toHaveValue('Vodoo Rangers')
    expect(team).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'How to Beat Them' })).toBeInTheDocument()

    await user.click(team)
    await user.type(team, 'bay')
    expect(names()).toEqual(['Bay Area Falcons'])
    await user.tab()
    expect(team).toHaveValue('Vodoo Rangers')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'How to Beat Them' })).toBeInTheDocument()
  })

  it('chooses a team with the keyboard or a click', async () => {
    const user = userEvent.setup()
    render(
      <MemoryRouter>
        <ScoutingPage api={createApi({ demo: true, persona: 'player' })} />
      </MemoryRouter>,
    )
    const team = await screen.findByRole('combobox', { name: 'Team' })
    await user.click(team)
    await user.keyboard('{ArrowUp}{Enter}')
    expect(team).toHaveValue('Bay Area Falcons')
    expect(await screen.findByRole('tab', { name: 'Our Strength' })).toBeInTheDocument()
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()

    await user.click(team)
    await user.click(screen.getByRole('option', { name: 'Vodoo Rangers' }))
    expect(team).toHaveValue('Vodoo Rangers')
    expect(await screen.findByRole('tab', { name: 'How to Beat Them' })).toBeInTheDocument()
  })

  it('filters a long opponent list and follows a league change', async () => {
    const user = userEvent.setup()
    const mine = squad('mine', 'home', 'Home Side')
    const opponents = Array.from({ length: 40 }, (_, index) => squad('opponent', `opp-${index}`, `Opponent ${String(index + 1).padStart(2, '0')}`))
    const nextMine = squad('mine', 'away', 'Away Side')
    const nextOpponents = [squad('opponent', 'breakers', 'Bay Breakers'), squad('opponent', 'harbor', 'Harbor Hawks')]

    function Harness() {
      const [league, setLeague] = useState<'home' | 'away'>('home')
      const teams = league === 'home' ? [mine, ...opponents] : [nextMine, ...nextOpponents]
      const [value, setValue] = useState(mine.id)
      return (
        <>
          <button type="button" onClick={() => { setLeague('away'); setValue(nextMine.id) }}>Switch league</button>
          <TeamPicker teams={teams} value={value} onChange={setValue} />
        </>
      )
    }

    render(<Harness />)
    const team = screen.getByRole('combobox', { name: 'Team' })
    expect(team).toHaveValue('Home Side')
    await user.click(team)
    expect(screen.getAllByRole('option')).toHaveLength(41)
    await user.type(team, 'opponent 07')
    expect(names()).toEqual(['Opponent 07'])
    await user.keyboard('{Enter}')
    expect(team).toHaveValue('Opponent 07')

    await user.click(screen.getByRole('button', { name: 'Switch league' }))
    expect(team).toHaveValue('Away Side')
    await user.click(team)
    expect(names()).toEqual(['Away Side', 'Bay Breakers', 'Harbor Hawks'])
    await user.type(team, 'bay')
    expect(names()).toEqual(['Bay Breakers'])
    expect(screen.queryByRole('option', { name: 'Home Side' })).not.toBeInTheDocument()
  })
})

function squad(group: 'mine' | 'opponent', id: string, name: string): TeamSummary {
  const mine = group === 'mine'
  return {
    id,
    name,
    logo: null,
    league_id: 'lg',
    league_name: 'League',
    view: mine ? 'self' : 'opponent',
    group,
    is_tagged: mine,
    next_opponent: false,
  }
}
