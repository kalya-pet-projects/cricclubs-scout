import type { TeamView } from '../types.ts';

export const DOSSIER_CACHE_CONTROL = 'private, max-age=300';
export const DOSSIER_VARY = 'Authorization';

/** View is part of the key, so a self response is never reused as an opponent response. */
export function dossierCacheKey(version: number, teamId: string, period: string, view: TeamView): string {
  return `v${version}:${teamId}:${period}:${view}`;
}

export function quotedEtag(cacheKey: string): string {
  return `"${cacheKey.replaceAll('"', '')}"`;
}

export function ifNoneMatch(header: string | undefined, etag: string): boolean {
  if (!header) return false;
  return header.split(',').some((part) => part.trim().replace(/^W\//, '') === etag);
}
