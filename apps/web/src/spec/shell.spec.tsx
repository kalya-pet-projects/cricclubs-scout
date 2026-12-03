import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactElement } from 'react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { createApi, type Api } from '../api/client'
import { demoMe } from '../api/mock'
import type { Me } from '../api/types'
import { AdminPage } from '../pages/AdminPage'
import { ScoutingPage } from '../pages/ScoutingPage'

function renderScout(me: Me, onSignOut = vi.fn(), api?: Api) {
  const client = api ?? createApi({ demo: true, persona: me.role === 'admin' ? 'admin' : 'player' })
  render(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route path="/admin" element={<AdminPage api={client} me={me} onSignOut={onSignOut} />} />
        <Route path="*" element={<ScoutingPage api={client} me={me} onSignOut={onSignOut} />} />
      </Routes>
    </MemoryRouter>,
  )
  return onSignOut
}

function renderAt(entry: string, ui: ReactElement) {
  return render(<MemoryRouter initialEntries={[entry]}>{ui}</MemoryRouter>)
}

describe('sidebar shell', () => {
  it('opens a drawer with cricket, account, and sign out, and keeps them off the top bar', async () => {
    const user = userEvent.setup()
    const onSignOut = renderScout(demoMe('player'))
    const bar = document.getElementById('bar')
    expect(bar).not.toBeNull()
    expect(within(bar as HTMLElement).getByRole('button', { name: 'Menu' }).textContent).toContain('☰')
    expect(within(bar as HTMLElement).queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument()
    expect(within(bar as HTMLElement).queryByRole('link', { name: 'Admin' })).not.toBeInTheDocument()
    const logo = (bar as HTMLElement).querySelector('.logo')
    expect(logo?.querySelector('.wm-play')?.textContent).toBe('PlayWith')
    expect(logo?.querySelector('.wm-iq')?.textContent).toBe('IQ')
    expect((bar as HTMLElement).querySelector('svg.trophy-mark')).not.toBeNull()

    expect(screen.queryByRole('link', { name: 'Cricket' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Menu' }))
    expect(screen.getByRole('button', { name: 'Menu' })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('button', { name: 'Close menu' }).textContent).toBe('×')
    const cricket = screen.getByRole('link', { name: 'Cricket' })
    expect(cricket).toHaveAttribute('href', '/')
    expect(cricket).toHaveAttribute('aria-current', 'page')
    expect(screen.getByText('Amit Pinge')).toBeInTheDocument()
    expect(screen.getByText('player@cricscout.local')).toBeInTheDocument()
    expect(screen.getByText('Player')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Users & Grants' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Leagues' })).not.toBeInTheDocument()
    expect(screen.queryByText('Admin')).not.toBeInTheDocument()

    await user.click(cricket)
    expect(screen.queryByRole('button', { name: 'Dismiss menu' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Cricket' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Menu' }))
    await user.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(onSignOut).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('button', { name: 'Dismiss menu' })).not.toBeInTheDocument()
  })

  it('closes the drawer from the close button, Escape, and the backdrop', async () => {
    const user = userEvent.setup()
    renderScout(demoMe('player'))

    await user.click(screen.getByRole('button', { name: 'Menu' }))
    await user.click(screen.getByRole('button', { name: 'Close menu' }))
    expect(screen.queryByRole('button', { name: 'Close menu' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Menu' })).toHaveAttribute('aria-expanded', 'false')

    await user.click(screen.getByRole('button', { name: 'Menu' }))
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('button', { name: 'Dismiss menu' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Menu' }))
    await user.click(screen.getByRole('button', { name: 'Dismiss menu' }))
    expect(screen.queryByRole('navigation', { name: 'Primary' })).not.toBeInTheDocument()
  })

  it('shows admin links only for an approved admin and keeps users and leagues working', async () => {
    const user = userEvent.setup()
    renderScout(demoMe('admin'))
    await user.click(screen.getByRole('button', { name: 'Menu' }))
    expect(screen.getByText('Kunal')).toBeInTheDocument()
    expect(document.querySelector('.role-badge')?.textContent).toBe('Admin')
    expect(screen.getByRole('link', { name: 'Users & Grants' })).toHaveAttribute('href', '/admin#users')
    expect(screen.getByRole('link', { name: 'Leagues' })).toHaveAttribute('href', '/admin?tab=leagues')

    await user.click(screen.getByRole('link', { name: 'Leagues' }))
    expect(await screen.findByRole('heading', { name: 'Leagues' })).toBeInTheDocument()
    expect(document.title).toBe('PlayWithIQ · Admin')
    expect(document.getElementById('bar')?.textContent).toContain('Admin')
    expect(document.getElementById('bar')?.textContent).not.toContain('(Sports)')
    expect(document.getElementById('bar')?.textContent).not.toContain('(Fantasy)')
    expect(within(document.getElementById('bar') as HTMLElement).queryByLabelText('League')).not.toBeInTheDocument()
    expect(within(document.getElementById('bar') as HTMLElement).queryByLabelText('Team')).not.toBeInTheDocument()
    expect(await screen.findByText('DDCL')).toBeInTheDocument()
    expect(screen.getByText('DublinandDanvilleCricketLeague')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add league' })).toBeInTheDocument()
    expect(screen.getByLabelText('League name')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Pending requests' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Approve & Tag' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Menu' }))
    expect(screen.getByRole('link', { name: 'Leagues' })).toHaveAttribute('aria-current', 'page')
    await user.click(screen.getByRole('link', { name: 'Users & Grants' }))
    expect(await screen.findByRole('heading', { name: 'Pending requests' })).toBeInTheDocument()
    expect(screen.getByText('kakashi@example.com')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Active users' })).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Approve & Tag' }).length).toBeGreaterThan(0)
    expect(screen.queryByRole('heading', { name: 'Leagues' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Menu' }))
    await user.click(screen.getByRole('link', { name: 'Cricket' }))
    expect(await screen.findByLabelText('Team')).toBeInTheDocument()
    expect(document.title).toBe('PlayWithIQ · Cricket (Sports)')
  })

  it('opens the leagues list from the hash or the tab query', async () => {
    const api = createApi({ demo: true, persona: 'admin' })
    const me = demoMe('admin')
    const { unmount } = renderAt('/admin?tab=leagues', <AdminPage api={api} me={me} />)
    expect(await screen.findByRole('heading', { name: 'Leagues' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Pending requests' })).not.toBeInTheDocument()
    unmount()

    renderAt('/admin#leagues', <AdminPage api={api} me={me} />)
    expect(await screen.findByRole('heading', { name: 'Leagues' })).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'Add league' })).toBeInTheDocument()
  })

  it('collapses the desktop rail without covering the page in a drawer', async () => {
    const user = userEvent.setup()
    const restore = mockMatchMedia(true)
    try {
      renderScout(demoMe('player'))
      const shell = document.querySelector('.app-shell')
      expect(shell).not.toBeNull()
      expect(screen.getByRole('link', { name: 'Cricket' })).toBeInTheDocument()
      expect(document.querySelector('.side-head svg.trophy-mark')).not.toBeNull()
      expect(document.querySelector('.side-brand')?.textContent).toBe('PlayWithIQ')
      const bar = document.getElementById('bar') as HTMLElement
      expect(bar.querySelector('.wordmark')).toBeNull()
      expect(within(bar).getByText('Cricket')).toBeInTheDocument()
      expect(within(bar).getByText('(Sports)')).toBeInTheDocument()
      expect(document.title).toBe('PlayWithIQ · Cricket (Sports)')
      expect(screen.queryByRole('button', { name: 'Dismiss menu' })).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Close menu' })).not.toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: 'Collapse navigation' }))
      expect(shell).toHaveClass('is-collapsed')
      expect(document.getElementById('bar')?.querySelector('.wordmark')).not.toBeNull()
      expect(within(document.getElementById('bar') as HTMLElement).getByText('(Sports)')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Expand navigation' })).toHaveAttribute('aria-expanded', 'false')
      expect(screen.queryByRole('button', { name: 'Dismiss menu' })).not.toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: 'Expand navigation' }))
      expect(shell).not.toHaveClass('is-collapsed')
    } finally {
      restore()
    }
  })

  it('keeps a compact sign-in icon on mobile and hides it while the desktop sidebar is open', async () => {
    const user = userEvent.setup()
    const api = createApi({ demo: true })
    const { unmount } = renderAt('/', <ScoutingPage api={api} me={null} />)
    const bar = document.getElementById('bar') as HTMLElement
    const icon = within(bar).getByRole('link', { name: 'Sign in' })
    expect(icon).not.toHaveClass('btn')
    expect(icon.querySelector('svg.user-mark')).not.toBeNull()
    expect(bar.querySelector('a.btn')).toBeNull()
    expect(bar.textContent).toContain('PlayWith')
    expect(bar.textContent).toContain('(Sports)')
    unmount()

    const restore = mockMatchMedia(true)
    try {
      renderAt('/', <ScoutingPage api={api} me={null} />)
      const desktopBar = document.getElementById('bar') as HTMLElement
      expect(within(desktopBar).queryByRole('link', { name: 'Sign in' })).not.toBeInTheDocument()
      expect(desktopBar.querySelector('.wordmark')).toBeNull()
      expect(desktopBar.textContent).toContain('Cricket')
      expect(desktopBar.textContent).toContain('(Sports)')
      expect(desktopBar.textContent).not.toContain('PlayWith')
      expect(screen.getByRole('link', { name: 'Sign in' })).toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: 'Collapse navigation' }))
      expect(desktopBar.querySelector('.wordmark')).not.toBeNull()
      expect(within(desktopBar).queryByRole('link', { name: 'Sign in' })).not.toBeInTheDocument()
    } finally {
      restore()
    }
  })
})

function mockMatchMedia(matches: boolean) {
  const original = window.matchMedia
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  })
  return () => {
    if (original) {
      Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: original })
      return
    }
    Reflect.deleteProperty(window, 'matchMedia')
  }
}
