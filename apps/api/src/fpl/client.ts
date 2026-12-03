/** Public Fantasy Premier League JSON. No auth. Responses are cached in memory. */

export const FPL_ORIGIN = 'https://fantasy.premierleague.com';
export const FPL_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
export const FPL_CACHE_TTL_MS = 5 * 60 * 1000;
export const FPL_TIMEOUT_MS = 6000;

export class FplHttpError extends Error {
  readonly status: number;
  readonly path: string;

  constructor(status: number, path: string) {
    super(`FPL ${status} ${path}`);
    this.name = 'FplHttpError';
    this.status = status;
    this.path = path;
  }
}

/** Timeout, network failure, or a non-404 error response. */
export class FplUnavailable extends Error {
  readonly path: string;

  constructor(message: string, path: string) {
    super(message);
    this.name = 'FplUnavailable';
    this.path = path;
  }
}

export interface FplClient {
  get(path: string): Promise<unknown>;
}

interface CacheEntry {
  expires: number;
  value: unknown;
}

export interface FplClientOptions {
  fetchImpl?: typeof fetch;
  now?: () => number;
  ttlMs?: number;
  timeoutMs?: number;
}

export function createFplClient(options: FplClientOptions = {}): FplClient {
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? Date.now;
  const ttlMs = options.ttlMs ?? FPL_CACHE_TTL_MS;
  const timeoutMs = options.timeoutMs ?? FPL_TIMEOUT_MS;
  const cache = new Map<string, CacheEntry>();

  return {
    async get(path: string): Promise<unknown> {
      const key = path.startsWith('/') ? path : `/${path}`;
      const cached = cache.get(key);
      const clock = now();
      if (cached && cached.expires > clock) return cached.value;

      let response: Response;
      try {
        response = await fetchImpl(`${FPL_ORIGIN}${key}`, {
          headers: {
            accept: 'application/json',
            'user-agent': FPL_USER_AGENT,
          },
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'fpl request failed';
        throw new FplUnavailable(message, key);
      }

      if (response.status === 404) throw new FplHttpError(404, key);
      if (!response.ok) throw new FplUnavailable(`FPL ${response.status}`, key);

      let body: unknown;
      try {
        body = await response.json();
      } catch (err) {
        const message = err instanceof Error ? err.message : 'invalid json';
        throw new FplUnavailable(message, key);
      }
      cache.set(key, { expires: clock + ttlMs, value: body });
      return body;
    },
  };
}

let shared: FplClient | null = null;

export function sharedFplClient(): FplClient {
  if (!shared) shared = createFplClient();
  return shared;
}
