import { FplHttpError, FplUnavailable, type FplClient } from './client.ts';

export const SHIELD_EO = 50;
export const THREAT_EO = 40;
export const DIFFERENTIAL_OWNERSHIP = 25;
/**
 * Workers allows 50 subrequests. Scout loads one standings page, bootstrap,
 * fixtures, and the entry, then the signed-in squad and an explicit rival
 * before a cohort of 15 (picks and history each). Later pages are a separate
 * request. Worst case stays under 50.
 */
export const SCOUT_COHORT = 15;
/** FPL classic standings are 50 managers per `page_standings` page. */
export const STANDINGS_PAGE_SIZE = 50;
export const FIXTURE_HORIZON = 5;
export const FDR_EVEN_DELTA = 0.2;

export const CHIP_ALLOWANCE = {
  wildcard: 2,
  freehit: 1,
  bboost: 1,
  '3xc': 1,
} as const;

const CHIP_ORDER = ['wildcard', 'freehit', 'bboost', '3xc'] as const;

export type PlayerClass = 'shield' | 'threat' | 'differential' | 'neutral';
export type FplPosition = 'GKP' | 'DEF' | 'MID' | 'FWD';
export type FixtureAdvantage = 'mine' | 'rival' | 'even' | 'unknown';

const POSITIONS: Record<number, FplPosition> = { 1: 'GKP', 2: 'DEF', 3: 'MID', 4: 'FWD' };

export interface PlayerMeta {
  id: number;
  name: string;
  teamId: number;
  teamShort: string;
  position: FplPosition | null;
  form: number | null;
  price: number | null;
}

export interface ParsedFixture {
  event: number;
  teamH: number;
  teamA: number;
  teamHDifficulty: number;
  teamADifficulty: number;
}

export interface Gameweek {
  id: number;
  isCurrent: boolean;
  isNext: boolean;
  finished: boolean;
}

export interface ParsedBootstrap {
  players: PlayerMeta[];
  events: Gameweek[];
  currentEvent: number | null;
  nextEvent: number | null;
}

export interface ClassicLeague {
  id: number;
  name: string;
  leagueType: string;
  entryRank: number | null;
  entryLastRank: number | null;
  rankCount: number | null;
  startEvent: number | null;
}

export interface ParsedEntry {
  id: number;
  teamName: string | null;
  managerName: string | null;
  overallPoints: number | null;
  overallRank: number | null;
  eventPoints: number | null;
  currentEvent: number | null;
  classic: ClassicLeague[];
  h2h: ClassicLeague[];
}

export interface ParsedStanding {
  entry_id: number;
  team_name: string;
  manager_name: string;
  rank: number;
  last_rank: number | null;
  gw_points: number;
  total_points: number;
}

export interface SquadPick {
  element: number;
  multiplier: number;
  isCaptain: boolean;
}

export interface Squad {
  entryId: number;
  missing?: boolean;
  activeChip: string | null;
  picks: SquadPick[];
  chips: { name: string; event: number }[];
}

export interface StandingRow {
  entry_id: number;
  team_name: string;
  manager_name: string;
  rank: number;
  last_rank: number | null;
  gw_points: number | null;
  total_points: number | null;
  gap_to_first: number | null;
  cushion_over_second: number;
  is_my_team: boolean;
  /** False when this row was loaded for a manager who is not in the mini-league. */
  in_league?: boolean;
  captain_name: string | null;
  active_chip: string | null;
  chips_used: string[];
  chips_remaining: string[];
}

/** Signed-in manager, including one who is scouting a mini-league they have not joined. */
export interface MyTeamSummary {
  entry_id: number;
  team_name: string;
  manager_name: string;
  in_league: boolean;
  rank: number | null;
  total_points: number | null;
  gw_points: number | null;
  gap_to_first: number | null;
  captain_name: string | null;
  active_chip: string | null;
  chips_used: string[];
  chips_remaining: string[];
}

export interface ScoutPlayer {
  id: number;
  name: string;
  team_short: string;
  position: FplPosition | null;
  form: number | null;
  price: number | null;
  ownership_pct: number;
  effective_ownership_pct: number;
  owned_by_me: boolean;
  captained_by_me: boolean;
  rival_count: number;
  classification: PlayerClass;
}

export interface PlayerCard {
  id: number;
  name: string;
  team_short: string;
  position: FplPosition | null;
  form: number | null;
  price: number | null;
}

export interface CaptainPick {
  id: number;
  name: string;
  form: number | null;
  position: FplPosition | null;
}

export interface FixtureSwingPlayer extends PlayerCard {
  avg_fdr: number | null;
}

export interface FixtureSwing {
  gameweeks: number[];
  my_avg_fdr: number | null;
  rival_avg_fdr: number | null;
  advantage: FixtureAdvantage;
  my_players: FixtureSwingPlayer[];
  rival_players: FixtureSwingPlayer[];
}

export interface RivalComparison {
  my_team: StandingRow;
  rival_team: StandingRow;
  points_gap: number;
  shared_players: PlayerCard[];
  my_differentials: PlayerCard[];
  rival_differentials: PlayerCard[];
  captain_shield_vs_sword: {
    shield_pick: CaptainPick | null;
    sword_pick: CaptainPick | null;
    reasoning: string;
  };
  fixture_swing: FixtureSwing;
}

export interface ScoutReport {
  league: {
    id: number;
    name: string;
    current_gw: number | null;
    next_gw: number | null;
    manager_count: number;
    league_size: number | null;
    my_team_id: number | null;
  };
  standings: StandingRow[];
  /** Initial scout payload is always standings page 1. Later pages use `/standings`. */
  standings_page: number;
  standings_has_next: boolean;
  standings_page_size: number;
  effective_ownership: ScoutPlayer[];
  my_team: MyTeamSummary | null;
  rival_comparison: RivalComparison | null;
  transfer_and_chip_plan: { recommendations: string[] };
}

export interface DiscoveredLeague {
  id: number;
  name: string | null;
  entry_rank: number | null;
  entry_last_rank: number | null;
  pinned: boolean;
}

export interface StoredFplLink {
  fpl_team_id: number;
  team_name: string | null;
  manager_name: string | null;
  pinned_league_ids: number[];
}

export type ScoutFailure = 'not_found' | 'fpl_unavailable' | 'rival_not_found' | 'invalid_rival';

export type ScoutResult = { ok: true; report: ScoutReport } | { ok: false; error: ScoutFailure };

export interface StandingsPage {
  league_id: number;
  page: number;
  page_size: number;
  has_next: boolean;
  standings: StandingRow[];
}

export type StandingsPageResult =
  | { ok: true; page: StandingsPage }
  | { ok: false; error: 'not_found' | 'fpl_unavailable' };

export function classifyPlayer(input: {
  hasMyTeam: boolean;
  ownedByMe: boolean;
  ownershipPct: number;
  effectiveOwnershipPct: number;
}): PlayerClass {
  const { hasMyTeam, ownedByMe, ownershipPct, effectiveOwnershipPct } = input;
  if (hasMyTeam && ownedByMe && effectiveOwnershipPct >= SHIELD_EO) return 'shield';
  if (hasMyTeam && !ownedByMe && effectiveOwnershipPct >= THREAT_EO) return 'threat';
  if (ownershipPct > 0 && ownershipPct <= DIFFERENTIAL_OWNERSHIP) return 'differential';
  if (!hasMyTeam && effectiveOwnershipPct >= SHIELD_EO) return 'shield';
  if (!hasMyTeam && effectiveOwnershipPct >= THREAT_EO) return 'threat';
  return 'neutral';
}

export function chipStatus(
  history: readonly { name: string; event: number }[],
  activeChip: string | null,
  currentEvent: number | null,
): { chips_used: string[]; chips_remaining: string[] } {
  const chips_used = history.map((chip) => chip.name).filter((name) => name.length > 0);
  const consumed = new Map<string, number>();
  for (const name of chips_used) consumed.set(name, (consumed.get(name) ?? 0) + 1);
  if (activeChip && activeChip.length > 0) {
    const playedThisWeek =
      currentEvent != null && history.some((chip) => chip.event === currentEvent && chip.name === activeChip);
    if (!playedThisWeek) consumed.set(activeChip, (consumed.get(activeChip) ?? 0) + 1);
  }
  const chips_remaining: string[] = [];
  for (const name of CHIP_ORDER) {
    const left = CHIP_ALLOWANCE[name] - (consumed.get(name) ?? 0);
    for (let i = 0; i < left; i += 1) chips_remaining.push(name);
  }
  return { chips_used, chips_remaining };
}

export function effectiveOwnership(input: {
  squads: readonly Squad[];
  players: ReadonlyMap<number, PlayerMeta>;
  myTeamId: number | null;
  /** Squad for a signed-in manager who is not in this mini-league. Flags only; not part of the sample. */
  outsideSquad?: Squad | null;
}): ScoutPlayer[] {
  const outside = input.outsideSquad != null && input.outsideSquad.missing !== true ? input.outsideSquad : null;
  const live = input.squads.filter((squad) => squad.missing !== true && squad.entryId !== outside?.entryId);
  const denom = live.length;
  if (denom === 0 && outside == null) return [];
  const hasMyTeam = outside != null || (input.myTeamId != null && live.some((squad) => squad.entryId === input.myTeamId));
  const totals = new Map<number, { owners: number; rivals: number; multiplier: number; ownedByMe: boolean; captainedByMe: boolean }>();

  for (const squad of live) {
    const isMe = hasMyTeam && squad.entryId === input.myTeamId;
    const seen = new Set<number>();
    for (const pick of squad.picks) {
      if (seen.has(pick.element)) continue;
      seen.add(pick.element);
      const row = totals.get(pick.element) ?? { owners: 0, rivals: 0, multiplier: 0, ownedByMe: false, captainedByMe: false };
      row.owners += 1;
      if (!isMe) row.rivals += 1;
      row.multiplier += pick.multiplier;
      if (isMe) {
        row.ownedByMe = true;
        if (pick.isCaptain) row.captainedByMe = true;
      }
      totals.set(pick.element, row);
    }
  }

  if (outside) {
    const seen = new Set<number>();
    for (const pick of outside.picks) {
      if (seen.has(pick.element)) continue;
      seen.add(pick.element);
      const row = totals.get(pick.element) ?? { owners: 0, rivals: 0, multiplier: 0, ownedByMe: false, captainedByMe: false };
      row.ownedByMe = true;
      if (pick.isCaptain) row.captainedByMe = true;
      totals.set(pick.element, row);
    }
  }

  const players: ScoutPlayer[] = [];
  for (const [id, row] of totals) {
    const meta = playerMeta(id, input.players);
    const ownershipPct = denom === 0 ? 0 : round1((row.owners / denom) * 100);
    const effectiveOwnershipPct = denom === 0 ? 0 : round1((row.multiplier / denom) * 100);
    players.push({
      id,
      name: meta.name,
      team_short: meta.teamShort,
      position: meta.position,
      form: meta.form,
      price: meta.price,
      ownership_pct: ownershipPct,
      effective_ownership_pct: effectiveOwnershipPct,
      owned_by_me: row.ownedByMe,
      captained_by_me: row.captainedByMe,
      rival_count: row.rivals,
      classification: classifyPlayer({
        hasMyTeam,
        ownedByMe: row.ownedByMe,
        ownershipPct,
        effectiveOwnershipPct,
      }),
    });
  }
  players.sort((a, b) => b.effective_ownership_pct - a.effective_ownership_pct || b.ownership_pct - a.ownership_pct || a.id - b.id);
  return players;
}

export function decorateStandings(
  rows: readonly ParsedStanding[],
  myTeamId: number | null,
  squads: readonly Squad[],
  players: ReadonlyMap<number, PlayerMeta>,
  currentEvent: number | null,
): StandingRow[] {
  const sorted = [...rows].sort((a, b) => a.rank - b.rank || a.entry_id - b.entry_id);
  const bestRank = sorted[0]?.rank;
  const leaderTotal = sorted[0]?.total_points ?? 0;
  const second = sorted.find((row) => row.rank !== bestRank);
  const cushion = second ? Math.max(0, leaderTotal - second.total_points) : 0;
  const squadById = new Map(squads.map((squad) => [squad.entryId, squad]));

  return sorted.map((row) => {
    const squad = squadById.get(row.entry_id);
    const known = squad != null && squad.missing !== true ? squad : null;
    const chips = known
      ? chipStatus(known.chips, known.activeChip, currentEvent)
      : { chips_used: [], chips_remaining: [] };
    return {
      entry_id: row.entry_id,
      team_name: row.team_name,
      manager_name: row.manager_name,
      rank: row.rank,
      last_rank: row.last_rank,
      gw_points: row.gw_points,
      total_points: row.total_points,
      gap_to_first: Math.max(0, leaderTotal - row.total_points),
      cushion_over_second: bestRank != null && row.rank === bestRank ? cushion : 0,
      is_my_team: myTeamId != null && row.entry_id === myTeamId,
      captain_name: known ? captainName(known, players) : null,
      active_chip: known ? known.activeChip : null,
      chips_used: chips.chips_used,
      chips_remaining: chips.chips_remaining,
    };
  });
}

export function chooseRival(
  rows: readonly { entry_id: number; rank: number }[],
  myTeamId: number,
  requested: number | null,
): number | null {
  const mine = rows.find((row) => row.entry_id === myTeamId);
  if (!mine) return null;
  if (requested != null) {
    if (requested === myTeamId) return null;
    return rows.some((row) => row.entry_id === requested) ? requested : null;
  }
  const best = rows.reduce((rank, row) => Math.min(rank, row.rank), mine.rank);
  if (mine.rank !== best) {
    const leader = rows.find((row) => row.rank === best && row.entry_id !== myTeamId);
    return leader?.entry_id ?? null;
  }
  const chaser = rows
    .filter((row) => row.entry_id !== myTeamId)
    .sort((a, b) => a.rank - b.rank || a.entry_id - b.entry_id)[0];
  return chaser?.entry_id ?? null;
}

export function captainShieldVsSword(input: {
  myPlayers: readonly PlayerMeta[];
  rivalPlayerIds: ReadonlySet<number>;
  pointsGap: number;
}): { shield_pick: CaptainPick | null; sword_pick: CaptainPick | null; reasoning: string } {
  const eligible = input.myPlayers.filter((player) => player.position !== 'GKP');
  const pool = eligible.length > 0 ? eligible : input.myPlayers;
  const ranked = [...pool].sort((a, b) => (b.form ?? -1) - (a.form ?? -1) || a.id - b.id);
  const shield = ranked.find((player) => input.rivalPlayerIds.has(player.id)) ?? null;
  const sword = ranked.find((player) => !input.rivalPlayerIds.has(player.id)) ?? null;
  return {
    shield_pick: shield ? captainPick(shield) : null,
    sword_pick: sword ? captainPick(sword) : null,
    reasoning: captainReason(input.pointsGap, shield, sword),
  };
}

export function averageFdr(teamId: number, gameweeks: readonly number[], fixtures: readonly ParsedFixture[]): number | null {
  if (teamId <= 0 || gameweeks.length === 0) return null;
  const weekly: number[] = [];
  for (const gameweek of gameweeks) {
    const matches = fixtures.filter(
      (fixture) => fixture.event === gameweek && (fixture.teamH === teamId || fixture.teamA === teamId),
    );
    if (matches.length === 0) continue;
    const scores = matches.map((fixture) => (fixture.teamH === teamId ? fixture.teamHDifficulty : fixture.teamADifficulty));
    weekly.push(scores.reduce((sum, score) => sum + score, 0) / scores.length);
  }
  if (weekly.length === 0) return null;
  return round1(weekly.reduce((sum, score) => sum + score, 0) / weekly.length);
}

export function fixtureSwing(input: {
  mine: readonly PlayerMeta[];
  rival: readonly PlayerMeta[];
  gameweeks: readonly number[];
  fixtures: readonly ParsedFixture[];
}): FixtureSwing {
  const my_players = swingPlayers(input.mine, input.gameweeks, input.fixtures);
  const rival_players = swingPlayers(input.rival, input.gameweeks, input.fixtures);
  const my_avg_fdr = mean(my_players.map((player) => player.avg_fdr));
  const rival_avg_fdr = mean(rival_players.map((player) => player.avg_fdr));
  return {
    gameweeks: [...input.gameweeks],
    my_avg_fdr,
    rival_avg_fdr,
    advantage: fixtureAdvantage(my_avg_fdr, rival_avg_fdr),
    my_players,
    rival_players,
  };
}

export function upcomingGameweeks(events: readonly Gameweek[], limit = FIXTURE_HORIZON): number[] {
  const sorted = [...events].sort((a, b) => a.id - b.id);
  const next = sorted.find((event) => event.isNext);
  const current = sorted.find((event) => event.isCurrent);
  const start = next?.id ?? current?.id;
  if (start == null) return [];
  return sorted.filter((event) => event.id >= start).slice(0, limit).map((event) => event.id);
}

export function transferAndChipPlan(input: {
  myTeamKnown: boolean;
  rank: number | null;
  gapToFirst: number | null;
  cushionOverSecond: number | null;
  chipsRemaining: readonly string[];
  threatNames: readonly string[];
  differentialNames: readonly string[];
  fixtureAdvantage: FixtureAdvantage;
}): string[] {
  if (!input.myTeamKnown) {
    return ['Link an FPL team to get transfer and chip advice for your mini-league rank.'];
  }
  const lines: string[] = [];
  const threatText = input.threatNames.length > 0 ? input.threatNames.slice(0, 3).join(', ') : 'none';
  const diffText = input.differentialNames.length > 0 ? input.differentialNames.slice(0, 3).join(', ') : 'none';

  if (input.rank === 1) {
    const cushion = input.cushionOverSecond ?? 0;
    if (cushion >= 20) {
      lines.push(`You lead by ${cushion}. Hold the chip and only transfer if a starter is out.`);
    } else {
      lines.push(`The lead is only ${cushion}. Captain the shield and avoid unnecessary hits.`);
    }
  } else if (input.gapToFirst != null && input.gapToFirst <= 10) {
    lines.push(`You are ${input.gapToFirst} behind first. Captain a sword from your differentials (${diffText}).`);
  } else if (input.gapToFirst != null && input.gapToFirst <= 30) {
    lines.push(`The gap to first is ${input.gapToFirst}. Bring in the threats you do not own (${threatText}) before a punt.`);
  } else if (input.gapToFirst != null) {
    lines.push(`The gap to first is ${input.gapToFirst}. Copying the template will not close it.`);
    if (input.chipsRemaining.includes('wildcard')) {
      lines.push('A Wildcard is still available. Use it to rebuild around your differentials and the easier fixtures.');
    } else if (input.chipsRemaining.includes('freehit')) {
      lines.push('Wildcard is gone. Keep Free Hit for a blank or double gameweek.');
    } else {
      lines.push('No rebuild chip is left. Spend free transfers on the highest effective-ownership threats.');
    }
  } else if (input.rank != null) {
    lines.push(`You are ranked ${input.rank}. League points are not available for a gap to first.`);
  } else {
    lines.push('Your team is not in this mini-league, so the plan cannot use a rank or a gap.');
  }

  if (input.chipsRemaining.length === 0) {
    lines.push('No chips left. Free transfers and the captain pick are the only levers.');
  } else {
    if (input.chipsRemaining.includes('3xc') && input.fixtureAdvantage === 'mine') {
      lines.push('Triple Captain is still available and your differentials have the easier run.');
    }
    if (input.chipsRemaining.includes('bboost')) {
      lines.push('Bench Boost needs fifteen starters. Do not play it with a short bench.');
    }
    const names: string[] = [];
    for (const name of input.chipsRemaining) {
      if (!names.includes(name)) names.push(name);
    }
    lines.push(`Chips still available: ${names.join(', ')}.`);
  }
  return lines;
}

export function discoveredLeagues(classic: readonly ClassicLeague[], pinned: readonly number[]): DiscoveredLeague[] {
  const pinnedSet = new Set(pinned);
  const found: DiscoveredLeague[] = [];
  const seen = new Set<number>();
  for (const league of classic) {
    if (league.leagueType !== 'x' || seen.has(league.id)) continue;
    seen.add(league.id);
    found.push({
      id: league.id,
      name: league.name,
      entry_rank: league.entryRank,
      entry_last_rank: league.entryLastRank,
      pinned: pinnedSet.has(league.id),
    });
  }
  for (const id of pinned) {
    if (seen.has(id)) continue;
    seen.add(id);
    found.push({ id, name: null, entry_rank: null, entry_last_rank: null, pinned: true });
  }
  found.sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.id - b.id);
  return found;
}

export function profileResponse(stored: StoredFplLink | null, entry: ParsedEntry | null) {
  if (!stored) return { linked: false as const, profile: null, discovered_leagues: [] as DiscoveredLeague[] };
  return {
    linked: true as const,
    profile: {
      fpl_team_id: stored.fpl_team_id,
      team_name: entry?.teamName ?? stored.team_name,
      manager_name: entry?.managerName ?? stored.manager_name,
      pinned_league_ids: [...stored.pinned_league_ids],
      overall_points: entry?.overallPoints ?? null,
      overall_rank: entry?.overallRank ?? null,
      current_event: entry?.currentEvent ?? null,
    },
    discovered_leagues: entry
      ? discoveredLeagues(entry.classic, stored.pinned_league_ids)
      : stored.pinned_league_ids.map((id) => ({
          id,
          name: null,
          entry_rank: null,
          entry_last_rank: null,
          pinned: true,
        })),
  };
}

export function parseEntry(body: unknown): ParsedEntry | null {
  if (!isRecord(body)) return null;
  const id = integer(body.id);
  if (id == null || id <= 0) return null;
  const first = text(body.player_first_name);
  const last = text(body.player_last_name);
  const manager = [first, last].filter((part) => part.length > 0).join(' ');
  const leagues = isRecord(body.leagues) ? body.leagues : null;
  return {
    id,
    teamName: text(body.name) || null,
    managerName: manager || null,
    overallPoints: integer(body.summary_overall_points),
    overallRank: integer(body.summary_overall_rank),
    eventPoints: integer(body.summary_event_points),
    currentEvent: integer(body.current_event),
    classic: parseLeagueList(leagues?.classic),
    h2h: parseLeagueList(leagues?.h2h),
  };
}

export function parseBootstrap(body: unknown): ParsedBootstrap | null {
  if (!isRecord(body)) return null;
  const teams = new Map<number, string>();
  if (Array.isArray(body.teams)) {
    for (const team of body.teams) {
      if (!isRecord(team)) continue;
      const id = integer(team.id);
      const shortName = text(team.short_name);
      if (id == null || shortName.length === 0) continue;
      teams.set(id, shortName);
    }
  }
  const players: PlayerMeta[] = [];
  if (!Array.isArray(body.elements)) return null;
  for (const element of body.elements) {
    if (!isRecord(element)) continue;
    const id = integer(element.id);
    const teamId = integer(element.team);
    if (id == null || teamId == null) continue;
    const elementType = integer(element.element_type);
    players.push({
      id,
      name: text(element.web_name) || text(element.second_name) || `Player ${id}`,
      teamId,
      teamShort: teams.get(teamId) ?? '',
      position: elementType == null ? null : POSITIONS[elementType] ?? null,
      form: finite(element.form),
      price: priceOf(element.now_cost),
    });
  }
  const events: Gameweek[] = [];
  if (Array.isArray(body.events)) {
    for (const event of body.events) {
      if (!isRecord(event)) continue;
      const id = integer(event.id);
      if (id == null) continue;
      events.push({
        id,
        isCurrent: event.is_current === true,
        isNext: event.is_next === true,
        finished: event.finished === true,
      });
    }
  }
  return {
    players,
    events,
    currentEvent: events.find((event) => event.isCurrent)?.id ?? null,
    nextEvent: events.find((event) => event.isNext)?.id ?? null,
  };
}

export function parseFixtures(body: unknown): ParsedFixture[] | null {
  if (!Array.isArray(body)) return null;
  const fixtures: ParsedFixture[] = [];
  for (const fixture of body) {
    if (!isRecord(fixture)) continue;
    const event = integer(fixture.event);
    const teamH = integer(fixture.team_h);
    const teamA = integer(fixture.team_a);
    const teamHDifficulty = integer(fixture.team_h_difficulty);
    const teamADifficulty = integer(fixture.team_a_difficulty);
    if (event == null || teamH == null || teamA == null || teamHDifficulty == null || teamADifficulty == null) continue;
    fixtures.push({ event, teamH, teamA, teamHDifficulty, teamADifficulty });
  }
  return fixtures;
}

export function parseStandingsPage(body: unknown): { name: string; hasNext: boolean; results: ParsedStanding[] } | null {
  if (!isRecord(body)) return null;
  const league = isRecord(body.league) ? body.league : null;
  const standings = isRecord(body.standings) ? body.standings : null;
  if (!standings || !Array.isArray(standings.results)) return null;
  const results: ParsedStanding[] = [];
  for (const result of standings.results) {
    if (!isRecord(result)) continue;
    const entryId = integer(result.entry);
    const rank = integer(result.rank);
    const total = integer(result.total);
    const eventTotal = integer(result.event_total);
    if (entryId == null || rank == null || total == null || eventTotal == null) continue;
    results.push({
      entry_id: entryId,
      team_name: text(result.entry_name),
      manager_name: text(result.player_name),
      rank,
      last_rank: integer(result.last_rank),
      gw_points: eventTotal,
      total_points: total,
    });
  }
  return {
    name: league ? text(league.name) : '',
    hasNext: standings.has_next === true,
    results,
  };
}

export function parsePicks(body: unknown): { activeChip: string | null; picks: SquadPick[] } | null {
  if (!isRecord(body) || !Array.isArray(body.picks)) return null;
  const active = text(body.active_chip);
  const picks: SquadPick[] = [];
  for (const pick of body.picks) {
    if (!isRecord(pick)) continue;
    const element = integer(pick.element);
    if (element == null) continue;
    const captain = pick.is_captain === true;
    const multiplier = integer(pick.multiplier);
    picks.push({
      element,
      isCaptain: captain,
      multiplier: multiplier ?? (captain ? (active === '3xc' ? 3 : 2) : positionMultiplier(pick.position)),
    });
  }
  return { activeChip: active || null, picks };
}

export function parseHistory(body: unknown): { name: string; event: number }[] | null {
  if (!isRecord(body) || !Array.isArray(body.chips)) return null;
  const chips: { name: string; event: number }[] = [];
  for (const chip of body.chips) {
    if (!isRecord(chip)) continue;
    const name = text(chip.name);
    const event = integer(chip.event);
    if (name.length === 0 || event == null) continue;
    chips.push({ name, event });
  }
  return chips;
}

export async function fetchStandingsPage(client: FplClient, leagueId: number, page: number): Promise<StandingsPageResult> {
  let raw: unknown;
  try {
    raw = await client.get(`/api/leagues-classic/${leagueId}/standings/?page_standings=${page}`);
  } catch (err) {
    if (err instanceof FplHttpError || err instanceof FplUnavailable) return { ok: false, error: fplError(err) };
    throw err;
  }
  const parsed = parseStandingsPage(raw);
  if (!parsed) return { ok: false, error: 'fpl_unavailable' };
  return {
    ok: true,
    page: {
      league_id: leagueId,
      page,
      page_size: STANDINGS_PAGE_SIZE,
      has_next: parsed.hasNext,
      standings: standingsPageRows(parsed.results),
    },
  };
}

function standingsPageRows(results: readonly ParsedStanding[]): StandingRow[] {
  const sliced = results.slice(0, STANDINGS_PAGE_SIZE);
  const rows = decorateStandings(sliced, null, [], new Map(), null);
  if (sliced.some((row) => row.rank === 1)) return rows;
  return rows.map((row) => ({ ...row, gap_to_first: null, cushion_over_second: 0 }));
}

export async function fetchScoutReport(
  client: FplClient,
  input: { leagueId: number; myTeamId: number | null; rivalTeamId: number | null; authenticated?: boolean },
): Promise<ScoutResult> {
  if (input.myTeamId != null && input.rivalTeamId != null && input.myTeamId === input.rivalTeamId) {
    return { ok: false, error: 'invalid_rival' };
  }

  let standingsRaw: unknown;
  let bootstrapRaw: unknown;
  let fixturesRaw: unknown;
  let entry: ParsedEntry | null = null;
  try {
    const loaded = await Promise.all([
      client.get(`/api/leagues-classic/${input.leagueId}/standings/?page_standings=1`),
      client.get('/api/bootstrap-static/'),
      client.get('/api/fixtures/'),
      input.authenticated && input.myTeamId != null ? loadEntry(client, input.myTeamId) : Promise.resolve(null),
    ]);
    standingsRaw = loaded[0];
    bootstrapRaw = loaded[1];
    fixturesRaw = loaded[2];
    entry = loaded[3];
  } catch (err) {
    if (err instanceof FplHttpError || err instanceof FplUnavailable) return { ok: false, error: fplError(err) };
    throw err;
  }

  const firstPage = parseStandingsPage(standingsRaw);
  const bootstrap = parseBootstrap(bootstrapRaw);
  const fixtures = parseFixtures(fixturesRaw);
  if (!firstPage || !bootstrap || !fixtures) return { ok: false, error: 'fpl_unavailable' };

  // Page 1 only. Further pages are a separate `/standings` request so a large
  // league stays under the Workers 50-subrequest cap.
  const standings = firstPage.results.slice(0, STANDINGS_PAGE_SIZE);
  const hasNext = firstPage.hasNext;
  const unique = dedupeStandings(standings);
  const rivalMember = input.rivalTeamId != null && !unique.some((row) => row.entry_id === input.rivalTeamId)
    ? await loadRivalMember(client, input.rivalTeamId, input.leagueId)
    : null;
  if (rivalMember && !rivalMember.ok) return { ok: false, error: rivalMember.error };

  const inSlice = input.myTeamId != null && unique.some((row) => row.entry_id === input.myTeamId);
  const membership = entry == null || input.myTeamId == null ? null : findLeagueMembership(entry, input.leagueId);
  const leagueSize = resolveLeagueSize(membership?.rankCount ?? null, hasNext, unique.length);
  const memberOutsideSlice = !inSlice && membership?.entryRank != null && membership.entryRank > 0;

  const cohort = selectCohort(unique, input.myTeamId);
  const eventId = bootstrap.currentEvent ?? bootstrap.nextEvent;
  const outsideEntryId = input.authenticated && input.myTeamId != null && !inSlice && entry ? input.myTeamId : null;
  const rivalEntryId = input.rivalTeamId != null && !cohort.some((row) => row.entry_id === input.rivalTeamId)
    ? input.rivalTeamId
    : null;
  // The signed-in squad and the chosen rival are loaded before the cohort so a full page of squads cannot starve them.
  const [outsideSquad, rivalSquad] = await Promise.all([
    outsideEntryId != null ? loadSquad(client, outsideEntryId, eventId) : Promise.resolve(null),
    rivalEntryId != null ? loadSquad(client, rivalEntryId, eventId) : Promise.resolve(null),
  ]);
  const squads = await Promise.all(cohort.map((row) => loadSquad(client, row.entry_id, eventId)));
  if (rivalSquad && !squads.some((squad) => squad.entryId === rivalSquad.entryId)) squads.push(rivalSquad);
  if (memberOutsideSlice && outsideSquad && !squads.some((squad) => squad.entryId === outsideSquad.entryId)) {
    squads.push(outsideSquad);
  }
  const comparisonSquads = outsideSquad && !squads.some((squad) => squad.entryId === outsideSquad.entryId)
    ? [...squads, outsideSquad]
    : squads;
  const players = new Map(bootstrap.players.map((player) => [player.id, player]));
  const rows = decorateStandings(unique, input.myTeamId, squads, players, eventId);
  if (entry && input.myTeamId != null && memberOutsideSlice && membership) {
    rows.push(standingOutsideSlice({
      entryId: input.myTeamId,
      entry,
      membership,
      leaderTotal: unique.find((row) => row.rank === 1)?.total_points ?? null,
      squad: outsideSquad ?? undefined,
      players,
      currentEvent: eventId,
    }));
    rows.sort((a, b) => a.rank - b.rank || a.entry_id - b.entry_id);
  }
  const ownership = effectiveOwnership({
    squads,
    players,
    myTeamId: input.myTeamId,
    outsideSquad: memberOutsideSlice ? null : outsideSquad,
  });
  const myRow = input.myTeamId == null ? undefined : rows.find((row) => row.entry_id === input.myTeamId);
  const outsideRow = !myRow && entry && outsideSquad
    ? outsideStanding(entry, outsideSquad, players, eventId)
    : null;
  const comparisonRows = rivalMember?.ok
    ? [...rows, leagueMemberStanding({
        entryId: rivalMember.entry.id,
        entry: rivalMember.entry,
        membership: rivalMember.membership,
        leaderTotal: unique.find((row) => row.rank === 1)?.total_points ?? null,
        squad: rivalSquad ?? undefined,
        players,
        currentEvent: eventId,
        mine: false,
      })]
    : rows;
  const comparison = myRow && myRow.total_points != null
    ? comparisonFor(myRow, chooseRival(comparisonRows, myRow.entry_id, input.rivalTeamId), comparisonRows, comparisonSquads, players, bootstrap.events, fixtures)
    : outsideRow && outsideSquad && outsideSquad.missing !== true
      ? comparisonFor(
          outsideRow,
          rivalOutsideLeague(comparisonRows, outsideRow.entry_id, input.rivalTeamId),
          comparisonRows,
          comparisonSquads,
          players,
          bootstrap.events,
          fixtures,
        )
      : null;
  const subject = myRow ?? outsideRow;
  const recommendations = transferAndChipPlan({
    myTeamKnown: subject != null,
    rank: myRow?.rank ?? null,
    gapToFirst: subject?.gap_to_first ?? null,
    cushionOverSecond: myRow?.cushion_over_second ?? null,
    chipsRemaining: subject?.chips_remaining ?? [],
    threatNames: ownership.filter((player) => player.classification === 'threat').map((player) => player.name),
    differentialNames: comparison?.my_differentials.map((player) => player.name) ?? [],
    fixtureAdvantage: comparison?.fixture_swing.advantage ?? 'unknown',
  });

  return {
    ok: true,
    report: {
      league: {
        id: input.leagueId,
        name: firstPage.name || `League ${input.leagueId}`,
        current_gw: bootstrap.currentEvent,
        next_gw: bootstrap.nextEvent,
        manager_count: unique.length,
        league_size: leagueSize,
        my_team_id: input.myTeamId,
      },
      standings: rows,
      standings_page: 1,
      standings_has_next: hasNext,
      standings_page_size: STANDINGS_PAGE_SIZE,
      effective_ownership: ownership,
      my_team: myRow ? toMyTeam(myRow, true) : outsideRow ? toMyTeam(outsideRow, false) : null,
      rival_comparison: comparison,
      transfer_and_chip_plan: { recommendations },
    },
  };
}

function parseLeagueList(value: unknown): ClassicLeague[] {
  if (!Array.isArray(value)) return [];
  const leagues: ClassicLeague[] = [];
  for (const league of value) {
    if (!isRecord(league)) continue;
    const leagueId = integer(league.id);
    const name = text(league.name);
    const leagueType = text(league.league_type);
    if (leagueId == null || name.length === 0 || leagueType.length === 0) continue;
    const rankCount = integer(league.rank_count);
    leagues.push({
      id: leagueId,
      name,
      leagueType,
      entryRank: integer(league.entry_rank),
      entryLastRank: integer(league.entry_last_rank),
      rankCount: rankCount != null && rankCount > 0 ? rankCount : null,
      startEvent: integer(league.start_event),
    });
  }
  return leagues;
}

function findLeagueMembership(entry: ParsedEntry, leagueId: number): ClassicLeague | null {
  return entry.classic.find((league) => league.id === leagueId)
    ?? entry.h2h.find((league) => league.id === leagueId)
    ?? null;
}

/** Prefer `rank_count` from the manager's entry. A finished standings payload is exact; a page with `has_next` is not. */
function resolveLeagueSize(rankCount: number | null, hasNext: boolean, standingsCount: number): number | null {
  if (rankCount != null && rankCount > 0) return rankCount;
  if (!hasNext) return standingsCount;
  return null;
}

async function loadRivalMember(
  client: FplClient,
  entryId: number,
  leagueId: number,
): Promise<{ ok: true; entry: ParsedEntry; membership: ClassicLeague } | { ok: false; error: 'rival_not_found' | 'fpl_unavailable' }> {
  const loaded = await loadEntryStrict(client, entryId);
  if (!loaded.ok) return { ok: false, error: 'fpl_unavailable' };
  if (!loaded.entry) return { ok: false, error: 'rival_not_found' };
  const membership = findLeagueMembership(loaded.entry, leagueId);
  if (!membership || membership.entryRank == null || membership.entryRank <= 0) {
    return { ok: false, error: 'rival_not_found' };
  }
  return { ok: true, entry: loaded.entry, membership };
}

async function loadEntryStrict(
  client: FplClient,
  entryId: number,
): Promise<{ ok: true; entry: ParsedEntry | null } | { ok: false }> {
  try {
    const body = await client.get(`/api/entry/${entryId}/`);
    const entry = parseEntry(body);
    if (!entry || entry.id !== entryId) return { ok: true, entry: null };
    return { ok: true, entry };
  } catch (err) {
    if (err instanceof FplHttpError && err.status === 404) return { ok: true, entry: null };
    if (err instanceof FplHttpError || err instanceof FplUnavailable) return { ok: false };
    throw err;
  }
}

async function loadEntry(client: FplClient, entryId: number): Promise<ParsedEntry | null> {
  try {
    const body = await client.get(`/api/entry/${entryId}/`);
    const entry = parseEntry(body);
    if (!entry || entry.id !== entryId) return null;
    return entry;
  } catch (err) {
    if (err instanceof FplHttpError || err instanceof FplUnavailable) return null;
    throw err;
  }
}

function standingOutsideSlice(input: {
  entryId: number;
  entry: ParsedEntry;
  membership: ClassicLeague;
  leaderTotal: number | null;
  squad: Squad | undefined;
  players: ReadonlyMap<number, PlayerMeta>;
  currentEvent: number | null;
}): StandingRow {
  return leagueMemberStanding({ ...input, mine: true });
}

function leagueMemberStanding(input: {
  entryId: number;
  entry: ParsedEntry;
  membership: ClassicLeague;
  leaderTotal: number | null;
  squad: Squad | undefined;
  players: ReadonlyMap<number, PlayerMeta>;
  currentEvent: number | null;
  mine: boolean;
}): StandingRow {
  const rank = input.membership.entryRank;
  if (rank == null || rank <= 0) {
    throw new Error('leagueMemberStanding requires a positive entry rank');
  }
  const known = input.squad != null && input.squad.missing !== true ? input.squad : null;
  const chips = known
    ? chipStatus(known.chips, known.activeChip, input.currentEvent)
    : { chips_used: [], chips_remaining: [] };
  const total = input.membership.startEvent === 1 ? input.entry.overallPoints : null;
  return {
    entry_id: input.entryId,
    team_name: input.entry.teamName ?? '',
    manager_name: input.entry.managerName ?? '',
    rank,
    last_rank: input.membership.entryLastRank,
    gw_points: input.entry.eventPoints,
    total_points: total,
    gap_to_first: total == null || input.leaderTotal == null ? null : Math.max(0, input.leaderTotal - total),
    cushion_over_second: 0,
    is_my_team: input.mine,
    in_league: true,
    captain_name: known ? captainName(known, input.players) : null,
    active_chip: known ? known.activeChip : null,
    chips_used: chips.chips_used,
    chips_remaining: chips.chips_remaining,
  };
}

function comparisonFor(
  mine: StandingRow,
  rivalId: number | null,
  rows: readonly StandingRow[],
  squads: readonly Squad[],
  players: ReadonlyMap<number, PlayerMeta>,
  events: readonly Gameweek[],
  fixtures: readonly ParsedFixture[],
): RivalComparison | null {
  if (rivalId == null) return null;
  const rival = rows.find((row) => row.entry_id === rivalId);
  if (!rival) return null;
  return buildComparison(mine, rival, squads, players, events, fixtures);
}

function rivalOutsideLeague(rows: readonly StandingRow[], myTeamId: number, requested: number | null): number | null {
  if (requested != null) {
    if (requested === myTeamId) return null;
    return rows.some((row) => row.entry_id === requested) ? requested : null;
  }
  const leader = [...rows].sort((a, b) => a.rank - b.rank || a.entry_id - b.entry_id).find((row) => row.entry_id !== myTeamId);
  return leader?.entry_id ?? null;
}

function outsideStanding(
  entry: ParsedEntry,
  squad: Squad,
  players: ReadonlyMap<number, PlayerMeta>,
  currentEvent: number | null,
): StandingRow {
  const known = squad.missing === true ? null : squad;
  const chips = known
    ? chipStatus(known.chips, known.activeChip, currentEvent)
    : { chips_used: [] as string[], chips_remaining: [] as string[] };
  return {
    entry_id: entry.id,
    team_name: entry.teamName || `Team ${entry.id}`,
    manager_name: entry.managerName ?? '',
    rank: 0,
    last_rank: null,
    gw_points: entry.eventPoints ?? 0,
    total_points: entry.overallPoints ?? 0,
    gap_to_first: null,
    cushion_over_second: 0,
    is_my_team: true,
    in_league: false,
    captain_name: known ? captainName(known, players) : null,
    active_chip: known ? known.activeChip : null,
    chips_used: chips.chips_used,
    chips_remaining: chips.chips_remaining,
  };
}

function toMyTeam(row: StandingRow, inLeague: boolean): MyTeamSummary {
  return {
    entry_id: row.entry_id,
    team_name: row.team_name,
    manager_name: row.manager_name,
    in_league: inLeague,
    rank: inLeague ? row.rank : null,
    total_points: row.total_points,
    gw_points: row.gw_points,
    gap_to_first: inLeague ? row.gap_to_first : null,
    captain_name: row.captain_name,
    active_chip: row.active_chip,
    chips_used: row.chips_used,
    chips_remaining: row.chips_remaining,
  };
}

function buildComparison(
  myTeam: StandingRow,
  rivalTeam: StandingRow,
  squads: readonly Squad[],
  players: ReadonlyMap<number, PlayerMeta>,
  events: readonly Gameweek[],
  fixtures: readonly ParsedFixture[],
): RivalComparison {
  const mine = squads.find((squad) => squad.entryId === myTeam.entry_id);
  const rival = squads.find((squad) => squad.entryId === rivalTeam.entry_id);
  const myIds = new Set(activeIds(mine));
  const rivalIds = new Set(activeIds(rival));
  const shared = [...myIds].filter((id) => rivalIds.has(id));
  const mineOnly = [...myIds].filter((id) => !rivalIds.has(id));
  const rivalOnly = [...rivalIds].filter((id) => !myIds.has(id));
  const pointsGap = (myTeam.total_points ?? 0) - (rivalTeam.total_points ?? 0);
  const myMetas = mineOnly.map((id) => playerMeta(id, players));
  const rivalMetas = rivalOnly.map((id) => playerMeta(id, players));
  const gameweeks = upcomingGameweeks(events);
  return {
    my_team: myTeam,
    rival_team: rivalTeam,
    points_gap: pointsGap,
    shared_players: cards(shared, players),
    my_differentials: cards(mineOnly, players),
    rival_differentials: cards(rivalOnly, players),
    captain_shield_vs_sword: captainShieldVsSword({
      myPlayers: [...myIds].map((id) => playerMeta(id, players)),
      rivalPlayerIds: rivalIds,
      pointsGap,
    }),
    fixture_swing: fixtureSwing({ mine: myMetas, rival: rivalMetas, gameweeks, fixtures }),
  };
}

async function loadSquad(client: FplClient, entryId: number, eventId: number | null): Promise<Squad> {
  if (eventId == null) return { entryId, missing: true, activeChip: null, picks: [], chips: [] };
  const [picksResult, historyResult] = await Promise.all([
    readOptional(client, `/api/entry/${entryId}/event/${eventId}/picks/`),
    readOptional(client, `/api/entry/${entryId}/history/`),
  ]);
  if (picksResult.status === 'down' || historyResult.status === 'down' || picksResult.status !== 'ok') {
    return { entryId, missing: true, activeChip: null, picks: [], chips: [] };
  }
  const picks = parsePicks(picksResult.body);
  const chips = historyResult.status === 'ok' ? parseHistory(historyResult.body) : [];
  if (!picks || chips == null) return { entryId, missing: true, activeChip: null, picks: [], chips: [] };
  return { entryId, activeChip: picks.activeChip, picks: picks.picks, chips };
}

async function readOptional(
  client: FplClient,
  path: string,
): Promise<{ status: 'ok'; body: unknown } | { status: 'missing' } | { status: 'down' }> {
  try {
    return { status: 'ok', body: await client.get(path) };
  } catch (err) {
    if (err instanceof FplHttpError && err.status === 404) return { status: 'missing' };
    if (err instanceof FplUnavailable || err instanceof FplHttpError) return { status: 'down' };
    throw err;
  }
}

function fplError(err: unknown): 'not_found' | 'fpl_unavailable' {
  if (err instanceof FplHttpError && err.status === 404) return 'not_found';
  return 'fpl_unavailable';
}

function selectCohort(rows: readonly ParsedStanding[], myTeamId: number | null): ParsedStanding[] {
  const sorted = [...rows].sort((a, b) => a.rank - b.rank || a.entry_id - b.entry_id);
  const top = sorted.slice(0, SCOUT_COHORT);
  if (myTeamId == null || top.some((row) => row.entry_id === myTeamId)) return top;
  const mine = sorted.find((row) => row.entry_id === myTeamId);
  return mine ? [...top, mine] : top;
}

function dedupeStandings(rows: readonly ParsedStanding[]): ParsedStanding[] {
  const byEntry = new Map<number, ParsedStanding>();
  for (const row of rows) byEntry.set(row.entry_id, row);
  return [...byEntry.values()];
}

function activeIds(squad: Squad | undefined): number[] {
  if (!squad || squad.missing) return [];
  const ids: number[] = [];
  for (const pick of squad.picks) {
    if (pick.multiplier > 0 && !ids.includes(pick.element)) ids.push(pick.element);
  }
  return ids;
}

function cards(ids: readonly number[], players: ReadonlyMap<number, PlayerMeta>): PlayerCard[] {
  return ids
    .map((id) => toCard(playerMeta(id, players)))
    .sort((a, b) => (b.form ?? -1) - (a.form ?? -1) || a.id - b.id);
}

function toCard(player: PlayerMeta): PlayerCard {
  return {
    id: player.id,
    name: player.name,
    team_short: player.teamShort,
    position: player.position,
    form: player.form,
    price: player.price,
  };
}

function captainPick(player: PlayerMeta): CaptainPick {
  return { id: player.id, name: player.name, form: player.form, position: player.position };
}

function captainName(squad: Squad, players: ReadonlyMap<number, PlayerMeta>): string | null {
  const captain = squad.picks.find((pick) => pick.isCaptain);
  if (!captain) return null;
  return playerMeta(captain.element, players).name;
}

function captainReason(pointsGap: number, shield: PlayerMeta | null, sword: PlayerMeta | null): string {
  const shieldText = shield ? `${shield.name} is the shield` : 'There is no shared starter to use as a shield';
  const swordText = sword ? `${sword.name} is the sword` : 'There is no differential starter to use as a sword';
  if (pointsGap > 0) {
    return `You lead by ${pointsGap}. ${shieldText}, so a shared haul does not erase the lead. ${swordText} if you want to pull further clear.`;
  }
  if (pointsGap < 0) {
    return `You trail by ${-pointsGap}. ${swordText}, the captaincy that can close the gap. ${shieldText} if you would rather limit the damage.`;
  }
  return `You are level on points. ${swordText}. ${shieldText}.`;
}

function swingPlayers(players: readonly PlayerMeta[], gameweeks: readonly number[], fixtures: readonly ParsedFixture[]): FixtureSwingPlayer[] {
  return players.map((player) => ({
    ...toCard(player),
    avg_fdr: averageFdr(player.teamId, gameweeks, fixtures),
  }));
}

function fixtureAdvantage(mine: number | null, rival: number | null): FixtureAdvantage {
  if (mine == null || rival == null) return 'unknown';
  const delta = rival - mine;
  if (Math.abs(delta) <= FDR_EVEN_DELTA) return 'even';
  return delta > 0 ? 'mine' : 'rival';
}

function mean(values: readonly (number | null)[]): number | null {
  const present = values.filter((value): value is number => value != null);
  if (present.length === 0) return null;
  return round1(present.reduce((sum, value) => sum + value, 0) / present.length);
}

function playerMeta(id: number, players: ReadonlyMap<number, PlayerMeta>): PlayerMeta {
  return (
    players.get(id) ?? {
      id,
      name: `Player ${id}`,
      teamId: 0,
      teamShort: '',
      position: null,
      form: null,
      price: null,
    }
  );
}

function positionMultiplier(value: unknown): number {
  const position = integer(value);
  if (position == null) return 0;
  return position >= 1 && position <= 11 ? 1 : 0;
}

function priceOf(value: unknown): number | null {
  const cost = finite(value);
  if (cost == null) return null;
  return round1(cost / 10);
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function integer(value: unknown): number | null {
  const parsed = finite(value);
  if (parsed == null || !Number.isInteger(parsed)) return null;
  return parsed;
}

function finite(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
