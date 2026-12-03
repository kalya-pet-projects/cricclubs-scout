import { Hono, type Context } from 'hono';
import type { AppEnv } from '../app-env.ts';
import { InputError } from '../auth/grants.ts';
import { parseCricClubsPlayerUrl, verifyPlayerOnCricClubs } from '../cricket/claims.ts';
import { StoreError } from '../store/types.ts';
import type { AccessClaims, ClaimDisputeRecord, PlayerClaimRecord } from '../types.ts';

const MAX_NOTE_LENGTH = 500;
const CLAIM_FIELDS = new Set(['league_id', 'team_id', 'player_url']);
const DISPUTE_FIELDS = new Set(['league_id', 'team_id', 'player_url', 'note']);

type AppContext = Context<AppEnv>;
type JsonStatus = 400 | 401 | 403 | 404 | 409 | 422 | 500 | 503;

export function createCricketClaimRoutes(fetchImpl?: typeof fetch): Hono<AppEnv> {
  const routes = new Hono<AppEnv>();

  routes.get('/claims', async (c) => {
    const claims = approved(c);
    if (claims instanceof Response) return claims;
    try {
      const store = c.get('store');
      const [userClaims, userDisputes, leagues] = await Promise.all([
        store.listUserClaims(claims.sub),
        store.listUserDisputes(claims.sub),
        store.listLeagues(),
      ]);
      const leagueNames = new Map(leagues.map((l) => [l.id, l.name]));
      const teamIds = new Set<string>([
        ...userClaims.map((item) => item.team_id),
        ...userDisputes.map((item) => item.team_id),
      ]);
      const teamNames = new Map<string, string>();
      await Promise.all(
        [...teamIds].map(async (teamId) => {
          const team = await store.getTeam(teamId);
          if (team) teamNames.set(teamId, team.name);
        }),
      );
      c.header('Cache-Control', 'private, no-store');
      return c.json({
        claims: userClaims.map((item) => enrichClaim(item, leagueNames, teamNames)),
        disputes: userDisputes.map((item) => enrichDispute(item, leagueNames, teamNames)),
      });
    } catch (err) {
      return storeFailure(c, err);
    }
  });

  routes.post('/claims', async (c) => {
    const claims = approved(c);
    if (claims instanceof Response) return claims;

    const body = await readObject(c);
    if (body instanceof Response) return body;
    const unknown = Object.keys(body).filter((key) => !CLAIM_FIELDS.has(key));
    if (unknown.length > 0) return jsonError(c, 400, 'forbidden_field', { fields: unknown });

    const leagueId = requiredField(body.league_id);
    const teamId = requiredField(body.team_id);
    if (!leagueId) return jsonError(c, 400, 'invalid_field', { fields: ['league_id'] });
    if (!teamId) return jsonError(c, 400, 'invalid_field', { fields: ['team_id'] });

    let parsedUrl: ReturnType<typeof parseCricClubsPlayerUrl>;
    try {
      parsedUrl = parseCricClubsPlayerUrl(body.player_url);
    } catch (err) {
      if (err instanceof InputError) {
        return jsonError(c, 400, err.code, {
          fields: err.fields,
          message: 'Enter a valid CricClubs player profile URL.',
        });
      }
      throw err;
    }

    try {
      const store = c.get('store');
      const [leagues, team] = await Promise.all([store.listLeagues(), store.getTeam(teamId)]);
      const league = leagues.find((item) => item.id === leagueId);
      if (!league || !team || team.league_id !== leagueId) {
        return jsonError(c, 404, 'not_found');
      }

      // 1. Check indexed DB roster first (0 external subrequests).
      let verifiedVia: 'db' | 'live_cricclubs';
      let playerName: string | null = null;
      const dbMatch = await store.findTeamPlayerByCcId(leagueId, teamId, parsedUrl.cricclubsPlayerId);
      if (dbMatch) {
        verifiedVia = 'db';
        playerName = dbMatch.canonical_name;
      } else {
        // 2. Fallback: 1-subrequest live CricClubs profile check.
        const aliases = await store.listTeamAliases(teamId);
        const live = await verifyPlayerOnCricClubs({
          playerUrl: parsedUrl.playerUrl,
          teamName: team.name,
          ccTeamId: team.cc_team_id,
          teamAliases: aliases,
          fetchImpl,
        });
        if (live.status === 'unavailable') {
          return jsonError(c, 503, 'cricclubs_unavailable', {
            message: 'CricClubs could not be reached right now. Please try again in a moment.',
          });
        }
        if (live.status === 'mismatch') {
          return jsonError(c, 422, 'roster_mismatch', {
            message: `We could not verify that this CricClubs profile belongs to ${team.name}.`,
          });
        }
        verifiedVia = 'live_cricclubs';
        playerName = live.playerName;
      }

      // 3. Ownership check: allow unclaimed or same-user (multi-team); block if held by another user.
      const existing = await store.getPlayerClaimByCcId(parsedUrl.cricclubsPlayerId);
      if (existing && existing.user_id !== claims.sub) {
        return jsonError(c, 409, 'already_claimed', {
          message: 'This CricClubs player profile is already claimed by another account.',
          cricclubs_player_id: parsedUrl.cricclubsPlayerId,
          league_id: leagueId,
          team_id: teamId,
          player_name: playerName ?? existing.player_name,
        });
      }

      const saved = await store.upsertPlayerClaimAndGrant({
        user_id: claims.sub,
        cricclubs_player_id: parsedUrl.cricclubsPlayerId,
        player_url: parsedUrl.playerUrl,
        player_name: playerName,
        league_id: leagueId,
        team_id: teamId,
        verified_via: verifiedVia,
      });

      c.header('Cache-Control', 'private, no-store');
      return c.json({
        claim: {
          ...saved,
          league_name: league.name,
          team_name: team.name,
        },
        granted: true,
        verified_via: verifiedVia,
      });
    } catch (err) {
      return storeFailure(c, err);
    }
  });

  routes.post('/claims/disputes', async (c) => {
    const claims = approved(c);
    if (claims instanceof Response) return claims;

    const body = await readObject(c);
    if (body instanceof Response) return body;
    const unknown = Object.keys(body).filter((key) => !DISPUTE_FIELDS.has(key));
    if (unknown.length > 0) return jsonError(c, 400, 'forbidden_field', { fields: unknown });

    const leagueId = requiredField(body.league_id);
    const teamId = requiredField(body.team_id);
    if (!leagueId) return jsonError(c, 400, 'invalid_field', { fields: ['league_id'] });
    if (!teamId) return jsonError(c, 400, 'invalid_field', { fields: ['team_id'] });

    let note: string | null = null;
    if (Object.hasOwn(body, 'note') && body.note !== null && body.note !== undefined) {
      if (typeof body.note !== 'string') return jsonError(c, 400, 'invalid_field', { fields: ['note'] });
      const trimmed = body.note.trim();
      if (trimmed.length > MAX_NOTE_LENGTH) return jsonError(c, 400, 'invalid_field', { fields: ['note'] });
      note = trimmed.length > 0 ? trimmed : null;
    }

    let parsedUrl: ReturnType<typeof parseCricClubsPlayerUrl>;
    try {
      parsedUrl = parseCricClubsPlayerUrl(body.player_url);
    } catch (err) {
      if (err instanceof InputError) {
        return jsonError(c, 400, err.code, { fields: err.fields });
      }
      throw err;
    }

    try {
      const store = c.get('store');
      const [leagues, team, existing] = await Promise.all([
        store.listLeagues(),
        store.getTeam(teamId),
        store.getPlayerClaimByCcId(parsedUrl.cricclubsPlayerId),
      ]);
      const league = leagues.find((item) => item.id === leagueId);
      if (!league || !team || team.league_id !== leagueId) {
        return jsonError(c, 404, 'not_found');
      }
      if (!existing || existing.user_id === claims.sub) {
        return jsonError(c, 400, 'not_claimed_by_other', {
          message: 'This player profile is not currently claimed by another account.',
        });
      }

      const dispute = await store.createClaimDispute({
        cricclubs_player_id: parsedUrl.cricclubsPlayerId,
        player_url: parsedUrl.playerUrl,
        player_name: existing.player_name,
        league_id: leagueId,
        team_id: teamId,
        existing_holder_user_id: existing.user_id,
        challenger_user_id: claims.sub,
        note,
      });

      c.header('Cache-Control', 'private, no-store');
      return c.json(
        {
          dispute: {
            ...dispute,
            league_name: league.name,
            team_name: team.name,
          },
        },
        201,
      );
    } catch (err) {
      return storeFailure(c, err);
    }
  });

  return routes;
}

function approved(c: AppContext): AccessClaims | Response {
  const claims = c.get('claims');
  if (!claims) return jsonError(c, 401, 'unauthorized');
  if (claims.app_status === 'revoked') return jsonError(c, 403, 'account_revoked');
  if (claims.app_status === 'pending') return jsonError(c, 403, 'account_pending');
  if (claims.app_status !== 'approved') return jsonError(c, 403, 'forbidden');
  return claims;
}

function requiredField(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function enrichClaim(
  claim: PlayerClaimRecord,
  leagueNames: Map<string, string>,
  teamNames: Map<string, string>,
) {
  return {
    ...claim,
    league_name: leagueNames.get(claim.league_id) ?? '',
    team_name: teamNames.get(claim.team_id) ?? '',
  };
}

function enrichDispute(
  dispute: ClaimDisputeRecord,
  leagueNames: Map<string, string>,
  teamNames: Map<string, string>,
) {
  return {
    ...dispute,
    league_name: leagueNames.get(dispute.league_id) ?? '',
    team_name: teamNames.get(dispute.team_id) ?? '',
  };
}

async function readObject(c: AppContext): Promise<Record<string, unknown> | Response> {
  let text: string;
  try {
    text = await c.req.text();
  } catch {
    return jsonError(c, 400, 'invalid_json');
  }
  if (text.trim() === '') return {};
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      return jsonError(c, 400, 'invalid_body');
    }
    return value as Record<string, unknown>;
  } catch {
    return jsonError(c, 400, 'invalid_json');
  }
}

function storeFailure(c: AppContext, err: unknown): Response {
  if (err instanceof StoreError) {
    if (err.code === 'not_found') return jsonError(c, 404, 'not_found');
    if (err.code === 'claim_conflict') return jsonError(c, 409, 'already_claimed');
    if (err.code === 'dispute_exists') {
      return jsonError(c, 409, 'dispute_exists', {
        message: 'You already have an open escalation for this player profile.',
      });
    }
    if (err.code === 'dispute_already_resolved') {
      return jsonError(c, 409, 'dispute_already_resolved');
    }
  }
  console.error(err);
  return jsonError(c, 500, 'internal_error');
}

function jsonError(
  c: AppContext,
  status: JsonStatus,
  error: string,
  extra?: Record<string, unknown>,
): Response {
  return c.json({ error, ...extra }, status);
}
