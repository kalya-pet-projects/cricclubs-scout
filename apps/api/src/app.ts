import { Hono, type Context } from 'hono';
import { cors } from 'hono/cors';
import type { AppEnv } from './app-env.ts';
import { isTagged, resolveTeamView } from './auth/access.ts';
import { bearerToken } from './auth/bearer.ts';
import { parseClaims } from './auth/claims.ts';
import { InputError, parseStoredGrants } from './auth/grants.ts';
import { DOSSIER_CACHE_CONTROL, DOSSIER_PUBLIC_CACHE_CONTROL, DOSSIER_VARY, dossierCacheKey, ifNoneMatch, quotedEtag } from './dossier/headers.ts';
import { sanitizeDossier } from './dossier/sanitize.ts';
import { parseCorsOrigins, resolveEnv } from './env.ts';
import type { FplClient } from './fpl/client.ts';
import { parseNewLeague, publicLeague } from './leagues/input.ts';
import { createCricketClaimRoutes } from './routes/cricket-claims.ts';
import { createCricketLeagueRoutes } from './routes/cricket-leagues.ts';
import { createFplRoutes } from './routes/fpl.ts';
import { createDepsFromEnv, type AppDeps } from './store/index.ts';
import { isValidPeriod, orderPeriods } from './store/periods.ts';
import { StoreError } from './store/types.ts';
import type { AccessClaims, AppStatus, ClaimDisputeRecord, ClaimDisputeStatus, DossierView, RequestPatch, TeamRecord, TeamView, UserRecord } from './types.ts';

const CORS_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'];
const CORS_ALLOW_HEADERS = ['Authorization', 'Content-Type', 'If-None-Match'];
const CORS_EXPOSE_HEADERS = ['ETag'];

const REQUEST_TEXT_FIELDS = ['requested_name', 'requested_league', 'requested_team'] as const;
const REQUEST_FIELDS = [...REQUEST_TEXT_FIELDS, 'requested_fpl_team_id'] as const;
/** Postgres integer, matching user_fpl_profiles.fpl_team_id. */
const MAX_FPL_TEAM_ID = 2_147_483_647;
const FORBIDDEN_REQUEST_FIELDS = [
  'status',
  'role',
  'membership_version',
  'app_status',
  'app_role',
  'mv',
  'grants',
  'tagged_team_ids',
  'is_tagged',
];
const MAX_REQUEST_TEXT = 200;

type AppContext = Context<AppEnv>;

export function createApp(deps?: AppDeps & { fpl?: FplClient; cricketFetch?: typeof fetch; githubFetch?: typeof fetch }): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  // Browsers omit Authorization on preflight, so CORS answers OPTIONS before auth.
  app.use('*', async (c, next) => {
    const origins = parseCorsOrigins(resolveEnv(c.env).CORS_ORIGINS);
    return cors({
      origin: origins,
      allowMethods: CORS_METHODS,
      allowHeaders: CORS_ALLOW_HEADERS,
      exposeHeaders: CORS_EXPOSE_HEADERS,
      credentials: false,
      maxAge: 600,
    })(c, next);
  });

  app.use('*', async (c, next) => {
    const resolved = deps ?? createDepsFromEnv(resolveEnv(c.env));
    c.set('store', resolved.store);
    c.set('verify', resolved.verify);
    await next();
  });

  app.use('/api/*', async (c, next) => {
    const token = bearerToken(c.req.header('authorization'));
    if (!token) {
      if (isPublicRead(c)) {
        await next();
        return;
      }
      return jsonError(c, 401, 'unauthorized');
    }
    try {
      const claims = parseClaims(await c.get('verify')(token));
      c.set('claims', claims);
    } catch (err) {
      console.error('jwt rejected', err instanceof Error ? err.message : 'error');
      return jsonError(c, 401, 'unauthorized');
    }
    await next();
  });

  app.get('/health', (c) => c.json({ ok: true, service: 'cricscout-api' }));

  app.get('/api/me', async (c) => {
    const claims = c.get('claims');
    if (!claims) return jsonError(c, 401, 'unauthorized');
    const body: Record<string, unknown> = {
      id: claims.sub,
      status: claims.app_status,
      role: claims.app_role,
      grants: claims.grants,
      tagged_team_ids: claims.tagged_team_ids,
      membership_version: claims.mv,
    };
    if (claims.app_status === 'pending') {
      try {
        const user = await c.get('store').getUser(claims.sub);
        body.requested_name = user?.requested_name ?? null;
        body.requested_league = user?.requested_league ?? null;
        body.requested_team = user?.requested_team ?? null;
        body.requested_fpl_team_id = user?.requested_fpl_team_id ?? null;
      } catch (err) {
        return storeFailure(c, err);
      }
    }
    return c.json(body);
  });

  app.patch('/api/me/request', async (c) => {
    const claims = c.get('claims');
    if (!claims) return jsonError(c, 401, 'unauthorized');
    if (claims.app_status === 'revoked') return jsonError(c, 403, 'account_revoked');
    if (claims.app_status !== 'pending') return jsonError(c, 403, 'not_pending');

    const body = await readObject(c);
    if (body instanceof Response) return body;
    const forbidden = FORBIDDEN_REQUEST_FIELDS.filter((field) => Object.hasOwn(body, field));
    if (forbidden.length > 0) return jsonError(c, 400, 'forbidden_field', { fields: forbidden });

    let patch: RequestPatch;
    try {
      patch = readRequestPatch(body);
    } catch (err) {
      if (err instanceof InputError) return jsonError(c, 400, err.code, err.fields.length ? { fields: err.fields } : undefined);
      throw err;
    }

    try {
      const user = await c.get('store').updateRequest(claims.sub, patch, {
        role: claims.app_role,
        membership_version: claims.mv,
      });
      return c.json({
        id: claims.sub,
        status: claims.app_status,
        role: claims.app_role,
        grants: claims.grants,
        tagged_team_ids: claims.tagged_team_ids,
        membership_version: user.membership_version,
        requested_name: user.requested_name,
        requested_league: user.requested_league,
        requested_team: user.requested_team,
        requested_fpl_team_id: user.requested_fpl_team_id,
      });
    } catch (err) {
      return storeFailure(c, err);
    }
  });

  app.get('/api/leagues', async (c) => {
    const blocked = readGate(c);
    if (blocked) return blocked;
    try {
      const leagues = await c.get('store').listLeagues();
      return c.json({ leagues: leagues.map(publicLeague) });
    } catch (err) {
      return storeFailure(c, err);
    }
  });

  app.get('/api/leagues/:leagueId/teams', async (c) => {
    const blocked = readGate(c);
    if (blocked) return blocked;
    const leagueId = c.req.param('leagueId');
    try {
      const store = c.get('store');
      const leagues = await store.listLeagues();
      const league = leagues.find((item) => item.id === leagueId);
      if (!league) return jsonError(c, 404, 'not_found');
      const teams = await store.listTeams(leagueId);
      return c.json({
        league_id: leagueId,
        teams: teams.map((team) => annotateTeam(c.get('claims'), team)),
      });
    } catch (err) {
      return storeFailure(c, err);
    }
  });

  app.get('/api/teams/:teamId/dossier', async (c) => {
    const blocked = readGate(c);
    if (blocked) return blocked;

    const period = c.req.query('period');
    const selected = (period == null || period === '' ? 'last5' : period).trim();
    if (!isValidPeriod(selected)) return jsonError(c, 400, 'invalid_period');

    try {
      const store = c.get('store');
      const team = await store.getTeam(c.req.param('teamId'));
      if (!team) return jsonError(c, 404, 'not_found');
      const claims = publicViewer(c.get('claims'));
      const granted = claims ? resolveTeamView(claims, team.id, team.league_id, c.req.query('view')) : null;
      const view: DossierView = granted ?? 'anonymous';
      const storedView: TeamView = view === 'anonymous' ? 'opponent' : view;

      const [snapshot, listed, leagues] = await Promise.all([
        store.getSnapshot(team.id, selected, storedView),
        store.listPeriods(team.id, storedView),
        store.listLeagues(),
      ]);
      if (!snapshot) return jsonError(c, 404, 'not_found');

      const periods = listed.includes(selected) ? listed : orderPeriods([...listed, selected]);
      const key = dossierCacheKey(snapshot.version, team.id, selected, view, periods);
      const etag = quotedEtag(key);
      c.header('Cache-Control', view === 'anonymous' ? DOSSIER_PUBLIC_CACHE_CONTROL : DOSSIER_CACHE_CONTROL);
      c.header('Vary', DOSSIER_VARY);
      c.header('ETag', etag);
      if (ifNoneMatch(c.req.header('if-none-match'), etag)) return c.body(null, 304);

      const leagueName = leagues.find((league) => league.id === team.league_id)?.name ?? '';
      return c.json({
        ...sanitizeDossier(snapshot.payload, view),
        team_id: team.id,
        league_id: team.league_id,
        team: {
          id: team.id,
          name: team.name,
          logo: team.logo,
          league_id: team.league_id,
          league_name: leagueName,
        },
        period: selected,
        periods,
        view,
        version: snapshot.version,
        scanned_at: isoTimestamp(snapshot.generated_at),
      });
    } catch (err) {
      return storeFailure(c, err);
    }
  });

  app.get('/api/admin/users', async (c) => {
    const claims = admin(c);
    if (claims instanceof Response) return claims;
    const status = c.req.query('status');
    if (status !== undefined && status !== 'pending' && status !== 'approved' && status !== 'revoked') {
      return jsonError(c, 400, 'invalid_status');
    }
    try {
      const users = await c.get('store').listUsers(status as AppStatus | undefined);
      return c.json({ users: users.map(publicUser) });
    } catch (err) {
      return storeFailure(c, err);
    }
  });

  app.post('/api/admin/users/:userId/approve', async (c) => {
    const claims = admin(c);
    if (claims instanceof Response) return claims;
    const body = await readObject(c);
    if (body instanceof Response) return body;
    const unknown = Object.keys(body).filter((key) => key !== 'grants');
    if (unknown.length > 0) return jsonError(c, 400, 'forbidden_field', { fields: unknown });
    let grants: ReturnType<typeof parseStoredGrants> | undefined;
    if (Object.hasOwn(body, 'grants')) {
      try {
        grants = parseStoredGrants(body.grants);
      } catch (err) {
        if (err instanceof InputError) return jsonError(c, 400, err.code);
        throw err;
      }
    }
    try {
      const user = await c.get('store').approveUser(c.req.param('userId'), grants, claims.sub);
      return c.json({ user: publicUser(user) });
    } catch (err) {
      return storeFailure(c, err);
    }
  });

  app.post('/api/admin/users/:userId/revoke', async (c) => {
    const claims = admin(c);
    if (claims instanceof Response) return claims;
    try {
      const user = await c.get('store').revokeUser(c.req.param('userId'));
      return c.json({ user: publicUser(user) });
    } catch (err) {
      return storeFailure(c, err);
    }
  });

  app.post('/api/admin/leagues', async (c) => {
    const claims = admin(c);
    if (claims instanceof Response) return claims;
    const body = await readObject(c);
    if (body instanceof Response) return body;
    let input: ReturnType<typeof parseNewLeague>;
    try {
      input = parseNewLeague(body);
    } catch (err) {
      if (err instanceof InputError) {
        return jsonError(c, 400, err.code, err.fields.length ? { fields: err.fields } : undefined);
      }
      throw err;
    }
    try {
      const league = await c.get('store').createLeague(input);
      return c.json({ league: publicLeague(league) }, 201);
    } catch (err) {
      return storeFailure(c, err);
    }
  });

  app.route('/api/fpl', createFplRoutes(deps?.fpl));
  app.route('/api/cricket', createCricketClaimRoutes(deps?.cricketFetch));
  app.route('/api/cricket', createCricketLeagueRoutes({ cricclubsFetch: deps?.cricketFetch, githubFetch: deps?.githubFetch }));

  app.get('/api/admin/escalations', async (c) => {
    const claims = admin(c);
    if (claims instanceof Response) return claims;
    const status = c.req.query('status');
    if (status !== undefined && status !== 'open' && status !== 'approved' && status !== 'rejected') {
      return jsonError(c, 400, 'invalid_status');
    }
    try {
      const store = c.get('store');
      const [disputes, leagues, users] = await Promise.all([
        store.listClaimDisputes(status as ClaimDisputeStatus | undefined),
        store.listLeagues(),
        store.listUsers(),
      ]);
      const leagueNames = new Map(leagues.map((l) => [l.id, l.name]));
      const userEmails = new Map(users.map((u) => [u.id, u.email ?? u.id]));
      const teamIds = [...new Set(disputes.map((d) => d.team_id))];
      const teamNames = new Map<string, string>();
      await Promise.all(
        teamIds.map(async (teamId) => {
          const team = await store.getTeam(teamId);
          if (team) teamNames.set(teamId, team.name);
        }),
      );
      return c.json({
        escalations: disputes.map((item) => publicEscalation(item, leagueNames, teamNames, userEmails)),
      });
    } catch (err) {
      return storeFailure(c, err);
    }
  });

  app.post('/api/admin/escalations/:disputeId/resolve', async (c) => {
    const claims = admin(c);
    if (claims instanceof Response) return claims;
    const body = await readObject(c);
    if (body instanceof Response) return body;
    const unknown = Object.keys(body).filter((key) => key !== 'action');
    if (unknown.length > 0) return jsonError(c, 400, 'forbidden_field', { fields: unknown });
    const action = body.action;
    if (action !== 'approve' && action !== 'reject') {
      return jsonError(c, 400, 'invalid_action');
    }
    try {
      const store = c.get('store');
      const resolved = await store.resolveClaimDispute(c.req.param('disputeId'), action, claims.sub);
      const [leagues, team, holder, challenger] = await Promise.all([
        store.listLeagues(),
        store.getTeam(resolved.team_id),
        store.getUser(resolved.existing_holder_user_id),
        store.getUser(resolved.challenger_user_id),
      ]);
      const leagueNames = new Map(leagues.map((l) => [l.id, l.name]));
      const teamNames = new Map<string, string>(team ? [[team.id, team.name]] : []);
      const userEmails = new Map<string, string>([
        [resolved.existing_holder_user_id, holder?.email ?? resolved.existing_holder_user_id],
        [resolved.challenger_user_id, challenger?.email ?? resolved.challenger_user_id],
      ]);
      return c.json({
        escalation: publicEscalation(resolved, leagueNames, teamNames, userEmails),
      });
    } catch (err) {
      return storeFailure(c, err);
    }
  });


  app.put('/api/admin/users/:userId/grants', async (c) => {
    const claims = admin(c);
    if (claims instanceof Response) return claims;
    const body = await readObject(c);
    if (body instanceof Response) return body;
    if (!Object.hasOwn(body, 'grants')) return jsonError(c, 400, 'invalid_grants');
    const unknown = Object.keys(body).filter((key) => key !== 'grants');
    if (unknown.length > 0) return jsonError(c, 400, 'forbidden_field', { fields: unknown });
    let grants: ReturnType<typeof parseStoredGrants>;
    try {
      grants = parseStoredGrants(body.grants);
    } catch (err) {
      if (err instanceof InputError) return jsonError(c, 400, err.code);
      throw err;
    }
    try {
      const user = await c.get('store').setGrants(c.req.param('userId'), grants, claims.sub);
      return c.json({ user: publicUser(user) });
    } catch (err) {
      return storeFailure(c, err);
    }
  });

  app.notFound((c) => jsonError(c, 404, 'not_found'));
  app.onError((err, c) => {
    console.error(err);
    return jsonError(c, 500, 'internal_error');
  });

  return app;
}

/** Default app. `src/worker.ts` and Supabase Edge mount this. */
export const app = createApp();

interface AnnotatedTeam {
  id: string;
  name: string;
  logo: string | null;
  league_id: string;
  view: DossierView;
  is_tagged: boolean;
}

function isPublicRead(c: AppContext): boolean {
  if (c.req.method !== 'GET') return false;
  const path = c.req.path;
  if (path === '/api/leagues') return true;
  if (/^\/api\/leagues\/[^/]+\/teams$/.test(path)) return true;
  if (/^\/api\/teams\/[^/]+\/dossier$/.test(path)) return true;
  if (/^\/api\/fpl\/leagues\/[^/]+\/scout$/.test(path)) return true;
  if (/^\/api\/fpl\/leagues\/[^/]+\/standings$/.test(path)) return true;
  return false;
}

/**
 * Anonymous and pending callers pass. Pending reads are the public view:
 * `publicViewer` drops their claims before any team or dossier annotation.
 * Revoked callers stay blocked on every read.
 */
function readGate(c: AppContext): Response | null {
  const claims = c.get('claims');
  if (!claims || claims.app_status === 'pending') return null;
  if (claims.app_status === 'revoked') return jsonError(c, 403, 'account_revoked');
  if (claims.app_status !== 'approved') return jsonError(c, 403, 'forbidden');
  return null;
}

/** Approved callers keep their grants. Pending callers are treated as signed-out. */
function publicViewer(claims: AccessClaims | undefined): AccessClaims | undefined {
  if (!claims || claims.app_status !== 'approved') return undefined;
  return claims;
}

function approved(c: AppContext): AccessClaims | Response {
  const claims = c.get('claims');
  if (!claims) return jsonError(c, 401, 'unauthorized');
  const blocked = accountBlock(claims);
  if (blocked) return jsonError(c, 403, blocked);
  if (claims.app_status !== 'approved') return jsonError(c, 403, 'forbidden');
  return claims;
}

function admin(c: AppContext): AccessClaims | Response {
  const claims = approved(c);
  if (claims instanceof Response) return claims;
  if (claims.app_role !== 'admin') return jsonError(c, 403, 'forbidden');
  return claims;
}

function accountBlock(claims: AccessClaims): 'account_pending' | 'account_revoked' | null {
  if (claims.app_status === 'pending') return 'account_pending';
  if (claims.app_status === 'revoked') return 'account_revoked';
  return null;
}

function annotateTeam(claims: AccessClaims | undefined, team: TeamRecord): AnnotatedTeam {
  const viewer = publicViewer(claims);
  const base = {
    id: team.id,
    name: team.name,
    logo: team.logo,
    league_id: team.league_id,
  };
  if (!viewer) return { ...base, view: 'anonymous', is_tagged: false };
  const view = resolveTeamView(viewer, team.id, team.league_id, null);
  if (!view) return { ...base, view: 'anonymous', is_tagged: false };
  return {
    ...base,
    view,
    is_tagged: isTagged(viewer, team.id),
  };
}


function publicEscalation(
  dispute: ClaimDisputeRecord,
  leagueNames: Map<string, string>,
  teamNames: Map<string, string>,
  userEmails: Map<string, string>,
) {
  return {
    ...dispute,
    league_name: leagueNames.get(dispute.league_id) ?? '',
    team_name: teamNames.get(dispute.team_id) ?? '',
    existing_holder_email: userEmails.get(dispute.existing_holder_user_id) ?? dispute.existing_holder_user_id,
    challenger_email: userEmails.get(dispute.challenger_user_id) ?? dispute.challenger_user_id,
  };
}

function publicUser(user: UserRecord) {
  return {
    id: user.id,
    status: user.status,
    role: user.role,
    grants: user.grants,
    tagged_team_ids: user.tagged_team_ids,
    membership_version: user.membership_version,
    requested_name: user.requested_name,
    requested_league: user.requested_league,
    requested_team: user.requested_team,
    requested_fpl_team_id: user.requested_fpl_team_id,
  };
}

function readRequestPatch(body: Record<string, unknown>): RequestPatch {
  const present = REQUEST_FIELDS.filter((field) => Object.hasOwn(body, field));
  if (present.length === 0) throw new InputError('empty_request');
  const patch: RequestPatch = {};
  for (const field of REQUEST_TEXT_FIELDS) {
    if (!Object.hasOwn(body, field)) continue;
    patch[field] = readRequestText(body[field], field);
  }
  if (Object.hasOwn(body, 'requested_fpl_team_id')) {
    patch.requested_fpl_team_id = readRequestTeamId(body.requested_fpl_team_id);
  }
  return patch;
}

function readRequestTeamId(value: unknown): number | null {
  if (value === null) return null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed.length === 0) return null;
    if (!/^[1-9]\d*$/.test(trimmed)) throw new InputError('invalid_field', ['requested_fpl_team_id']);
    return boundedTeamId(Number(trimmed));
  }
  if (typeof value === 'number') return boundedTeamId(value);
  throw new InputError('invalid_field', ['requested_fpl_team_id']);
}

function boundedTeamId(value: number): number {
  if (!Number.isInteger(value) || value <= 0 || value > MAX_FPL_TEAM_ID) {
    throw new InputError('invalid_field', ['requested_fpl_team_id']);
  }
  return value;
}

function readRequestText(value: unknown, field: string): string | null {
  if (value === null) return null;
  if (typeof value !== 'string') throw new InputError('invalid_field', [field]);
  const trimmed = value.trim();
  if (trimmed.length > MAX_REQUEST_TEXT) throw new InputError('invalid_field', [field]);
  return trimmed.length === 0 ? null : trimmed;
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
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return jsonError(c, 400, 'invalid_body');
    return value as Record<string, unknown>;
  } catch {
    return jsonError(c, 400, 'invalid_json');
  }
}

function storeFailure(c: AppContext, err: unknown): Response {
  if (err instanceof StoreError && err.code === 'not_found') return jsonError(c, 404, 'not_found');
  if (err instanceof StoreError && err.code === 'not_pending') return jsonError(c, 403, 'not_pending');
  if (err instanceof StoreError && err.code === 'league_exists') return jsonError(c, 409, 'league_exists');
  if (err instanceof StoreError && err.code === 'dispute_already_resolved') return jsonError(c, 409, 'dispute_already_resolved');
  console.error(err);
  return jsonError(c, 500, 'store_error');
}

function isoTimestamp(value: string | null | undefined): string | null {
  if (typeof value !== 'string' || value.trim() === '') return null;
  const parsed = new Date(value.trim());
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function jsonError(c: AppContext, status: 400 | 401 | 403 | 404 | 409 | 500, code: string, extra?: Record<string, unknown>): Response {
  return c.json({ error: code, ...extra }, status);
}
