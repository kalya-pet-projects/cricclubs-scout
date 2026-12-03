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
    href: '/soon/premier-league',
    mark: 'E',
    soon: true,
    group: 'fantasy',
    headline: 'Premier League fantasy',
    lede: 'Premier League fantasy is on the way. Plan the gameweek with fixture difficulty, form and projections, transfer and waiver targets, and the rivals in your mini-league.',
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

export function previewFromPath(pathname: string): LeagueNavItem | null {
  const path = pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname
  return SPORT_NAV.find(item => item.soon && item.href === path) ?? null
}
