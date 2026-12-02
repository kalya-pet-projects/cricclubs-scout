import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { createApi } from '../api/client'
import { PendingPage, RevokedPage } from '../pages/PendingPage'

describe('pending approval and revoked access', () => {
  it('saves optional requested name, league, and team', async () => {
    const user = userEvent.setup()
    const api = createApi({ demo: true, persona: 'pending' })
    const me = await api.getMe()
    render(<PendingPage api={api} me={me} />)

    await user.type(screen.getByLabelText('Name'), 'Kakashi Hatake')
    await user.type(screen.getByLabelText('League'), 'DDCL')
    await user.type(screen.getByLabelText('Team'), 'Bay Area Falcons')
    await user.click(screen.getByRole('button', { name: 'Save request' }))

    expect(await screen.findByText(/request saved/i)).toBeInTheDocument()
    const updated = await api.getMe()
    expect(updated.requested_name).toBe('Kakashi Hatake')
    expect(updated.requested_league).toBe('DDCL')
    expect(updated.requested_team).toBe('Bay Area Falcons')
    expect(updated.status).toBe('pending')
  })

  it('explains a revoked account', () => {
    render(
      <RevokedPage
        me={{
          id: 'user-revoked',
          email: 'revoked@example.com',
          role: 'player',
          status: 'revoked',
          requested_name: null,
          requested_league: null,
          requested_team: null,
          grants: [],
        }}
      />,
    )
    expect(screen.getByRole('heading', { name: /access revoked/i })).toBeInTheDocument()
    expect(screen.getByText(/can no longer open team dossiers/i)).toBeInTheDocument()
  })
})
