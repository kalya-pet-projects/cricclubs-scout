import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { createApi, type Api } from '../api/client'
import { BEAT_AREAS } from '../lib/tabs'
import { ScoutingPage } from '../pages/ScoutingPage'

async function chooseTeam(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(screen.getByLabelText('Team'))
  await user.click(screen.getByRole('option', { name: accessible => accessible === name }))
}

function renderScout(api: Api = createApi({ demo: true, persona: 'player' })) {
  return render(
    <MemoryRouter>
      <ScoutingPage api={api} />
    </MemoryRouter>,
  )
}

describe('R13 self vs opponent tabs', () => {
  it('preselects the next opponent and hides self-only tabs', async () => {
    renderScout()
    expect(await screen.findByLabelText('Team')).toHaveValue('Vodoo Rangers')
    expect(screen.getByRole('tab', { name: 'How to Beat Them' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Overview' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Players' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Player Stats' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Results' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Grounds' })).toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'Our Strength' })).not.toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'Our Weakness' })).not.toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'Prepare Next Match' })).not.toBeInTheDocument()
  })

  it('renders all 10 how-to-beat areas, including a thin-data note', async () => {
    const user = userEvent.setup()
    renderScout()
    await user.click(await screen.findByRole('tab', { name: 'How to Beat Them' }))
    for (const title of BEAT_AREAS) {
      expect(screen.getByRole('heading', { name: title })).toBeInTheDocument()
    }
    expect(screen.getAllByRole('heading', { name: title => BEAT_AREAS.includes(title as typeof BEAT_AREAS[number]) })).toHaveLength(10)
    expect(screen.getByText(/Limited data/i)).toBeInTheDocument()
  })

  it('shows hot and cold last-5 form on Players and FW plus cup badges on Results', async () => {
    const user = userEvent.setup()
    renderScout()
    await user.click(await screen.findByRole('tab', { name: 'Players' }))
    expect(screen.getByText('Hot')).toBeInTheDocument()
    expect(screen.getByText('Cold')).toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: 'Results' }))
    expect(screen.getByText('FW')).toBeInTheDocument()
    expect(screen.getByText('W')).toBeInTheDocument()
    expect(screen.getByText('Gold Cup')).toBeInTheDocument()
  })

  it('renders Our Strength, Our Weakness, and Prepare Next Match for a tagged team', async () => {
    const user = userEvent.setup()
    renderScout()
    await screen.findByLabelText('Team')
    await chooseTeam(user, 'Bay Area Falcons')
    expect(await screen.findByRole('tab', { name: 'Our Strength' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Our Weakness' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Prepare Next Match' })).toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'How to Beat Them' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: 'Results' }))
    expect(screen.getByText('FL')).toBeInTheDocument()
    expect(screen.getByText('Silver Cup')).toBeInTheDocument()
  })

  it('follows dossier.view when it disagrees with the team group', async () => {
    const user = userEvent.setup()
    const api = createApi({ demo: true, persona: 'player' })
    const wrapped: Api = {
      ...api,
      async getDossier(teamId, period) {
        const dossier = await api.getDossier(teamId, period)
        return { ...dossier, view: 'opponent' }
      },
    }
    renderScout(wrapped)
    await screen.findByLabelText('Team')
    await chooseTeam(user, 'Bay Area Falcons')
    expect(await screen.findByRole('tab', { name: 'How to Beat Them' })).toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'Our Strength' })).not.toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'Our Weakness' })).not.toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'Prepare Next Match' })).not.toBeInTheDocument()
  })
})
