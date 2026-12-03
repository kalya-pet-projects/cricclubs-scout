import { Hono, type Context } from 'hono';
import type { AppEnv } from '../app-env.ts';
import {
  dispatchIngestLeagueWorkflow,
  parseCricClubsLeagueUrl,
  verifyLeagueOnCricClubs,
} from '../cricket/leagues.ts';
import { resolveEnv } from '../env.ts';
import { publicLeague } from '../leagues/input.ts';
import type { AccessClaims, ScanRunRecord, ScanRunStatus } from '../types.ts';

const DEFAULT_GITHUB_REPO = 'kalya-pet-projects/cricclubs-scout';
const DEFAULT_INGEST_WORKFLOW = 'ingest-league.yml';

type AppContext = Context<AppEnv>;

export interface PublicLeagueRequest {
  id: string;
  status: ScanRunStatus;
  league_url: string;
  cc_code: string;
  cc_league_id: string | null;
  league_name: string;
  requested_at: string | null;
  started_at: string | null;
  finished_at: string | null;
  error: string | null;
}

export function formatLeagueRequest(run: ScanRunRecord): PublicLeagueRequest {
  const scope = run.scope ?? {};
  const ccCode = typeof scope.cc_code === 'string' ? scope.cc_code : '';
  const leagueUrl = typeof scope.league_url === 'string' ? scope.league_url : '';
  const ccLeagueId =
    typeof scope.cc_league_id === 'string' && scope.cc_league_id.length > 0 ? scope.cc_league_id : null;
  const leagueName =
    typeof scope.league_name === 'string' && scope.league_name.length > 0 ? scope.league_name : ccCode;
  const requestedAt = typeof scope.requested_at === 'string' ? scope.requested_at : null;
  const guardError =
    run.guard_report && typeof run.guard_report.error === 'string' ? run.guard_report.error : null;

  return {
    id: run.id,
    status: run.status,
    league_url: leagueUrl,
    cc_code: ccCode,
    cc_league_id: ccLeagueId,
    league_name: leagueName,
    requested_at: requestedAt,
    started_at: run.started_at,
    finished_at: run.finished_at,
    error: guardError,
  };
}

export interface CricketLeagueRoutesOptions {
  cricclubsFetch?: typeof fetch;
  githubFetch?: typeof fetch;
}

export function createCricketLeagueRoutes(options: CricketLeagueRoutesOptions = {}): Hono<AppEnv> {
  const routes = new Hono<AppEnv>();

  routes.get('/league-requests', async (c) => {
    const claims = approved(c);
    if (claims instanceof Response) return claims;
    try {
      const runs = await c.get('store').listUserLeagueRequests(claims.sub);
      return c.json({ requests: runs.map(formatLeagueRequest) });
    } catch (err) {
      console.error(err);
      return c.json({ error: 'store_error' }, 500);
    }
  });

  routes.post('/league-requests', async (c) => {
    const claims = approved(c);
    if (claims instanceof Response) return claims;

    const body = await readJsonObject(c);
    if (body instanceof Response) return body;

    const parsed = parseCricClubsLeagueUrl(body.league_url);
    if (!parsed) {
      return c.json(
        {
          error: 'invalid_league_url',
          message: 'Enter a valid CricClubs league URL (for example, https://cricclubs.com/DDCL).',
        },
        400,
      );
    }

    const rawName = typeof body.league_name === 'string' ? body.league_name.trim() : '';
    if (body.league_name !== undefined && typeof body.league_name !== 'string') {
      return c.json({ error: 'invalid_field', fields: ['league_name'] }, 400);
    }
    if (rawName.length > 120) {
      return c.json({ error: 'invalid_field', fields: ['league_name'] }, 400);
    }

    const store = c.get('store');
    const env = resolveEnv(c.env);

    try {
      const existing = await store.findLeagueByCodeOrId(parsed.ccCode, parsed.ccLeagueId);
      if (existing) {
        return c.json(
          {
            error: 'league_exists',
            message: `${existing.name} is already available in CricScout.`,
            existing_league: publicLeague(existing),
          },
          409,
        );
      }

      const activeRun = await store.findActiveLeagueScanRun(parsed.ccCode);
      if (activeRun) {
        return c.json(
          {
            error: 'scan_in_progress',
            message: `A scan for ${parsed.ccCode} is already ${activeRun.status}.`,
            request: formatLeagueRequest(activeRun),
          },
          409,
        );
      }

      const verification = await verifyLeagueOnCricClubs({
        leagueUrl: parsed.leagueUrl,
        fetchImpl: options.cricclubsFetch,
      });
      if (verification.status === 'not_found') {
        return c.json(
          {
            error: 'invalid_cricclubs_league',
            message: 'That CricClubs league page was not found. Check the URL and try again.',
          },
          422,
        );
      }
      if (verification.status === 'unavailable') {
        return c.json(
          {
            error: 'cricclubs_unavailable',
            message: 'Could not reach CricClubs to validate that league right now. Try again shortly.',
          },
          503,
        );
      }

      const leagueName = rawName || verification.suggestedName || parsed.ccCode;
      const requestedAt = new Date().toISOString();

      const token = env.GITHUB_TOKEN?.trim() ?? '';
      const repo = env.GITHUB_REPO?.trim() || DEFAULT_GITHUB_REPO;
      const workflow = env.GITHUB_INGEST_WORKFLOW?.trim() || DEFAULT_INGEST_WORKFLOW;

      if (!token) {
        return c.json(
          {
            error: 'dispatch_not_configured',
            message: 'League ingestion workflow dispatch is not configured on this server yet.',
          },
          503,
        );
      }

      const run = await store.createScanRun({
        trigger: 'self_serve_league',
        status: 'queued',
        scope: {
          league_url: parsed.leagueUrl,
          cc_code: parsed.ccCode,
          cc_league_id: parsed.ccLeagueId,
          league_name: leagueName,
          requested_by: claims.sub,
          requested_at: requestedAt,
        },
      });

      const dispatch = await dispatchIngestLeagueWorkflow({
        token,
        repo,
        workflow,
        inputs: {
          league_url: parsed.leagueUrl,
          league_code: parsed.ccCode,
          league_name: leagueName,
          scan_run_id: run.id,
        },
        fetchImpl: options.githubFetch,
      });

      if (!dispatch.ok) {
        const failed =
          (await store.updateScanRunStatus(run.id, 'failed', {
            error: 'workflow_dispatch_failed',
            status: dispatch.status,
            detail: dispatch.message,
          })) ?? run;
        return c.json(
          {
            error: 'dispatch_failed',
            message: 'Could not start the league ingest workflow right now. Try again shortly.',
            request: formatLeagueRequest(failed),
          },
          502,
        );
      }

      return c.json(
        {
          request: formatLeagueRequest(run),
          dispatched: true,
        },
        202,
      );
    } catch (err) {
      console.error(err);
      return c.json({ error: 'store_error' }, 500);
    }
  });

  return routes;
}

function approved(c: AppContext): AccessClaims | Response {
  const claims = c.get('claims');
  if (!claims) return c.json({ error: 'unauthorized' }, 401);
  if (claims.app_status !== 'approved') {
    return c.json({ error: 'account_not_approved', status: claims.app_status }, 403);
  }
  return claims;
}

async function readJsonObject(c: AppContext): Promise<Record<string, unknown> | Response> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    return c.json({ error: 'invalid_json' }, 400);
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return c.json({ error: 'invalid_json' }, 400);
  }
  return raw as Record<string, unknown>;
}
