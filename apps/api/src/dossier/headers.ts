import type { DossierView } from '../types.ts';

export const DOSSIER_CACHE_CONTROL = 'private, max-age=300';
/** Public preview. A shared cache must still honor `Vary: Authorization`. */
export const DOSSIER_PUBLIC_CACHE_CONTROL = 'public, max-age=60, stale-while-revalidate=300';
export const DOSSIER_VARY = 'Authorization';

/**
 * Dossier JSON envelope revision.
 * Bump when the response shape changes so a browser holding an older body
 * cannot reuse it via `If-None-Match`. `r2` included `periods`.
 * `r3` adds `team.logo`.
 * `r4` adds `overview.standings` (position, points, NRR, playoff finish).
 * `r5` adds last-results scoreboards (innings logos, scorecard URL, who batted
 * first) and overview runs conceded plus won-toss and lost-toss match-ups.
 * `r6` adds `scanned_at` from `team_scouting_snapshots.generated_at`.
 * Re-imported snapshots in this revision also correct `results[].scorecard_url`.
 * `r7` adds the public `anonymous` view. That body drops scouting-only sections
 * and keeps official rankings points on `player_stats.total`.
 * `r8` drops `grounds` from the anonymous dossier so a cached r7 body cannot be reused.
 */
export const DOSSIER_ENVELOPE_REVISION = 'r8';

/** FNV-1a 128-bit parameters (RFC 9923). The digest is hex, so the ETag stays comma-free. */
const FNV_OFFSET_128 = 0x6c62272e07bb014262b821756295c58dn;
const FNV_PRIME_128 = 0x0000000001000000000000000000013bn;
const FNV_MASK_128 = (1n << 128n) - 1n;

/**
 * View stays in the key so a self response is never reused as an opponent or anonymous response.
 * `periods` is the ordered list the response body will send. A new season changes
 * this key even when `version` does not.
 */
export function dossierCacheKey(
  version: number,
  teamId: string,
  period: string,
  view: DossierView,
  periods: readonly string[],
): string {
  return [
    DOSSIER_ENVELOPE_REVISION,
    `v${version}`,
    etagToken(teamId),
    etagToken(period),
    etagToken(view),
    periodsFingerprint(periods),
  ].join(':');
}

/** FNV-1a 128 of the canonical JSON array. Same list, same order, same digest. */
export function periodsFingerprint(periods: readonly string[]): string {
  return fnv1a128(new TextEncoder().encode(JSON.stringify(periods)));
}

/** Quote a cache key as a strong ETag. The opaque tag is limited to HTTP `etagc` characters. */
export function quotedEtag(cacheKey: string): string {
  return `"${toEtagc(cacheKey)}"`;
}

export function ifNoneMatch(header: string | undefined, etag: string): boolean {
  if (!header) return false;
  return header.split(',').some((part) => part.trim().replace(/^W\//, '') === etag);
}

/** Percent-encode a key component. `encodeURIComponent` output is always `etagc`. */
function etagToken(value: string): string {
  return encodeURIComponent(value);
}

/** `%x21 / %x23-7E`: visible ASCII except `"`. */
function isEtagc(code: number): boolean {
  return code === 0x21 || (code >= 0x23 && code <= 0x7e);
}

function toEtagc(value: string): string {
  let out = '';
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    out += isEtagc(code) ? char : encodeURIComponent(char);
  }
  return out;
}

function fnv1a128(bytes: Uint8Array): string {
  let hash = FNV_OFFSET_128;
  for (const byte of bytes) {
    hash ^= BigInt(byte);
    hash = (hash * FNV_PRIME_128) & FNV_MASK_128;
  }
  return hash.toString(16).padStart(32, '0');
}
