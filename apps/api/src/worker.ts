import type { ExecutionContext } from 'hono';
import app from './index.ts';
import type { ApiEnv } from './env.ts';

/**
 * Cloudflare Workers entry.
 * `/api/*` and `/health` run on the portable Hono app.
 * Any other request that reaches this handler is served from the ASSETS binding
 * (the `apps/web` build). Node and Docker start `server.ts` and do not import this file.
 */

export interface AssetBinding {
  fetch(request: Request): Promise<Response>;
}

/**
 * Worker bindings. Secret values are set with `wrangler secret put` and are not
 * in wrangler.jsonc. `ASSETS` comes from the static assets config.
 */
export interface WorkerBindings {
  ASSETS?: AssetBinding;
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  /** Mapped to `JWT_SECRET` on the portable app. */
  SUPABASE_JWT_SECRET?: string;
  /** Mapped to `JWT_JWKS_URL` when set. Otherwise the app derives JWKS from `SUPABASE_URL`. */
  SUPABASE_JWKS_URL?: string;
  CORS_ORIGINS?: string;
  JWT_SECRET?: string;
  JWT_PUBLIC_KEY?: string;
  JWT_JWKS_URL?: string;
  JWT_ISSUER?: string;
  JWT_AUDIENCE?: string;
  GITHUB_TOKEN?: string;
  GITHUB_REPO?: string;
  GITHUB_INGEST_WORKFLOW?: string;
}

function configured(value: string | undefined): string | undefined {
  if (typeof value !== 'string' || value.length === 0) return undefined;
  return value;
}

/** Map Worker secret names onto the env the portable Hono app already reads. */
export function workerBindingsToApiEnv(env: WorkerBindings): ApiEnv {
  const api: ApiEnv = {};
  const cors = configured(env.CORS_ORIGINS);
  const supabaseUrl = configured(env.SUPABASE_URL);
  const serviceRole = configured(env.SUPABASE_SERVICE_ROLE_KEY);
  const jwtSecret = configured(env.SUPABASE_JWT_SECRET) ?? configured(env.JWT_SECRET);
  const jwks = configured(env.SUPABASE_JWKS_URL) ?? configured(env.JWT_JWKS_URL);
  const publicKey = configured(env.JWT_PUBLIC_KEY);
  const issuer = configured(env.JWT_ISSUER);
  const audience = configured(env.JWT_AUDIENCE);
  const githubToken = configured(env.GITHUB_TOKEN);
  const githubRepo = configured(env.GITHUB_REPO);
  const githubIngestWorkflow = configured(env.GITHUB_INGEST_WORKFLOW);
  if (cors) api.CORS_ORIGINS = cors;
  if (supabaseUrl) api.SUPABASE_URL = supabaseUrl;
  if (serviceRole) api.SUPABASE_SERVICE_ROLE_KEY = serviceRole;
  if (jwtSecret) api.JWT_SECRET = jwtSecret;
  if (jwks) api.JWT_JWKS_URL = jwks;
  if (publicKey) api.JWT_PUBLIC_KEY = publicKey;
  if (issuer) api.JWT_ISSUER = issuer;
  if (audience) api.JWT_AUDIENCE = audience;
  if (githubToken) api.GITHUB_TOKEN = githubToken;
  if (githubRepo) api.GITHUB_REPO = githubRepo;
  if (githubIngestWorkflow) api.GITHUB_INGEST_WORKFLOW = githubIngestWorkflow;
  return api;
}

export function isWorkerApiPath(pathname: string): boolean {
  return pathname === '/health' || pathname === '/api' || pathname.startsWith('/api/');
}

const worker = {
  async fetch(request: Request, env: WorkerBindings = {}, ctx?: ExecutionContext): Promise<Response> {
    if (isWorkerApiPath(new URL(request.url).pathname)) {
      return app.fetch(request, workerBindingsToApiEnv(env), ctx);
    }
    if (env.ASSETS) return env.ASSETS.fetch(request);
    return new Response('Not Found', {
      status: 404,
      headers: { 'content-type': 'text/plain; charset=utf-8' },
    });
  },
};

export default worker;
