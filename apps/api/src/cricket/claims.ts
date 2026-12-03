import { InputError } from '../auth/grants.ts';

export interface ParsedPlayerUrl {
  cricclubsPlayerId: string;
  playerUrl: string;
}

export type LiveVerifyResult =
  | { status: 'matched'; playerName: string | null }
  | { status: 'mismatch'; playerName: string | null }
  | { status: 'unavailable' };

const PLAYER_ID_PATTERN = /^[A-Za-z0-9_-]{2,80}$/;
const NUMERIC_ID_PATTERN = /^\d{2,20}$/;
const DEFAULT_TIMEOUT_MS = 8_000;
const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

/**
 * Parse a CricClubs player profile URL in either legacy JSP form
 * (`viewPlayer.do?playerId=3292620`) or modern SPA form
 * (`/player/<id>` or `/player-stats/<id>`).
 */
export function parseCricClubsPlayerUrl(raw: unknown): ParsedPlayerUrl {
  if (typeof raw !== 'string') throw new InputError('invalid_player_url', ['player_url']);
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 500) throw new InputError('invalid_player_url', ['player_url']);

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new InputError('invalid_player_url', ['player_url']);
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new InputError('invalid_player_url', ['player_url']);
  }

  const host = parsed.hostname.toLowerCase();
  if (host !== 'cricclubs.com' && !host.endsWith('.cricclubs.com')) {
    throw new InputError('invalid_player_url', ['player_url']);
  }

  // 1. Legacy query param: playerId=3292620 (case-insensitive key)
  let queryId: string | null = null;
  for (const [key, value] of parsed.searchParams.entries()) {
    if (key.toLowerCase() === 'playerid') {
      const candidate = value.trim();
      if (NUMERIC_ID_PATTERN.test(candidate) || PLAYER_ID_PATTERN.test(candidate)) {
        queryId = candidate;
      }
      break;
    }
  }

  // 2. SPA path segment: /player/<id> or /player-stats/<id>
  let pathId: string | null = null;
  if (!queryId) {
    const segments = parsed.pathname.split('/').filter(Boolean);
    for (let i = 0; i < segments.length - 1; i++) {
      const seg = segments[i].toLowerCase();
      if (seg === 'player' || seg === 'player-stats') {
        const candidate = decodeSafe(segments[i + 1]).trim();
        if (PLAYER_ID_PATTERN.test(candidate)) {
          pathId = candidate;
        }
        break;
      }
    }
  }

  const cricclubsPlayerId = queryId ?? pathId;
  if (!cricclubsPlayerId) throw new InputError('invalid_player_url', ['player_url']);

  parsed.hash = '';
  return {
    cricclubsPlayerId,
    playerUrl: parsed.toString(),
  };
}

/**
 * Single-subrequest live CricClubs profile check used as fallback when
 * `public.players.cc_player_id` is NULL or not yet indexed for the team.
 */
export async function verifyPlayerOnCricClubs(options: {
  playerUrl: string;
  teamName: string;
  ccTeamId?: string | null;
  teamAliases?: string[];
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<LiveVerifyResult> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  let response: Response;
  try {
    const signal = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? AbortSignal.timeout(timeoutMs)
      : undefined;
    response = await fetchImpl(options.playerUrl, {
      method: 'GET',
      redirect: 'follow',
      signal,
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
    });
  } catch {
    return { status: 'unavailable' };
  }

  if (response.status === 404) {
    return { status: 'mismatch', playerName: null };
  }
  if (!response.ok) {
    return { status: 'unavailable' };
  }

  let html: string;
  try {
    html = await response.text();
  } catch {
    return { status: 'unavailable' };
  }

  if (!html || html.trim().length < 40) {
    return { status: 'unavailable' };
  }

  const playerName = extractPlayerName(html);

  // Match by CricClubs team id in links/scripts if we have one.
  const ccTeamId = options.ccTeamId?.trim();
  if (ccTeamId) {
    const escapedId = escapeRegex(ccTeamId);
    const idPattern = new RegExp(`(?:teamId=${escapedId}\\b|/team/${escapedId}\\b|"teamId"\\s*:\\s*"?${escapedId}"?)`, 'i');
    if (idPattern.test(html)) {
      return { status: 'matched', playerName };
    }
  }

  // Match by canonical team name or known aliases against normalized visible text.
  const normalizedBody = normalizeForMatch(stripHtml(html));
  const candidates = [options.teamName, ...(options.teamAliases ?? [])]
    .map(normalizeForMatch)
    .filter((item) => item.length >= 3);

  for (const candidate of candidates) {
    if (normalizedBody.includes(candidate)) {
      return { status: 'matched', playerName };
    }
  }

  return { status: 'mismatch', playerName };
}

function decodeSafe(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ');
}

function normalizeForMatch(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function extractPlayerName(html: string): string | null {
  const patterns = [
    /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i,
    /<h1[^>]*>([\s\S]*?)<\/h1>/i,
    /<title[^>]*>([\s\S]*?)<\/title>/i,
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(html);
    if (!match?.[1]) continue;
    const cleaned = stripHtml(match[1])
      .replace(/\s*[-|–—]\s*cricclubs.*$/i, '')
      .replace(/\s*player\s+profile.*$/i, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (cleaned.length >= 2 && cleaned.length <= 100 && !/^cricclubs$/i.test(cleaned)) {
      return cleaned;
    }
  }
  return null;
}
