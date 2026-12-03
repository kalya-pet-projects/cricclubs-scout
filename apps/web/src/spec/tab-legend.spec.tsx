import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { createApi } from '../api/client'
import { createGuestApi } from '../api/mock'
import { FplLeagueHeader } from '../components/FplReport'
import { tabsForView } from '../lib/tabs'
import { ScoutingPage } from '../pages/ScoutingPage'

const AI_CRICKET = ['strength', 'weakness', 'prepare', 'beat'] as const
const STATS_CRICKET = ['overview', 'players', 'stats', 'results', 'grounds'] as const

function aiIds(view: 'self' | 'opponent' | 'anonymous') {
  return tabsForView(view).filter(tab => tab.ai).map(tab => tab.id)
}

describe('cricket AI tab flags', () => {
  it('marks strength, weakness, and prepare as AI Scout on the self view', () => {
    const tabs = tabsForView('self')
    expect(aiIds('self')).toEqual(['strength', 'weakness', 'prepare'])
    for (const id of STATS_CRICKET) expect(tabs.find(tab => tab.id === id)?.ai).toBeFalsy()
    expect(tabs.some(tab => tab.id === 'beat')).toBe(false)
  })

  it('marks How to Beat Them as AI Scout for opponents and guests, and leaves Stats & Data tabs plain', () => {
    for (const view of ['opponent', 'anonymous'] as const) {
      const tabs = tabsForView(view)
      expect(aiIds(view)).toEqual(['beat'])
      expect(tabs.find(tab => tab.id === 'beat')?.ai).toBe(true)
      for (const id of STATS_CRICKET) expect(tabs.find(tab => tab.id === id)?.ai).toBeFalsy()
      for (const id of AI_CRICKET) {
        if (id === 'beat') continue
        expect(tabs.some(tab => tab.id === id)).toBe(false)
      }
    }
    expect(tabsForView('anonymous').find(tab => tab.id === 'beat')?.locked).toBe(true)
    expect(tabsForView('opponent').find(tab => tab.id === 'beat')?.locked).toBeFalsy()
  })
})

describe('cricket tab colors', () => {
  it('paints AI Scout tabs and shows the gold and lime legend under the tab row', async () => {
    const user = userEvent.setup()
    render(
      <MemoryRouter>
        <ScoutingPage api={createApi({ demo: true, persona: 'player' })} />
      </MemoryRouter>,
    )

    const beat = await screen.findByRole('tab', { name: 'How to Beat Them' })
    expect(beat).toHaveClass('ai')
    expect(screen.getByRole('tab', { name: 'Overview' })).not.toHaveClass('ai')
    expect(screen.getByRole('tab', { name: 'Players' })).not.toHaveClass('ai')
    expect(screen.getByRole('tab', { name: 'Player Stats' })).not.toHaveClass('ai')
    expect(screen.getByRole('tab', { name: 'Results' })).not.toHaveClass('ai')
    expect(screen.getByRole('tab', { name: 'Grounds' })).not.toHaveClass('ai')

    const dock = document.querySelector('.dock') as HTMLElement
    const legend = within(dock).getByRole('note', { name: 'Tab colors' })
    expect(legend).toHaveTextContent('Stats & Data')
    expect(legend).toHaveTextContent('AI Scout')
    expect(legend.querySelector('.tab-swatch.stats')).not.toBeNull()
    expect(legend.querySelector('.tab-swatch.ai')).not.toBeNull()
    const tabs = dock.querySelector('.page-tabs')
    expect(tabs).not.toBeNull()
    expect(tabs!.compareDocumentPosition(legend) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    await user.click(screen.getByLabelText('Team'))
    await user.click(screen.getByRole('option', { name: 'Bay Area Falcons' }))
    expect(await screen.findByRole('tab', { name: 'Our Strength' })).toHaveClass('ai')
    expect(screen.getByRole('tab', { name: 'Our Weakness' })).toHaveClass('ai')
    expect(screen.getByRole('tab', { name: 'Prepare Next Match' })).toHaveClass('ai')
    expect(screen.getByRole('tab', { name: 'Overview' })).not.toHaveClass('ai')
    expect(screen.getByRole('tab', { name: 'Players' })).not.toHaveClass('ai')
    expect(screen.getByRole('tab', { name: 'Player Stats' })).not.toHaveClass('ai')
    expect(screen.getByRole('tab', { name: 'Results' })).not.toHaveClass('ai')
    expect(screen.getByRole('tab', { name: 'Grounds' })).not.toHaveClass('ai')
    expect(within(document.querySelector('.dock') as HTMLElement).getByRole('note', { name: 'Tab colors' })).toBeInTheDocument()
  })

  it('keeps the lime class on a locked guest AI tab', async () => {
    render(
      <MemoryRouter>
        <ScoutingPage api={createGuestApi()} me={null} />
      </MemoryRouter>,
    )
    const beat = await screen.findByRole('tab', { name: 'How to Beat Them' })
    expect(beat).toHaveClass('ai', 'locked')
    expect(beat.querySelector('.tab-lock')).toHaveTextContent('🔒')
    expect(screen.getByRole('tab', { name: 'Overview' })).not.toHaveClass('ai')
    expect(screen.getByRole('tab', { name: 'Player Stats' })).not.toHaveClass('ai')
    expect(screen.getByRole('tab', { name: 'Results' })).not.toHaveClass('ai')
    expect(screen.getByRole('tab', { name: 'Players' })).toHaveClass('locked')
    expect(screen.getByRole('tab', { name: 'Players' })).not.toHaveClass('ai')
    expect(screen.getByRole('tab', { name: 'Grounds' })).toHaveClass('locked')
    expect(screen.getByRole('tab', { name: 'Grounds' })).not.toHaveClass('ai')
    expect(screen.getByRole('note', { name: 'Tab colors' })).toHaveTextContent('Stats & Data')
  })
})

describe('FPL tab colors', () => {
  it('paints AI Scout tabs and shows the legend only while the tabs are visible', () => {
    const { rerender } = render(<FplLeagueHeader refreshing={false} tab="overview" onTab={() => {}} />)

    expect(screen.getByRole('tab', { name: 'Overview' })).not.toHaveClass('ai')
    expect(screen.getByRole('tab', { name: 'Standings' })).not.toHaveClass('ai')
    expect(screen.getByRole('tab', { name: 'EO & Differentials' })).toHaveClass('ai')
    expect(screen.getByRole('tab', { name: 'Rival Scout' })).toHaveClass('ai')
    expect(screen.getByRole('tab', { name: 'Transfer & Chip Plan' })).toHaveClass('ai')

    const header = document.querySelector('.fpl-head') as HTMLElement
    const legend = within(header).getByRole('note', { name: 'Tab colors' })
    expect(legend).toHaveTextContent('Stats & Data')
    expect(legend).toHaveTextContent('AI Scout')
    const tabs = header.querySelector('.page-tabs')
    expect(tabs!.compareDocumentPosition(legend) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    rerender(<FplLeagueHeader refreshing={false} tab="overview" guest onTab={() => {}} />)
    expect(screen.getByRole('tab', { name: 'EO & Differentials' })).toHaveClass('ai', 'locked')
    expect(screen.getByRole('tab', { name: 'Rival Scout' })).toHaveClass('ai', 'locked')
    expect(screen.getByRole('tab', { name: 'Transfer & Chip Plan' })).toHaveClass('ai', 'locked')
    expect(screen.getByRole('tab', { name: 'Overview' })).not.toHaveClass('ai')
    expect(screen.getByRole('tab', { name: 'Standings' })).not.toHaveClass('locked')

    rerender(<FplLeagueHeader refreshing={false} tab={null} onTab={() => {}} />)
    expect(screen.queryByRole('note', { name: 'Tab colors' })).not.toBeInTheDocument()
    expect(screen.queryByText('Stats & Data')).not.toBeInTheDocument()
    expect(screen.queryByText('AI Scout')).not.toBeInTheDocument()
  })
})

describe('tab color styles', () => {
  it('keeps one scrolling tab row, gold Stats & Data, and PlayWithIQ lime AI Scout', () => {
    const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../styles.css'), 'utf8')
    expect(css).toMatch(/\.page-tabs\{[^}]*flex-wrap:nowrap/)
    expect(css).toMatch(/\.page-tabs\{[^}]*overflow-x:auto/)
    expect(css).toMatch(/\.page-tabs\{[^}]*min-width:0/)
    expect(css).toMatch(/\.page-tabs\{[^}]*max-width:100%/)
    expect(css).toMatch(/\.page-tabs button\{[^}]*flex-shrink:0/)
    expect(css).toMatch(/\.page-tabs button\.on\{[^}]*var\(--gold\)/)
    expect(css).toMatch(/\.page-tabs button\.on\{[^}]*#1b1300/)
    expect(css).toMatch(/\.page-tabs button\.ai\{[^}]*rgba\(124,\s*232,\s*26,\s*\.1\)/)
    expect(css).toMatch(/\.page-tabs button\.ai\{[^}]*rgba\(124,\s*232,\s*26,\s*\.38\)/)
    expect(css).toMatch(/\.page-tabs button\.ai\{[^}]*#e8ffcf/)
    expect(css).toMatch(/\.page-tabs button\.ai\.on\{[^}]*#7ce81a/)
    expect(css).toMatch(/\.page-tabs button\.ai\.on\{[^}]*#07140d/)
    expect(css).toMatch(/\.page-tabs button\.ai\.locked\{[^}]*rgba\(124,\s*232,\s*26/)
    expect(css).toMatch(/\.tab-legend\{[^}]*display:flex[^}]*flex-wrap:wrap[^}]*align-items:center[^}]*gap:12px/)
    expect(css).toMatch(/\.tab-swatch\.stats\{[^}]*#ffc83d/)
    expect(css).toMatch(/\.tab-swatch\.ai\{[^}]*#7ce81a/)
  })
})
