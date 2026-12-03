import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { createApi, type Api } from '../api/client'
import { ScoutingPage } from '../pages/ScoutingPage'

describe('admin scouting without explicit grants', () => {
  it('loads leagues with getLeagues when grants is empty', async () => {
    const api = createApi({ demo: true, persona: 'admin' })
    const me = { ...(await api.getMe()), grants: [] }
    const calls: string[] = []
    const wrapped: Api = {
      ...api,
      async getLeagues() {
        calls.push('leagues')
        return api.getLeagues()
      },
      async getTeams(leagueId) {
        calls.push(`teams:${leagueId}`)
        return api.getTeams(leagueId)
      },
    }

    render(
      <MemoryRouter>
        <ScoutingPage api={wrapped} me={me} />
      </MemoryRouter>,
    )

    const user = userEvent.setup()
    await user.click(await screen.findByRole('combobox', { name: 'Team' }))
    expect(screen.getByRole('option', { name: 'Vodoo Rangers' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Bay Area Falcons' })).toBeInTheDocument()
    expect(calls[0]).toBe('leagues')
    expect(calls.some(call => call.startsWith('teams:'))).toBe(true)
  })
})
