/** Payload shaped like `supabase/import/snapshots.mjs` `buildSnapshots` output. */

const AREAS = [
  ['toss_plan', 'Toss plan', false, 'Win the toss and bowl first. They have won 5/7 setting a total and 3/5 chasing.'],
  ['sloggers', 'Sloggers', false, 'Pradeep Rajagopal (SR 148.2, 286 off 193, 14 sixes). Take the pace off.'],
  ['rotation_experts', 'Rotation experts', false, 'Deepak Vidyadharan (SR 112, 214 off 191). Cut off the single.'],
  ['slow_starters', 'Slow starters', false, 'Sumant S (SR 41, 48 off 117). Slow starter SR 45 or under. Bowl dots and field a ring.'],
  ['chase_experts', 'Chase experts', false, 'Pradeep Rajagopal (96 off 61 in winning chases).'],
  ['bowlers_to_attack', 'Bowlers to attack', false, 'Jithendra Motupalli (econ 8.4, 6 wickets). Take them on.'],
  ['bowlers_to_see_off', 'Bowlers to see off', false, 'Rajesh Movva (econ 5.6, 11 wickets). See them off.'],
  ['powerplay_and_extras', 'Powerplay and extras', false, 'Their bowlers give away extras: 31 wides and 17 no-balls.'],
  ['grounds', 'Grounds', false, 'At Fallon they have lost 3/4. At Dublin Sports Ground they thrive (4W–1L).'],
  ['surprise_packages', 'Surprise packages', true, 'Limited data. Closest: Sumant S (48 runs).'],
] as const

export const PERIODS = ['Both', 'DDCL Spring 2026', 'last5', 'both seasons', 'DDCL Summer 26', 'DDCL Fall 2026']

const players = [
  {
    player_id: 'pradeep',
    name: 'Pradeep Rajagopal',
    batting: { innings: 7, runs: 286, balls: 193, outs: 6, fours: 24, sixes: 14, strike_rate: 148.2, average: 47.7, qualifies: true },
    bowling: { balls: 0, overs: 0, runs: 0, wickets: 0, economy: null, wides: 0, no_balls: 0, qualifies: false },
    fielding: { catches: 2, keeper_catches: 0, run_outs: 0, stumpings: 0 },
    last5_form: { batting: 'hot', bowling: 'insufficient', versus: 'season' },
    official_points: { batting: 320, bowling: 0, fielding: 20, total: 340, mom: 3 },
  },
  {
    player_id: 'sumant',
    name: 'Sumant S',
    batting: { innings: 6, runs: 48, balls: 117, outs: 6, fours: 4, sixes: 0, strike_rate: 41, average: 8, qualifies: true },
    bowling: { balls: 0, overs: 0, runs: 0, wickets: 0, economy: null, wides: 0, no_balls: 0, qualifies: false },
    fielding: { catches: 0, keeper_catches: 0, run_outs: 0, stumpings: 0 },
    last5_form: { batting: 'cold', bowling: 'insufficient', versus: 'season' },
    official_points: { batting: 40, bowling: 0, fielding: 0, total: 40, mom: 0 },
  },
  {
    player_id: 'rajesh',
    name: 'Rajesh Movva',
    batting: { innings: 2, runs: 18, balls: 14, outs: 1, fours: 2, sixes: 0, strike_rate: 128.6, average: 18, qualifies: false },
    bowling: { balls: 132, overs: 22, runs: 123, wickets: 11, economy: 5.6, wides: 4, no_balls: 1, qualifies: true },
    fielding: { catches: 1, keeper_catches: 0, run_outs: 1, stumpings: 0 },
    last5_form: { batting: 'insufficient', bowling: 'steady', versus: 'season' },
    official_points: { batting: 10, bowling: 180, fielding: 12, total: 202, mom: 1 },
  },
  {
    player_id: 'jithendra',
    name: 'Jithendra Motupalli',
    batting: { innings: 1, runs: 4, balls: 6, outs: 1, fours: 0, sixes: 0, strike_rate: 66.7, average: 4, qualifies: false },
    bowling: { balls: 108, overs: 18, runs: 151, wickets: 6, economy: 8.4, wides: 11, no_balls: 2, qualifies: true },
    fielding: { catches: 0, keeper_catches: 0, run_outs: 0, stumpings: 0 },
    last5_form: { batting: 'insufficient', bowling: 'cold', versus: 'season' },
    official_points: null,
  },
  {
    player_id: 'mani',
    name: 'Mani Janakiraman',
    batting: { innings: 0, runs: 0, balls: 0, outs: 0, fours: 0, sixes: 0, strike_rate: null, average: null, qualifies: false },
    bowling: { balls: 0, overs: 0, runs: 0, wickets: 0, economy: null, wides: 0, no_balls: 0, qualifies: false },
    fielding: { catches: 4, keeper_catches: 3, run_outs: 1, stumpings: 2 },
    last5_form: { batting: 'insufficient', bowling: 'insufficient', versus: 'season' },
    official_points: { batting: 0, bowling: 0, fielding: 48, total: 48, mom: 0 },
  },
]

const overview = {
  matches: 12,
  wins: 8,
  losses: 3,
  ties: 1,
  no_results: 0,
  forfeits: 2,
  win_rate: 0.6667,
  batting_first: { played: 7, won: 5, lost: 2, rate: 0.7143 },
  chasing: { played: 5, won: 3, lost: 2, rate: 0.6 },
  toss: { won: 6, lost: 5, chose_bat: 2, chose_bowl: 4 },
  won_toss: { played: 6, won: 4, rate: 0.6667 },
  lost_toss: { played: 5, won: 4, rate: 0.8 },
  runs_scored: 1640,
  wickets_lost: 72,
  extras_conceded: 48,
  runs_conceded: 1315,
  bowling_innings: 10,
  avg_runs_conceded: 131.5,
  form: ['W', 'FW', 'L', 'FL', 'T', 'W'],
}

const playerStats = {
  minimums: { batting_innings: 2, batting_balls: 15, bowling_overs: 2, slow_starter_sr: 45, window: 'last5' },
  batting: players.filter(row => row.batting.innings || row.batting.runs).map(row => ({
    player_id: row.player_id,
    name: row.name,
    ...row.batting,
  })),
  bowling: players.filter(row => row.bowling.balls || row.bowling.wickets).map(row => ({
    player_id: row.player_id,
    name: row.name,
    ...row.bowling,
  })),
  fielding: players.filter(row => row.fielding.catches || row.fielding.keeper_catches || row.fielding.run_outs || row.fielding.stumpings).map(row => ({
    player_id: row.player_id,
    name: row.name,
    ...row.fielding,
  })),
}

const results = [
  {
    match_id: 'final-gold',
    cc_match_id: '9001',
    date: '2026-11-15',
    opponent: 'Deccan Chargers',
    opponent_id: 'deccan',
    ground: 'Dublin Sports Ground',
    result: 'Won by 18 runs',
    outcome: 'W',
    result_type: 'win',
    forfeit: false,
    mark: 'W',
    stage: 'final',
    final_label: 'Gold Cup',
    batted_first: true,
    scorecard_url: 'https://cricclubs.com/nacltennisballcricket/fullScorecard.do?matchId=9001&clubId=27594',
    opponent_logo: null,
    innings: [
      { team: 'Chhavas', logo: 'https://media.cricclubs.com/documentsRep/teamLogos/chhavas.png', runs: 164, wickets: 6, overs: '20' },
      { team: 'Deccan Chargers', logo: null, runs: 146, wickets: 10, overs: '18.4' },
    ],
  },
  {
    match_id: 'forfeit-win',
    cc_match_id: '9002',
    date: '2026-10-04',
    opponent: 'Sunrise Strikers',
    opponent_id: 'sunrise',
    ground: 'Fallon',
    result: 'Forfeited. Winner: Chhavas',
    outcome: 'W',
    result_type: 'forfeit',
    forfeit: true,
    mark: 'FW',
    stage: 'league',
    final_label: null,
  },
  {
    match_id: 'forfeit-loss',
    cc_match_id: '9003',
    date: '2026-08-16',
    opponent: 'Loyals',
    opponent_id: 'loyals',
    ground: 'Fallon',
    result: 'Forfeited. Winner: Loyals',
    outcome: 'L',
    result_type: 'forfeit',
    forfeit: true,
    mark: 'FL',
    stage: 'league',
    final_label: null,
  },
  {
    match_id: 'silver-final',
    cc_match_id: '9004',
    date: '2026-06-21',
    opponent: 'Tipsy Bulls',
    opponent_id: 'tipsy',
    ground: 'Dublin Sports Ground',
    result: 'Lost by 12 runs in the Silver Cup final',
    outcome: 'L',
    result_type: 'win',
    forfeit: false,
    mark: 'L',
    stage: 'final',
    final_label: 'Silver Cup',
  },
]

const grounds = [
  { name: 'Dublin Sports Ground', played: 5, won: 4, lost: 1, win_rate: 0.8, thin: false },
  { name: 'Fallon', played: 4, won: 1, lost: 3, win_rate: 0.25, thin: false },
  { name: 'Practice Nets', played: 1, won: 1, lost: 0, win_rate: 1, thin: true },
]

function areas(prefix: string) {
  return AREAS.map(([key, title, thin, text]) => ({
    key,
    title,
    thin,
    text: `${prefix}${text}`,
    players: key === 'sloggers' ? [{ player_id: 'pradeep', name: 'Pradeep Rajagopal' }] : [],
  }))
}

const shared = {
  overview,
  players,
  player_stats: playerStats,
  results,
  grounds,
}

export function opponentEnvelope() {
  return {
    team_id: 'chhavas',
    league_id: 'lg-ddcl',
    team: { id: 'chhavas', name: 'Chhavas', league_id: 'lg-ddcl', league_name: 'DDCL' },
    period: 'last5',
    periods: PERIODS,
    view: 'opponent' as const,
    version: 1,
    ...shared,
    how_to_beat_them: { areas: areas('') },
    our_strength: { areas: areas('SECRET ') },
    our_weakness: { collapse_points: { text: 'SECRET weakness' } },
    prepare_next_match: { opponent: { name: 'SECRET' } },
  }
}

export function selfEnvelope() {
  return {
    team_id: 'chhavas',
    league_id: 'lg-ddcl',
    team: { id: 'chhavas', name: 'Chhavas', league_id: 'lg-ddcl', league_name: 'DDCL' },
    period: 'last5',
    periods: PERIODS,
    view: 'self' as const,
    version: 1,
    ...shared,
    how_to_beat_them: { areas: areas('SECRET ') },
    our_strength: { areas: areas('Winning lever: ') },
    our_weakness: {
      slow_starter_sr: 45,
      minimums: { batting_innings: 2, batting_balls: 15, bowling_overs: 2, slow_starter_sr: 45 },
      slow_starters: [{ player_id: 'sumant', name: 'Sumant S', strike_rate: 41, runs: 48, balls: 117, innings: 6 }],
      collapse_points: {
        thin: false,
        batting_innings: 12,
        all_outs: 2,
        powerplay_wickets: 9,
        powerplay_innings: 8,
        text: 'All out in 2 of 12 innings. 9 wickets fell by over 6 across 8 innings.',
      },
      expensive_spells: [{ player_id: 'jithendra', name: 'Jithendra Motupalli', economy: 8.4, overs: 18, wickets: 6 }],
      high_extras: { wides: 31, no_balls: 17, bowling_innings: 12, per_match: 4, thin: false, text: '31 wides and 17 no-balls across 12 bowling innings (4 a match).' },
      chase_defend_dropoff: {
        thin: false,
        batting_first: { played: 7, won: 5, rate: 0.7143 },
        chasing: { played: 5, won: 3, rate: 0.6 },
        weaker: 'chase',
        text: 'Win rate drops when we chase.',
      },
      last5_slumps: [{ player_id: 'jithendra', name: 'Jithendra Motupalli', batting: 'insufficient', bowling: 'cold' }],
    },
    prepare_next_match: {
      basis: 'most_recent_opponent',
      opponent: { team_id: 'vodoo', name: 'Vodoo Rangers', last_played_on: '2026-11-02' },
      own_strengths: [{ key: 'sloggers', text: 'Back Pradeep Rajagopal when the field is up.' }],
      own_weaknesses: [{ key: 'slow_starters', text: 'Sumant S SR 41.0' }],
      opponent_scouting: {
        team_id: 'vodoo',
        name: 'Vodoo Rangers',
        areas: areas(''),
      },
      pairings: [],
      key_players_to_watch: [
        { side: 'opponent', player_id: 'pradeep', name: 'Pradeep Rajagopal', reason: 'Sloggers' },
        { side: 'us', player_id: 'sumant', name: 'Sumant S', reason: 'Slow starter SR 45 or under' },
      ],
    },
  }
}
