import type {
  FplDiscoveredLeague,
  FplProfileResponse,
  PlayerClass,
  ScoutPlayer,
  StandingRow,
} from '../api/fpl'

export const FPL_LEAGUE_KEY = 'fpl-league'
/** Public mini-league used by the guest "Try a sample league" shortcut. */
export const SAMPLE_LEAGUE_ID = 590560

export const FPL_CHIPS = [
  { id: 'wildcard', label: 'Wildcard', code: 'WC' },
  { id: 'freehit', label: 'Free Hit', code: 'FH' },
  { id: 'bboost', label: 'Bench Boost', code: 'BB' },
  { id: '3xc', label: 'Triple Captain', code: 'TC' },
] as const
const MAX_INT = 2_147_483_647
const MAX_PINS = 20

const CHIP_LABELS: Record<string, string> = {
  wildcard: 'Wildcard',
  freehit: 'Free Hit',
  bboost: 'Bench Boost',
  '3xc': 'Triple Captain',
}

const ERROR_TEXT: Record<string, string> = {
  unknown_fpl_team: 'That FPL team id was not found.',
  invalid_fpl_team_id: 'Enter a valid FPL team id.',
  invalid_league_id: 'Enter a valid mini-league id.',
  invalid_team_id: 'Enter a valid FPL team id.',
  invalid_pinned_leagues: 'Choose up to 20 mini-league ids.',
  invalid_rival: 'Choose a rival from this mini-league.',
  fpl_unavailable: 'Fantasy Premier League is unavailable right now. Try again shortly.',
  not_found: 'That mini-league was not found.',
  rival_not_found: 'That rival is not in this mini-league.',
  unauthorized: 'Sign in to save your FPL team.',
  store_error: 'Could not save your FPL profile.',
}

export type EoFilter = 'all' | 'threat' | 'differential' | 'shield'
export type CaptainImpact = '2x' | '3x' | null
export type RankMove = { dir: 'up' | 'down' | 'flat'; delta: number }

export function parsePositiveInt(value: string): number | null {
  const trimmed = value.trim()
  if (!/^[1-9]\d*$/.test(trimmed)) return null
  const parsed = Number(trimmed)
  if (!Number.isSafeInteger(parsed) || parsed > MAX_INT) return null
  return parsed
}

export function chipLabel(name: string): string {
  return CHIP_LABELS[name] ?? name
}

export function fplErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : 'Could not load Fantasy Premier League.'
  const code = raw.trim()
  if (ERROR_TEXT[code]) return ERROR_TEXT[code]
  try {
    const parsed = JSON.parse(raw) as { error?: unknown }
    if (typeof parsed.error === 'string' && ERROR_TEXT[parsed.error]) return ERROR_TEXT[parsed.error]
  } catch {
    /* The body was already plain text. */
  }
  return raw || 'Could not load Fantasy Premier League.'
}

export function leagueLabel(league: Pick<FplDiscoveredLeague, 'id' | 'name'>): string {
  const name = league.name?.trim()
  return name ? `${name} · ${league.id}` : `Mini-league ${league.id}`
}

export function defaultLeagueId(profile: FplProfileResponse | null): number | null {
  if (!profile?.linked || !profile.profile) return null
  const pinned = profile.discovered_leagues.find(league => league.pinned)
  if (pinned) return pinned.id
  if (profile.discovered_leagues[0]) return profile.discovered_leagues[0].id
  return profile.profile.pinned_league_ids[0] ?? null
}

export function initialLeagueId(profile: FplProfileResponse | null): number | null {
  if (!profile?.linked) return null
  const saved = parsePositiveInt(sessionStorage.getItem(FPL_LEAGUE_KEY) ?? '')
  if (saved != null && profile.discovered_leagues.some(league => league.id === saved)) return saved
  return defaultLeagueId(profile)
}

export function formatPoints(value: number | null): string {
  if (value == null) return '—'
  return value.toLocaleString('en-US')
}

/** Compact only the league size. The rank itself stays a full grouped number. */
export function formatLeagueSize(size: number): string {
  if (size >= 1_000_000) return `${compactThousands(size / 1_000_000)}M`
  if (size >= 100_000) {
    const thousands = size / 1_000
    if (thousands >= 999.95) return '1M'
    return `${compactThousands(thousands)}K`
  }
  return size.toLocaleString('en-US')
}

export function formatRank(rank: number | null, leagueSize: number | null): string {
  if (rank == null) return '—'
  const base = `#${rank.toLocaleString('en-US')}`
  if (leagueSize == null || leagueSize <= 0) return base
  return `${base} (${formatLeagueSize(leagueSize)})`
}

function compactThousands(value: number): string {
  const rounded = Math.round(value * 10) / 10
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)
}

export function rankMove(rank: number, last: number | null): RankMove {
  if (last == null || last === rank) return { dir: 'flat', delta: 0 }
  const delta = last - rank
  if (delta > 0) return { dir: 'up', delta }
  return { dir: 'down', delta: -delta }
}

export function gapSummary(row: StandingRow | undefined): { label: string; value: string } {
  if (!row) return { label: 'Gap to #1', value: '—' }
  if (row.rank === 1) return { label: 'Cushion over #2', value: formatPoints(row.cushion_over_second) }
  return { label: 'Gap to #1', value: formatPoints(row.gap_to_first) }
}

export function pointsGapText(gap: number): string {
  if (gap > 0) return `You lead by ${gap}`
  if (gap < 0) return `You trail by ${-gap}`
  return 'Level on points'
}

export function rivalLabel(row: StandingRow): string {
  const manager = row.manager_name.trim()
  const rank = `#${row.rank.toLocaleString('en-US')}`
  return manager ? `${rank} ${row.team_name} — ${manager}` : `${rank} ${row.team_name}`
}

/** The scout API already picks #1, or #2 when the manager leads. This matches that rule for the closed selector. */
export function defaultRivalId(rows: readonly StandingRow[]): number | null {
  const mine = rows.find(row => row.is_my_team)
  const others = rows.filter(row => !row.is_my_team).sort((a, b) => a.rank - b.rank || a.entry_id - b.entry_id)
  if (!mine) return others[0]?.entry_id ?? null
  if (mine.rank !== 1) {
    const leader = others.find(row => row.rank === Math.min(...others.map(item => item.rank)))
    return leader?.entry_id ?? others[0]?.entry_id ?? null
  }
  return others[0]?.entry_id ?? null
}

export function classLabel(value: PlayerClass): string {
  if (value === 'threat') return 'Threat'
  if (value === 'differential') return 'Differential'
  if (value === 'shield') return 'Shield'
  return 'Neutral'
}

export function filterOwnership(players: readonly ScoutPlayer[], filter: EoFilter, query: string): ScoutPlayer[] {
  const needle = query.trim().toLowerCase()
  return players.filter(player => {
    if (filter !== 'all' && player.classification !== filter) return false
    if (!needle) return true
    const hay = `${player.name} ${player.team_short} ${player.position ?? ''}`.toLowerCase()
    return hay.includes(needle)
  })
}

/**
 * Effective ownership inflates a captain to 2× and a Triple Captain to 3×.
 * A captain on the signed-in squad uses that manager's active chip. Everyone else is inferred from the EO ratio.
 */
export function captainImpact(player: ScoutPlayer, myActiveChip: string | null): CaptainImpact {
  if (player.captained_by_me) return myActiveChip === '3xc' ? '3x' : '2x'
  if (player.ownership_pct <= 0) return null
  const ratio = player.effective_ownership_pct / player.ownership_pct
  if (ratio >= 2.4) return '3x'
  if (ratio >= 1.8) return '2x'
  return null
}

export function swingText(advantage: 'mine' | 'rival' | 'even' | 'unknown'): string {
  if (advantage === 'mine') return 'Your differentials have the easier run'
  if (advantage === 'rival') return 'Rival differentials have the easier run'
  if (advantage === 'even') return 'The fixture run is even'
  return 'Not enough fixtures to compare'
}

export function fdrWidth(value: number | null): string {
  if (value == null || value <= 0) return '0%'
  return `${Math.max(8, Math.min(100, (value / 5) * 100))}%`
}

export function formatStat(value: number | null, digits = 1): string {
  if (value == null) return '—'
  return value.toFixed(digits)
}

export function formatPrice(value: number | null): string {
  if (value == null) return '—'
  return `£${value.toFixed(1)}`
}

export function uniquePins(ids: readonly number[]): number[] {
  const next: number[] = []
  for (const id of ids) {
    if (!next.includes(id)) next.push(id)
  }
  return next.slice(0, MAX_PINS)
}
