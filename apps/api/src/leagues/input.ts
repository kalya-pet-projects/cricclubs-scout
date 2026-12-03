import { InputError } from '../auth/grants.ts';
import type { League, NewLeague } from '../types.ts';

const NAME_MAX = 120;
const CLUB_MAX = 80;
const RAW_MAX = 500;
const CODE_PATTERN = /^[A-Za-z0-9_-]{1,32}$/;
const CLUB_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/;

const CANONICAL_CODE = 'cc_code';
const CANONICAL_CLUB = 'cc_league_id';
const ALIAS_CODE = 'code';
const ALIAS_CLUB = 'cricclubs_url_or_id';
const KNOWN = new Set(['name', CANONICAL_CODE, CANONICAL_CLUB, ALIAS_CODE, ALIAS_CLUB]);
const CLUB_QUERY_KEYS = ['clubid', 'club_id', 'leagueid', 'league_id'];

/**
 * Accept exactly one shape:
 * `{ name, cc_code, cc_league_id }` or `{ name, code, cricclubs_url_or_id }`.
 * Any other key, or a mix of the two shapes, is rejected.
 */
export function parseNewLeague(body: Record<string, unknown>): NewLeague {
  const keys = Object.keys(body);
  const unknown = keys.filter((key) => !KNOWN.has(key)).sort();
  if (unknown.length > 0) throw new InputError('forbidden_field', unknown);

  const usesCanonical = Object.hasOwn(body, CANONICAL_CODE) || Object.hasOwn(body, CANONICAL_CLUB);
  const usesAlias = Object.hasOwn(body, ALIAS_CODE) || Object.hasOwn(body, ALIAS_CLUB);
  if (usesCanonical && usesAlias) {
    throw new InputError('forbidden_field', keys.filter((key) => key !== 'name').sort());
  }

  const codeKey = usesAlias ? ALIAS_CODE : CANONICAL_CODE;
  const clubKey = usesAlias ? ALIAS_CLUB : CANONICAL_CLUB;
  const missing = ['name', codeKey, clubKey].filter((key) => !Object.hasOwn(body, key));
  if (missing.length > 0) throw new InputError('invalid_field', missing);

  return {
    name: readName(body.name),
    cc_code: readCode(body[codeKey], codeKey),
    cc_league_id: readClub(body[clubKey], clubKey),
  };
}

export function publicLeague(league: League): {
  id: string;
  name: string;
  code: string;
  cc_code: string;
  cc_league_id: string | null;
} {
  const code = (league.cc_code ?? league.code ?? '').trim();
  const club = league.cc_league_id?.trim() ?? '';
  return {
    id: league.id,
    name: league.name,
    code,
    cc_code: code,
    cc_league_id: club.length > 0 ? club : null,
  };
}

export function conflictsWithLeague(
  existing: { code?: string | null; cc_code?: string | null; cc_league_id?: string | null },
  input: NewLeague,
): boolean {
  const code = (existing.cc_code ?? existing.code ?? '').trim().toUpperCase();
  if (code.length > 0 && code === input.cc_code.toUpperCase()) return true;
  const club = existing.cc_league_id?.trim() ?? '';
  return club.length > 0 && club === input.cc_league_id;
}

function readName(value: unknown): string {
  if (typeof value !== 'string') throw new InputError('invalid_field', ['name']);
  const name = value.trim();
  if (name.length === 0 || name.length > NAME_MAX) throw new InputError('invalid_field', ['name']);
  return name;
}

function readCode(value: unknown, field: string): string {
  if (typeof value !== 'string') throw new InputError('invalid_field', [field]);
  const code = value.trim();
  if (!CODE_PATTERN.test(code)) throw new InputError('invalid_field', [field]);
  return code.toUpperCase();
}

function readClub(value: unknown, field: string): string {
  if (typeof value !== 'string') throw new InputError('invalid_field', [field]);
  const extracted = extractClubId(value);
  if (!extracted || extracted.length > CLUB_MAX || !CLUB_PATTERN.test(extracted)) {
    throw new InputError('invalid_field', [field]);
  }
  return extracted;
}

/** Raw club id, `clubId=1234`, or a cricclubs.com URL (query id, otherwise the first path segment). */
export function extractClubId(raw: string): string | null {
  const value = raw.trim();
  if (!value || value.length > RAW_MAX) return null;

  const shorthand = value.match(/^(?:clubId|leagueId|club_id|league_id)=([^&#\s]+)$/i);
  if (shorthand?.[1]) return cleanId(decodePart(shorthand[1]));

  if (!looksLikeUrl(value)) return cleanId(value);

  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`);
  } catch {
    return null;
  }
  if (url.username || url.password) return null;
  const host = url.hostname.replace(/\.$/, '').replace(/^www\./, '').toLowerCase();
  if (host !== 'cricclubs.com' && !host.endsWith('.cricclubs.com')) return null;

  for (const key of CLUB_QUERY_KEYS) {
    const found = firstParam(url, key);
    if (found) return cleanId(found);
  }

  const segment = url.pathname.split('/').map((part) => part.trim()).filter(Boolean)[0];
  if (!segment) return null;
  return cleanId(decodePart(segment));
}

function firstParam(url: URL, key: string): string | null {
  for (const [name, param] of url.searchParams) {
    if (name.toLowerCase() === key && param.trim()) return decodePart(param);
  }
  return null;
}

function looksLikeUrl(value: string): boolean {
  return /^[a-z][a-z0-9+.-]*:/i.test(value) || /^(?:www\.)?cricclubs\.com(?:[/?#]|$)/i.test(value);
}

function decodePart(value: string): string {
  try {
    return decodeURIComponent(value.replace(/\+/g, ' ')).trim();
  } catch {
    return value.trim();
  }
}

function cleanId(value: string): string | null {
  const id = value.trim();
  if (!id || /\s/.test(id)) return null;
  return id;
}
