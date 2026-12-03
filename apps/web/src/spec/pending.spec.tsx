import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '../App'
import { createApi, setApiTransport, setDemoPersona, setGuestApi } from '../api/client'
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

describe('instant signup without pending banner and revoked lockout', () => {
  it('renders Cricket without the old pending approval banner and offers inline Claim team', async () => {
    setApiTransport('mock')
    setDemoPersona('pending')
    currentMe = demoMe('pending')
    render(<App />)

    expect(screen.queryByText(/Pending approval/)).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /waiting for approval/i })).not.toBeInTheDocument()
    expect(await screen.findByLabelText('Team')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Claim team' })).toBeInTheDocument()
  })

  it('shows the public FPL preview without a pending banner', async () => {
    const client = createApi({ demo: true, persona: 'pending' })
    render(
      <MemoryRouter initialEntries={['/fpl']}>
        <ScoutingPage api={client} me={await client.getMe()} />
      </MemoryRouter>,
    )
    expect(screen.queryByText(/Pending approval/)).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /preview a mini-league/i })).toBeInTheDocument()
  })

  it('keeps a revoked account on the lockout screen', () => {
    const revoked: Me = { ...demoMe('player'), status: 'revoked', grants: [] }
    render(<RevokedPage me={revoked} onSignOut={() => {}} />)
    expect(screen.getByRole('heading', { name: /access revoked/i })).toBeInTheDocument()
    expect(screen.getByText(new RegExp(revoked.email))).toBeInTheDocument()
  })

  it('routes revoked accounts directly to RevokedPage in App', () => {
    currentMe = { ...demoMe('player'), status: 'revoked', grants: [] }
    render(<App />)
    expect(screen.getByRole('heading', { name: /access revoked/i })).toBeInTheDocument()
  })
})
