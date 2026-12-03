import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { createApi, type Api } from '../api/client'
import { normalizeDossier } from '../api/live'
import { formatPt, formatScanLine, nextScanAfter } from '../lib/scan'
import { ScoutingPage } from '../pages/ScoutingPage'
import { opponentEnvelope } from './fixtures/chhavas-snapshot'

const SUNDAY = '2026-11-01T20:00:00.000Z'
const BEFORE_NEXT = new Date('2026-11-04T18:00:00.000Z')
const OPEN = 'Last scanned: Sun Nov 1, 12:00 PM PT · Next scan after: Mon Nov 9, 12:00 PM PT'
const DUE = 'Last scanned: Sun Nov 1, 12:00 PM PT · New matches may be available'

describe('Pacific scan line', () => {
  it('matches the Monday noon window and stays blank without a timestamp', () => {
    expect(nextScanAfter(SUNDAY).toISOString()).toBe('2026-11-09T20:00:00.000Z')
    expect(formatPt(new Date(SUNDAY))).toBe('Sun Nov 1, 12:00 PM PT')
    expect(formatPt(nextScanAfter(SUNDAY))).toBe('Mon Nov 9, 12:00 PM PT')
    expect(nextScanAfter('2026-11-04T18:00:00.000Z').toISOString()).toBe('2026-11-09T20:00:00.000Z')
    expect(nextScanAfter('2026-11-07T18:00:00.000Z').toISOString()).toBe('2026-11-16T20:00:00.000Z')
    expect(formatPt(nextScanAfter('2026-11-07T18:00:00.000Z'))).toBe('Mon Nov 16, 12:00 PM PT')
    expect(nextScanAfter('2026-11-07T18:00:00.000Z', [0]).toISOString()).toBe('2026-11-09T20:00:00.000Z')
    expect(formatScanLine(SUNDAY, BEFORE_NEXT)).toBe(OPEN)
    expect(formatScanLine(SUNDAY, new Date('2026-11-09T20:00:00.000Z'))).toBe(DUE)
    expect(formatScanLine('2026-11-01T19:13:00.000Z', BEFORE_NEXT)).toBe('Last scanned: Sun Nov 1, 11:13 AM PT · Next scan after: Mon Nov 9, 12:00 PM PT')
    expect(formatScanLine(null)).toBe('')
    expect(formatScanLine('')).toBe('')
    expect(formatScanLine('   ')).toBe('')
    expect(formatScanLine('not-a-date')).toBe('')
  })

  it('builds scan_line from scanned_at and ignores a timestamp-less string', () => {
    const stamped = normalizeDossier({ ...opponentEnvelope(), scanned_at: SUNDAY, scan_line: 'fabricated' }, 'chhavas')
    expect(stamped.scan_line).toBe(formatScanLine(SUNDAY))
    expect(stamped.scan_line.startsWith('Last scanned: Sun Nov 1, 12:00 PM PT · ')).toBe(true)
    const fromGenerated = normalizeDossier({ ...opponentEnvelope(), generated_at: SUNDAY }, 'chhavas')
    expect(fromGenerated.scan_line).toBe(formatScanLine(SUNDAY))
    const missing = normalizeDossier({ ...opponentEnvelope(), scan_line: 'Last scanned: fake' }, 'chhavas')
    expect(missing.scan_line).toBe('')
    expect(normalizeDossier({ ...opponentEnvelope(), scanned_at: 'not-a-date' }, 'chhavas').scan_line).toBe('')
  })

  it('renders the formatted line in the team dock and leaves it empty when there is no time', async () => {
    const line = formatScanLine('2026-11-01T19:13:00.000Z', BEFORE_NEXT)
    const api = createApi({ demo: true, persona: 'player' })
    const withLine: Api = {
      ...api,
      async getDossier(teamId, period) {
        const dossier = await api.getDossier(teamId, period)
        return { ...dossier, scan_line: line }
      },
    }
    const { unmount } = render(
      <MemoryRouter>
        <ScoutingPage api={withLine} />
      </MemoryRouter>,
    )
    expect(await screen.findByText(line)).toHaveClass('scan-when')
    unmount()

    const empty: Api = {
      ...api,
      async getDossier(teamId, period) {
        const dossier = await api.getDossier(teamId, period)
        return { ...dossier, scan_line: '' }
      },
    }
    render(
      <MemoryRouter>
        <ScoutingPage api={empty} />
      </MemoryRouter>,
    )
    const when = await screen.findByText((_, element) => element?.className === 'scan-when')
    expect(when.textContent).toBe('')
    expect(when.textContent).not.toMatch(/PT|Last scanned/)
  })
})
