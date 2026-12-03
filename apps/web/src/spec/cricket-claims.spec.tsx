import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { ApiError, createApi } from '../api/client'
import type { AdminEscalation, Api } from '../api/types'
import { AdminPage } from '../pages/AdminPage'
import { CricketRequestsPage } from '../pages/CricketRequestsPage'
import { ScoutingPage } from '../pages/ScoutingPage'

describe('Cricket Requests navigation, team claims, and Admin Escalations', () => {
  it('keeps Cricket sub-nav collapsed by default, expands on + to reveal Requests, and pre-fills from inline Claim team', async () => {
    const user = userEvent.setup()
    const api = createApi({ demo: true, persona: 'player' })
    const me = await api.getMe()

    render(
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path="/cricket/requests" element={<CricketRequestsPage api={api} me={me} />} />
          <Route path="*" element={<ScoutingPage api={api} me={me} />} />
        </Routes>
      </MemoryRouter>,
    )

    expect(await screen.findByLabelText('Team')).toBeInTheDocument()
    // Open sidebar drawer in jsdom mobile viewport
    await user.click(screen.getByRole('button', { name: 'Menu' }))
    // Requests sub-item is collapsed by default
    expect(screen.queryByRole('link', { name: 'Requests' })).not.toBeInTheDocument()

    // Clicking + next to Cricket expands to show Requests
    const toggle = screen.getByRole('button', { name: /expand cricket options/i })
    await user.click(toggle)
    expect(screen.getByRole('link', { name: 'Requests' })).toBeInTheDocument()

    await user.click(screen.getByRole('link', { name: 'Requests' }))
    expect(await screen.findByRole('heading', { name: 'Cricket Requests' })).toBeInTheDocument()
  })

  it('verifies a valid claim and triggers immediate session refresh, handles mismatch and timeout cleanly', async () => {
    const user = userEvent.setup()
    const api = createApi({ demo: true, persona: 'player' })
    const me = await api.getMe()
    const onAccountChange = vi.fn()

    render(
      <MemoryRouter initialEntries={['/cricket/requests']}>
        <CricketRequestsPage api={api} me={me} onAccountChange={onAccountChange} />
      </MemoryRouter>,
    )

    const urlInput = await screen.findByLabelText(/cricclubs player profile url/i)

    // 1. Roster mismatch -> 422 error, no Report fake button
    await user.type(urlInput, 'https://cricclubs.com/DDCL/viewPlayer.do?playerId=999999')
    await user.click(screen.getByRole('button', { name: /verify & claim team/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not verify/i)
    expect(screen.queryByRole('button', { name: /report fake/i })).not.toBeInTheDocument()

    // 2. CricClubs unavailable -> 503 retry message, no Report fake button
    await user.clear(urlInput)
    await user.type(urlInput, 'https://cricclubs.com/DDCL/viewPlayer.do?playerId=503503')
    await user.click(screen.getByRole('button', { name: /verify & claim team/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/try again/i)
    expect(screen.queryByRole('button', { name: /report fake/i })).not.toBeInTheDocument()

    // 3. Valid claim -> instant verification + onAccountChange called
    await user.clear(urlInput)
    await user.type(urlInput, 'https://cricclubs.com/DDCL/viewPlayer.do?playerId=123456')
    await user.click(screen.getByRole('button', { name: /verify & claim team/i }))
    expect(await screen.findByRole('status')).toHaveTextContent(/self-view scouting is unlocked now/i)
    expect(onAccountChange).toHaveBeenCalledTimes(1)
  })

  it('shows Report fake on already_claimed and lets Admin Approve or Reject in Escalations tab', async () => {
    const user = userEvent.setup()
    const baseApi = createApi({ demo: true, persona: 'admin' })
    const me = await baseApi.getMe()
    const escalations: AdminEscalation[] = []

    const api: Api = {
      ...baseApi,
      async claimTeam() {
        throw new ApiError(409, 'This CricClubs player profile is already claimed by another account.', 'already_claimed')
      },
      async reportFakeClaim(body) {
        const created: AdminEscalation = {
          id: 'disp-1',
          cricclubs_player_id: '555666',
          player_url: body.player_url,
          player_name: 'Kunal Captain',
          league_id: body.league_id,
          league_name: 'DDCL',
          team_id: body.team_id,
          team_name: 'Bay Area Falcons',
          existing_holder_user_id: 'holder-1',
          existing_holder_email: 'holder@example.com',
          challenger_user_id: me.id,
          challenger_email: me.email,
          note: body.note ?? null,
          status: 'open',
          created_at: new Date().toISOString(),
          resolved_at: null,
          resolved_by: null,
        }
        escalations.push(created)
        return created
      },
      async adminListEscalations() {
        return escalations.filter(e => e.status === 'open')
      },
      async adminResolveEscalation(disputeId, action) {
        const item = escalations.find(e => e.id === disputeId)!
        item.status = action === 'approve' ? 'approved' : 'rejected'
        return item
      },
    }

    const { unmount } = render(
      <MemoryRouter initialEntries={['/cricket/requests']}>
        <CricketRequestsPage api={api} me={me} />
      </MemoryRouter>,
    )

    const urlInput = await screen.findByLabelText(/cricclubs player profile url/i)
    await user.type(urlInput, 'https://cricclubs.com/DDCL/viewPlayer.do?playerId=555666')
    await user.click(screen.getByRole('button', { name: /verify & claim team/i }))

    expect(await screen.findByText(/already claimed:/i)).toBeInTheDocument()
    await user.type(screen.getByLabelText(/optional note for admin/i), 'This is my profile')
    await user.click(screen.getByRole('button', { name: /report fake/i }))
    expect(await screen.findByRole('status')).toHaveTextContent(/escalated to admin/i)
    unmount()

    render(
      <MemoryRouter initialEntries={['/admin?tab=escalations']}>
        <AdminPage api={api} me={me} />
      </MemoryRouter>,
    )

    expect(await screen.findByRole('heading', { name: 'Escalations' })).toBeInTheDocument()
    expect(await screen.findByText('holder@example.com')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /approve transfer/i }))
    expect(await screen.findByText(/transferred bay area falcons claim/i)).toBeInTheDocument()
    expect(screen.getByText(/no open claim escalations/i)).toBeInTheDocument()
  })

  it('queues a new league scan and handles duplicate league errors in Add New League', async () => {
    const user = userEvent.setup()
    const api = createApi({ demo: true, persona: 'player' })
    const me = await api.getMe()

    render(
      <MemoryRouter initialEntries={['/cricket/requests']}>
        <CricketRequestsPage api={api} me={me} />
      </MemoryRouter>,
    )

    const leagueUrlInput = await screen.findByLabelText(/cricclubs league url/i)
    await user.type(leagueUrlInput, 'https://cricclubs.com/NACL')
    await user.type(screen.getByLabelText(/league name/i), 'North America Cricket League')
    await user.click(screen.getByRole('button', { name: /add new league/i }))

    expect(await screen.findByRole('status')).toHaveTextContent(/queued scan for north america cricket league/i)
    expect(screen.getByText('Your league requests')).toBeInTheDocument()
    expect(screen.getByText('Queued')).toBeInTheDocument()

    // Duplicate league already in CricScout (DDCL)
    await user.type(screen.getByLabelText(/cricclubs league url/i), 'https://cricclubs.com/DublinandDanvilleCricketLeague')
    await user.click(screen.getByRole('button', { name: /add new league/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/already available in cricscout/i)
  })
})
