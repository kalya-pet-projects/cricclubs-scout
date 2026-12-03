import type {
  BeatArea,
  Dossier,
  FormBadge,
  GroundCard,
  Insight,
  Overview,
  PeriodOption,
  PlayerCard,
  PrepareNext,
  ResultRow,
  StatColumn,
  StatRow,
  StatTable,
  View,
} from './types'

export function isSnapshotDossier(body: Record<string, unknown>): boolean {
  if (isSnapshotOverview(body.overview)) return true
  if (Array.isArray(body.players)) return true
  if (Array.isArray(body.grounds)) return true
  if (Array.isArray(body.periods) && body.periods.some(item => typeof item === 'string')) return true
  if (isRecord(body.team) && typeof body.team.name === 'string' && !isRecord(body.period)) return true
  return false
}

export function periodChoices(raw: unknown, selected: PeriodOption): PeriodOption[] {
  const fromApi = Array.isArray(raw) ? raw.map(toPeriod).filter((item): item is PeriodOption => item !== null) : []
  const options = fromApi.length ? fromApi : [selected]
  if (!options.some(item => item.id === selected.id)) options.unshift(selected)
  return arrangePeriods(options)
}

export function arrangePeriods(periods: PeriodOption[]): PeriodOption[] {
  const cleaned = periods.filter(period => !isBothLabel(period))
  const last5 = cleaned.find(period => period.id === 'last5')
  const rest = cleaned.filter(period => period.id !== 'last5')
  rest.sort((a, b) => {
    const left = seasonRecency(a.label || a.id)
    const right = seasonRecency(b.label || b.id)
    if (left != null && right != null && left !== right) return right - left
    if (left != null && right == null) return -1
    if (left == null && right != null) return 1
    return (a.label || a.id).localeCompare(b.label || b.id)
  })
  return last5 ? [last5, ...rest] : rest
}

function seasonRecency(name: string): number | null {
  const years: number[] = []
  for (const match of name.matchAll(/\b(20\d{2}|\d{2})\b/g)) {
    const raw = Number(match[1])
    years.push(raw < 100 ? 2000 + raw : raw)
  }
  if (!years.length) return null
  const year = Math.max(...years)
  const lower = name.toLowerCase()
  const ranks: Record<string, number> = { spring: 1, summer: 2, fall: 3, autumn: 3, winter: 4 }
  let season = 0
  for (const [token, rank] of Object.entries(ranks)) {
    if (new RegExp(`\\b${token}\\b`).test(lower)) season = Math.max(season, rank)
  }
  return year * 10 + season
}

export function mapOverview(value: unknown, players?: unknown): Overview {
  if (isUiOverview(value)) return value
  if (!isSnapshotOverview(value)) return emptyOverview()
  const matches = int(value.matches)
  const wins = int(value.wins)
  const losses = int(value.losses)
  const runs = int(value.runs_scored)
  const batting = tally(value.batting_first)
  const chasing = tally(value.chasing)
  const wonToss = tally(value.won_toss)
  const lostToss = tally(value.lost_toss)
  const toss = isRecord(value.toss) ? value.toss : {}
  const tossWon = int(toss.won)
  const tossLost = int(toss.lost)
  const tossPlayed = tossWon + tossLost
  const innings = batting.played + chasing.played
  const notes = strategyNotes(value, batting, chasing, toss, wonToss, lostToss, players)
  return {
    record_w: wins,
    record_l: losses,
    win_rate: matches ? pct(num(value.win_rate) ?? wins / matches) : '–',
    avg_score: innings ? oneDecimal(runs / innings) : matches && runs ? oneDecimal(runs / matches) : '–',
    avg_conceded: avgConceded(value),
    bat_first: batting.played ? pct(batting.rate ?? batting.won / batting.played) : '–',
    bat_first_detail: `${batting.won}/${batting.played}`,
    chase: chasing.played ? pct(chasing.rate ?? chasing.won / chasing.played) : '–',
    chase_detail: `${chasing.won}/${chasing.played}`,
    tosses: tossPlayed ? pct(tossWon / tossPlayed) : '–',
    tosses_detail: `${tossWon}/${tossPlayed}`,
    toss_bat: int(toss.chose_bat),
    toss_bowl: int(toss.chose_bowl),
    form: formOf(value.form),
    summary: formSummary(wins, losses, players),
    standings: mapStandings(value.standings),
    matchups: [
      { label: 'Batting first', won: batting.won, played: batting.played },
      { label: 'Chasing', won: chasing.won, played: chasing.played },
      { label: 'Won toss', won: wonToss.won, played: wonToss.played },
      { label: 'Lost toss', won: lostToss.won, played: lostToss.played },
    ],
    notes,
  }
}

export function mapPlayers(value: unknown, stats: unknown): Dossier['players'] {
  if (isUiPlayers(value)) return value
  if (!Array.isArray(value)) return emptyPlayers(stats)
  const rows = value.filter(isRecord)
  const note = qualifierNote(stats)
  const batters = ranked(rows.filter(row => int(bat(row).innings) > 0 || int(bat(row).runs) > 0 || int(bat(row).balls) > 0), (row) => int(bat(row).runs))
    .map(row => batterCard(row))
  const bowlers = ranked(rows.filter(row => int(bowl(row).balls) > 0 || int(bowl(row).wickets) > 0), (row) => int(bowl(row).wickets))
    .map(row => bowlerCard(row))
  const economical = [...rows]
    .filter(row => int(bowl(row).balls) > 0 && num(bowl(row).economy) != null)
    .sort((a, b) => (num(bowl(a).economy) ?? 99) - (num(bowl(b).economy) ?? 99) || aName(a).localeCompare(aName(b)))
    .slice(0, 4)
    .map(row => econCard(row))
  const fielders = rows
    .filter(row => fieldTotal(row) > 0)
    .sort((a, b) => fieldTotal(b) - fieldTotal(a) || aName(a).localeCompare(aName(b)))
    .map(row => ({
      name: aName(row),
      ct: int(field(row).catches),
      wk: int(field(row).keeper_catches),
      ro: int(field(row).run_outs),
      st: int(field(row).stumpings),
    }))
  const qualifiedBat = rows.filter(row => bat(row).qualifies === true || (int(bat(row).innings) > 0 && int(bat(row).balls) > 0))
  const slow = qualifiedBat
    .filter(row => {
      const rate = num(bat(row).strike_rate)
      return rate != null && rate <= 45
    })
    .sort((a, b) => (num(bat(a).strike_rate) ?? 99) - (num(bat(b).strike_rate) ?? 99))
    .map(row => ({
      name: aName(row),
      sr: oneDecimal(num(bat(row).strike_rate) ?? 0),
      runs: String(int(bat(row).runs)),
      balls: String(int(bat(row).balls)),
    }))
  const expensivePool = rows.filter(row => int(bowl(row).balls) > 0 && num(bowl(row).economy) != null)
  const expensiveCut = expensivePool.filter(row => (num(bowl(row).economy) ?? 0) >= 7.5)
  const expensive = (expensiveCut.length ? expensiveCut : expensivePool.slice().sort((a, b) => (num(bowl(b).economy) ?? 0) - (num(bowl(a).economy) ?? 0)).slice(0, 1))
    .sort((a, b) => (num(bowl(b).economy) ?? 0) - (num(bowl(a).economy) ?? 0))
    .slice(0, 4)
    .map(row => ({
      name: aName(row),
      econ: oneDecimal(num(bowl(row).economy) ?? 0),
      overs: oneDecimal(num(bowl(row).overs) ?? int(bowl(row).balls) / 6),
      wickets: String(int(bowl(row).wickets)),
    }))
  const teamRuns = rows.reduce((sum, row) => sum + int(bat(row).runs), 0)
  const low = [...qualifiedBat]
    .sort((a, b) => int(bat(a).runs) - int(bat(b).runs) || aName(a).localeCompare(aName(b)))
    .slice(0, 4)
    .map(row => {
      const runs = int(bat(row).runs)
      const outs = int(bat(row).outs)
      const average = num(bat(row).average)
      return {
        name: aName(row),
        runs: String(runs),
        inns: String(int(bat(row).innings)),
        avg: average == null ? (outs ? oneDecimal(runs / outs) : '–') : oneDecimal(average),
        share: teamRuns ? `${Math.round(100 * runs / teamRuns)}%` : '–',
      }
    })
  return {
    batters: scale(batters),
    bowlers: scale(bowlers),
    economical,
    fielders,
    slow,
    expensive,
    low,
    qualifier_note: note,
  }
}

export function mapStats(value: unknown, players: unknown): Dossier['stats'] {
  if (isUiStats(value)) return value
  const stats = isRecord(value) ? value : {}
  const batting = arrayOf(stats.batting)
  const bowling = arrayOf(stats.bowling)
  const fielding = arrayOf(stats.fielding)
  const note = qualifierNote(value)
  return {
    batting: table(
      [
        { key: 'name', label: 'Player' },
        { key: 'inns', label: 'Inns' },
        { key: 'runs', label: 'Runs' },
        { key: 'balls', label: 'Balls' },
        { key: 'sr', label: 'SR' },
        { key: 'avg', label: 'Avg' },
        { key: 'fours', label: '4s' },
        { key: 'sixes', label: '6s' },
      ],
      batting.map(row => statRow(aName(row), {
        inns: int(row.innings),
        runs: int(row.runs),
        balls: int(row.balls),
        sr: num(row.strike_rate),
        avg: num(row.average),
        fours: int(row.fours),
        sixes: int(row.sixes),
      })),
      note,
    ),
    bowling: table(
      [
        { key: 'name', label: 'Player' },
        { key: 'overs', label: 'Ov' },
        { key: 'runs', label: 'Runs' },
        { key: 'wickets', label: 'Wkts' },
        { key: 'econ', label: 'Econ' },
        { key: 'wides', label: 'Wd' },
        { key: 'noballs', label: 'Nb' },
      ],
      bowling.map(row => statRow(aName(row), {
        overs: num(row.overs) ?? int(row.balls) / 6,
        runs: int(row.runs),
        wickets: int(row.wickets),
        econ: num(row.economy),
        wides: int(row.wides),
        noballs: int(row.no_balls),
      })),
      note,
    ),
    fielding: table(
      [
        { key: 'name', label: 'Player' },
        { key: 'ct', label: 'Ct' },
        { key: 'wk', label: 'WK ct' },
        { key: 'ro', label: 'Run outs' },
        { key: 'st', label: 'Stumpings' },
      ],
      fielding.map(row => statRow(aName(row), {
        ct: int(row.catches),
        wk: int(row.keeper_catches),
        ro: int(row.run_outs),
        st: int(row.stumpings),
      })),
      'Catches, keeper catches, run outs, and stumpings in this window.',
    ),
    total: officialTable(players, stats),
  }
}

export function mapResults(value: unknown): ResultRow[] {
  if (!Array.isArray(value)) return []
  return value.filter(isRecord).map((row, index) => {
    if (typeof row.scorecard_url === 'string' && (row.outcome === 'W' || row.outcome === 'L' || row.outcome === 'NR' || row.outcome === 'T') && typeof row.result === 'string' && !('mark' in row)) {
      return row as unknown as ResultRow
    }
    const mark = text(row.mark) || text(row.outcome)
    const forfeit = row.forfeit === true || mark === 'FW' || mark === 'FL'
    const outcome: ResultRow['outcome'] = mark === 'FW' || mark === 'W'
      ? 'W'
      : mark === 'FL' || mark === 'L'
        ? 'L'
        : mark === 'T'
          ? 'T'
          : 'NR'
    const label = text(row.final_label)
    const badge: ResultRow['final_badge'] = label === 'Gold Cup' || label === 'Silver Cup' ? label : null
    return {
      id: text(row.match_id) || text(row.id) || `match-${index}`,
      date: text(row.date),
      opponent: text(row.opponent),
      ground: typeof row.ground === 'string' ? row.ground : null,
      outcome,
      forfeit,
      result: text(row.result) || mark,
      scorecard_url: text(row.scorecard_url),
      opponent_logo: logoOf(row.opponent_logo),
      innings: mapInnings(row.innings),
      batted_first: typeof row.batted_first === 'boolean' ? row.batted_first : typeof row.battedFirst === 'boolean' ? row.battedFirst : null,
      final_badge: badge,
    }
  })
}

export function mapGrounds(value: unknown): Dossier['grounds'] {
  if (isRecord(value) && Array.isArray(value.favourite) && Array.isArray(value.jinxed)) {
    return { favourite: value.favourite as GroundCard[], jinxed: value.jinxed as GroundCard[] }
  }
  if (!Array.isArray(value)) return { favourite: [], jinxed: [] }
  const cards = value.filter(isRecord).map(groundCard).filter((card): card is GroundCard => card !== null)
  const favourite = cards.filter(card => rateNumber(card) >= 0.5).sort((a, b) => rateNumber(b) - rateNumber(a) || a.name.localeCompare(b.name))
  const jinxed = cards.filter(card => rateNumber(card) < 0.5).sort((a, b) => rateNumber(a) - rateNumber(b) || a.name.localeCompare(b.name))
  return { favourite, jinxed }
}

export function mapBeat(value: unknown): { areas: BeatArea[] } | undefined {
  if (!isRecord(value) || !Array.isArray(value.areas)) return undefined
  const areas = value.areas.map(mapBeatArea).filter((area): area is BeatArea => area !== null)
  return areas.length ? { areas } : undefined
}

export function mapInsight(value: unknown, kind: 'strength' | 'weakness'): Insight | undefined {
  if (!isRecord(value)) return undefined
  if (typeof value.lead === 'string') return value as unknown as Insight
  if (kind === 'strength') return mapStrength(value)
  return mapWeakness(value)
}

export function mapPrepare(value: unknown): PrepareNext | undefined {
  if (!isRecord(value)) return undefined
  if (typeof value.opponent === 'string') return value as unknown as PrepareNext
  const opponent = isRecord(value.opponent) ? value.opponent : null
  const name = opponent ? text(opponent.name) : text(isRecord(value.opponent_scouting) ? value.opponent_scouting.name : '')
  const when = opponent ? text(opponent.last_played_on) : ''
  const areas = isRecord(value.opponent_scouting) && Array.isArray(value.opponent_scouting.areas)
    ? value.opponent_scouting.areas.filter(isRecord)
    : []
  const toss = areas.find(area => area.key === 'toss_plan' || text(area.title).toLowerCase() === 'toss plan')
  const watch = Array.isArray(value.key_players_to_watch) ? value.key_players_to_watch.filter(isRecord) : []
  const strengths = Array.isArray(value.own_strengths) ? value.own_strengths.filter(isRecord) : []
  const weaknesses = Array.isArray(value.own_weaknesses) ? value.own_weaknesses.filter(isRecord) : []
  const threats = [
    ...watch.filter(row => row.side === 'opponent').map(row => `${text(row.name)}: ${text(row.reason)}`.replace(/: $/, '')),
    ...areas.filter(area => area.key !== 'toss_plan' && text(area.text)).slice(0, 4).map(area => text(area.text)),
  ].filter(Boolean)
  const checklist = [
    ...strengths.map(row => text(row.text)),
    ...weaknesses.map(row => text(row.text)),
    ...watch.filter(row => row.side === 'us').map(row => `${text(row.name)}: ${text(row.reason)}`),
  ].filter(Boolean)
  const thin = value.basis === 'none' || name.length === 0
  return {
    opponent: name || 'No opponent on the card',
    when: when || (value.basis === 'most_recent_opponent' ? 'Most recent opponent' : 'No date on the card'),
    ground: typeof value.ground === 'string' ? value.ground : null,
    toss: toss ? text(toss.text) || 'Play the pitch. No toss plan in this window.' : 'Play the pitch. No toss plan in this window.',
    threats,
    checklist,
    thin,
    note: thin ? 'Limited data. No next opponent is on the card yet.' : null,
  }
}

export function isolateView(dossier: Dossier, view: View): Dossier {
  if (view === 'anonymous') {
    const next: Dossier = {
      ...dossier,
      view,
      players: {
        batters: [],
        bowlers: [],
        economical: [],
        fielders: [],
        slow: [],
        expensive: [],
        low: [],
        qualifier_note: dossier.players.qualifier_note,
      },
      grounds: { favourite: [], jinxed: [] },
    }
    delete next.how_to_beat
    delete next.strength
    delete next.weakness
    delete next.prepare
    return next
  }
  if (view === 'opponent') {
    const next: Dossier = { ...dossier, view }
    delete next.strength
    delete next.weakness
    delete next.prepare
    return next
  }
  const next: Dossier = { ...dossier, view: 'self' }
  delete next.how_to_beat
  return next
}

function mapStrength(value: Record<string, unknown>): Insight | undefined {
  const areas = Array.isArray(value.areas) ? value.areas.filter(isRecord) : []
  if (!areas.length) return undefined
  const points = areas.map(area => text(area.text)).filter(Boolean)
  const players = areas.flatMap(area => areaPlayers(area)).slice(0, 6)
  const thin = areas.every(area => area.thin === true)
  return {
    lead: points[0] ?? 'Limited data.',
    points: points.slice(1),
    players,
    thin,
    note: thin ? 'Limited data. The closest read is shown above.' : null,
  }
}

function mapWeakness(value: Record<string, unknown>): Insight | undefined {
  const collapse = isRecord(value.collapse_points) ? value.collapse_points : {}
  const extras = isRecord(value.high_extras) ? value.high_extras : {}
  const drop = isRecord(value.chase_defend_dropoff) ? value.chase_defend_dropoff : {}
  const slow = Array.isArray(value.slow_starters) ? value.slow_starters.filter(isRecord) : []
  const slumps = Array.isArray(value.last5_slumps) ? value.last5_slumps.filter(isRecord) : []
  const spells = Array.isArray(value.expensive_spells) ? value.expensive_spells.filter(isRecord) : []
  const points = [
    text(collapse.text),
    text(extras.text),
    text(drop.text),
    spells.length ? `Expensive spells: ${spells.map(row => `${text(row.name)} econ ${oneDecimal(num(row.economy) ?? 0)}`).join(', ')}.` : '',
    slumps.length ? `Last 5 slumps: ${slumps.map(row => text(row.name)).filter(Boolean).join(', ')}.` : '',
  ].filter(Boolean)
  const players = [
    ...slow.map(row => playerCard(
      text(row.name),
      ['bat'],
      `${int(row.runs)} runs off ${int(row.balls)} (${int(row.innings)} inns)`,
      num(row.strike_rate) == null ? '–' : oneDecimal(num(row.strike_rate) ?? 0),
      'Strike rate',
      40,
      'cold',
      'Slow starter SR 45 or under',
    )),
    ...slumps.map(row => playerCard(
      text(row.name),
      [],
      `Batting ${text(row.batting) || '–'} · bowling ${text(row.bowling) || '–'}`,
      text(row.batting) === 'cold' ? 'Cold' : 'Cold',
      'Last 5',
      30,
      'cold',
      'Last 5 is cold versus the season baseline',
    )),
  ]
  const thin = collapse.thin === true || drop.thin === true || (slow.length === 0 && points.length === 0)
  const lead = slow.length
    ? `Slow starters: ${slow.map(row => text(row.name)).filter(Boolean).join(', ')}.`
    : (points[0] ?? 'Limited data. No weakness is qualified in this window.')
  if (!points.length && !players.length && lead === 'Limited data. No weakness is qualified in this window.') {
    return {
      lead,
      points: [],
      players: [],
      thin: true,
      note: 'Limited data.',
    }
  }
  return { lead, points, players, thin, note: thin ? 'Limited data. The closest read is shown above.' : null }
}

function mapBeatArea(raw: unknown): BeatArea | null {
  if (!isRecord(raw)) return null
  const title = text(raw.title)
  if (!title) return null
  const id = text(raw.id) || text(raw.key) || title.toLowerCase().replace(/[^a-z0-9]+/g, '-')
  const body = text(raw.body) || text(raw.text)
  const thin = raw.thin === true
  return {
    id,
    title,
    body: body || 'Nothing qualified in this window.',
    thin,
    ...(thin ? { fallback: text(raw.fallback) || 'Limited data. The closest read is shown above.' } : {}),
  }
}

function pointRows(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return []
  return value.filter(isRecord).filter(row => isRecord(row.official_points))
}

function officialTable(players: unknown, stats?: unknown): StatTable {
  const fromPlayers = pointRows(players)
  const fromStats = isRecord(stats) ? pointRows(stats.total) : []
  const rows = fromPlayers.length ? fromPlayers : fromStats
  return table(
    [
      { key: 'name', label: 'Player' },
      { key: 'batting', label: 'Bat' },
      { key: 'bowling', label: 'Bowl' },
      { key: 'fielding', label: 'Field' },
      { key: 'total', label: 'Points' },
      { key: 'mom', label: 'MOM' },
    ],
    rows.map(row => {
      const points = isRecord(row.official_points) ? row.official_points : {}
      return statRow(aName(row), {
        batting: int(points.batting),
        bowling: int(points.bowling),
        fielding: int(points.fielding),
        total: int(points.total),
        mom: int(points.mom),
      })
    }),
    rows.length
      ? 'CricClubs rankings points for the season behind this period. Last 5 uses the current season.'
      : 'No official points in this window.',
  )
}

function batterCard(row: Record<string, unknown>): PlayerCard {
  const batting = bat(row)
  const form = formBadge(formOfPlayer(row).batting)
  const rate = num(batting.strike_rate)
  return playerCard(
    aName(row),
    ['bat'],
    `${int(batting.runs)} runs · ${int(batting.innings)} inns · ${int(batting.balls)} balls`,
    rate == null ? String(int(batting.runs)) : oneDecimal(rate),
    rate == null ? 'Runs' : 'Strike rate',
    int(batting.runs),
    form,
    formNote(form, 'batting'),
  )
}

function bowlerCard(row: Record<string, unknown>): PlayerCard {
  const bowling = bowl(row)
  const form = formBadge(formOfPlayer(row).bowling)
  return playerCard(
    aName(row),
    ['bowl'],
    `${oneDecimal(num(bowling.overs) ?? int(bowling.balls) / 6)} ov · econ ${num(bowling.economy) == null ? '–' : oneDecimal(num(bowling.economy) ?? 0)}`,
    String(int(bowling.wickets)),
    'Wickets',
    int(bowling.wickets),
    form,
    formNote(form, 'bowling'),
  )
}

function econCard(row: Record<string, unknown>): PlayerCard {
  const bowling = bowl(row)
  const form = formBadge(formOfPlayer(row).bowling)
  return playerCard(
    aName(row),
    ['bowl'],
    `${oneDecimal(num(bowling.overs) ?? int(bowling.balls) / 6)} ov · ${int(bowling.wickets)} wkts`,
    num(bowling.economy) == null ? '–' : oneDecimal(num(bowling.economy) ?? 0),
    'Economy',
    economyBar(num(bowling.economy)),
    form,
    formNote(form, 'bowling'),
  )
}

function areaPlayers(area: Record<string, unknown>): PlayerCard[] {
  if (!Array.isArray(area.players)) return []
  return area.players.filter(isRecord).map(row => playerCard(
    text(row.name),
    [],
    text(area.title) || text(area.key),
    '',
    '',
    50,
    null,
    null,
  ))
}

function playerCard(
  name: string,
  roles: PlayerCard['roles'],
  detail: string,
  value: string,
  unit: string,
  bar: number,
  form: FormBadge | null,
  formNote: string | null,
): PlayerCard {
  return { name, roles, detail, value, unit, bar, form, form_note: formNote }
}

function formNote(form: FormBadge | null, kind: 'batting' | 'bowling'): string | null {
  if (form !== 'hot' && form !== 'cold') return null
  return kind === 'batting'
    ? `Last 5 batting is ${form} versus the season baseline`
    : `Last 5 bowling is ${form} versus the season baseline`
}

function formBadge(value: unknown): FormBadge | null {
  if (value === 'hot' || value === 'cold' || value === 'steady') return value
  return null
}

function scale(cards: PlayerCard[]): PlayerCard[] {
  const max = cards.reduce((best, card) => Math.max(best, card.bar), 0)
  if (!max) return cards
  return cards.map(card => ({ ...card, bar: Math.round(100 * card.bar / max) }))
}

function economyBar(economy: number | null): number {
  if (economy == null) return 0
  return Math.max(0, Math.round(100 - economy * 8))
}

function ranked(rows: Record<string, unknown>[], score: (row: Record<string, unknown>) => number): Record<string, unknown>[] {
  return [...rows].sort((a, b) => score(b) - score(a) || aName(a).localeCompare(aName(b))).slice(0, 6)
}

function groundCard(row: Record<string, unknown>): GroundCard | null {
  const name = text(row.name)
  if (!name) return null
  const played = int(row.played)
  const won = int(row.won)
  const lost = int(row.lost)
  const rate = num(row.win_rate)
  return {
    name,
    won,
    lost,
    played,
    rate: rate == null ? (played ? pct(won / played) : '–') : pct(rate),
    thin: row.thin === true || played < 2,
  }
}

function rateNumber(card: GroundCard): number {
  const parsed = Number(card.rate.replace('%', ''))
  return Number.isFinite(parsed) ? parsed / 100 : 0
}

function avgConceded(value: Record<string, unknown>): string {
  const bowling = num(value.bowling_innings)
  const runs = num(value.runs_conceded)
  if (bowling === 0) return '–'
  if (bowling != null && bowling > 0 && runs != null) return oneDecimal(runs / bowling)
  const precomputed = num(value.avg_runs_conceded)
  if (precomputed != null) return oneDecimal(precomputed)
  return '–'
}

function formSummary(wins: number, losses: number, players: unknown): string {
  const lead = leadersFrom(players)
  let text = `${wins}–${losses} record.`
  if (lead.run && lead.wicket) text += ` ${lead.run.name} leads the runs (${lead.run.runs}), ${lead.wicket.name} the wickets (${lead.wicket.wickets}).`
  else if (lead.run) text += ` ${lead.run.name} leads the runs (${lead.run.runs}).`
  else if (lead.wicket) text += ` ${lead.wicket.name} leads the wickets (${lead.wicket.wickets}).`
  return text
}

function strategyNotes(
  value: Record<string, unknown>,
  batting: { played: number; won: number; rate: number | null },
  chasing: { played: number; won: number; rate: number | null },
  toss: Record<string, unknown>,
  wonToss: { played: number; won: number; rate: number | null },
  lostToss: { played: number; won: number; rate: number | null },
  players: unknown,
): string[] {
  const notes: string[] = []
  if (batting.played && chasing.played) {
    const setRate = batting.won / batting.played
    const chaseRate = chasing.won / chasing.played
    const edge = setRate > chaseRate
      ? 'stronger setting a total'
      : setRate < chaseRate
        ? 'stronger chasing; consider batting first'
        : 'no clear edge'
    notes.push(`Win rate batting first ${sitePct(batting.won, batting.played)} vs chasing ${sitePct(chasing.won, chasing.played)} — ${edge}.`)
  }
  const choseBat = int(toss.chose_bat)
  const choseBowl = int(toss.chose_bowl)
  const decided = choseBat + choseBowl
  if (decided > 0) {
    const preferBowl = choseBowl >= choseBat
    notes.push(`Toss winners choose to ${preferBowl ? 'bowl' : 'bat'} (${Math.max(choseBowl, choseBat)}/${decided}).`)
  }
  if ((isRecord(value.won_toss) || isRecord(value.lost_toss)) && (wonToss.played || lostToss.played)) {
    notes.push(`After winning the toss the record is ${wonToss.won}/${wonToss.played}; after losing it, ${lostToss.won}/${lostToss.played}.`)
  }
  const bowling = num(value.bowling_innings)
  if (bowling != null && bowling > 0) {
    const extras = int(value.extras_conceded)
    notes.push(`Extras conceded: ${extras} across ${bowling} bowling innings (${oneDecimal(extras / bowling)} a match).`)
  }
  const share = batShareNote(players)
  if (share) notes.push(share)
  return notes
}

function leadersFrom(players: unknown): {
  run: { name: string; runs: number } | null
  wicket: { name: string; wickets: number } | null
  batters: Array<{ name: string; runs: number }>
} {
  const rows = Array.isArray(players) ? players.filter(isRecord) : []
  const batters = rows
    .map((row) => ({ name: aName(row), runs: int(isRecord(row.batting) ? row.batting.runs : row.runs) }))
    .filter((row) => row.name && row.name !== 'Player' && row.runs > 0)
    .sort((a, b) => b.runs - a.runs || a.name.localeCompare(b.name))
  const bowlers = rows
    .map((row) => ({ name: aName(row), wickets: int(isRecord(row.bowling) ? row.bowling.wickets : row.wickets) }))
    .filter((row) => row.name && row.name !== 'Player' && row.wickets > 0)
    .sort((a, b) => b.wickets - a.wickets || a.name.localeCompare(b.name))
  return { run: batters[0] ?? null, wicket: bowlers[0] ?? null, batters }
}

function batShareNote(players: unknown): string | null {
  const batters = leadersFrom(players).batters
  const total = batters.reduce((sum, row) => sum + row.runs, 0)
  if (!total || batters.length < 2) return null
  const share = Math.round(100 * (batters[0].runs + batters[1].runs) / total)
  return `${batters[0].name} and ${batters[1].name} make ${share}% of bat runs — get them early.`
}

function sitePct(won: number, played: number): string {
  if (!played) return '–'
  return `${Math.round((100 * won) / played)}%`
}

function mapInnings(value: unknown): ResultRow['innings'] {
  if (!Array.isArray(value)) return []
  return value.filter(isRecord).map((inn) => ({
    team: text(inn.team),
    logo: logoOf(inn.logo),
    runs: int(inn.runs),
    wickets: int(inn.wickets != null ? inn.wickets : inn.wkts),
    overs: inn.overs == null || inn.overs === '' ? '' : String(inn.overs),
  }))
}

function logoOf(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed || null
}

function tally(value: unknown): { played: number; won: number; rate: number | null } {
  if (!isRecord(value)) return { played: 0, won: 0, rate: null }
  return { played: int(value.played), won: int(value.won), rate: num(value.rate) }
}

function formOf(value: unknown): Overview['form'] {
  if (!Array.isArray(value)) return []
  return value.map((item, index) => {
    if (isRecord(item) && typeof item.code === 'string') {
      return { code: item.code, tip: typeof item.tip === 'string' ? item.tip : item.code }
    }
    if (typeof item !== 'string') return { code: 'NR', tip: `Result ${index + 1}` }
    return { code: item, tip: formTip(item) }
  })
}

function formTip(code: string): string {
  if (code === 'W') return 'Win'
  if (code === 'L') return 'Loss'
  if (code === 'FW') return 'Forfeited win'
  if (code === 'FL') return 'Forfeited loss'
  if (code === 'T') return 'Tie'
  if (code === 'NR') return 'No result'
  return code
}

function qualifierNote(stats: unknown): string {
  const minimums = isRecord(stats) && isRecord(stats.minimums) ? stats.minimums : null
  if (!minimums) return 'Qualified players use the window minimums. Hot and cold compare the last 5 with the season baseline.'
  const inns = int(minimums.batting_innings)
  const balls = int(minimums.batting_balls)
  const overs = num(minimums.bowling_overs)
  const sr = num(minimums.slow_starter_sr) ?? 45
  return `${inns}+ inns & ${balls}+ balls · ${overs == null ? 'the bowling minimum' : `${oneDecimal(overs)}+ overs`}. Slow starter SR ${oneDecimal(sr)} or under. Hot and cold compare the last 5 with the season baseline.`
}

function table(columns: StatColumn[], rows: StatRow[], note: string): StatTable {
  if (!rows.length) return { columns, rows: [], note }
  return { columns, rows, note }
}

function statRow(name: string, values: Record<string, number | null>): StatRow {
  const cells: Record<string, string> = { name }
  const sort: Record<string, number | null> = { name: null }
  for (const [key, value] of Object.entries(values)) {
    cells[key] = value == null ? '–' : oneDecimal(value)
    sort[key] = value
  }
  return { name, cells, sort }
}

function mapStandings(value: unknown): Overview['standings'] {
  if (!isRecord(value)) return null
  const position = positionText(value)
  if (!position) return null
  const playoff = playoffOf(value)
  return {
    position,
    played: count(value.played),
    won: count(value.won),
    lost: count(value.lost),
    nr: count(value.nr),
    points: count(value.points),
    nrr: nrrText(value.nrr),
    playoff: playoff.text,
    playoff_muted: playoff.muted,
    series: text(value.series),
  }
}

function positionText(value: Record<string, unknown>): string {
  if (typeof value.position === 'string' && value.position.trim()) return value.position
  if (typeof value.position === 'number' && Number.isFinite(value.position)) {
    const of = typeof value.of === 'number' && Number.isFinite(value.of) ? ` of ${value.of}` : ''
    const group = text(value.group)
    return `${ordinal(value.position)}${of}${group ? ` · ${group}` : ''}`
  }
  return ''
}

function ordinal(n: number): string {
  const v = n % 100
  const suf = (v >= 11 && v <= 13) ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] || 'th'
  return `${n}${suf}`
}

function nrrText(value: unknown): string {
  if (typeof value === 'string') return value || '–'
  if (value == null || value === '') return '–'
  const x = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(x)) return '–'
  return (x > 0 ? '+' : '') + x.toFixed(4).replace(/0+$/, '').replace(/\.$/, '')
}

function playoffOf(value: Record<string, unknown>): { text: string | null; muted: boolean } {
  if (typeof value.playoff === 'string') return { text: value.playoff || null, muted: Boolean(value.playoff_muted) }
  if (isRecord(value.playoff)) {
    const label = value.playoff.text
    return {
      text: typeof label === 'string' ? (label || null) : null,
      muted: Boolean(value.playoff.muted),
    }
  }
  return { text: null, muted: Boolean(value.playoff_muted) }
}

function count(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) return Number(value)
  return 0
}

function emptyOverview(): Overview {
  return {
    record_w: 0,
    record_l: 0,
    win_rate: '–',
    avg_score: '–',
    avg_conceded: '–',
    bat_first: '–',
    bat_first_detail: '0/0',
    chase: '–',
    chase_detail: '0/0',
    tosses: '–',
    tosses_detail: '0/0',
    toss_bat: 0,
    toss_bowl: 0,
    form: [],
    summary: '',
    standings: null,
    matchups: [],
    notes: [],
  }
}

function emptyPlayers(stats: unknown): Dossier['players'] {
  return {
    batters: [],
    bowlers: [],
    economical: [],
    fielders: [],
    slow: [],
    expensive: [],
    low: [],
    qualifier_note: qualifierNote(stats),
  }
}

function isSnapshotOverview(value: unknown): value is Record<string, unknown> {
  return isRecord(value) && (typeof value.matches === 'number' || typeof value.wins === 'number' || isRecord(value.batting_first) || isRecord(value.toss))
}

function isUiOverview(value: unknown): value is Overview {
  return isRecord(value) && typeof value.record_w === 'number' && Array.isArray(value.matchups)
}

function isUiPlayers(value: unknown): value is Dossier['players'] {
  return isRecord(value) && Array.isArray(value.batters) && Array.isArray(value.bowlers)
}

function isUiStats(value: unknown): value is Dossier['stats'] {
  return isRecord(value) && isRecord(value.batting) && Array.isArray(value.batting.columns) && Array.isArray(value.batting.rows)
}

function toPeriod(value: unknown): PeriodOption | null {
  if (typeof value === 'string') {
    const period = { id: value, label: value === 'last5' ? 'Last 5' : value }
    return isBothLabel(period) ? null : period
  }
  if (isRecord(value) && typeof value.id === 'string' && typeof value.label === 'string') {
    const period = { id: value.id, label: value.id === 'last5' ? 'Last 5' : value.label }
    return isBothLabel(period) ? null : period
  }
  return null
}

function isBothLabel(period: { id: string; label: string }): boolean {
  const id = period.id.trim().toLowerCase().replace(/[_\s]+/g, '-')
  const label = period.label.trim().toLowerCase()
  return id === 'both' || id === 'both-seasons' || label === 'both' || label === 'both seasons'
}

function bat(row: Record<string, unknown>): Record<string, unknown> {
  return isRecord(row.batting) ? row.batting : {}
}

function bowl(row: Record<string, unknown>): Record<string, unknown> {
  return isRecord(row.bowling) ? row.bowling : {}
}

function field(row: Record<string, unknown>): Record<string, unknown> {
  return isRecord(row.fielding) ? row.fielding : {}
}

function formOfPlayer(row: Record<string, unknown>): Record<string, unknown> {
  return isRecord(row.last5_form) ? row.last5_form : {}
}

function fieldTotal(row: Record<string, unknown>): number {
  const item = field(row)
  return int(item.catches) + int(item.keeper_catches) + int(item.run_outs) + int(item.stumpings)
}

function aName(row: Record<string, unknown>): string {
  return text(row.name) || text(row.player_id) || 'Player'
}

function arrayOf(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter(isRecord) : []
}

function oneDecimal(value: number): string {
  if (!Number.isFinite(value)) return '–'
  const rounded = Math.round(value * 10) / 10
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)
}

function pct(rate: number): string {
  if (!Number.isFinite(rate)) return '–'
  const value = Math.round(rate * 1000) / 10
  return `${Number.isInteger(value) ? String(value) : value.toFixed(1)}%`
}

function int(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
