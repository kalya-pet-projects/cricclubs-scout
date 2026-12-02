import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { createApi } from '../api/client'
import { demoMe } from '../api/mock'
import { canAccessAdmin } from '../lib/access'
import { AdminPage } from '../pages/AdminPage'

describe('admin portal gating', () => {
  it('allows only an approved admin', () => {
    expect(canAccessAdmin(demoMe('admin'))).toBe(true)
    expect(canAccessAdmin({ ...demoMe('admin'), status: 'pending' })).toBe(false)
    expect(canAccessAdmin(demoMe('player'))).toBe(false)
    expect(canAccessAdmin(demoMe('pending'))).toBe(false)
    expect(canAccessAdmin(null)).toBe(false)
  })

  it('shows the pending queue and approve action for an approved admin', async () => {
    render(<AdminPage api={createApi({ demo: true, persona: 'admin' })} me={demoMe('admin')} />)
    expect(await screen.findByRole('heading', { name: 'Pending requests' })).toBeInTheDocument()
    expect(screen.getByText('kakashi@example.com')).toBeInTheDocument()
    expect(screen.getByText('Kakashi')).toBeInTheDocument()
    expect(screen.getAllByText('DDCL').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Bay Area Falcons').length).toBeGreaterThan(0)
    expect(screen.getAllByRole('button', { name: 'Approve & Tag' }).length).toBeGreaterThan(0)
    expect(screen.getByRole('heading', { name: 'Active users' })).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Revoke' }).length).toBeGreaterThan(0)
    expect(screen.getAllByRole('button', { name: 'Save grants' }).length).toBeGreaterThan(0)
  })

  it('hides the queue from a tagged player and from a pending admin', () => {
    const { rerender } = render(
      <AdminPage api={createApi({ demo: true, persona: 'player' })} me={demoMe('player')} />,
    )
    expect(screen.getByRole('heading', { name: /approved admin/i })).toBeInTheDocument()
    expect(screen.queryByText('kakashi@example.com')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Approve & Tag' })).not.toBeInTheDocument()

    rerender(
      <AdminPage
        api={createApi({ demo: true, persona: 'admin' })}
        me={{ ...demoMe('admin'), status: 'pending' }}
      />,
    )
    expect(screen.getByRole('heading', { name: /approved admin/i })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Approve & Tag' })).not.toBeInTheDocument()
  })
})
