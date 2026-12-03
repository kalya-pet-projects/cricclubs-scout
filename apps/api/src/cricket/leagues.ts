export interface ParsedLeagueUrl {
  leagueUrl: string;
  ccCode: string;
  ccLeagueId: string | null;
}

const RESERVED_SEGMENTS = new Set([
  'home',
  'login',
  'signin',
  'signup',
  'register',
  'about',
  'contact',
  'privacy',
  'terms',
  'api',
  'static',
  'images',
  'assets',
  'search',
  'leagues',
  'help',
  'support',
]);

const CODE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{1,39}$/;
const CLUB_ID_QUERY_KEYS = ['clubid', 'club_id', 'leagueid', 'league_id'];

/**
 * Parse and validate a CricClubs league/club URL such as:
 * - https://cricclubs.com/DDCL
 * - https://cricclubs.com/DDCL/home
 * - https://www.cricclubs.com/BayAreaCricketAlliance/listMatches.do?clubId=1234
 */
export function parseCricClubsLeagueUrl(raw: unknown): ParsedLeagueUrl | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > 500) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  const host = parsed.hostname.toLowerCase();
  if (host !== 'cricclubs.com' && !host.endsWith('.cricclubs.com')) return null;

  const segments = parsed.pathname.split('/').filter((segment) => segment.length > 0);
  if (segments.length === 0) return null;

  const first = segments[0]!;
  if (first.includes('.') || RESERVED_SEGMENTS.has(first.toLowerCase()) || !CODE_PATTERN.test(first)) {
    return null;
  }

  let ccLeagueId: string | null = null;
  for (const [key, value] of parsed.searchParams.entries()) {
    if (CLUB_ID_QUERY_KEYS.includes(key.toLowerCase()) && /^\d{1,12}$/.test(value.trim())) {
      ccLeagueId = value.trim();
      break;
    }
  }

  const normalizedUrl = `https://cricclubs.com/${first}`;
  return {
    leagueUrl: normalizedUrl,
    ccCode: first,
    ccLeagueId,
  };
}

export type LeagueVerificationResult =
  | { status: 'valid'; suggestedName: string | null }
  | { status: 'not_found' }
  | { status: 'unavailable' };

const NOT_FOUND_HINTS = [
  /page\s+not\s+found/i,
  /club\s+not\s+found/i,
  /league\s+not\s+found/i,
  /invalid\s+club/i,
  /404\s+error/i,
];

function decodeEntities(input: string): string {
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&nbsp;/gi, ' ');
}

function extractTitle(html: string): string | null {
  const match = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (!match) return null;
  const cleaned = decodeEntities(match[1]!.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .replace(/\s*[-|–—]\s*cricclubs.*$/i, '')
    .trim();
  if (cleaned.length < 2 || cleaned.length > 120) return null;
  if (/^cricclubs$/i.test(cleaned)) return null;
  return cleaned;
}

/**
 * Perform a single live HTTP check against CricClubs to verify that the league URL resolves.
 */
export async function verifyLeagueOnCricClubs(options: {
  leagueUrl: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<LeagueVerificationResult> {
  const fetchFn = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 8000;
  try {
    const res = await fetchFn(options.leagueUrl, {
      method: 'GET',
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        'user-agent': 'CricScout/1.0 (+https://cricscout.app)',
        accept: 'text/html,application/xhtml+xml',
      },
    });

    if (res.status === 404 || res.status === 410) {
      return { status: 'not_found' };
    }
    if (res.status >= 500) {
      return { status: 'unavailable' };
    }
    if (!res.ok) {
      return { status: 'not_found' };
    }

    const html = await res.text();
    if (html.trim().length < 50) {
      return { status: 'not_found' };
    }

    const title = extractTitle(html);
    if (title && NOT_FOUND_HINTS.some((re) => re.test(title))) {
      return { status: 'not_found' };
    }
    if (!title && NOT_FOUND_HINTS.some((re) => re.test(html.slice(0, 4000)))) {
      return { status: 'not_found' };
    }

    return { status: 'valid', suggestedName: title };
  } catch {
    return { status: 'unavailable' };
  }
}

export interface WorkflowDispatchInput {
  token: string;
  repo: string;
  workflow: string;
  inputs: {
    league_url: string;
    league_code: string;
    league_name: string;
    scan_run_id: string;
  };
  fetchImpl?: typeof fetch;
}

export type WorkflowDispatchResult =
  | { ok: true }
  | { ok: false; status: number; message: string };

export async function dispatchIngestLeagueWorkflow(
  options: WorkflowDispatchInput,
): Promise<WorkflowDispatchResult> {
  const fetchFn = options.fetchImpl ?? fetch;
  const url = `https://api.github.com/repos/${options.repo}/actions/workflows/${encodeURIComponent(options.workflow)}/dispatches`;
  try {
    const res = await fetchFn(url, {
      method: 'POST',
      signal: AbortSignal.timeout(10000),
      headers: {
        authorization: `Bearer ${options.token}`,
        accept: 'application/vnd.github+json',
        'content-type': 'application/json',
        'x-github-api-version': '2022-11-28',
        'user-agent': 'CricScout-API',
      },
      body: JSON.stringify({
        ref: 'main',
        inputs: options.inputs,
      }),
    });
    if (res.status === 204 || res.ok) return { ok: true };
    const text = await res.text().catch(() => '');
    return { ok: false, status: res.status, message: text.slice(0, 240) || `HTTP ${res.status}` };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      message: err instanceof Error ? err.message : 'workflow dispatch network error',
    };
  }
}
