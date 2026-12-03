export type LeagueGroup = 'sports' | 'fantasy'

export type LeagueNavItem = {
  id: string
  label: string
  href: string
  mark: string
  soon: boolean
  group: LeagueGroup
  headline: string
  lede: string
  points: readonly string[]
}

const FANTASY_POINTS = ['Fixture Difficulty', 'Form & Projections', 'Transfer/Waiver Targets', 'Mini-League Rivals'] as const

export const SPORT_NAV: readonly LeagueNavItem[] = [
  {
    id: 'cricket',
    label: 'Cricket',
    href: '/',
    mark: 'C',
    soon: false,
    group: 'sports',
    headline: 'Cricket',
    lede: '',
    points: [],
  },
  {
    id: 'baseball',
    label: 'Baseball',
    href: '/soon/baseball',
    mark: 'B',
    soon: true,
    group: 'sports',
    headline: 'Baseball scouting',
    lede: 'Baseball scouting is on the way. Read a lineup the same way you read a cricket side: batting, pitching, and the ballparks those games are played in.',
    points: ['Batting', 'Pitching', 'Ballparks'],
  },
  {
    id: 'epl',
    label: 'Premier League (EPL)',
    href: '/fpl',
    mark: 'E',
    soon: false,
    group: 'fantasy',
    headline: 'Premier League fantasy',
    lede: 'Scout a Premier League mini-league: standings, effective ownership, a rival, and a transfer and chip plan.',
    points: FANTASY_POINTS,
  },
  {
    id: 'ucl',
    label: 'UEFA Champions League',
    href: '/soon/champions-league',
    mark: 'U',
    soon: true,
    group: 'fantasy',
    headline: 'Champions League fantasy',
    lede: 'UEFA Champions League fantasy is on the way. Follow the knockout ties with fixture difficulty, form and projections, transfer and waiver targets, and mini-league rivals.',
    points: FANTASY_POINTS,
  },
  {
    id: 'nfl',
    label: 'American Football (NFL)',
    href: '/soon/nfl',
    mark: 'N',
    soon: true,
    group: 'fantasy',
    headline: 'NFL fantasy',
    lede: 'American football fantasy is on the way. Set a weekly lineup with fixture difficulty, form and projections, waiver targets, and mini-league rivals.',
    points: FANTASY_POINTS,
  },
]

export const SPORTS_LEAGUES = SPORT_NAV.filter(item => item.group === 'sports')
export const FANTASY_LEAGUES = SPORT_NAV.filter(item => item.group === 'fantasy')

export function normalizePath(pathname: string): string {
  return pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname
}

/** Premier League scouting is served at both the sidebar href and the longer fantasy path. */
export const FPL_PATHS = ['/fpl', '/fantasy/premier-league'] as const

export function isFplPath(pathname: string): boolean {
  const path = normalizePath(pathname)
  return FPL_PATHS.some(item => item === path)
}

/** Live items use Cricket's active treatment: gold link, no Soon pill. */
export function navIsActive(item: LeagueNavItem, pathname: string, onAdmin: boolean): boolean {
  if (onAdmin) return false
  const path = normalizePath(pathname)
  if (item.id === 'epl') return isFplPath(path)
  return path === item.href
}

export function previewFromPath(pathname: string): LeagueNavItem | null {
  const path = normalizePath(pathname)
  return SPORT_NAV.find(item => item.soon && item.href === path) ?? null
}

export type SportCategory = 'Sports' | 'Fantasy'

export interface ActiveSport {
  label: string
  category: SportCategory | null
}

const SPORT_LABELS: Record<string, ActiveSport> = {
  cricket: { label: 'Cricket', category: 'Sports' },
  baseball: { label: 'Baseball', category: 'Sports' },
  epl: { label: 'FPL', category: 'Fantasy' },
  ucl: { label: 'UCL', category: 'Fantasy' },
  nfl: { label: 'NFL', category: 'Fantasy' },
}

/** Short header label for the route. Unknown app paths stay on Cricket, the catch-all scout. */
export function activeSport(pathname: string): ActiveSport {
  const path = normalizePath(pathname.split('?')[0] ?? pathname)
  if (path === '/admin') return { label: 'Admin', category: null }
  if (isFplPath(path)) return SPORT_LABELS.epl
  const item = SPORT_NAV.find(nav => nav.href === path)
  return (item && SPORT_LABELS[item.id]) || SPORT_LABELS.cricket
}

export function sportDocumentTitle(sport: ActiveSport): string {
  if (!sport.category) return `PlayWithIQ · ${sport.label}`
  return `PlayWithIQ · ${sport.label} (${sport.category})`
}
