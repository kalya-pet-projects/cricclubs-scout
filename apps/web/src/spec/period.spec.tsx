import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { createApi, type Api } from '../api/client'
import { ScoutingPage } from '../pages/ScoutingPage'

function labelsOf(select: HTMLElement): string[] {
  return [...(select as HTMLSelectElement).options].map(option => option.textContent ?? '')
}

describe('period switcher', () => {
  it('lists Last 5 and season names, never Both', async () => {
    render(
      <MemoryRouter>
        <ScoutingPage api={createApi({ demo: true, persona: 'player' })} />
      </MemoryRouter>,
    )
    const period = await screen.findByLabelText('Period')
    const labels = labelsOf(period)
    expect(labels[0]).toBe('Last 5')
    expect(labels).toContain('DDCL Fall 2026')
    expect(labels).toContain('DDCL Summer 26')
    expect(labels).toContain('DDCL Spring 2026')
    expect(labels.some(label => /both/i.test(label))).toBe(false)
    expect([...(period as HTMLSelectElement).options].map(option => option.value).some(value => /both/i.test(value))).toBe(false)
  })

  it('drops a Both option if the server sends one', async () => {
    const api = createApi({ demo: true, persona: 'player' })
    const wrapped: Api = {
      ...api,
      async getDossier(teamId, period) {
        const dossier = await api.getDossier(teamId, period)
        return {
          ...dossier,
          periods: [
            ...dossier.periods,
            { id: 'both', label: 'Both' },
            { id: 'both-seasons', label: 'Both seasons' },
          ],
        }
      },
    }
    render(
      <MemoryRouter>
        <ScoutingPage api={wrapped} />
      </MemoryRouter>,
    )
    const period = await screen.findByLabelText('Period')
    const labels = labelsOf(period)
    expect(labels).toContain('Last 5')
    expect(labels).not.toContain('Both')
    expect(labels).not.toContain('Both seasons')
    expect(labels.some(label => /both/i.test(label))).toBe(false)
  })
})
