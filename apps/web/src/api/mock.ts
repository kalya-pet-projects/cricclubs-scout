import { formatScanLine } from '../lib/scan'
import { isBothPeriod, periodOptions } from '../lib/tabs'
import type {
  AdminEscalation,
  AdminLists,
  Api,
  ApproveBody,
  BeatArea,
  Dossier,
  ClaimTeamBody,
  ClaimTeamResponse,
  CreatedLeague,
  CricketClaim,
  CricketClaimsList,
  CricketLeagueRequestsList,
  LeagueRequestRecord,
  RequestNewLeagueBody,
  RequestNewLeagueResponse,
  CricketDispute,
  Grant,
  ReportFakeBody,
  GrantInput,
  Insight,
  League,
  Me,
  Overview,
  PeriodOption,
  Persona,
  PlayerCard,
  PrepareNext,
  RequestBody,
  ResultRow,
  StatTable,
  View,
} from './types'

export class ApiError extends Error {
  status: number
  code?: string
  data?: Record<string, unknown>
  constructor(status: number, message: string, code?: string, data?: Record<string, unknown>) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.data = data
  }
}

const LEAGUE = '11111111-1111-4111-8111-111111111111'
const FALCONS = '22222222-2222-4222-8222-222222222222'
const VODOO = '33333333-3333-4333-8333-333333333333'
const SUNRISE = '44444444-4444-4444-8444-444444444444'
const DECCAN = '55555555-5555-4555-8555-555555555555'
const ADMIN = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const PLAYER = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const PENDING = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const KAKASHI = '99999999-9999-4999-8999-999999999999'
const RIYA = '88888888-8888-4888-8888-888888888888'
const SCOUT = '77777777-7777-4777-8777-777777777777'

const SEASONS: PeriodOption[] = [
  { id: 'current', label: 'DDCL Fall 2026' },
  { id: 'last', label: 'DDCL Summer 26' },
  { id: 'prev2', label: 'DDCL Spring 2026' },
]

const PERIODS: PeriodOption[] = [{ id: 'last5', label: 'Last 5' }, ...SEASONS]

const LOGOS: Record<string, string> = {
  [FALCONS]: 'https://media.cricclubs.com/documentsRep/teamLogos/3c575945-947f-4b39-a26a-9a0f938127a4.png',
  [VODOO]: 'https://media.cricclubs.com/documentsRep/teamLogos/cdbd7647-2bdb-4af7-bcee-c86f153e6f52.jpg',
  [SUNRISE]: 'https://media.cricclubs.com/documentsRep/teamLogos/1ed4cd12-29a6-4269-a903-4c614bf8151d.jpg',
  [DECCAN]: 'https://media.cricclubs.com/documentsRep/teamLogos/30358e13-46be-45ca-b7c0-cb1693a1d3e8.jpg',
}

const CATALOG: Array<{ id: string; name: string }> = [
  { id: FALCONS, name: 'Bay Area Falcons' },
  { id: VODOO, name: 'Vodoo Rangers' },
  { id: SUNRISE, name: 'Sunrise Strikers' },
  { id: DECCAN, name: 'Deccan Chargers' },
]

function clone<T>(value: T): T {
  return structuredClone(value)
}

function grant(userId: string, teamId: string, isTagged: boolean, scope: Grant['scope']): Grant {
  const team = CATALOG.find(item => item.id === teamId)
  return {
    id: `grant-${userId}-${teamId}`,
    league_id: LEAGUE,
    league_name: 'DDCL',
    team_id: teamId,
    team_name: team?.name ?? 'Team',
    is_tagged: isTagged,
    scope,
  }
}

function personaMe(persona: Persona): Me {
  if (persona === 'admin') {
    return {
      id: ADMIN,
      email: 'admin@cricscout.local',
      role: 'admin',
      status: 'approved',
      requested_name: 'Kunal',
      requested_league: 'DDCL',
      requested_team: 'Bay Area Falcons',
      requested_fpl_team_id: null,
      grants: [grant(ADMIN, FALCONS, true, 'team')],
    }
  }
  if (persona === 'player') {
    return {
      id: PLAYER,
      email: 'player@cricscout.local',
      role: 'player',
      status: 'approved',
      requested_name: 'Amit Pinge',
      requested_league: 'DDCL',
      requested_team: 'Bay Area Falcons',
      requested_fpl_team_id: null,
      grants: [grant(PLAYER, FALCONS, true, 'team')],
    }
  }
  return {
    id: PENDING,
    email: 'pending@cricscout.local',
    role: 'player',
    status: 'pending',
    requested_name: null,
    requested_league: null,
    requested_team: null,
    requested_fpl_team_id: null,
    grants: [],
  }
}

export function demoMe(persona: Persona): Me {
  return clone(personaMe(persona))
}

function playerCard(
  name: string,
  roles: PlayerCard['roles'],
  detail: string,
  value: string,
  unit: string,
  bar: number,
  form: PlayerCard['form'] = null,
  formNote: string | null = null,
): PlayerCard {
  return { name, roles, detail, value, unit, bar, form, form_note: formNote }
}

function batTable(rows: Array<[string, number, number, string, string]>): StatTable {
  return {
    columns: [
      { key: 'name', label: 'Player' },
      { key: 'inns', label: 'Inns' },
      { key: 'runs', label: 'Runs' },
      { key: 'sr', label: 'SR' },
      { key: 'avg', label: 'Avg' },
    ],
    rows: rows.map(([name, inns, runs, sr, avg]) => ({
      name,
      cells: { name, inns: String(inns), runs: String(runs), sr, avg },
      sort: { name: null, inns, runs, sr: Number(sr), avg: Number(avg) },
    })),
    note: 'Every player who appears in this period. Tap a column to sort. The name stays put.',
  }
}

function bowlTable(rows: Array<[string, string, number, string]>): StatTable {
  return {
    columns: [
      { key: 'name', label: 'Player' },
      { key: 'overs', label: 'Ov' },
      { key: 'wickets', label: 'Wkts' },
      { key: 'econ', label: 'Econ' },
    ],
    rows: rows.map(([name, overs, wickets, econ]) => ({
      name,
      cells: { name, overs, wickets: String(wickets), econ },
      sort: { name: null, overs: Number(overs), wickets, econ: Number(econ) },
    })),
    note: '4+ overs in a full season, 2+ in the last 5. Ranked by wickets, then economy.',
  }
}

function fieldTable(rows: Array<[string, number, number, number, number]>): StatTable {
  return {
    columns: [
      { key: 'name', label: 'Player' },
      { key: 'ct', label: 'Ct' },
      { key: 'wk', label: 'WK ct' },
      { key: 'ro', label: 'Run outs' },
      { key: 'st', label: 'Stumpings' },
    ],
    rows: rows.map(([name, ct, wk, ro, st]) => ({
      name,
      cells: { name, ct: String(ct), wk: String(wk), ro: String(ro), st: String(st) },
      sort: { name: null, ct, wk, ro, st },
    })),
    note: 'From opponent dismissal text. A shared run-out credits each fielder.',
  }
}

function totalTable(rows: Array<[string, number, number]>): StatTable {
  return {
    columns: [
      { key: 'name', label: 'Player' },
      { key: 'mat', label: 'Mat' },
      { key: 'pts', label: 'Points' },
    ],
    rows: rows.map(([name, mat, pts]) => ({
      name,
      cells: { name, mat: String(mat), pts: String(pts) },
      sort: { name: null, mat, pts },
    })),
    note: 'CricClubs rankings points for the season in the period menu. Last 5 uses the current season.',
  }
}

function result(
  id: string,
  date: string,
  opponent: string,
  ground: string,
  outcome: ResultRow['outcome'],
  forfeit: boolean,
  summary: string,
  innings: ResultRow['innings'],
  badge: ResultRow['final_badge'],
): ResultRow {
  return {
    id,
    date,
    opponent,
    ground,
    outcome,
    forfeit,
    result: summary,
    scorecard_url: `https://cricclubs.com/DublinandDanvilleCricketLeague/results/${id}`,
    innings: forfeit ? [] : innings,
    batted_first: forfeit ? null : true,
    final_badge: badge,
  }
}

const VODOO_BEAT: BeatArea[] = [
  { id: 'toss', title: 'Toss plan', thin: false, body: 'Win the toss and bowl. They have won 6 of 8 setting a total and 2 of 5 chasing this season and the last 5. Lose the toss and you bat first: be disciplined, because Pradeep Rajagopal and Deepak Vidyadharan win the chases.' },
  { id: 'sloggers', title: 'Sloggers', thin: false, body: 'Pradeep Rajagopal (SR 148, 286 off 193, 14 sixes, 62% boundaries, usually bats at 3). Take the pace off, bowl cutters and wide yorkers, and protect the long boundary. Often caught — keep catchers in the deep.' },
  { id: 'rotation', title: 'Rotation experts', thin: false, body: 'Deepak Vidyadharan (SR 112, 214 off 191, 31% boundaries, about 38% dots). Cut off the single with a ring field and bowl for dots so the pressure moves to the other end.' },
  { id: 'slow', title: 'Slow starters', thin: false, body: 'Sumant S (SR 41, 48 off 117, about 54% dots, usually bats at 5). Bowl dots and field a ring. He soaks up balls without releasing the pressure.' },
  { id: 'chase', title: 'Chase experts', thin: false, body: 'Pradeep Rajagopal (96 off 61 in winning chases, usually bats at 3) and Deepak Vidyadharan (74 off 58). When defending, plan your best overs for when they come in and keep them off strike.' },
  { id: 'attack', title: 'Bowlers to attack', thin: false, body: 'Jithendra Motupalli (opens 4 of 6, econ 8.4, 18 overs, 6 wickets, 11 wides). Go after him in the powerplay.' },
  { id: 'see', title: 'Bowlers to see off', thin: false, body: 'Rajesh Movva (econ 5.6, 11 wickets, 22 overs). See him off and rotate the strike. Target the other bowlers.' },
  { id: 'powerplay', title: 'Powerplay and extras', thin: false, body: 'The powerplay is when they wobble: 14 wickets fell by over 6 across 7 innings. Their bowlers also give away extras: 22 wides and 4 no-balls. Make them bowl it again.' },
  { id: 'grounds', title: 'Grounds', thin: false, body: 'At Dublin Sports Ground they thrive (5W–1L, averaging 148 batting first). A bigger par is needed there. At Fallon they have lost 3 of 4.' },
  { id: 'surprise', title: 'Surprise packages', thin: true, body: 'Closest: Dinesh Anandasayanam (164 runs, SR 129) and Arun Salotagi (9 wickets, econ 6.4). Both have been in the recent sample.', fallback: 'Limited data. Nobody has missed the last 5, so this is the nearest package.' },
]

function overviewFor(teamName: string, last5: boolean, record: [number, number]): Overview {
  const [won, lost] = record
  const played = won + lost
  return {
    record_w: won,
    record_l: lost,
    win_rate: played ? `${Math.round(100 * won / played)}%` : '–',
    avg_score: last5 ? '142' : '136',
    avg_conceded: last5 ? '128' : '131',
    bat_first: last5 ? '50%' : '62%',
    bat_first_detail: last5 ? '1/2' : '5/8',
    chase: last5 ? '67%' : '40%',
    chase_detail: last5 ? '2/3' : '2/5',
    tosses: last5 ? '40%' : '55%',
    tosses_detail: last5 ? '2/5' : '6/11',
    toss_bat: last5 ? 1 : 2,
    toss_bowl: last5 ? 1 : 4,
    form: [
      { code: 'W', tip: 'Win · 2026-10-18 vs Deccan Chargers' },
      { code: 'FW', tip: 'Forfeited win · 2026-10-04 vs Sunrise Strikers' },
      { code: 'L', tip: 'Loss · 2026-09-20 vs Bay Area Falcons' },
      { code: 'W', tip: 'Win · 2026-09-06 vs Loyals' },
    ],
    summary: `${won}–${lost} record. The top order sets the tone, and the death bowling decides the close ones.`,
    standings: {
      position: teamName === 'Vodoo Rangers' ? '1st of 18 · Group A' : teamName === 'Bay Area Falcons' ? '5th of 18 · Group A' : '8th of 18',
      played: last5 ? 5 : 11,
      won,
      lost,
      nr: 0,
      points: won * 2,
      nrr: teamName === 'Vodoo Rangers' ? '+1.42' : '+0.18',
      playoff: teamName === 'Vodoo Rangers' ? 'Winner – Gold Cup' : teamName === 'Deccan Chargers' ? 'Runner-up – Gold Cup' : null,
      playoff_muted: false,
      series: last5 ? 'DDCL Fall 2026' : 'DDCL Fall 2026',
    },
    matchups: [
      { label: 'Batting first', won: last5 ? 1 : 5, played: last5 ? 2 : 8 },
      { label: 'Chasing', won: last5 ? 2 : 2, played: last5 ? 3 : 5 },
      { label: 'Won toss', won: last5 ? 1 : 4, played: last5 ? 2 : 6 },
      { label: 'Lost toss', won: last5 ? 2 : 3, played: last5 ? 3 : 5 },
    ],
    notes: [
      'Toss winners choose to bowl more often than bat.',
      `${teamName} are stronger setting a total than chasing in the full season.`,
      'First-innings totals average 148 (range 112–186).',
    ],
  }
}

function playersFor(kind: 'vodoo' | 'falcons' | 'other'): Dossier['players'] {
  if (kind === 'vodoo') {
    return {
      batters: [
        playerCard('Pradeep Rajagopal', ['bat'], '286 runs · 7 inns · best 74 · avg 47.6', '148.0', 'Strike rate', 100, 'hot', 'Last 5 SR 162 vs season baseline 141'),
        playerCard('Deepak Vidyadharan', ['ar'], '214 runs · 8 inns · best 61 · avg 30.6', '112.0', 'Strike rate', 72, 'steady', null),
      ],
      bowlers: [
        playerCard('Rajesh Movva', ['bowl'], '22.0 ov · econ 5.6 · best 3/18', '11', 'Wickets', 100, 'steady', null),
        playerCard('Jithendra Motupalli', ['bowl'], '18.0 ov · econ 8.4 · best 2/24', '6', 'Wickets', 55, 'cold', 'Last 5 econ 9.8 vs season baseline 7.4'),
      ],
      economical: [
        playerCard('Rajesh Movva', ['bowl'], '22.0 ov · 11 wkts', '5.6', 'Economy', 90, 'steady', null),
      ],
      fielders: [
        { name: 'Mani Janakiraman', ct: 4, wk: 3, ro: 1, st: 2 },
        { name: 'Arun Salotagi', ct: 6, wk: 0, ro: 2, st: 0 },
      ],
      slow: [{ name: 'Sumant S', sr: '41.0', runs: '48', balls: '117' }],
      expensive: [{ name: 'Jithendra Motupalli', econ: '8.4', overs: '18.0', wickets: '6' }],
      low: [{ name: 'Sumant S', runs: '48', inns: '6', avg: '8.0', share: '6%' }],
      qualifier_note: '3+ inns & 30+ balls · 6+ overs. Last 5 uses 2 inns, 15 balls, and 2 overs. Hot and cold compare the last 5 with the season baseline.',
    }
  }
  if (kind === 'falcons') {
    return {
      batters: [
        playerCard('Amit Pinge', ['bat'], '312 runs · 9 inns · best 81 · avg 39.0', '139.0', 'Strike rate', 100, 'hot', 'Last 5 SR 151 vs season baseline 132'),
        playerCard('Sid Mahadevan', ['ar'], '188 runs · 8 inns · best 46 · avg 26.8', '118.0', 'Strike rate', 70, 'steady', null),
      ],
      bowlers: [
        playerCard('Karthick Ganesan', ['bowl'], '24.0 ov · econ 6.1 · best 4/22', '13', 'Wickets', 100, 'steady', null),
        playerCard('Kunal Ugale', ['bowl'], '16.0 ov · econ 7.9 · best 2/28', '5', 'Wickets', 40, 'cold', 'Last 5 econ 9.1 vs season baseline 7.2'),
      ],
      economical: [
        playerCard('Karthick Ganesan', ['bowl'], '24.0 ov · 13 wkts', '6.1', 'Economy', 88, 'hot', 'Last 5 econ 5.4 vs season baseline 6.6'),
      ],
      fielders: [{ name: 'Devender Singh', ct: 2, wk: 5, ro: 0, st: 3 }],
      slow: [{ name: 'Janardhanan Babu', sr: '44.0', runs: '62', balls: '141' }],
      expensive: [{ name: 'Kunal Ugale', econ: '7.9', overs: '16.0', wickets: '5' }],
      low: [{ name: 'Janardhanan Babu', runs: '62', inns: '7', avg: '10.3', share: '8%' }],
      qualifier_note: '3+ inns & 30+ balls · 6+ overs. Hot and cold compare the last 5 with the season baseline.',
    }
  }
  return {
    batters: [playerCard('Karan Sood', ['bat'], '120 runs · 5 inns · best 42', '110.0', 'Strike rate', 60, 'steady', null)],
    bowlers: [playerCard('Abhijit Sankar', ['bowl'], '10.0 ov · econ 7.1 · best 2/20', '4', 'Wickets', 50, 'steady', null)],
    economical: [],
    fielders: [],
    slow: [],
    expensive: [],
    low: [],
    qualifier_note: 'Thin sample. Qualifications are reduced, and several lists are empty.',
  }
}

const VODOO_RESULTS: ResultRow[] = [
  result('m-vodoo-final', '2026-11-15', 'Deccan Chargers', 'Dublin Sports Ground', 'W', false, 'Won by 18 runs', [
    { team: 'Vodoo Rangers', runs: 164, wickets: 6, overs: '20' },
    { team: 'Deccan Chargers', runs: 146, wickets: 9, overs: '20' },
  ], 'Gold Cup'),
  result('m-vodoo-forfeit', '2026-10-04', 'Sunrise Strikers', 'Fallon', 'W', true, 'Forfeited. Winner: Vodoo Rangers', [], null),
  result('m-vodoo-loss', '2026-09-20', 'Bay Area Falcons', 'Dublin Sports Ground', 'L', false, 'Lost by 4 wickets', [
    { team: 'Vodoo Rangers', runs: 129, wickets: 8, overs: '20' },
    { team: 'Bay Area Falcons', runs: 130, wickets: 6, overs: '18.2' },
  ], null),
]

const FALCONS_RESULTS: ResultRow[] = [
  result('m-falcons-win', '2026-09-20', 'Vodoo Rangers', 'Dublin Sports Ground', 'W', false, 'Won by 4 wickets', [
    { team: 'Vodoo Rangers', runs: 129, wickets: 8, overs: '20' },
    { team: 'Bay Area Falcons', runs: 130, wickets: 6, overs: '18.2' },
  ], null),
  result('m-falcons-forfeit', '2026-08-16', 'Loyals', 'Fallon', 'L', true, 'Forfeited. Winner: Loyals', [], null),
  result('m-falcons-silver', '2026-06-21', 'Tipsy Bulls', 'Dublin Sports Ground', 'L', false, 'Lost by 12 runs in the Silver Cup final', [
    { team: 'Tipsy Bulls', runs: 151, wickets: 7, overs: '20' },
    { team: 'Bay Area Falcons', runs: 139, wickets: 9, overs: '20' },
  ], 'Silver Cup'),
]

function strengthFor(kind: 'falcons' | 'other'): Insight {
  if (kind === 'falcons') {
    return {
      lead: 'The side wins when Amit Pinge gets through the powerplay and Karthick Ganesan bowls his middle overs.',
      points: [
        'Chase rate in the last 5 is 67%. Back the chase when the total is under 145.',
        'Karthick Ganesan is the control bowler: economy 6.1 across 24 overs, hotter still in the last 5.',
        'Dublin Sports Ground is a home deck: 4 wins from 5.',
      ],
      players: playersFor('falcons').batters.slice(0, 1).concat(playersFor('falcons').bowlers.slice(0, 1)),
      thin: false,
      note: null,
    }
  }
  return {
    lead: 'The sample is thin, so this is the closest read of what is working.',
    points: ['Win the moments you already win. Do not invent a new plan from two games.'],
    players: [],
    thin: true,
    note: 'Limited data. Fewer than three qualified batters in this window.',
  }
}

function weaknessFor(kind: 'falcons' | 'other'): Insight {
  if (kind === 'falcons') {
    return {
      lead: 'The batting stalls if the top three go inside the first six overs, and the fifth bowling option leaks.',
      points: [
        'Janardhanan Babu strikes at 44. A ring field is enough.',
        'Kunal Ugale is cold versus his season economy. Do not open with him against a slogger.',
        'One forfeited loss is on the card. Availability matters as much as the XI.',
      ],
      players: [],
      thin: false,
      note: null,
    }
  }
  return {
    lead: 'Not enough innings to separate a real hole from noise.',
    points: [],
    players: [],
    thin: true,
    note: 'Limited data. No bowler has the overs to call expensive yet.',
  }
}

function prepareFor(opponent: string): PrepareNext {
  return {
    opponent,
    when: 'Next scheduled weekend',
    ground: 'Dublin Sports Ground',
    toss: opponent === 'Vodoo Rangers'
      ? 'Bowl if you win the toss. Their chase is thinner than their set-a-total record, and your last 5 chase rate is the stronger one.'
      : 'Play the pitch. There is no toss edge large enough to force a decision.',
    threats: opponent === 'Vodoo Rangers'
      ? ['Pradeep Rajagopal is hot versus his season strike rate. Take the pace off once he is in.', 'Rajesh Movva is the over to see off.']
      : ['Treat the top scorer as the threat until a longer sample exists.'],
    checklist: [
      'Confirm the playing XI the night before. A forfeit is a loss you do not bat your way out of.',
      'Name the over that sees off their best bowler.',
      'Put the best fielder at the long boundary for their slogger.',
      'Agree the par before the toss, using this ground’s first-innings average.',
    ],
    thin: false,
    note: null,
  }
}

function buildDossier(teamId: string, view: View, period: PeriodOption): Dossier {
  const team = CATALOG.find(item => item.id === teamId) ?? CATALOG[0]
  const last5 = period.id === 'last5'
  const kind = team.id === FALCONS ? 'falcons' : team.id === VODOO ? 'vodoo' : 'other'
  const record: [number, number] = kind === 'vodoo'
    ? (last5 ? [3, 2] : [8, 3])
    : kind === 'falcons'
      ? (last5 ? [3, 2] : [6, 5])
      : (last5 ? [2, 3] : [4, 6])
  const self = view === 'self'
  return {
    view,
    team: {
      id: team.id,
      name: team.name,
      logo: LOGOS[team.id] ?? null,
      league_id: LEAGUE,
      league_name: 'DDCL',
      league_code: 'DublinandDanvilleCricketLeague',
    },
    period,
    periods: PERIODS,
    match_count: last5 ? 5 : record[0] + record[1],
    scan_line: formatScanLine('2026-11-01T19:13:00.000Z', new Date('2026-11-04T18:00:00.000Z')),
    overview: overviewFor(team.name, last5, record),
    players: playersFor(kind),
    stats: {
      batting: batTable(kind === 'falcons'
        ? [['Amit Pinge', 9, 312, '139.0', '39.0'], ['Sid Mahadevan', 8, 188, '118.0', '26.8'], ['Devender Singh', 7, 96, '102.0', '16.0']]
        : [['Pradeep Rajagopal', 7, 286, '148.0', '47.6'], ['Deepak Vidyadharan', 8, 214, '112.0', '30.6'], ['Sumant S', 6, 48, '41.0', '8.0']]),
      bowling: bowlTable(kind === 'falcons'
        ? [['Karthick Ganesan', '24.0', 13, '6.1'], ['Kunal Ugale', '16.0', 5, '7.9']]
        : [['Rajesh Movva', '22.0', 11, '5.6'], ['Jithendra Motupalli', '18.0', 6, '8.4']]),
      fielding: fieldTable(kind === 'falcons'
        ? [['Devender Singh', 2, 5, 0, 3]]
        : [['Mani Janakiraman', 4, 3, 1, 2], ['Arun Salotagi', 6, 0, 2, 0]]),
      total: totalTable(kind === 'falcons'
        ? [['Amit Pinge', 9, 412], ['Karthick Ganesan', 9, 388]]
        : [['Pradeep Rajagopal', 8, 460], ['Rajesh Movva', 8, 401]]),
    },
    results: kind === 'falcons' ? FALCONS_RESULTS : kind === 'vodoo' ? VODOO_RESULTS : [
      result(`${team.id}-1`, '2026-10-11', 'Bay Area Falcons', 'Fallon', 'L', false, 'Lost by 7 wickets', [
        { team: team.name, runs: 118, wickets: 10, overs: '19.1' },
        { team: 'Bay Area Falcons', runs: 119, wickets: 3, overs: '16.4' },
      ], team.id === SUNRISE ? 'Silver Cup' : null),
    ],
    grounds: {
      favourite: [
        { name: 'Dublin Sports Ground', won: 4, lost: 1, played: 5, rate: '80%', thin: false },
      ],
      jinxed: [
        { name: 'Fallon', won: 1, lost: 3, played: 4, rate: '25%', thin: false },
      ],
    },
    how_to_beat: self ? undefined : { areas: kind === 'vodoo' ? VODOO_BEAT : VODOO_BEAT.map(area => ({ ...area, thin: true, fallback: area.fallback ?? 'Limited data. Closest names are shown, and the sample is short.' })) },
    strength: self ? strengthFor(kind === 'falcons' ? 'falcons' : 'other') : undefined,
    weakness: self ? weaknessFor(kind === 'falcons' ? 'falcons' : 'other') : undefined,
    prepare: self ? prepareFor(kind === 'falcons' ? 'Vodoo Rangers' : 'Bay Area Falcons') : undefined,
  }
}

function freshPeople(): Map<string, Me> {
  const kakashi: Me = {
    id: KAKASHI,
    email: 'kakashi@example.com',
    role: 'player',
    status: 'pending',
    requested_name: 'Kakashi',
    requested_league: 'DDCL',
    requested_team: 'Bay Area Falcons',
    requested_fpl_team_id: 6981430,
    grants: [],
  }
  const riya: Me = {
    id: RIYA,
    email: 'riya@example.com',
    role: 'player',
    status: 'pending',
    requested_name: 'Riya Sen',
    requested_league: 'DDCL',
    requested_team: 'Sunrise Strikers',
    requested_fpl_team_id: null,
    grants: [],
  }
  const scout: Me = {
    id: SCOUT,
    email: 'scout@example.com',
    role: 'player',
    status: 'approved',
    requested_name: 'Scout',
    requested_league: 'DDCL',
    requested_team: null,
    requested_fpl_team_id: null,
    grants: [grant(SCOUT, SUNRISE, false, 'league')],
  }
  return new Map([
    [ADMIN, personaMe('admin')],
    [PLAYER, personaMe('player')],
    [PENDING, personaMe('pending')],
    [KAKASHI, kakashi],
    [RIYA, riya],
    [SCOUT, scout],
  ])
}

export function createDemoApi(initial: Persona = 'player'): Api {
  const people = freshPeople()
  let persona = initial
  const leagues: League[] = [{
    id: LEAGUE,
    name: 'DDCL',
    code: 'DublinandDanvilleCricketLeague',
    cc_code: 'DublinandDanvilleCricketLeague',
    cc_league_id: '1842',
    seasons: SEASONS,
  }]

  const current = () => {
    const me = people.get(personaMe(persona).id)
    if (!me) throw new ApiError(401, 'Not signed in')
    return me
  }

  const assertAdmin = () => {
    const me = current()
    if (me.role !== 'admin' || me.status !== 'approved') throw new ApiError(403, 'Admin only')
  }


  const claimsList: CricketClaim[] = []
  const leagueRequests: LeagueRequestRecord[] = []
  const disputesList: AdminEscalation[] = []

  function demoParsePlayerId(rawUrl: string): string | null {
    try {
      const u = new URL(rawUrl.trim())
      const host = u.hostname.replace(/^www\./, '').toLowerCase()
      if (host !== 'cricclubs.com' && !host.endsWith('.cricclubs.com')) return null
      for (const [k, v] of u.searchParams) {
        if (k.toLowerCase() === 'playerid' && v.trim()) return v.trim()
      }
      const m = u.pathname.match(/\/(?:player|player-stats)\/([A-Za-z0-9_=-]+)/i)
      return m?.[1] ?? null
    } catch {
      return null
    }
  }

  return {
    async getMe() {
      return clone(current())
    },
    async patchRequest(body: RequestBody) {
      const me = current()
      if (body.requested_name !== undefined) me.requested_name = body.requested_name
      if (body.requested_league !== undefined) me.requested_league = body.requested_league
      if (body.requested_team !== undefined) me.requested_team = body.requested_team
      if (body.requested_fpl_team_id !== undefined) me.requested_fpl_team_id = body.requested_fpl_team_id
      return clone(me)
    },
    async getLeagues(): Promise<League[]> {
      return clone(leagues)
    },
    async getTeams(leagueId: string) {
      if (leagueId !== LEAGUE) return []
      const me = current()
      if (me.status === 'pending') return publicTeams()
      const grants = me.grants.filter(item => item.league_id === leagueId)
      const tagged = new Set(grants.filter(item => item.is_tagged).map(item => item.team_id))
      const allowed = me.role === 'admin' || grants.length > 0
      if (!allowed) return []
      return CATALOG.map(team => ({
        id: team.id,
        name: team.name,
        logo: LOGOS[team.id] ?? null,
        league_id: LEAGUE,
        league_name: 'DDCL',
        view: tagged.has(team.id) ? 'self' as const : 'opponent' as const,
        group: tagged.has(team.id) ? 'mine' as const : 'opponent' as const,
        is_tagged: tagged.has(team.id),
        next_opponent: team.id === VODOO && !tagged.has(team.id),
      }))
    },
    async getDossier(teamId: string, period?: string) {
      const me = current()
      if (me.status === 'revoked') throw new ApiError(403, 'Approval required')
      if (me.status !== 'approved' && me.status !== 'pending') throw new ApiError(403, 'Approval required')
      const teams = CATALOG
      const team = teams.find(item => item.id === teamId)
      if (!team) throw new ApiError(404, 'Team not found')
      const tagged = me.status === 'approved' && me.grants.some(item => item.team_id === teamId && item.is_tagged)
      const view: View = me.status === 'pending' ? 'anonymous' : tagged ? 'self' : 'opponent'
      const options = periodOptions(PERIODS)
      const requested = period && !isBothPeriod({ id: period, label: period })
        ? options.find(item => item.id === period)
        : undefined
      const chosen = requested ?? options.find(item => item.id === 'current') ?? options[0]
      if (!chosen) throw new ApiError(500, 'No periods')
      const dossier = buildDossier(team.id, view === 'self' ? 'self' : 'opponent', chosen)
      return view === 'anonymous' ? anonymousDossier(dossier) : dossier
    },
    async adminList(): Promise<AdminLists> {
      assertAdmin()
      const all = [...people.values()]
      return {
        pending: all.filter(user => user.status === 'pending').map(user => clone(user)),
        active: all.filter(user => user.status === 'approved').map(user => clone(user)),
      }
    },
    async adminApprove(userId: string, body: ApproveBody) {
      assertAdmin()
      const user = people.get(userId)
      if (!user) throw new ApiError(404, 'User not found')
      user.status = 'approved'
      if (body.grants.length > 0) {
        for (const item of body.grants) {
          if (item.scope === 'team' && item.team && !CATALOG.some(team => team.id === item.team)) throw new ApiError(400, 'Team not found')
        }
        user.grants = body.grants.map(item => grant(userId, item.team, item.is_tagged, item.scope))
      }
      return clone(user)
    },
    async adminGrants(userId: string, body: { grants: GrantInput[] }) {
      assertAdmin()
      const user = people.get(userId)
      if (!user) throw new ApiError(404, 'User not found')
      user.grants = body.grants.map(item => grant(userId, item.team, item.is_tagged, item.scope))
      return clone(user)
    },
    async adminRevoke(userId: string) {
      assertAdmin()
      const user = people.get(userId)
      if (!user) throw new ApiError(404, 'User not found')
      user.status = 'revoked'
      user.grants = []
      return clone(user)
    },
    async adminCreateLeague(body): Promise<CreatedLeague> {
      assertAdmin()
      const name = body.name.trim()
      const code = body.cc_code.trim().toUpperCase()
      if (!name || name.length > 120) throw new ApiError(400, JSON.stringify({ error: 'invalid_field', fields: ['name'] }))
      if (!/^[A-Z0-9_-]{1,32}$/.test(code)) throw new ApiError(400, JSON.stringify({ error: 'invalid_field', fields: ['cc_code'] }))
      const club = demoClubId(body.cc_league_id)
      if (!club) throw new ApiError(400, JSON.stringify({ error: 'invalid_field', fields: ['cc_league_id'] }))
      if (leagues.some(league => (league.cc_code || league.code).toUpperCase() === code || league.cc_league_id === club)) {
        throw new ApiError(409, JSON.stringify({ error: 'league_exists' }))
      }
      const created: CreatedLeague = {
        id: crypto.randomUUID(),
        name,
        code,
        cc_code: code,
        cc_league_id: club,
      }
      leagues.push({ ...created, seasons: [] })
      leagues.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
      return created
    },
    async getCricketClaims(): Promise<CricketClaimsList> {
      const me = current()
      return {
        claims: clone(claimsList.filter(item => item.user_id === me.id)),
        disputes: clone(disputesList.filter(item => item.challenger_user_id === me.id)),
      }
    },
    async claimTeam(body: ClaimTeamBody): Promise<ClaimTeamResponse> {
      const me = current()
      if (me.status !== 'approved') throw new ApiError(403, 'Account not approved', 'forbidden')
      const ccId = demoParsePlayerId(body.player_url)
      if (!ccId) throw new ApiError(400, 'Enter a valid CricClubs player profile URL.', 'invalid_player_url')
      if (ccId === '999999') {
        throw new ApiError(422, 'We could not verify that this CricClubs profile belongs to this team.', 'roster_mismatch')
      }
      if (ccId === '503503') {
        throw new ApiError(503, 'CricClubs could not be reached right now. Please try again in a moment.', 'cricclubs_unavailable')
      }
      const league = leagues.find(item => item.id === body.league_id)
      const team = CATALOG.find(item => item.id === body.team_id)
      if (!league || !team) throw new ApiError(404, 'Not found', 'not_found')
      const existing = claimsList.find(item => item.cricclubs_player_id === ccId)
      if (existing && existing.user_id !== me.id) {
        throw new ApiError(409, 'This CricClubs player profile is already claimed by another account.', 'already_claimed', {
          cricclubs_player_id: ccId,
          league_id: body.league_id,
          team_id: body.team_id,
        })
      }
      const now = new Date().toISOString()
      let saved = existing
      if (saved) {
        saved.league_id = league.id
        saved.league_name = league.name
        saved.team_id = team.id
        saved.team_name = team.name
        saved.player_url = body.player_url.trim()
        saved.updated_at = now
      } else {
        saved = {
          id: crypto.randomUUID(),
          user_id: me.id,
          cricclubs_player_id: ccId,
          player_url: body.player_url.trim(),
          player_name: me.requested_name ?? me.email,
          league_id: league.id,
          league_name: league.name,
          team_id: team.id,
          team_name: team.name,
          verified_via: 'db',
          created_at: now,
          updated_at: now,
        }
        claimsList.push(saved)
      }
      const hasGrant = me.grants.some(g => g.league_id === league.id && g.team_id === team.id && g.is_tagged)
      if (!hasGrant) {
        me.grants.push({
          id: crypto.randomUUID(),
          league_id: league.id,
          league_name: league.name,
          team_id: team.id,
          team_name: team.name,
          is_tagged: true,
          scope: 'team',
        })
      }
      return { claim: clone(saved), granted: true, verified_via: 'db' }
    },
    async getCricketLeagueRequests(): Promise<CricketLeagueRequestsList> {
      return { requests: clone(leagueRequests) }
    },
    async requestNewLeague(body: RequestNewLeagueBody): Promise<RequestNewLeagueResponse> {
      const trimmed = body.league_url.trim()
      let parsed: URL
      try {
        parsed = new URL(trimmed)
      } catch {
        throw new ApiError(400, "Enter a valid CricClubs league URL.", "invalid_league_url")
      }
      if (!parsed.hostname.toLowerCase().endsWith("cricclubs.com")) {
        throw new ApiError(400, "Enter a valid CricClubs league URL.", "invalid_league_url")
      }
      const code = parsed.pathname.split("/").filter(Boolean)[0] ?? ""
      if (!code) {
        throw new ApiError(400, "Enter a valid CricClubs league URL.", "invalid_league_url")
      }
      const existing = leagues.find(l => (l.cc_code ?? l.code).toLowerCase() === code.toLowerCase())
      if (existing) {
        throw new ApiError(409, `${existing.name} is already available in CricScout.`, "league_exists")
      }
      const active = leagueRequests.find(r => r.cc_code.toLowerCase() === code.toLowerCase() && (r.status === "queued" || r.status === "running"))
      if (active) {
        throw new ApiError(409, `A scan for ${code} is already ${active.status}.`, "scan_in_progress")
      }
      const now = new Date().toISOString()
      const rec: LeagueRequestRecord = {
        id: `scan-${leagueRequests.length + 1}`,
        status: "queued",
        league_url: `https://cricclubs.com/${code}`,
        cc_code: code,
        cc_league_id: null,
        league_name: body.league_name?.trim() || code,
        requested_at: now,
        started_at: null,
        finished_at: null,
        error: null,
      }
      leagueRequests.unshift(rec)
      return { request: clone(rec), dispatched: true }
    },
    async reportFakeClaim(body: ReportFakeBody): Promise<CricketDispute> {
      const me = current()
      const ccId = demoParsePlayerId(body.player_url)
      if (!ccId) throw new ApiError(400, 'Enter a valid CricClubs player profile URL.', 'invalid_player_url')
      const league = leagues.find(item => item.id === body.league_id)
      const team = CATALOG.find(item => item.id === body.team_id)
      if (!league || !team) throw new ApiError(404, 'Not found', 'not_found')
      if (disputesList.some(d => d.status === 'open' && d.cricclubs_player_id === ccId && d.challenger_user_id === me.id)) {
        throw new ApiError(409, 'You already have an open escalation for this player profile.', 'dispute_exists')
      }
      const existing = claimsList.find(item => item.cricclubs_player_id === ccId)
      const holderId = existing?.user_id ?? 'existing-holder'
      const holder = people.get(holderId)
      const dispute: AdminEscalation = {
        id: crypto.randomUUID(),
        cricclubs_player_id: ccId,
        player_url: body.player_url.trim(),
        player_name: existing?.player_name ?? null,
        league_id: league.id,
        league_name: league.name,
        team_id: team.id,
        team_name: team.name,
        existing_holder_user_id: holderId,
        existing_holder_email: holder?.email ?? 'holder@example.com',
        challenger_user_id: me.id,
        challenger_email: me.email,
        note: body.note?.trim() || null,
        status: 'open',
        created_at: new Date().toISOString(),
        resolved_at: null,
        resolved_by: null,
      }
      disputesList.push(dispute)
      return clone(dispute)
    },
    async adminListEscalations(status): Promise<AdminEscalation[]> {
      assertAdmin()
      return clone(status ? disputesList.filter(d => d.status === status) : disputesList)
    },
    async adminResolveEscalation(disputeId: string, action: 'approve' | 'reject'): Promise<AdminEscalation> {
      assertAdmin()
      const dispute = disputesList.find(d => d.id === disputeId)
      if (!dispute) throw new ApiError(404, 'Not found', 'not_found')
      if (dispute.status !== 'open') throw new ApiError(409, 'Already resolved', 'dispute_already_resolved')
      const adminUser = current()
      dispute.status = action === 'approve' ? 'approved' : 'rejected'
      dispute.resolved_at = new Date().toISOString()
      dispute.resolved_by = adminUser.id
      if (action === 'approve') {
        const claim = claimsList.find(c => c.cricclubs_player_id === dispute.cricclubs_player_id)
        if (claim) claim.user_id = dispute.challenger_user_id
        const oldHolder = people.get(dispute.existing_holder_user_id)
        if (oldHolder) {
          oldHolder.grants = oldHolder.grants.filter(g => !(g.team_id === dispute.team_id && g.is_tagged))
        }
        const challenger = people.get(dispute.challenger_user_id)
        if (challenger && !challenger.grants.some(g => g.team_id === dispute.team_id && g.is_tagged)) {
          challenger.grants.push({
            id: crypto.randomUUID(),
            league_id: dispute.league_id,
            league_name: dispute.league_name,
            team_id: dispute.team_id,
            team_name: dispute.team_name,
            is_tagged: true,
            scope: 'team',
          })
        }
      }
      return clone(dispute)
    },
  }
}

function publicTeams() {
  return CATALOG.map(team => ({
    id: team.id,
    name: team.name,
    logo: LOGOS[team.id] ?? null,
    league_id: LEAGUE,
    league_name: 'DDCL',
    view: 'anonymous' as const,
    group: 'opponent' as const,
    is_tagged: false,
    next_opponent: team.id === VODOO,
  }))
}

function anonymousDossier(dossier: Dossier): Dossier {
  return {
    ...dossier,
    view: 'anonymous',
    players: {
      batters: [],
      bowlers: [],
      economical: [],
      fielders: [],
      slow: [],
      expensive: [],
      low: [],
      qualifier_note: 'Sign in to see players to watch.',
    },
    how_to_beat: undefined,
    strength: undefined,
    weakness: undefined,
    prepare: undefined,
    grounds: { favourite: [], jinxed: [] },
  }
}

/** Signed-out demo. Every league is browsable as a public preview. */
export function createGuestApi(): Api {
  const catalog = createDemoApi('admin')
  return {
    async getMe() {
      throw new ApiError(401, 'Not signed in')
    },
    async patchRequest() {
      throw new ApiError(401, 'Not signed in')
    },
    getLeagues: () => catalog.getLeagues(),
    async getTeams(leagueId) {
      const teams = await catalog.getTeams(leagueId)
      return teams.map(team => ({
        ...team,
        view: 'anonymous' as const,
        group: 'opponent' as const,
        is_tagged: false,
        next_opponent: team.id === VODOO,
      }))
    },
    async getDossier(teamId, period) {
      return anonymousDossier(await catalog.getDossier(teamId, period))
    },
    async adminList() {
      throw new ApiError(401, 'Not signed in')
    },
    async adminApprove() {
      throw new ApiError(401, 'Not signed in')
    },
    async adminGrants() {
      throw new ApiError(401, 'Not signed in')
    },
    async adminRevoke() {
      throw new ApiError(401, 'Not signed in')
    },
    async adminCreateLeague() {
      throw new ApiError(401, 'Not signed in')
    },
    async getCricketClaims() {
      throw new ApiError(401, 'Not signed in')
    },
    async claimTeam() {
      throw new ApiError(401, 'Not signed in')
    },
    async reportFakeClaim() {
      throw new ApiError(401, 'Not signed in')
    },
    async getCricketLeagueRequests() {
      return { requests: [] }
    },
    async requestNewLeague() {
      throw new ApiError(401, 'Not signed in')
    },
    async adminListEscalations() {
      throw new ApiError(401, 'Not signed in')
    },
    async adminResolveEscalation() {
      throw new ApiError(401, 'Not signed in')
    },
  }
}

const CLUB_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/

/** Demo stand-in for the API club id / CricClubs URL parser. */
function demoClubId(raw: string): string | null {
  const value = raw.trim()
  if (!value || value.length > 500) return null
  const shorthand = value.match(/^(?:clubId|leagueId|club_id|league_id)=([^&#\s]+)$/i)
  if (shorthand?.[1]) return acceptClub(decodeDemo(shorthand[1]))
  if (!/^[a-z][a-z0-9+.-]*:/i.test(value) && !/^(?:www\.)?cricclubs\.com(?:[/?#]|$)/i.test(value)) {
    return acceptClub(value)
  }
  let url: URL
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`)
  } catch {
    return null
  }
  const host = url.hostname.replace(/\.$/, '').replace(/^www\./, '').toLowerCase()
  if (host !== 'cricclubs.com' && !host.endsWith('.cricclubs.com')) return null
  for (const key of ['clubid', 'club_id', 'leagueid', 'league_id']) {
    for (const [name, param] of url.searchParams) {
      if (name.toLowerCase() === key && param.trim()) return acceptClub(decodeDemo(param))
    }
  }
  const segment = url.pathname.split('/').map(part => part.trim()).filter(Boolean)[0]
  return segment ? acceptClub(decodeDemo(segment)) : null
}

function acceptClub(value: string): string | null {
  const id = value.trim()
  if (!id || /\s/.test(id) || !CLUB_PATTERN.test(id)) return null
  return id
}

function decodeDemo(value: string): string {
  try {
    return decodeURIComponent(value.replace(/\+/g, ' ')).trim()
  } catch {
    return value.trim()
  }
}
