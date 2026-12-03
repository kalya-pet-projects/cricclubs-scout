import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '../App'
import { api, setApiTransport, setDemoPersona, setGuestApi, createApi } from '../api/client'
import { demoMe } from '../api/mock'
import type { Me } from '../api/types'
import { RevokedPage } from '../pages/PendingPage'
import { ScoutingPage } from '../pages/ScoutingPage'

let currentMe: Me | null = null

vi.mock('../auth/AuthContext', () => ({
  useAuth: () => ({
    ready: true,
    me: currentMe,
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

beforeEach(() => {
  currentMe = null
  setGuestApi()
  setApiTransport('auto')
})

describe('pending approval and revoked access', () => {
  it('lets a pending user browse public cricket and save an access request from the banner', async () => {
    const user = userEvent.setup()
    setApiTransport('mock')
    setDemoPersona('pending')
    currentMe = demoMe('pending')
    render(<App />)

    expect(screen.getByText(/Pending approval/)).toBeInTheDocument()
    expect(screen.getByText(/browsing public Cricket and FPL views/i)).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /waiting for approval/i })).not.toBeInTheDocument()
    expect(await screen.findByLabelText('Team')).toBeInTheDocument()
    expect(screen.getByText(/Guest ·/)).toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: /how to beat them/i }))
    expect(screen.getByText(/sign in to unlock full scouting/i)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Request access' }))
    const dialog = screen.getByRole('dialog', { name: 'Request access' })
    expect(dialog).toBeInTheDocument()

    await user.type(screen.getByLabelText('Name'), 'Kakashi Hatake')
    await user.type(screen.getByLabelText('Cricket League'), 'DDCL')
    await user.type(screen.getByLabelText('Cricket Team'), 'Bay Area Falcons')
    await user.type(screen.getByLabelText('FPL Team ID'), '6981430')
    await user.click(screen.getByRole('button', { name: 'Save request' }))

    expect(await screen.findByText(/request saved/i)).toBeInTheDocument()
    const updated = await api.getMe()
    expect(updated.requested_name).toBe('Kakashi Hatake')
    expect(updated.requested_league).toBe('DDCL')
    expect(updated.requested_team).toBe('Bay Area Falcons')
    expect(updated.requested_fpl_team_id).toBe(6981430)
    expect(updated.status).toBe('pending')
    expect(screen.getByRole('button', { name: 'Edit request' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Edit request' }))
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Edit request' }))
    fireEvent.click(screen.getByRole('dialog').parentElement as HTMLElement)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Check status' }))
    expect(await screen.findByText(/still waiting for admin approval/i)).toBeInTheDocument()
  })

  it('shows the public FPL preview instead of a profile write while pending', async () => {
    const client = createApi({ demo: true, persona: 'pending' })
    render(
      <MemoryRouter initialEntries={['/fpl']}>
        <ScoutingPage api={client} me={await client.getMe()} />
      </MemoryRouter>,
    )
    expect(screen.getByText(/Pending approval/)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /preview a mini-league/i })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /link your/i })).not.toBeInTheDocument()
    expect(screen.queryByText(/sign in to save your team/i)).not.toBeInTheDocument()
  })

  it('keeps a revoked account on the lockout screen', () => {
    currentMe = {
      ...demoMe('pending'),
      status: 'revoked',
      email: 'revoked@example.com',
    }
    render(<App />)
    expect(screen.getByRole('heading', { name: /access revoked/i })).toBeInTheDocument()
    expect(screen.getByText(/can no longer open team dossiers/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /request access/i })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Team')).not.toBeInTheDocument()
  })

  it('explains a revoked account from the lockout page', () => {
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
          requested_fpl_team_id: null,
          grants: [],
        }}
      />,
    )
    expect(screen.getByRole('heading', { name: /access revoked/i })).toBeInTheDocument()
    expect(screen.getByText(/can no longer open team dossiers/i)).toBeInTheDocument()
  })
})
