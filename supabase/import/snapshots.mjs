// Dual-variant scouting snapshots (Rule R13).
//
// view "self" is the tagged team: shared tabs plus our_strength, our_weakness,
// and prepare_next_match. It never carries how_to_beat_them.
// view "opponent" is the untagged scout: the same shared tabs plus
// how_to_beat_them. It never carries the own-team sections.
//
// Periods are last5 and each season name. There is no "Both" period.
// Last 5 qualification is 2 innings and 15 balls, or 2 overs.
// Slow starters are strike rate 45 or under (not scaled).

import { idFor } from './normalize.mjs';

export const SNAPSHOT_VERSION = 1;

export const AREA_KEYS = [
  'toss_plan',
  'sloggers',
  'rotation_experts',
  'slow_starters',
  'chase_experts',
  'bowlers_to_attack',
  'bowlers_to_see_off',
  'powerplay_and_extras',
  'grounds',
  'surprise_packages'
];

const AREA_TITLES = {
  toss_plan: 'Toss plan',
  sloggers: 'Sloggers',
  rotation_experts: 'Rotation experts',
  slow_starters: 'Slow starters',
  chase_experts: 'Chase experts',
  bowlers_to_attack: 'Bowlers to attack',
  bowlers_to_see_off: 'Bowlers to see off',
  powerplay_and_extras: 'Powerplay and extras',
  grounds: 'Grounds',
  surprise_packages: 'Surprise packages'
};

const SHARED_KEYS = ['overview', 'players', 'player_stats', 'results', 'grounds'];
const SELF_ONLY = ['our_strength', 'our_weakness', 'prepare_next_match'];
const OPPONENT_ONLY = ['how_to_beat_them'];

export function periodsFor(team) {
  const slotOrder = { current: 0, last: 1, prev2: 2 };
  const names = [...team.seasons]
    .sort((a, b) => (slotOrder[a.slot] ?? 9) - (slotOrder[b.slot] ?? 9) || a.name.localeCompare(b.name))
    .map((season) => season.name);
  return ['last5', ...names];
}

export function selectMatches(team, period) {
  if (period === 'last5') return team.matches.slice(0, 5);
  return team.matches.filter((match) => match.season_name === period);
}

function played(matches) {
  return matches.filter((match) => match.result_type === 'win' || match.result_type === 'tie');
}

function f1(value) {
  if (!Number.isFinite(value)) return '–';
  return (Math.round(value * 10) / 10).toFixed(1);
}

function round4(value) {
  if (!Number.isFinite(value)) return null;
  return Math.round(value * 10000) / 10000;
}

function joinNames(items) {
  if (items.length < 2) return items[0] || '';
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`;
}

function wl(matches) {
  return {
    n: matches.length,
    w: matches.filter((match) => match.outcome === 'W').length,
    l: matches.filter((match) => match.outcome === 'L').length
  };
}

function srOf(row) {
  return row.b ? 100 * row.r / row.b : NaN;
}

function econOf(row) {
  return row.balls ? 6 * row.r / row.balls : NaN;
}

function boundaryPct(row) {
  return row.r ? 100 * (4 * row.f + 6 * row.s) / row.r : 0;
}

function dotEstimate(row) {
  const other = Math.max(0, row.r - 4 * row.f - 6 * row.s);
  const dots = row.b - row.f - row.s - other;
  return row.b > 0 && dots >= 0 ? 100 * dots / row.b : null;
}

function howInfo(how) {
  const caught = (how.ct || 0) + (how.ctw || 0);
  const timber = (how.b || 0) + (how.lbw || 0);
  const n = Object.values(how || {}).reduce((sum, value) => sum + value, 0);
  return {
    n,
    caught,
    timber,
    caughtMaj: n >= 2 && caught / n >= 0.5,
    timberMaj: n >= 2 && timber / n >= 0.5,
    text: n >= 2 ? `${caught} caught, ${timber} bowled/lbw of ${n} outs` : ''
  };
}

function aggregate(matches) {
  const list = played(matches);
  const bat = new Map();
  const bowl = new Map();
  const seen = new Set();
  for (const match of list) {
    for (const row of match.batting) {
      seen.add(row.player_id);
      const item = bat.get(row.player_id) || {
        player_id: row.player_id, name: row.name, inn: 0, r: 0, b: 0, outs: 0, f: 0, s: 0, how: {}, posSum: 0, posN: 0
      };
      item.inn += 1;
      item.r += row.r || 0;
      item.b += row.b || 0;
      item.outs += row.out ? 1 : 0;
      item.f += row.f || 0;
      item.s += row.s || 0;
      if (row.how) item.how[row.how] = (item.how[row.how] || 0) + 1;
      if (row.pos) {
        item.posSum += row.pos;
        item.posN += 1;
      }
      bat.set(row.player_id, item);
    }
    match.bowling.forEach((row, index) => {
      seen.add(row.player_id);
      const item = bowl.get(row.player_id) || {
        player_id: row.player_id, name: row.name, balls: 0, r: 0, w: 0, wd: 0, nb: 0, dots: 0, spells: 0, opens: 0
      };
      item.balls += row.balls || 0;
      item.r += row.r || 0;
      item.w += row.w || 0;
      item.wd += row.wd || 0;
      item.nb += row.nb || 0;
      item.dots += row.dots || 0;
      item.spells += 1;
      if (index < 2) item.opens += 1;
      bowl.set(row.player_id, item);
    });
  }
  return { list, bat: [...bat.values()], bowl: [...bowl.values()], seen };
}

function thresholds(scale, kind) {
  const srK = scale.sr || 1;
  const ecK = scale.econ || 1;
  const exK = scale.extras || 1;
  const last5 = kind === 'last5';
  return {
    last5,
    batInn: last5 ? 2 : 3,
    batBalls: last5 ? 15 : 30,
    bowlBalls: last5 ? 12 : 36,
    attackBalls: last5 ? 12 : 24,
    sloggerSr: 130 * srK,
    rotHi: 125 * srK,
    rotLo: 90 * srK,
    rotFloor: 65 * srK,
    slowSr: 45,
    attackAbs: 7.5 * ecK,
    seeAbs: 7.2 * ecK,
    seeGap: 0.3 * ecK,
    extrasFloor: 8 * exK,
    cap: 4
  };
}

function playerRef(row) {
  return { player_id: row.player_id, name: row.name };
}

function area(key, thin, text, players = []) {
  const seen = new Set();
  const unique = [];
  for (const row of players) {
    if (!row || seen.has(row.player_id || row.name)) continue;
    seen.add(row.player_id || row.name);
    unique.push({ player_id: row.player_id || null, name: row.name });
  }
  return { key, title: AREA_TITLES[key], thin: !!thin, text, players: unique };
}

function batStat(row) {
  const rate = srOf(row.x);
  const where = row.x.posN ? `, usually bats at ${Math.round(row.x.posSum / row.x.posN)}` : '';
  return `${row.x.name} (SR ${f1(rate)}, ${row.x.r} off ${row.x.b}${where})`;
}

function dismissalNote(rows) {
  if (!rows.length) return '';
  const caught = rows.filter((row) => row.d && row.d.caughtMaj).length;
  const timber = rows.filter((row) => row.d && row.d.timberMaj).length;
  if (caught >= Math.ceil(rows.length / 2) && caught >= timber) return ' They are often caught.';
  if (timber >= Math.ceil(rows.length / 2)) return ' They are often bowled or lbw.';
  return '';
}

function classify(matches, scale, kind) {
  const t = thresholds(scale, kind);
  const recent = aggregate(matches.slice(0, 5));
  const scope = aggregate(matches);
  const main = scope.bat.filter((row) => row.inn >= t.batInn && row.b >= t.batBalls);
  const pool = (main.length ? main : scope.bat.filter((row) => row.b > 0)).map((row) => ({
    x: row,
    rate: srOf(row),
    bound: boundaryPct(row),
    dots: dotEstimate(row),
    d: howInfo(row.how)
  }));

  const sloggers = [];
  const rotators = [];
  const slowStarters = [];
  for (const row of main.map((item) => pool.find((candidate) => candidate.x === item) || {
    x: item, rate: srOf(item), bound: boundaryPct(item), dots: dotEstimate(item), d: howInfo(item.how)
  })) {
    const sixShare = row.x.r ? 6 * row.x.s / row.x.r : 0;
    if (row.rate >= t.sloggerSr || row.bound >= 50 || (row.x.s >= 3 && sixShare >= 0.3)) sloggers.push(row);
    else if (row.dots != null && row.dots <= 45 && row.bound <= 45 && ((row.rate >= t.rotLo && row.rate <= t.rotHi) || (row.rate >= t.rotFloor && row.rate < t.rotLo && row.bound <= 20))) rotators.push(row);
    else if (row.rate <= t.slowSr) slowStarters.push(row);
  }
  sloggers.sort((a, b) => b.x.s - a.x.s || b.bound - a.bound || b.rate - a.rate);
  rotators.sort((a, b) => b.x.r - a.x.r || (a.dots ?? 99) - (b.dots ?? 99));
  slowStarters.sort((a, b) => a.rate - b.rate || b.x.b - a.x.b);

  const setting = scope.list.filter((match) => match.battedFirst === true);
  const chasing = scope.list.filter((match) => match.battedFirst === false);
  const sw = wl(setting);
  const cw = wl(chasing);
  const chaseBetter = (cw.n ? cw.w / cw.n : 0) > (sw.n ? sw.w / sw.n : 0);
  const limitedToss = !(sw.n >= 2 && cw.n >= 2 && Math.abs((sw.n ? sw.w / sw.n : 0) - (cw.n ? cw.w / cw.n : 0)) >= 0.1);

  const scopeBalls = scope.bowl.reduce((sum, row) => sum + row.balls, 0);
  const scopeRuns = scope.bowl.reduce((sum, row) => sum + row.r, 0);
  const scopeEcon = scopeBalls ? 6 * scopeRuns / scopeBalls : null;
  const attack = [];
  for (const row of scope.bowl) {
    if (row.balls < t.attackBalls) continue;
    const economy = econOf(row);
    if (scopeEcon != null && economy < scopeEcon) continue;
    if (!(economy >= t.attackAbs || (scopeEcon != null && economy >= scopeEcon * 1.15))) continue;
    const excess = scopeEcon == null ? 0 : (economy - scopeEcon) * (row.balls / 6);
    attack.push({ x: row, e: economy, excess });
  }
  attack.sort((a, b) => b.excess - a.excess || b.e - a.e);
  const attackPick = attack.slice(0, t.cap);
  const attackNames = new Set(attackPick.map((row) => row.x.player_id));

  const good = [];
  for (const row of scope.bowl) {
    if (row.balls < t.attackBalls || attackNames.has(row.player_id)) continue;
    const economy = econOf(row);
    if (economy <= t.seeAbs && (scopeEcon == null || economy <= scopeEcon - t.seeGap)) good.push({ x: row, e: economy });
  }
  good.sort((a, b) => b.x.w - a.x.w || a.e - b.e);

  let ppWkts = 0;
  let fowInns = 0;
  let wides = 0;
  let noBalls = 0;
  let bowlInns = 0;
  let allOuts = 0;
  let batInns = 0;
  for (const match of scope.list) {
    if (match.fow && match.fow.length) {
      fowInns += 1;
      ppWkts += match.fow.filter((item) => item.over <= 6).length;
    }
    if (match.wickets != null) {
      batInns += 1;
      if (match.wickets >= 10) allOuts += 1;
    }
    if (match.extrasBowled) {
      wides += match.extrasBowled.wd || 0;
      noBalls += match.extrasBowled.nb || 0;
      bowlInns += 1;
    } else if (match.bowling.length) {
      for (const row of match.bowling) {
        wides += row.wd || 0;
        noBalls += row.nb || 0;
      }
      bowlInns += 1;
    }
  }

  const grounds = new Map();
  for (const match of scope.list) {
    if (!match.ground) continue;
    const list = grounds.get(match.ground) || [];
    list.push(match);
    grounds.set(match.ground, list);
  }
  const grow = [...grounds.entries()].map(([name, list]) => ({ name, ...wl(list) }));
  const jinxes = grow.filter((row) => row.n >= 2 && row.l >= 2 && row.w / row.n <= 0.4)
    .sort((a, b) => a.w / a.n - b.w / b.n || b.n - a.n).slice(0, 2);
  const jinxNames = new Set(jinxes.map((row) => row.name));
  const thrives = grow.filter((row) => row.n >= 2 && row.w >= 2 && row.w / row.n >= 0.65 && !jinxNames.has(row.name))
    .sort((a, b) => b.w / b.n - a.w / a.n || b.n - a.n).slice(0, 2);

  const chaseBy = new Map();
  for (const match of chasing) {
    const won = match.outcome === 'W';
    for (const row of match.batting) {
      const item = chaseBy.get(row.player_id) || { player_id: row.player_id, name: row.name, inns: 0, r: 0, b: 0, allR: 0, allB: 0 };
      item.inns += 1;
      item.allR += row.r || 0;
      item.allB += row.b || 0;
      if (won) {
        item.r += row.r || 0;
        item.b += row.b || 0;
      }
      chaseBy.set(row.player_id, item);
    }
  }
  const experts = [...chaseBy.values()].filter((row) => row.inns >= 2 && row.r > 0).sort((a, b) => b.r - a.r).slice(0, t.cap);

  const qualifiedBat = scope.bat.filter((row) => row.inn >= (t.last5 ? 2 : 3) && row.b >= (t.last5 ? 15 : 30))
    .sort((a, b) => (b.b ? b.r * b.r / b.b : 0) - (a.b ? a.r * a.r / a.b : 0));
  const qualifiedBowl = scope.bowl.filter((row) => row.balls >= (t.last5 ? 12 : 36))
    .sort((a, b) => b.w - a.w || econOf(a) - econOf(b));
  const surprises = [];
  for (const row of qualifiedBat) {
    if (!recent.seen.has(row.player_id)) surprises.push({ kind: 'bat', x: row, score: row.b ? row.r * row.r / row.b : 0 });
  }
  for (const row of qualifiedBowl) {
    if (!recent.seen.has(row.player_id)) surprises.push({ kind: 'bowl', x: row, score: row.w * 18 });
  }
  surprises.sort((a, b) => b.score - a.score || a.x.name.localeCompare(b.x.name));
  const chosen = [];
  for (const row of surprises) {
    if (chosen.length >= 4) break;
    if (chosen.some((item) => item.x.player_id === row.x.player_id)) continue;
    chosen.push(row);
  }

  const closest = (rows, textFor, empty) => {
    if (rows.length) return { thin: false, rows: rows.slice(0, t.cap), text: textFor(rows.slice(0, t.cap), false) };
    const pick = pool.slice(0, 2);
    return { thin: true, rows: pick, text: pick.length ? textFor(pick, true) : empty };
  };

  const sloggerBlock = closest(
    sloggers,
    (rows, thin) => `${thin ? 'Limited data. Closest: ' : ''}${joinNames(rows.map((row) => `${batStat(row)}, ${row.x.s} sixes, ${Math.round(row.bound)}% boundaries`))}. ${thin ? 'Still take the pace off if a hitter walks in.' : `Take the pace off and protect the long boundaries.${dismissalNote(rows)}`}`,
    'Limited data. No batting in this window. Still take the pace off if a hitter walks in.'
  );
  const rotatorBlock = closest(
    rotators,
    (rows, thin) => `${thin ? 'Limited data. Closest: ' : ''}${joinNames(rows.map((row) => batStat(row)))}. Cut off the single and bowl for dots.${thin ? '' : dismissalNote(rows)}`,
    'Limited data. No batting in this window. Still cut off the single.'
  );
  const slowBlock = closest(
    slowStarters,
    (rows, thin) => `${thin ? 'Limited data. Closest: ' : ''}${joinNames(rows.map((row) => `${batStat(row)}`))}. Slow starter SR 45 or under. Bowl dots and field a ring.${thin ? '' : dismissalNote(rows)}`,
    'Limited data. No batting in this window. Slow starter SR 45 or under still means bowl dots early.'
  );

  const record = `won ${sw.w}/${sw.n} setting a total and ${cw.w}/${cw.n} chasing`;
  const tossText = chaseBetter
    ? `${limitedToss ? 'Limited data. ' : ''}Win the toss and bowl first. They have ${record}.`
    : `${limitedToss ? 'Limited data. ' : ''}Win the toss and bat first. They have ${record}.`;
  const tossStrength = chaseBetter
    ? `${limitedToss ? 'Limited data. ' : ''}Winning lever: bowl first. We have ${record}.`
    : `${limitedToss ? 'Limited data. ' : ''}Winning lever: bat first. We have ${record}.`;

  const attackBlock = attackPick.length
    ? { thin: false, rows: attackPick, text: `${joinNames(attackPick.map((row) => `${row.x.name} (econ ${f1(row.e)}, ${row.x.w} wickets)`))}. Take them on.` }
    : {
      thin: true,
      rows: [...scope.bowl].sort((a, b) => econOf(b) - econOf(a)).slice(0, 2).map((row) => ({ x: row, e: econOf(row) })),
      text: scope.bowl.length
        ? `Limited data. Closest: ${joinNames([...scope.bowl].sort((a, b) => econOf(b) - econOf(a)).slice(0, 2).map((row) => `${row.name} (econ ${f1(econOf(row))})`))}. Take them on.`
        : 'Limited data. No bowling in this window. Still look for the expensive over.'
    };
  const seeBlock = good.length
    ? { thin: false, rows: good.slice(0, t.cap), text: `${joinNames(good.slice(0, t.cap).map((row) => `${row.x.name} (econ ${f1(row.e)}, ${row.x.w} wickets)`))}. See them off and rotate the strike.` }
    : {
      thin: true,
      rows: scope.bowl.filter((row) => !attackNames.has(row.player_id)).sort((a, b) => econOf(a) - econOf(b)).slice(0, 2).map((row) => ({ x: row, e: econOf(row) })),
      text: scope.bowl.length
        ? `Limited data. Closest: ${joinNames(scope.bowl.filter((row) => !attackNames.has(row.player_id)).sort((a, b) => econOf(a) - econOf(b)).slice(0, 2).map((row) => `${row.name} (econ ${f1(econOf(row))})`)) || 'no other bowler'}. See the tightest over off.`
        : 'Limited data. No other bowler in this window. Still respect the tightest over.'
    };

  const ppThin = !(fowInns >= 3 && ppWkts / fowInns >= 1.8) && !(bowlInns >= 3 && (wides + noBalls) / bowlInns >= t.extrasFloor);
  const ppText = ppThin
    ? `Limited data. ${fowInns ? `${ppWkts} wickets fell by over 6 across ${fowInns} innings.` : 'No fall of wickets on these cards.'} Extras: ${wides} wides and ${noBalls} no-balls${bowlInns ? ` (${f1((wides + noBalls) / bowlInns)} a match)` : ''}.`
    : `${fowInns >= 3 && ppWkts / fowInns >= 1.8 ? `The powerplay is when they wobble: ${ppWkts} wickets fell by over 6 across ${fowInns} innings.` : ''} ${bowlInns >= 3 && (wides + noBalls) / bowlInns >= t.extrasFloor ? `Their bowlers give away extras: ${wides} wides and ${noBalls} no-balls across ${bowlInns} bowling innings.` : ''}`.trim();

  const groundBits = [
    ...jinxes.map((row) => `At ${row.name} they've lost ${row.l}/${row.n}.`),
    ...thrives.map((row) => `At ${row.name} they thrive (${row.w}W–${row.l}L).`)
  ];
  const groundThin = groundBits.length === 0;
  const groundText = groundThin
    ? (grow.length
      ? `Limited data. ${grow.sort((a, b) => b.n - a.n).slice(0, 2).map((row) => `At ${row.name} they are ${row.w}W–${row.l}L.`).join(' ')}`
      : 'Limited data. No ground is recorded. Adapt the plan to the pitch you get.')
    : groundBits.join(' ');

  const expertText = experts.length
    ? `${joinNames(experts.map((row) => `${row.name} (${row.r} off ${row.b} in winning chases)`))}. When defending, plan your best overs for when they come in.`
    : (scope.bat.length
      ? `Limited data. Closest: ${joinNames([...scope.bat].sort((a, b) => b.r - a.r).slice(0, 2).map((row) => `${row.name} (${row.r} off ${row.b})`))}. Still save an over for the set batter.`
      : 'Limited data. No batting in this window. Still save an over for the set batter.');

  const surpriseText = chosen.length
    ? chosen.map((row) => row.kind === 'bat'
      ? `${row.x.name} (${row.x.r} runs, SR ${f1(srOf(row.x))}) has not played in the last 5.`
      : `${row.x.name} (${row.x.w} wickets, econ ${f1(econOf(row.x))}) has not played in the last 5.`).join(' ')
    : (scope.bat.length || scope.bowl.length
      ? `Limited data. Closest: ${[...scope.bat].sort((a, b) => b.r - a.r).slice(0, 1).map((row) => `${row.name} (${row.r} runs)`).concat([...scope.bowl].sort((a, b) => b.w - a.w).slice(0, 1).map((row) => `${row.name} (${row.w} wickets)`)).join('; ') || 'nobody'}.`
      : 'Limited data. No batting or bowling in this window.');

  const opponentAreas = [
    area('toss_plan', limitedToss, tossText),
    area('sloggers', sloggerBlock.thin, sloggerBlock.text, sloggerBlock.rows.map((row) => playerRef(row.x))),
    area('rotation_experts', rotatorBlock.thin, rotatorBlock.text, rotatorBlock.rows.map((row) => playerRef(row.x))),
    area('slow_starters', slowBlock.thin, slowBlock.text, (slowStarters.length ? slowStarters : slowBlock.rows).slice(0, t.cap).map((row) => playerRef(row.x))),
    area('chase_experts', experts.length === 0, expertText, experts.map(playerRef)),
    area('bowlers_to_attack', attackBlock.thin, attackBlock.text, attackBlock.rows.map((row) => playerRef(row.x))),
    area('bowlers_to_see_off', seeBlock.thin, seeBlock.text, seeBlock.rows.map((row) => playerRef(row.x))),
    area('powerplay_and_extras', ppThin, ppText),
    area('grounds', groundThin, groundText),
    area('surprise_packages', chosen.length === 0, surpriseText, chosen.map((row) => playerRef(row.x)))
  ];

  const sloggerPlayers = sloggerBlock.rows.map((row) => playerRef(row.x));
  const rotatorPlayers = rotatorBlock.rows.map((row) => playerRef(row.x));
  const slowPlayers = slowStarters.slice(0, t.cap).map((row) => playerRef(row.x));
  const attackPlayers = attackBlock.rows.map((row) => playerRef(row.x));
  const seePlayers = seeBlock.rows.map((row) => playerRef(row.x));
  const surprisePlayers = chosen.map((row) => playerRef(row.x));
  const sloggerStrength = sloggerBlock.thin
    ? sloggerBlock.text.replace('Take the pace off', 'Back the closest hitters')
    : `Winning lever: back ${joinNames(sloggers.slice(0, t.cap).map((row) => batStat(row)))}.`;
  const rotatorStrength = rotatorBlock.thin
    ? 'Limited data. Keep the strike rotating when a batter gets set.'
    : `Winning lever: ${joinNames(rotators.slice(0, t.cap).map((row) => batStat(row)))} keep the strike moving.`;
  const slowStrength = slowStarters.length
    ? `Not a winning lever. ${joinNames(slowPlayers.map((row) => row.name))} are slow starters at SR 45 or under. See weaknesses.`
    : 'No batter is a slow starter at SR 45 or under in this window. The order is not stuck on that measure.';
  const chaseStrength = experts.length
    ? `Winning lever: trust ${joinNames(experts.map((row) => `${row.name} (${row.r} off ${row.b} in winning chases)`))} when we chase.`
    : expertText.replace('When defending', 'When we chase, still identify a finisher');
  const attackStrength = attackBlock.thin
    ? 'Limited data. Use the bowler most likely to take a wicket when the over matters.'
    : `These spells leak runs. Winning lever is to save them for a set batter: ${attackBlock.text}`;
  const seeStrength = seeBlock.thin
    ? 'Limited data. Trust the tightest bowler to close an over.'
    : `Winning lever: trust ${seeBlock.text}`;
  const powerStrength = ppThin
    ? `Limited data. ${ppText}`
    : `Winning lever: keep the new ball and the extras plan simple. ${ppText}`;
  const groundStrength = groundThin
    ? groundText
    : `Winning lever: lean on ${thrives.length ? thrives.map((row) => `${row.name} (${row.w}W–${row.l}L)`).join(', ') : 'grounds where the record is already ahead'}.`;
  const surpriseStrength = chosen.length
    ? `Winning lever: ${surpriseText} Have a role ready if they return.`
    : surpriseText;
  const strengthAreas = [
    area('toss_plan', limitedToss, tossStrength),
    area('sloggers', sloggerBlock.thin, sloggerStrength, sloggerPlayers),
    area('rotation_experts', rotatorBlock.thin, rotatorStrength, rotatorPlayers),
    area('slow_starters', true, slowStrength, slowPlayers),
    area('chase_experts', experts.length === 0, chaseStrength, experts.map(playerRef)),
    area('bowlers_to_attack', attackBlock.thin, attackStrength, attackPlayers),
    area('bowlers_to_see_off', seeBlock.thin, seeStrength, seePlayers),
    area('powerplay_and_extras', ppThin, powerStrength),
    area('grounds', groundThin, groundStrength),
    area('surprise_packages', chosen.length === 0, surpriseStrength, surprisePlayers)
  ];

  return {
    opponentAreas,
    strengthAreas,
    facts: {
      slowStarters: slowStarters.slice(0, t.cap).map((row) => ({
        player_id: row.x.player_id,
        name: row.x.name,
        strike_rate: round4(row.rate),
        runs: row.x.r,
        balls: row.x.b,
        innings: row.x.inn
      })),
      expensive: attack.map((row) => ({
        player_id: row.x.player_id,
        name: row.x.name,
        economy: round4(row.e),
        overs: round4(row.x.balls / 6),
        wickets: row.x.w,
        wides: row.x.wd,
        no_balls: row.x.nb
      })),
      extras: { wides, no_balls: noBalls, bowling_innings: bowlInns, per_match: bowlInns ? round4((wides + noBalls) / bowlInns) : null, thin: bowlInns < 3 },
      powerplay: { wickets: ppWkts, innings: fowInns, thin: fowInns < 3 },
      allOuts,
      battingInnings: batInns,
      setting: sw,
      chasing: cw,
      minimums: { batting_innings: t.batInn, batting_balls: t.batBalls, bowling_overs: t.bowlBalls / 6, slow_starter_sr: 45 }
    }
  };
}

function markOf(match) {
  if (match.result_type === 'forfeit' && match.outcome === 'W') return 'FW';
  if (match.result_type === 'forfeit' && match.outcome === 'L') return 'FL';
  if (match.result_type === 'tie') return 'T';
  if (match.result_type === 'no_result' || match.result_type === 'abandoned') return 'NR';
  if (match.outcome === 'W') return 'W';
  if (match.outcome === 'L') return 'L';
  return 'NR';
}

function tally(matches, pick) {
  const rows = matches.filter(pick);
  const record = wl(rows);
  return { played: record.n, won: record.w, lost: record.l, rate: record.n ? round4(record.w / record.n) : null };
}

function addCounting(map, playerId, name, kind, row) {
  const item = map.get(playerId) || {
    player_id: playerId,
    name,
    inn: 0, r: 0, b: 0, outs: 0, f: 0, s: 0,
    balls: 0, br: 0, w: 0, wd: 0, nb: 0, dots: 0, spells: 0,
    catches: 0, keeper: 0, run_outs: 0, stumpings: 0
  };
  if (kind === 'bat') {
    item.inn += 1;
    item.r += row.r || 0;
    item.b += row.b || 0;
    item.outs += row.out ? 1 : 0;
    item.f += row.f || 0;
    item.s += row.s || 0;
  } else if (kind === 'bowl') {
    item.spells += 1;
    item.balls += row.balls || 0;
    item.br += row.r || 0;
    item.w += row.w || 0;
    item.wd += row.wd || 0;
    item.nb += row.nb || 0;
    item.dots += row.dots || 0;
  } else {
    item.catches += row.catches || 0;
    item.keeper += row.keeper || 0;
    item.run_outs += row.run_outs || 0;
    item.stumpings += row.stumpings || 0;
  }
  map.set(playerId, item);
  return item;
}

function countPlayers(matches) {
  const map = new Map();
  for (const match of played(matches)) {
    for (const row of match.batting) addCounting(map, row.player_id, row.name, 'bat', row);
    for (const row of match.bowling) addCounting(map, row.player_id, row.name, 'bowl', row);
    for (const row of match.fielding || []) {
      if (!row.player_id) continue;
      addCounting(map, row.player_id, row.name, 'field', row);
    }
  }
  return map;
}

function formMark(recent, baseline) {
  const bat = recent.inn >= 2 && recent.b >= 15 && baseline.inn >= 3 && baseline.b >= 30
    ? ((100 * recent.r / recent.b) >= (100 * baseline.r / baseline.b) * 1.15 && recent.r / recent.b > baseline.r / baseline.b
      ? 'hot'
      : ((100 * recent.r / recent.b) <= (100 * baseline.r / baseline.b) * 0.85 && recent.r / recent.b < baseline.r / baseline.b ? 'cold' : 'steady'))
    : 'insufficient';
  const bowl = recent.balls >= 12 && baseline.balls >= 36
    ? ((6 * recent.br / recent.balls) <= (6 * baseline.br / baseline.balls) * 0.85 && recent.br / recent.balls < baseline.br / baseline.balls
      ? 'hot'
      : ((6 * recent.br / recent.balls) >= (6 * baseline.br / baseline.balls) * 1.15 && recent.br / recent.balls > baseline.br / baseline.balls ? 'cold' : 'steady'))
    : 'insufficient';
  return { batting: bat, bowling: bowl, versus: 'season' };
}

function logoByTeam(model) {
  const logos = new Map();
  for (const row of model.records.teams) logos.set(row.id, row.logo_url || null);
  return logos;
}

function logoFor(logos, teamId) {
  if (!teamId || !logos || !logos.has(teamId)) return null;
  return logos.get(teamId) || null;
}

function finiteNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function scorecardUrl(team, match) {
  const code = team.league_code || '';
  const rawId = match.cc_match_id == null ? '' : String(match.cc_match_id).trim();
  if (!code || !rawId) return '';
  // legacy-3403 and plain 4326 are CricClubs numeric match ids. Hashed ids are not.
  const legacy = /^legacy-(\d+)$/.exec(rawId);
  const numeric = legacy ? legacy[1] : (/^\d+$/.test(rawId) ? rawId : '');
  if (!numeric) {
    return `https://cricclubs.com/${encodeURIComponent(code)}/results/${encodeURIComponent(rawId)}`;
  }
  const clubId = numericClubId(team);
  const club = clubId ? `&clubId=${encodeURIComponent(clubId)}` : '';
  return `https://cricclubs.com/${encodeURIComponent(code)}/fullScorecard.do?matchId=${encodeURIComponent(numeric)}${club}`;
}

function numericClubId(team) {
  for (const value of [team && team.league_club_id, team && team.cc_league_id, team && team.clubId]) {
    if (value == null) continue;
    const text = String(value).trim();
    if (/^\d+$/.test(text)) return text;
  }
  return '';
}

function resultInnings(match, logos) {
  if (match.forfeit || !Array.isArray(match.innings) || match.innings.length === 0) return [];
  return match.innings.map((inn) => ({
    team: inn.team || '',
    logo: logoFor(logos, inn.team_id),
    runs: finiteNumber(inn.runs),
    wickets: finiteNumber(inn.wkts != null ? inn.wkts : inn.wickets),
    overs: inn.overs == null || inn.overs === '' ? '' : String(inn.overs)
  }));
}

function resultRow(match, team, logos) {
  return {
    match_id: match.match_id,
    cc_match_id: match.cc_match_id,
    date: match.date,
    opponent: match.opponent,
    opponent_id: match.opponent_id,
    opponent_logo: logoFor(logos, match.opponent_id),
    ground: match.ground,
    result: match.result,
    outcome: match.outcome,
    result_type: match.result_type,
    forfeit: match.forfeit,
    mark: markOf(match),
    stage: match.stage,
    final_label: match.final_label,
    batted_first: match.battedFirst === true ? true : match.battedFirst === false ? false : null,
    scorecard_url: scorecardUrl(team, match),
    innings: resultInnings(match, logos)
  };
}

function runsConceded(team, matches) {
  let runs = 0;
  let innings = 0;
  for (const match of matches) {
    if (match.forfeit) continue;
    for (const inn of match.innings || []) {
      const ours = inn.team_id ? inn.team_id === team.team_id : inn.team === team.name;
      if (ours) continue;
      if (inn.runs == null || inn.runs === '') continue;
      const value = Number(inn.runs);
      if (!Number.isFinite(value)) continue;
      runs += value;
      innings += 1;
    }
  }
  return { runs, innings };
}

function standingsForPeriod(team, period) {
  // site/app.js standingsHTML(): last5 (and any non-season key) reads current.
  const season = seasonForPeriod(team, period);
  if (!season || !team.standings) return null;
  const row = team.standings[season.name];
  return row ? { ...row } : null;
}

function overview(team, matches, standings) {
  const record = wl(matches);
  const forfeits = matches.filter((match) => match.forfeit).length;
  const ties = matches.filter((match) => match.result_type === 'tie').length;
  const noResults = matches.filter((match) => match.result_type === 'no_result' || match.result_type === 'abandoned').length;
  const live = played(matches);
  let runs = 0;
  let wickets = 0;
  let extras = 0;
  for (const match of live) {
    if (match.runs != null) runs += match.runs;
    if (match.wickets != null) wickets += match.wickets;
    if (match.extrasBowled) extras += (match.extrasBowled.wd || 0) + (match.extrasBowled.nb || 0);
  }
  const conceded = runsConceded(team, matches);
  const tossWon = live.filter((match) => match.tossWonByUs === true);
  const tossLost = live.filter((match) => match.tossWonByUs === false);
  return {
    matches: matches.length,
    wins: record.w,
    losses: record.l,
    ties,
    no_results: noResults,
    forfeits,
    win_rate: matches.length ? round4(record.w / matches.length) : null,
    batting_first: tally(live, (match) => match.battedFirst === true),
    chasing: tally(live, (match) => match.battedFirst === false),
    won_toss: tally(live, (match) => match.tossWonByUs === true),
    lost_toss: tally(live, (match) => match.tossWonByUs === false),
    toss: {
      won: tossWon.length,
      lost: tossLost.length,
      chose_bat: tossWon.filter((match) => match.tossDecision === 'bat').length,
      chose_bowl: tossWon.filter((match) => match.tossDecision === 'bowl').length
    },
    runs_scored: runs,
    wickets_lost: wickets,
    extras_conceded: extras,
    runs_conceded: conceded.runs,
    bowling_innings: conceded.innings,
    avg_runs_conceded: conceded.innings ? round4(conceded.runs / conceded.innings) : null,
    form: matches.map(markOf),
    standings: standings || null
  };
}

function grounds(matches) {
  const map = new Map();
  for (const match of matches) {
    if (!match.ground) continue;
    const list = map.get(match.ground) || [];
    list.push(match);
    map.set(match.ground, list);
  }
  return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([name, list]) => {
    const record = wl(list);
    return {
      name,
      played: record.n,
      won: record.w,
      lost: record.l,
      win_rate: record.n ? round4(record.w / record.n) : null,
      thin: record.n < 2
    };
  });
}

function pointsIndex(model) {
  const index = new Map();
  for (const row of model.records.rankings) {
    index.set(`${row.season_id}|${row.player_id}|${row.team_id}`, row);
  }
  return index;
}

function seasonForPeriod(team, period) {
  if (period === 'last5') return team.seasons.find((season) => season.slot === 'current') || team.seasons[0] || null;
  return team.seasons.find((season) => season.name === period) || null;
}

function buildShared(team, period, matches, model, rankings, logos) {
  const kind = period === 'last5' ? 'last5' : 'season';
  const mins = kind === 'last5'
    ? { batting_innings: 2, batting_balls: 15, bowling_overs: 2, slow_starter_sr: 45, window: 'last5' }
    : { batting_innings: 3, batting_balls: 30, bowling_overs: 6, slow_starter_sr: 45, window: 'season' };
  const baseline = period === 'last5'
    ? selectMatches(team, (team.seasons.find((season) => season.slot === 'current') || {}).name || period)
    : matches;
  const recent = period === 'last5' ? matches : matches.slice(0, 5);
  const baseCounts = countPlayers(baseline.length ? baseline : team.matches);
  const recentCounts = countPlayers(recent);
  const periodCounts = countPlayers(matches);
  const season = seasonForPeriod(team, period);
  const players = [...periodCounts.values()].sort((a, b) => a.name.localeCompare(b.name) || a.player_id.localeCompare(b.player_id)).map((row) => {
    const form = formMark(recentCounts.get(row.player_id) || row, baseCounts.get(row.player_id) || { inn: 0, b: 0, r: 0, balls: 0, br: 0 });
    const official = season && rankings.get(`${season.id}|${row.player_id}|${team.team_id}`);
    return {
      player_id: row.player_id,
      name: row.name,
      batting: {
        innings: row.inn,
        runs: row.r,
        balls: row.b,
        outs: row.outs,
        fours: row.f,
        sixes: row.s,
        strike_rate: row.b ? round4(100 * row.r / row.b) : null,
        average: row.outs ? round4(row.r / row.outs) : null,
        qualifies: row.inn >= mins.batting_innings && row.b >= mins.batting_balls
      },
      bowling: {
        balls: row.balls,
        overs: round4(row.balls / 6),
        runs: row.br,
        wickets: row.w,
        economy: row.balls ? round4(6 * row.br / row.balls) : null,
        wides: row.wd,
        no_balls: row.nb,
        qualifies: row.balls >= mins.bowling_overs * 6
      },
      fielding: {
        catches: row.catches,
        keeper_catches: row.keeper,
        run_outs: row.run_outs,
        stumpings: row.stumpings
      },
      last5_form: form,
      official_points: official ? {
        batting: official.batting_pts,
        bowling: official.bowling_pts,
        fielding: official.fielding_pts,
        total: official.total_pts,
        mom: official.mom
      } : null
    };
  });
  const stats = {
    minimums: mins,
    batting: players.filter((row) => row.batting.innings || row.batting.runs || row.batting.balls)
      .map((row) => ({ player_id: row.player_id, name: row.name, ...row.batting })),
    bowling: players.filter((row) => row.bowling.balls || row.bowling.wickets)
      .map((row) => ({ player_id: row.player_id, name: row.name, ...row.bowling })),
    fielding: players.filter((row) => row.fielding.catches || row.fielding.keeper_catches || row.fielding.run_outs || row.fielding.stumpings)
      .map((row) => ({ player_id: row.player_id, name: row.name, ...row.fielding }))
  };
  return {
    overview: overview(team, matches, standingsForPeriod(team, period)),
    players,
    player_stats: stats,
    results: matches.map((match) => resultRow(match, team, logos)),
    grounds: grounds(matches)
  };
}

function weakness(facts, players) {
  const chaseRate = facts.chasing.n ? facts.chasing.w / facts.chasing.n : null;
  const setRate = facts.setting.n ? facts.setting.w / facts.setting.n : null;
  const enough = facts.setting.n >= 2 && facts.chasing.n >= 2;
  let weaker = null;
  if (enough && chaseRate != null && setRate != null && Math.abs(chaseRate - setRate) >= 0.1) {
    weaker = chaseRate < setRate ? 'chase' : 'defend';
  }
  const slumps = players.filter((row) => row.last5_form.batting === 'cold' || row.last5_form.bowling === 'cold')
    .map((row) => ({
      player_id: row.player_id,
      name: row.name,
      batting: row.last5_form.batting,
      bowling: row.last5_form.bowling
    }));
  return {
    slow_starter_sr: 45,
    minimums: facts.minimums,
    slow_starters: facts.slowStarters,
    collapse_points: {
      thin: facts.powerplay.thin && facts.battingInnings < 3,
      batting_innings: facts.battingInnings,
      all_outs: facts.allOuts,
      powerplay_wickets: facts.powerplay.wickets,
      powerplay_innings: facts.powerplay.innings,
      text: facts.battingInnings
        ? `All out in ${facts.allOuts} of ${facts.battingInnings} innings. ${facts.powerplay.wickets} wickets fell by over 6 across ${facts.powerplay.innings} innings.`
        : 'Limited data. No innings in this window to judge a collapse.'
    },
    expensive_spells: facts.expensive,
    high_extras: {
      ...facts.extras,
      text: facts.extras.bowling_innings
        ? `${facts.extras.wides} wides and ${facts.extras.no_balls} no-balls across ${facts.extras.bowling_innings} bowling innings${facts.extras.per_match != null ? ` (${f1(facts.extras.per_match)} a match)` : ''}.`
        : 'Limited data. No extras recorded in this window.'
    },
    chase_defend_dropoff: {
      thin: !enough,
      batting_first: { played: facts.setting.n, won: facts.setting.w, rate: setRate == null ? null : round4(setRate) },
      chasing: { played: facts.chasing.n, won: facts.chasing.w, rate: chaseRate == null ? null : round4(chaseRate) },
      weaker,
      text: !enough
        ? 'Limited data. Need at least 2 innings batting first and 2 chases before calling a drop-off.'
        : (weaker ? `Win rate drops when we ${weaker === 'chase' ? 'chase' : 'set a total'}.` : 'No chase or defend drop-off of 10 points or more in this window.')
    },
    last5_slumps: slumps
  };
}

function prepare(team, period, matches, own, opponentTeam, opponentClass) {
  const latest = matches[0] || team.matches[0] || null;
  const opponent = opponentTeam && latest && latest.opponent_id === opponentTeam.team_id
    ? opponentTeam
    : (latest && latest.opponent_id ? { team_id: latest.opponent_id, name: latest.opponent, checked_at: team.checked_at, scale: team.scale, seasons: team.seasons, matches: [] } : null);
  const areas = opponentClass ? opponentClass.opponentAreas : [];
  const strengths = own.strengthAreas.filter((row) => !row.thin).slice(0, 3);
  const watch = [];
  for (const key of ['sloggers', 'chase_experts', 'bowlers_to_see_off']) {
    const block = areas.find((row) => row.key === key);
    for (const player of (block && block.players) || []) {
      if (watch.length >= 4) break;
      watch.push({ side: 'opponent', player_id: player.player_id, name: player.name, reason: block.title });
    }
  }
  for (const player of own.facts.slowStarters) {
    if (watch.filter((row) => row.side === 'us').length >= 3) break;
    watch.push({ side: 'us', player_id: player.player_id, name: player.name, reason: 'Slow starter SR 45 or under' });
  }
  return {
    basis: latest ? 'most_recent_opponent' : 'none',
    opponent: latest ? { team_id: latest.opponent_id, name: latest.opponent, last_played_on: latest.date } : null,
    own_strengths: (strengths.length ? strengths : own.strengthAreas.slice(0, 3)).map((row) => ({ key: row.key, text: row.text })),
    own_weaknesses: [
      { key: 'slow_starters', text: own.facts.slowStarters.length ? own.facts.slowStarters.map((row) => `${row.name} SR ${f1(row.strike_rate)}`).join(', ') : 'Nobody under SR 45 at the sample minimum.' },
      { key: 'collapse_points', text: own.weak.collapse_points.text },
      { key: 'chase_defend_dropoff', text: own.weak.chase_defend_dropoff.text },
      { key: 'last5_slumps', text: own.weak.last5_slumps.length ? own.weak.last5_slumps.map((row) => row.name).join(', ') : 'No last-5 slump at the sample minimum.' }
    ],
    opponent_scouting: {
      team_id: opponent ? opponent.team_id : null,
      name: latest ? latest.opponent : null,
      areas
    },
    pairings: [
      { own_area: 'bowlers_to_see_off', opponent_area: 'sloggers' },
      { own_area: 'sloggers', opponent_area: 'bowlers_to_see_off' },
      { own_area: 'slow_starters', opponent_area: 'bowlers_to_attack' }
    ].map((pair) => ({
      own_area: pair.own_area,
      own_text: (own.strengthAreas.find((row) => row.key === pair.own_area) || {}).text || '',
      opponent_area: pair.opponent_area,
      opponent_text: (areas.find((row) => row.key === pair.opponent_area) || {}).text || 'No opponent sample in this window.'
    })),
    key_players_to_watch: watch
  };
}

export function buildSnapshots(model) {
  const rankings = pointsIndex(model);
  const logos = logoByTeam(model);
  const byId = new Map(model.scouting.teams.map((team) => [team.team_id, team]));
  const cache = new Map();
  const classified = (team, period, matches) => {
    const key = `${team.team_id}|${period}`;
    if (!cache.has(key)) cache.set(key, classify(matches, team.scale || { sr: 1, econ: 1, extras: 1 }, period === 'last5' ? 'last5' : 'season'));
    return cache.get(key);
  };
  const snapshots = [];
  const teams = [...model.scouting.teams].sort((a, b) => a.team_id.localeCompare(b.team_id));
  for (const team of teams) {
    for (const period of periodsFor(team)) {
      const matches = selectMatches(team, period);
      const shared = buildShared(team, period, matches, model, rankings, logos);
      const own = classified(team, period, matches);
      own.weak = weakness(own.facts, shared.players);
      const header = {
        period,
        team: { id: team.team_id, name: team.name, league_id: team.league_id }
      };
      const latest = matches[0] || null;
      const opponentTeam = latest && latest.opponent_id ? byId.get(latest.opponent_id) : null;
      const opponentMatches = opponentTeam ? selectMatches(opponentTeam, period) : [];
      const opponentClass = opponentTeam ? classified(opponentTeam, period, opponentMatches) : null;
      const selfPayload = {
        view: 'self',
        ...header,
        ...shared,
        our_strength: { areas: own.strengthAreas },
        our_weakness: own.weak,
        prepare_next_match: prepare(team, period, matches, own, opponentTeam, opponentClass)
      };
      const opponentPayload = {
        view: 'opponent',
        ...header,
        ...shared,
        how_to_beat_them: { areas: own.opponentAreas }
      };
      for (const [view, payload] of [['self', selfPayload], ['opponent', opponentPayload]]) {
        snapshots.push({
          id: idFor(`snapshot:${team.team_id}:${period}:${view}:${SNAPSHOT_VERSION}`),
          team_id: team.team_id,
          period,
          view,
          version: SNAPSHOT_VERSION,
          payload,
          r2_key: null,
          source_run_id: null,
          generated_at: team.checked_at
        });
      }
    }
  }
  snapshots.sort((a, b) => a.id.localeCompare(b.id));
  assertSnapshotRules(snapshots);
  return snapshots;
}

function walkKeys(value, found) {
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    for (const item of value) walkKeys(item, found);
    return;
  }
  for (const key of Object.keys(value)) {
    found.add(key);
    walkKeys(value[key], found);
  }
}

export function assertSnapshotRules(snapshots) {
  const problems = [];
  const periods = new Set();
  for (const snap of snapshots) {
    periods.add(snap.period);
    if (snap.period === 'Both' || snap.period === 'both' || /both seasons/i.test(snap.period)) {
      problems.push(`period ${snap.period}`);
    }
    const keys = new Set();
    walkKeys(snap.payload, keys);
    const top = Object.keys(snap.payload);
    if (snap.view === 'self') {
      if (keys.has('how_to_beat_them')) problems.push(`self snapshot ${snap.id} contains how_to_beat_them`);
      for (const key of SELF_ONLY) if (!top.includes(key)) problems.push(`self snapshot missing ${key}`);
    } else if (snap.view === 'opponent') {
      for (const key of SELF_ONLY) {
        if (keys.has(key)) problems.push(`opponent snapshot ${snap.id} contains ${key}`);
      }
      if (!top.includes('how_to_beat_them')) problems.push('opponent snapshot missing how_to_beat_them');
      const areas = (((snap.payload || {}).how_to_beat_them || {}).areas) || [];
      const got = areas.map((row) => row.key);
      if (got.length !== AREA_KEYS.length || AREA_KEYS.some((key, index) => got[index] !== key)) {
        problems.push(`how_to_beat_them areas ${got.join(',')}`);
      }
      if (areas.some((row) => !row.text)) problems.push('empty how_to_beat_them text');
    }
    for (const key of SHARED_KEYS) if (!top.includes(key)) problems.push(`${snap.view} snapshot missing ${key}`);
  }
  if (!periods.has('last5')) problems.push('missing last5 period');
  if (problems.length) {
    const error = new Error(`Snapshot rules failed: ${problems.slice(0, 8).join('; ')}`);
    error.problems = problems;
    throw error;
  }
}

export function snapshotFingerprint(snapshots) {
  return snapshots.map((snap) => `${snap.id}:${snap.view}:${snap.period}:${snap.payload.how_to_beat_them ? 'opp' : 'self'}:${snap.payload.players.length}`).join('\n');
}
