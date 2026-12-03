import { Hono, type Context } from 'hono';
import type { AppEnv } from '../app-env.ts';
import { FplHttpError, FplUnavailable, sharedFplClient, type FplClient } from '../fpl/client.ts';
import { fetchScoutReport, fetchStandingsPage, parseEntry, profileResponse, type ScoutFailure, type ScoutReport } from '../fpl/scout.ts';
import { StoreError } from '../store/types.ts';
import type { AccessClaims } from '../types.ts';

const MAX_PINNED_LEAGUES = 20;
const MAX_INT = 2_147_483_647;

export const SCOUT_PUBLIC_CACHE = 'public, max-age=300';
export const SCOUT_PRIVATE_CACHE = 'private, max-age=300';

type AppContext = Context<AppEnv>;
type JsonStatus = 400 | 401 | 403 | 404 | 502 | 500;

export function createFplRoutes(client?: FplClient): Hono<AppEnv> {
  const fpl = client ?? sharedFplClient();
  const routes = new Hono<AppEnv>();

  routes.get('/profile', async (c) => {
    const claims = signedIn(c);
    if (claims instanceof Response) return claims;
    try {
      const stored = await c.get('store').getFplProfile(claims.sub);
      if (!stored) return c.json(profileResponse(null, null));
      const entry = await readEntry(fpl, stored.fpl_team_id);
      c.header('Cache-Control', 'private, no-store');
      return c.json(profileResponse(stored, entry));
    } catch (err) {
      return storeFailure(c, err);
    }
  });

  routes.put('/profile', async (c) => {
    const claims = signedIn(c);
    if (claims instanceof Response) return claims;
    const body = await readObject(c);
    if (body instanceof Response) return body;
    const unknown = Object.keys(body).filter((key) => key !== 'fpl_team_id' && key !== 'pinned_league_ids');
    if (unknown.length > 0) return jsonError(c, 400, 'forbidden_field', { fields: unknown });
    const fplTeamId = positiveInt(body.fpl_team_id);
    if (fplTeamId == null) return jsonError(c, 400, 'invalid_fpl_team_id');

    let pinned: number[] | undefined;
    if (Object.hasOwn(body, 'pinned_league_ids')) {
      const parsed = readPinned(body.pinned_league_ids);
      if (!parsed.ok) return jsonError(c, 400, parsed.code);
      pinned = parsed.ids;
    }

    let raw: unknown;
    try {
      raw = await fpl.get(`/api/entry/${fplTeamId}/`);
    } catch (err) {
      if (err instanceof FplHttpError && err.status === 404) return jsonError(c, 400, 'unknown_fpl_team');
      if (err instanceof FplUnavailable || err instanceof FplHttpError) return jsonError(c, 502, 'fpl_unavailable');
      throw err;
    }
    const entry = parseEntry(raw);
    if (!entry || entry.id !== fplTeamId) return jsonError(c, 502, 'fpl_unavailable');

    try {
      const existing = await c.get('store').getFplProfile(claims.sub);
      const saved = await c.get('store').upsertFplProfile(claims.sub, {
        fpl_team_id: fplTeamId,
        team_name: entry.teamName,
        manager_name: entry.managerName,
        pinned_league_ids: pinned ?? existing?.pinned_league_ids ?? [],
      });
      c.header('Cache-Control', 'private, no-store');
      return c.json(profileResponse(saved, entry));
    } catch (err) {
      return storeFailure(c, err);
    }
  });

  routes.get('/leagues/:leagueId/scout', async (c) => {
    c.header('Vary', 'Authorization');
    const access = publicRead(c);
    if (access instanceof Response) return access;
    const leagueId = queryInt(c.req.param('leagueId'));
    if (typeof leagueId !== 'number') return jsonError(c, 400, 'invalid_league_id');
    const myTeamQuery = queryInt(c.req.query('myTeamId'));
    if (myTeamQuery === 'invalid') return jsonError(c, 400, 'invalid_team_id');
    const rivalQuery = queryInt(c.req.query('rivalTeamId'));
    if (rivalQuery === 'invalid') return jsonError(c, 400, 'invalid_team_id');

    let myTeamId = myTeamQuery;
    if (myTeamId == null && access === 'member') {
      const resolved = await savedTeamId(c);
      if (resolved instanceof Response) return resolved;
      myTeamId = resolved;
    }

    const tier = access === 'member' ? 'authenticated' : 'anonymous';
    const result = await fetchScoutReport(fpl, {
      leagueId,
      myTeamId,
      rivalTeamId: rivalQuery,
      authenticated: tier === 'authenticated',
    });
    if (!result.ok) return jsonError(c, scoutStatus(result.error), scoutCode(result.error));
    c.header('Cache-Control', result.report.league.my_team_id == null ? SCOUT_PUBLIC_CACHE : SCOUT_PRIVATE_CACHE);
    return c.json(scoutPayload(result.report, tier));
  });

  routes.get('/leagues/:leagueId/standings', async (c) => {
    const access = publicRead(c);
    if (access instanceof Response) return access;
    const leagueId = queryInt(c.req.param('leagueId'));
    if (typeof leagueId !== 'number') return jsonError(c, 400, 'invalid_league_id');
    const pageQuery = queryInt(c.req.query('page'));
    if (pageQuery === 'invalid') return jsonError(c, 400, 'invalid_page');
    const result = await fetchStandingsPage(fpl, leagueId, pageQuery ?? 1);
    if (!result.ok) return jsonError(c, result.error === 'not_found' ? 404 : 502, result.error);
    c.header('Cache-Control', SCOUT_PUBLIC_CACHE);
    return c.json(result.page);
  });

  return routes;
}

function scoutStatus(error: ScoutFailure): 400 | 404 | 502 {
  if (error === 'invalid_rival') return 400;
  if (error === 'fpl_unavailable') return 502;
  return 404;
}

function scoutCode(error: ScoutFailure): string {
  return error;
}

/**
 * Anonymous readers keep the public mini-league preview. Ownership, the rival
 * scout, and the transfer plan are removed here so the lock is not only visual.
 */
export function scoutPayload(report: ScoutReport, tier: 'authenticated' | 'anonymous') {
  if (tier === 'authenticated') return { ...report, access_tier: tier };
  return {
    ...report,
    access_tier: tier,
    effective_ownership: [],
    rival_comparison: null,
    transfer_and_chip_plan: null,
  };
}

async function readEntry(client: FplClient, teamId: number) {
  try {
    const raw = await client.get(`/api/entry/${teamId}/`);
    const entry = parseEntry(raw);
    if (!entry || entry.id !== teamId) return null;
    return entry;
  } catch (err) {
    if (err instanceof FplHttpError || err instanceof FplUnavailable) return null;
    throw err;
  }
}

function signedIn(c: AppContext): AccessClaims | Response {
  const claims = c.get('claims');
  if (!claims) return jsonError(c, 401, 'unauthorized');
  if (claims.app_status === 'revoked') return jsonError(c, 403, 'account_revoked');
  if (claims.app_status === 'pending') return jsonError(c, 403, 'account_pending');
  if (claims.app_status !== 'approved') return jsonError(c, 403, 'forbidden');
  return claims;
}

/**
 * Public FPL reads. Pending callers match a signed-out guest: no saved-team
 * lookup and no authenticated scout. Revoked callers are rejected.
 */
function publicRead(c: AppContext): 'anonymous' | 'member' | Response {
  const claims = c.get('claims');
  if (!claims || claims.app_status === 'pending') return 'anonymous';
  if (claims.app_status === 'revoked') return jsonError(c, 403, 'account_revoked');
  if (claims.app_status !== 'approved') return jsonError(c, 403, 'forbidden');
  return 'member';
}

async function savedTeamId(c: AppContext): Promise<number | null | Response> {
  const claims = c.get('claims');
  if (!claims || claims.app_status !== 'approved') return null;
  try {
    const profile = await c.get('store').getFplProfile(claims.sub);
    return profile?.fpl_team_id ?? null;
  } catch (err) {
    return storeFailure(c, err);
  }
}

function positiveInt(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0 || value > MAX_INT) return null;
  return value;
}

function queryInt(value: string | undefined): number | null | 'invalid' {
  if (value == null || value.trim() === '') return null;
  if (!/^[1-9]\d*$/.test(value.trim())) return 'invalid';
  const parsed = Number(value.trim());
  if (!Number.isSafeInteger(parsed) || parsed > MAX_INT) return 'invalid';
  return parsed;
}

function readPinned(value: unknown): { ok: true; ids: number[] } | { ok: false; code: 'invalid_pinned_leagues' } {
  if (!Array.isArray(value) || value.length > MAX_PINNED_LEAGUES) return { ok: false, code: 'invalid_pinned_leagues' };
  const ids: number[] = [];
  for (const item of value) {
    const id = positiveInt(item);
    if (id == null) return { ok: false, code: 'invalid_pinned_leagues' };
    if (!ids.includes(id)) ids.push(id);
  }
  return { ok: true, ids };
}

async function readObject(c: AppContext): Promise<Record<string, unknown> | Response> {
  let text: string;
  try {
    text = await c.req.text();
  } catch {
    return jsonError(c, 400, 'invalid_json');
  }
  if (text.trim() === '') return jsonError(c, 400, 'invalid_body');
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return jsonError(c, 400, 'invalid_body');
    return value as Record<string, unknown>;
  } catch {
    return jsonError(c, 400, 'invalid_json');
  }
}

function storeFailure(c: AppContext, err: unknown): Response {
  if (err instanceof StoreError) {
    console.error(err.message);
    return jsonError(c, 500, 'store_error');
  }
  throw err;
}

function jsonError(c: AppContext, status: JsonStatus, code: string, extra?: Record<string, unknown>): Response {
  return c.json({ error: code, ...extra }, status);
}
