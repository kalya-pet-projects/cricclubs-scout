import type { AccessClaims, AppRole, AppStatus, Grant, GrantScope } from '../types.ts';

const STATUSES: readonly AppStatus[] = ['pending', 'approved', 'revoked'];
const ROLES: readonly AppRole[] = ['player', 'admin'];
const SCOPES: readonly GrantScope[] = ['league', 'team'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseGrant(value: unknown): Grant {
  if (!isRecord(value)) throw new Error('invalid grant');
  if (typeof value.league !== 'string' || typeof value.team !== 'string') throw new Error('invalid grant');
  if (!SCOPES.includes(value.scope as GrantScope)) throw new Error('invalid grant');
  return { league: value.league, team: value.team, scope: value.scope as GrantScope };
}

/**
 * Accept a verified JWT payload or an already-shaped claims object.
 * Throws when the hook omitted a required claim. Callers turn that into 401.
 */
export function parseClaims(payload: unknown): AccessClaims {
  if (!isRecord(payload)) throw new Error('invalid claims');
  if (typeof payload.sub !== 'string' || payload.sub.length === 0) throw new Error('invalid sub');
  if (!STATUSES.includes(payload.app_status as AppStatus)) throw new Error('invalid app_status');
  if (!ROLES.includes(payload.app_role as AppRole)) throw new Error('invalid app_role');
  if (typeof payload.mv !== 'number' || !Number.isFinite(payload.mv)) throw new Error('invalid mv');

  let grants: Grant[] = [];
  if (payload.grants !== undefined && payload.grants !== null) {
    if (!Array.isArray(payload.grants)) throw new Error('invalid grants');
    grants = payload.grants.map(parseGrant);
  }

  let tagged: string[] = [];
  if (payload.tagged_team_ids !== undefined && payload.tagged_team_ids !== null) {
    if (!Array.isArray(payload.tagged_team_ids)) throw new Error('invalid tagged_team_ids');
    tagged = payload.tagged_team_ids.map((id) => {
      if (typeof id !== 'string') throw new Error('invalid tagged_team_ids');
      return id;
    });
  }

  return {
    sub: payload.sub,
    app_status: payload.app_status as AppStatus,
    app_role: payload.app_role as AppRole,
    grants,
    tagged_team_ids: tagged,
    mv: payload.mv,
  };
}
