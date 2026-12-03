import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode, type ReactElement } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { ApiError, createApi, type Api } from '../api/client'
import { demoMe } from '../api/mock'
import type { CreateLeagueBody, CreatedLeague, League } from '../api/types'
import { AdminPage } from '../pages/AdminPage'

const ME = demoMe('admin')

function renderLeagues(api: Api) {
  const ui: ReactElement = <AdminPage api={api} me={ME} />
  return render(<MemoryRouter initialEntries={['/admin?tab=leagues']}>{ui}</MemoryRouter>)
}

function demoWithCapture() {
  const demo = createApi({ demo: true, persona: 'admin' })
  const calls: CreateLeagueBody[] = []
  const api: Api = {
    ...demo,
    async adminCreateLeague(body) {
      calls.push(body)
      return demo.adminCreateLeague(body)
    },
  }
  return { api, calls }
}

async function fillLeague(user: ReturnType<typeof userEvent.setup>, name: string, code: string, club: string) {
  await user.type(screen.getByLabelText('League name'), name)
  await user.type(screen.getByLabelText('Short code'), code)
  await user.type(screen.getByLabelText('CricClubs club ID or URL'), club)
}

describe('add league', () => {
  it('validates the name and short code before calling the API', async () => {
    const user = userEvent.setup()
    const { api, calls } = demoWithCapture()
    renderLeagues(api)
    await screen.findByRole('button', { name: 'Add league' })

    await user.click(screen.getByRole('button', { name: 'Add league' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter a league name.')
    expect(calls).toHaveLength(0)

    await user.type(screen.getByLabelText('League name'), 'Northern Academy Cricket League')
    await user.type(screen.getByLabelText('Short code'), 'DD CL')
    await user.type(screen.getByLabelText('CricClubs club ID or URL'), '1234')
    await user.click(screen.getByRole('button', { name: 'Add league' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/short code/i)
    expect(calls).toHaveLength(0)
    expect(screen.queryByRole('cell', { name: 'Northern Academy Cricket League' })).not.toBeInTheDocument()
  })

  it('submits canonical fields, shows the saved code and CricClubs id, and clears the form', async () => {
    const user = userEvent.setup()
    const { api, calls } = demoWithCapture()
    renderLeagues(api)
    await screen.findByRole('button', { name: 'Add league' })
    expect(screen.getByRole('cell', { name: '1842' })).toBeInTheDocument()

    await fillLeague(
      user,
      'Northern Academy Cricket League',
      'nacl',
      'https://cricclubs.com/NACL?clubId=4321',
    )
    await user.click(screen.getByRole('button', { name: 'Add league' }))

    expect(await screen.findByRole('status')).toHaveTextContent('Added Northern Academy Cricket League.')
    expect(calls).toEqual([{
      name: 'Northern Academy Cricket League',
      cc_code: 'nacl',
      cc_league_id: 'https://cricclubs.com/NACL?clubId=4321',
    }])
    expect(screen.getByRole('cell', { name: 'NACL' })).toBeInTheDocument()
    expect(screen.getByRole('cell', { name: '4321' })).toBeInTheDocument()
    expect(screen.getByLabelText('League name')).toHaveValue('')
    expect(screen.getByLabelText('Short code')).toHaveValue('')
    expect(screen.getByLabelText('CricClubs club ID or URL')).toHaveValue('')
    expect(screen.getByRole('button', { name: 'Add league' })).toBeEnabled()
  })

  it('shows a duplicate-league error and keeps the form values', async () => {
    const user = userEvent.setup()
    const { api } = demoWithCapture()
    renderLeagues(api)
    await screen.findByRole('button', { name: 'Add league' })
    await fillLeague(user, 'Northern Academy Cricket League', 'nacl', 'https://cricclubs.com/NACL?clubId=4321')
    await user.click(screen.getByRole('button', { name: 'Add league' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Added Northern Academy Cricket League.')

    await fillLeague(user, 'Northern Academy Cricket League', 'nacl', '5555')
    await user.click(screen.getByRole('button', { name: 'Add league' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('A league with that short code or CricClubs ID already exists.')
    expect(screen.getByLabelText('Short code')).toHaveValue('nacl')
    expect(screen.getByLabelText('CricClubs club ID or URL')).toHaveValue('5555')
    expect(screen.getAllByRole('cell', { name: 'NACL' })).toHaveLength(1)
    expect(screen.queryByRole('cell', { name: '5555' })).not.toBeInTheDocument()
  })

  it('shows the server error for a club URL the API rejects', async () => {
    const user = userEvent.setup()
    const { api, calls } = demoWithCapture()
    renderLeagues(api)
    await screen.findByRole('button', { name: 'Add league' })
    await fillLeague(user, 'Evil League', 'EVIL', 'https://example.com/DDCL')
    await user.click(screen.getByRole('button', { name: 'Add league' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Check the league name, short code, and CricClubs ID.')
    expect(calls).toHaveLength(1)
    expect(screen.queryByRole('cell', { name: 'Evil League' })).not.toBeInTheDocument()
    expect(screen.getByLabelText('League name')).toHaveValue('Evil League')
  })

  it('disables the form while the request is in flight and then refreshes the table', async () => {
    const user = userEvent.setup()
    const created: CreatedLeague = {
      id: 'lg-2',
      name: 'Harbor League',
      code: 'HARBOR',
      cc_code: 'HARBOR',
      cc_league_id: '77',
    }
    let added = false
    let release: () => void = () => {}
    const pending = new Promise<CreatedLeague>(resolve => {
      release = () => {
        added = true
        resolve(created)
      }
    })
    const calls: CreateLeagueBody[] = []
    const demo = createApi({ demo: true, persona: 'admin' })
    const base: League = { id: 'lg-1', name: 'DDCL', code: 'DDCL', cc_code: 'DDCL', cc_league_id: '1842', seasons: [] }
    const api: Api = {
      ...demo,
      async getLeagues() {
        return added ? [base, { ...created, seasons: [] }] : [base]
      },
      async adminCreateLeague(body) {
        calls.push(body)
        return pending
      },
    }
    renderLeagues(api)
    await screen.findByRole('cell', { name: '1842' })
    await fillLeague(user, 'Harbor League', 'harbor', '77')
    await user.click(screen.getByRole('button', { name: 'Add league' }))

    expect(screen.getByRole('button', { name: 'Adding…' })).toBeDisabled()
    expect(screen.getByLabelText('League name')).toBeDisabled()
    expect(calls).toEqual([{ name: 'Harbor League', cc_code: 'harbor', cc_league_id: '77' }])

    await act(async () => { release() })
    expect(await screen.findByRole('status')).toHaveTextContent('Added Harbor League.')
    expect(screen.getByRole('cell', { name: 'HARBOR' })).toBeInTheDocument()
    expect(screen.getByRole('cell', { name: '77' })).toBeInTheDocument()
    expect(screen.getByLabelText('League name')).toHaveValue('')
    expect(screen.getByRole('button', { name: 'Add league' })).toBeEnabled()
  })

  it('finishes the add under StrictMode instead of leaving the button on Adding', async () => {
    const user = userEvent.setup()
    const { api } = demoWithCapture()
    render(
      <StrictMode>
        <MemoryRouter initialEntries={['/admin?tab=leagues']}>
          <AdminPage api={api} me={ME} />
        </MemoryRouter>
      </StrictMode>,
    )
    await screen.findByRole('button', { name: 'Add league' })
    await fillLeague(user, 'Northern Academy Cricket League', 'nacl', 'https://cricclubs.com/NACL?clubId=4321')
    await user.click(screen.getByRole('button', { name: 'Add league' }))

    expect(await screen.findByRole('status')).toHaveTextContent('Added Northern Academy Cricket League.')
    expect(screen.getByLabelText('League name')).toHaveValue('')
    expect(screen.getByRole('button', { name: 'Add league' })).toBeEnabled()
    expect(screen.getByRole('cell', { name: '4321' })).toBeInTheDocument()

    await fillLeague(user, 'Northern Academy Cricket League', 'nacl', '5555')
    await user.click(screen.getByRole('button', { name: 'Add league' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('A league with that short code or CricClubs ID already exists.')
    expect(screen.getByRole('button', { name: 'Add league' })).toBeEnabled()
    expect(screen.queryByRole('cell', { name: '5555' })).not.toBeInTheDocument()
  })

  it('renders a live 409 body as the duplicate banner', async () => {
    const user = userEvent.setup()
    const demo = createApi({ demo: true, persona: 'admin' })
    const api: Api = {
      ...demo,
      async adminCreateLeague() {
        throw new ApiError(409, JSON.stringify({ error: 'league_exists' }))
      },
    }
    renderLeagues(api)
    await screen.findByRole('button', { name: 'Add league' })
    await fillLeague(user, 'DDCL Copy', 'COPY', '1234')
    await user.click(screen.getByRole('button', { name: 'Add league' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('A league with that short code or CricClubs ID already exists.')
  })
})
