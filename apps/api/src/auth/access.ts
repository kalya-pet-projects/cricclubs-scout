import type { AccessClaims, TeamView } from '../types.ts';

/**
 * Rule R13.
 *
 * Approved admins may pass an explicit `view` of `self` or `opponent`.
 * With no explicit view, an admin defaults to `self` when the team is tagged
 * and `opponent` otherwise. Admins do not need a grant.
 *
 * Everyone else:
 * - a tagged team is always `self`, even if the query asks for `opponent`
 * - a matching grant is always `opponent`, even if the query asks for `self`
 * - no tag and no grant is no access
 *
 * A grant matches when `grant.team === teamId`, or when `grant.scope` is
 * `league` and `grant.league === teamLeagueId`. A team-scoped grant does not
 * open the rest of that league.
 */
export function resolveTeamView(
  claims: AccessClaims,
  teamId: string,
  teamLeagueId: string,
  requestedView?: string | null,
): TeamView | null {
  if (claims.app_status !== 'approved') return null;

  if (claims.app_role === 'admin') {
    if (requestedView === 'self' || requestedView === 'opponent') return requestedView;
    if (tagged(claims, teamId)) return 'self';
    return 'opponent';
  }

  if (tagged(claims, teamId)) return 'self';
  if (hasGrant(claims, teamId, teamLeagueId)) return 'opponent';
  return null;
}

function tagged(claims: AccessClaims, teamId: string): boolean {
  return Array.isArray(claims.tagged_team_ids) && claims.tagged_team_ids.includes(teamId);
}

function hasGrant(claims: AccessClaims, teamId: string, teamLeagueId: string): boolean {
  if (!Array.isArray(claims.grants)) return false;
  return claims.grants.some((grant) => {
    if (grant.team === teamId) return true;
    return grant.scope === 'league' && grant.league === teamLeagueId;
  });
}

export function isTagged(claims: AccessClaims, teamId: string): boolean {
  return tagged(claims, teamId);
}
