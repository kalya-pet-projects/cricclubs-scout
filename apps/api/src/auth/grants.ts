import type { GrantScope, StoredGrant } from '../types.ts';

const MAX_GRANTS = 100;
const MAX_ID = 128;

export class InputError extends Error {
  readonly code: string;
  readonly fields: string[];

  constructor(code: string, fields: string[] = []) {
    super(code);
    this.name = 'InputError';
    this.code = code;
    this.fields = fields;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Parse an admin grant list. Unknown scope values are rejected rather than
 * coerced, because coercing `team` into `league` would widen access.
 */
export function parseStoredGrants(value: unknown): StoredGrant[] {
  if (!Array.isArray(value)) throw new InputError('invalid_grants');
  if (value.length > MAX_GRANTS) throw new InputError('invalid_grants');
  return value.map(parseOne);
}

function parseOne(value: unknown): StoredGrant {
  if (!isRecord(value)) throw new InputError('invalid_grants');
  if (typeof value.league !== 'string' || value.league.length === 0 || value.league.length > MAX_ID) {
    throw new InputError('invalid_grants');
  }
  if (value.scope !== 'league' && value.scope !== 'team') throw new InputError('invalid_grants');
  const scope = value.scope as GrantScope;

  let team = '';
  if (value.team !== undefined && value.team !== null) {
    if (typeof value.team !== 'string' || value.team.length > MAX_ID) throw new InputError('invalid_grants');
    team = value.team;
  }
  if (scope === 'team' && team.length === 0) throw new InputError('invalid_grants');

  if (value.is_tagged !== undefined && typeof value.is_tagged !== 'boolean') {
    throw new InputError('invalid_grants');
  }
  const isTagged = value.is_tagged === true;
  if (isTagged && team.length === 0) throw new InputError('invalid_grants');

  return { league: value.league, team, scope, is_tagged: isTagged };
}

export function taggedTeamIds(grants: readonly StoredGrant[]): string[] {
  const ids: string[] = [];
  for (const grant of grants) {
    if (grant.is_tagged && grant.team && !ids.includes(grant.team)) ids.push(grant.team);
  }
  return ids;
}
