import type { League, Me, TeamSummary } from '../api/types'
import { initialTeamId } from './teams'

export const LEAGUE_KEY = 'cric-scout-league'
export const TEAM_KEY = 'cric-scout-team'

export function leaguesFromGrants(grants: Me['grants']): League[] {
  const seen = new Map<string, League>()
  for (const grant of grants) {
    if (!grant.league_id || seen.has(grant.league_id)) continue
    seen.set(grant.league_id, {
      id: grant.league_id,
      name: grant.league_name || grant.league_id,
      code: grant.league_id,
      seasons: [],
    })
  }
  return [...seen.values()]
}

/** Admins see the catalog. Everyone else is limited to leagues on their grants. */
export function accessibleLeagues(me: Me, fromApi: League[]): League[] {
  const fromGrants = leaguesFromGrants(me.grants)
  if (me.role === 'admin' && me.status === 'approved') {
    return fromApi.length ? fromApi : fromGrants
  }
  if (!fromApi.length) return fromGrants
  if (!fromGrants.length) return []
  const allowed = new Set(fromGrants.map(league => league.id))
  const filtered = fromApi.filter(league => allowed.has(league.id))
  return filtered.length ? filtered : fromGrants
}

export function teamsForLeague(teams: TeamSummary[], leagueId: string | null): TeamSummary[] {
  if (!leagueId) return []
  return teams.filter(team => team.league_id === leagueId)
}

/**
 * Saved league, then the saved team's league, then the tagged team's league, then the first league.
 */
export function pickInitialLeague(
  leagues: League[],
  teams: TeamSummary[],
  me: Me,
  savedLeague: string | null,
  savedTeam: string | null,
): string | null {
  if (savedLeague && leagues.some(league => league.id === savedLeague)) return savedLeague
  if (savedTeam) {
    const team = teams.find(item => item.id === savedTeam)
    if (team && leagues.some(league => league.id === team.league_id)) return team.league_id
  }
  const taggedGrant = me.grants.find(grant => grant.is_tagged && leagues.some(league => league.id === grant.league_id))
  if (taggedGrant) return taggedGrant.league_id
  const taggedTeam = teams.find(team => (team.is_tagged || team.group === 'mine') && leagues.some(league => league.id === team.league_id))
  if (taggedTeam) return taggedTeam.league_id
  return leagues[0]?.id ?? null
}

export function initialTeamForLeague(teams: TeamSummary[], leagueId: string | null, savedTeam: string | null): string | null {
  return initialTeamId(teamsForLeague(teams, leagueId), savedTeam)
}

/** Tagged team in the new league, otherwise the next opponent, otherwise the first team. */
export function teamAfterLeagueChange(teams: TeamSummary[], leagueId: string): string | null {
  const inLeague = teamsForLeague(teams, leagueId)
  return inLeague.find(team => team.is_tagged)?.id
    ?? inLeague.find(team => team.group === 'mine')?.id
    ?? inLeague.find(team => team.next_opponent)?.id
    ?? inLeague[0]?.id
    ?? null
}
