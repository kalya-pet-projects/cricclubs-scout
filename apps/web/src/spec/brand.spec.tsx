import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import html from '../../index.html?raw'
import favicon from '../../public/favicon.svg?raw'
import manifest from '../../public/manifest.json'
import { createApi } from '../api/client'
import { demoMe } from '../api/mock'
import { Brand } from '../components/ui'
import { activeSport, sportDocumentTitle } from '../lib/sports'
import { ScoutingPage } from '../pages/ScoutingPage'

describe('PlayWithIQ brand', () => {
  it('renders the trophy mark with a white PlayWith word and a lime IQ', () => {
    render(<Brand />)
    const mark = document.querySelector('svg.trophy-mark')
    expect(mark).not.toBeNull()
    expect(mark?.innerHTML).toContain('#7ce81a')
    expect(mark?.innerHTML).toContain('#52d11a')
    expect(mark?.innerHTML).toContain('#ffffff')
    expect(mark?.innerHTML).toContain('#07130e')
    expect(screen.getByText('PlayWith')).toBeInTheDocument()
    expect(screen.getByText('IQ')).toBeInTheDocument()
    expect(document.querySelector('.wm-play')).toHaveTextContent('PlayWith')
    expect(document.querySelector('.wm-iq')).toHaveTextContent('IQ')
  })

  it('sets the document title, trophy favicon, and manifest name', () => {
    expect(html).toContain('<title>PlayWithIQ — Play, AI Scout, Get Better, Win</title>')
    expect(html).toContain('href="/favicon.svg"')
    expect(favicon).toContain('#7ce81a')
    expect(favicon).toContain('#52d11a')
    expect(favicon).toContain('#07130e')
    expect(favicon).toContain('#ffffff')
    expect(manifest.name).toBe('PlayWithIQ')
    expect(manifest.short_name).toBe('PlayWithIQ')
    expect(manifest.icons.some(icon => icon.src.includes('favicon.svg'))).toBe(true)
  })

  it('names each sport for the header and the document title', () => {
    expect(sportDocumentTitle(activeSport('/'))).toBe('PlayWithIQ · Cricket (Sports)')
    expect(sportDocumentTitle(activeSport('/soon/baseball'))).toBe('PlayWithIQ · Baseball (Sports)')
    expect(sportDocumentTitle(activeSport('/fpl'))).toBe('PlayWithIQ · FPL (Fantasy)')
    expect(sportDocumentTitle(activeSport('/fantasy/premier-league'))).toBe('PlayWithIQ · FPL (Fantasy)')
    expect(sportDocumentTitle(activeSport('/soon/champions-league'))).toBe('PlayWithIQ · UCL (Fantasy)')
    expect(sportDocumentTitle(activeSport('/soon/nfl'))).toBe('PlayWithIQ · NFL (Fantasy)')
    expect(sportDocumentTitle(activeSport('/admin'))).toBe('PlayWithIQ · Admin')
  })
})

describe('multi-sport sidebar and footer', () => {
  it('lists sports and fantasy leagues, opens a soon preview, and returns to cricket', async () => {
    const user = userEvent.setup()
    const me = demoMe('player')
    const api = createApi({ demo: true, persona: 'player' })
    const fplApi = {
      getProfile: vi.fn(async () => ({ linked: false, profile: null, discovered_leagues: [] })),
      putProfile: vi.fn(async () => ({ linked: false, profile: null, discovered_leagues: [] })),
      getScout: vi.fn(async () => {
        throw new Error('scout is not used in this test')
      }),
    }
    render(
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path="*" element={<ScoutingPage api={api} me={me} fplApi={fplApi} />} />
        </Routes>
      </MemoryRouter>,
    )

    expect(await screen.findByLabelText('Team')).toBeInTheDocument()
    expect(document.title).toBe('PlayWithIQ · Cricket (Sports)')
    expect(document.querySelector('.side-brand')?.textContent).toBe('PlayWithIQ')
    expect(document.getElementById('bar')?.textContent).toContain('Cricket')
    expect(document.getElementById('bar')?.textContent).toContain('(Sports)')
    expect(screen.getByLabelText('League')).toBeInTheDocument()
    expect(screen.getByText('© 2026 PlayWithIQ')).toBeInTheDocument()
    expect(screen.getByText('PLAY • AI SCOUT • GET BETTER • WIN')).toBeInTheDocument()
    const bolt = document.querySelector('footer .bolt-stepper')
    expect(bolt).not.toBeNull()
    expect(bolt).toHaveAttribute('viewBox', '0 0 260 20')
    expect(bolt?.getAttribute('preserveAspectRatio')).toBe('none')
    expect(bolt?.querySelectorAll('path')).toHaveLength(1)
    expect(bolt?.innerHTML).toContain('#2fd27a')
    expect(bolt?.innerHTML).toContain('#7ce81a')
    expect(bolt?.innerHTML).toContain('#a8ff3e')

    await user.click(screen.getByRole('button', { name: 'Menu' }))
    expect(screen.getByRole('button', { name: 'Sports Leagues' })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('button', { name: 'Fantasy Leagues' })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('link', { name: 'Cricket' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'Baseball Soon' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Premier League (EPL)' })).toHaveAttribute('href', '/fpl')
    expect(screen.queryByRole('link', { name: 'Premier League (EPL) Soon' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'UEFA Champions League Soon' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'American Football (NFL) Soon' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Sports Leagues' }))
    expect(screen.getByRole('button', { name: 'Sports Leagues' })).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('link', { name: 'Cricket' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Baseball Soon' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Premier League (EPL)' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Sports Leagues' }))
    expect(screen.getByRole('link', { name: 'Cricket' })).toBeInTheDocument()

    await user.click(screen.getByRole('link', { name: 'Baseball Soon' }))
    expect(await screen.findByRole('heading', { name: 'Coming Soon — Baseball scouting' })).toBeInTheDocument()
    expect(document.title).toBe('PlayWithIQ · Baseball (Sports)')
    expect(screen.getByText('Batting')).toBeInTheDocument()
    expect(screen.getByText('Pitching')).toBeInTheDocument()
    expect(screen.getByText('Ballparks')).toBeInTheDocument()
    expect(screen.queryByLabelText('Team')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('League')).not.toBeInTheDocument()
    expect(screen.getByText('© 2026 PlayWithIQ')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Menu' }))
    expect(screen.getByRole('link', { name: 'Baseball Soon' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'Cricket' })).not.toHaveAttribute('aria-current')
    await user.click(screen.getByRole('link', { name: 'Premier League (EPL)' }))
    expect(await screen.findByRole('heading', { name: 'Link your FPL team' })).toBeInTheDocument()
    expect(document.title).toBe('PlayWithIQ · FPL (Fantasy)')
    expect(document.getElementById('bar')?.textContent).toContain('FPL')
    expect(document.getElementById('bar')?.textContent).toContain('(Fantasy)')
    expect(screen.getByText(/fantasy\.premierleague\.com\/entry\/<ID>\/event/)).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Coming Soon — Premier League fantasy' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Menu' }))
    expect(screen.getByRole('link', { name: 'Premier League (EPL)' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'Premier League (EPL)' })).toHaveClass('on')
    expect(screen.getByRole('link', { name: 'Cricket' })).not.toHaveAttribute('aria-current')
    await user.click(screen.getByRole('link', { name: 'UEFA Champions League Soon' }))
    expect(await screen.findByRole('heading', { name: 'Coming Soon — Champions League fantasy' })).toBeInTheDocument()
    expect(document.title).toBe('PlayWithIQ · UCL (Fantasy)')
    expect(screen.getByText('Fixture Difficulty')).toBeInTheDocument()
    expect(screen.getByText('Form & Projections')).toBeInTheDocument()
    expect(screen.getByText('Transfer/Waiver Targets')).toBeInTheDocument()
    expect(screen.getByText('Mini-League Rivals')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Menu' }))
    await user.click(screen.getByRole('link', { name: 'American Football (NFL) Soon' }))
    expect(await screen.findByRole('heading', { name: 'Coming Soon — NFL fantasy' })).toBeInTheDocument()
    expect(document.title).toBe('PlayWithIQ · NFL (Fantasy)')
    expect(screen.getByText('PLAY • AI SCOUT • GET BETTER • WIN')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Menu' }))
    await user.click(screen.getByRole('link', { name: 'Cricket' }))
    expect(await screen.findByLabelText('Team')).toBeInTheDocument()
    expect(document.title).toBe('PlayWithIQ · Cricket (Sports)')
    expect(screen.getByLabelText('League')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /Coming Soon/ })).not.toBeInTheDocument()
  })
})
