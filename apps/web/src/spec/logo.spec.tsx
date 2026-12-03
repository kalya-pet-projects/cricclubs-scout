import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { normalizeDossier } from '../api/live'
import { TeamBadge } from '../components/ui'
import { opponentEnvelope } from './fixtures/chhavas-snapshot'

const LOGO = 'https://media.cricclubs.com/documentsRep/teamLogos/b58e53fa-5031-4279-870b-af5a75971dcb.png'
const COMPACT_LOGO = 'https://media.cricclubs.com/documentsRep/teamLogos/falcons.jpg'

describe('team logos', () => {
  it('carries team.logo through normalizeDossier and keeps a missing logo null', () => {
    const withLogo = normalizeDossier({
      ...opponentEnvelope(),
      team: { ...opponentEnvelope().team, logo: `  ${LOGO}  ` },
    }, 'chhavas')
    expect(withLogo.team.logo).toBe(LOGO)
    expect(withLogo.team.name).toBe('Chhavas')

    const fromBody = normalizeDossier({
      ...opponentEnvelope(),
      team: { ...opponentEnvelope().team, logo: '   ' },
      logo: LOGO,
    }, 'chhavas')
    expect(fromBody.team.logo).toBe(LOGO)

    const missing = normalizeDossier(opponentEnvelope(), 'chhavas')
    expect(missing.team.logo).toBeNull()
  })

  it('renders the logo and falls back to initials when the image fails', () => {
    const dock = render(<TeamBadge name="Chhavas" logo={LOGO} />)
    const image = dock.container.querySelector('img')
    expect(image).toHaveAttribute('src', LOGO)
    expect(dock.container.querySelector('.badge.has-logo')).not.toBeNull()
    fireEvent.error(image!)
    expect(dock.container.querySelector('img')).toBeNull()
    expect(screen.getByText('C')).toBeInTheDocument()
    dock.unmount()

    const compact = render(<TeamBadge name="Bay Area Falcons" logo={COMPACT_LOGO} compact />)
    const mark = compact.container.querySelector('img')
    expect(mark).toHaveAttribute('src', COMPACT_LOGO)
    fireEvent.error(mark!)
    expect(compact.container.querySelector('img')).toBeNull()
    expect(screen.getByText('BA')).toBeInTheDocument()
    compact.unmount()

    const empty = render(<TeamBadge name="Monks" logo={null} />)
    expect(empty.container.querySelector('img')).toBeNull()
    expect(screen.getByText('M')).toBeInTheDocument()
  })
})
