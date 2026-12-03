import type { BeatArea, PeriodOption, View } from '../api/types'

export const BEAT_AREAS = [
  'Toss plan',
  'Sloggers',
  'Rotation experts',
  'Slow starters',
  'Chase experts',
  'Bowlers to attack',
  'Bowlers to see off',
  'Powerplay and extras',
  'Grounds',
  'Surprise packages',
] as const

export interface TabItem {
  id: string
  label: string
  /** Public preview. The tab stays visible and opens a sign-in prompt. */
  locked?: boolean
  /** AI Scout tab. Stats & Data tabs leave this unset. */
  ai?: boolean
}

const SHARED: TabItem[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'players', label: 'Players' },
  { id: 'stats', label: 'Player Stats' },
  { id: 'results', label: 'Results' },
  { id: 'grounds', label: 'Grounds' },
]

/** Rule R13. `dossier.view` chooses the set. Self never includes How to Beat Them. */
export function tabsForView(view: View): TabItem[] {
  if (view === 'self') {
    return [
      SHARED[0],
      { id: 'strength', label: 'Our Strength', ai: true },
      { id: 'weakness', label: 'Our Weakness', ai: true },
      { id: 'prepare', label: 'Prepare Next Match', ai: true },
      ...SHARED.slice(1),
    ]
  }
  if (view === 'anonymous') {
    return [
      SHARED[0],
      { id: 'stats', label: 'Player Stats' },
      { id: 'results', label: 'Results' },
      { id: 'players', label: 'Players', locked: true },
      { id: 'beat', label: 'How to Beat Them', locked: true, ai: true },
      { id: 'grounds', label: 'Grounds', locked: true },
    ]
  }
  return [
    SHARED[0],
    { id: 'beat', label: 'How to Beat Them', ai: true },
    ...SHARED.slice(1),
  ]
}

export function isBothPeriod(period: { id: string; label: string }): boolean {
  const id = period.id.trim().toLowerCase().replace(/[_\s]+/g, '-')
  const label = period.label.trim().toLowerCase()
  if (id === 'both' || id === 'both-seasons') return true
  if (label === 'both' || label === 'both seasons') return true
  return false
}

/** Last 5 plus real season names. A "Both" option is never offered. */
export function periodOptions(periods: PeriodOption[]): PeriodOption[] {
  return periods.filter(period => !isBothPeriod(period))
}

export function beatAreas(areas: BeatArea[] | undefined): BeatArea[] {
  return BEAT_AREAS.map(title => {
    const found = areas?.find(area => area.title.toLowerCase() === title.toLowerCase())
    if (found) return { ...found, title }
    return {
      id: title.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      title,
      body: 'Nothing qualified in this window.',
      thin: true,
      fallback: 'Limited data. No sample for this area yet.',
    }
  })
}
