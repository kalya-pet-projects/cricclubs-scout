import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { SignJWT } from 'jose';
import worker, { isWorkerApiPath, workerBindingsToApiEnv, type WorkerBindings } from '../src/worker.ts';

const SECRET = 'test-secret-test-secret-test-secret';

function assetBinding(body: string): { env: WorkerBindings; seen: string[] } {
  const seen: string[] = [];
  return {
    seen,
    env: {
      ASSETS: {
        fetch: async (request: Request) => {
          seen.push(new URL(request.url).pathname);
          return new Response(body, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } });
        },
      },
    },
  };
}

test('isWorkerApiPath selects /health and /api/* only', () => {
  assert.equal(isWorkerApiPath('/health'), true);
  assert.equal(isWorkerApiPath('/api'), true);
  assert.equal(isWorkerApiPath('/api/me'), true);
  assert.equal(isWorkerApiPath('/api/teams/falcons/dossier'), true);
  assert.equal(isWorkerApiPath('/healthcare'), false);
  assert.equal(isWorkerApiPath('/'), false);
  assert.equal(isWorkerApiPath('/index.html'), false);
  assert.equal(isWorkerApiPath('/assets/index.js'), false);
});

test('worker bindings map onto the portable app env', () => {
  assert.deepEqual(
    workerBindingsToApiEnv({
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'service-role',
      SUPABASE_JWT_SECRET: 'jwt-secret',
      SUPABASE_JWKS_URL: 'https://example.supabase.co/auth/v1/.well-known/jwks.json',
      CORS_ORIGINS: 'https://scout.example',
      ASSETS: { fetch: async () => new Response('') },
    }),
    {
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'service-role',
      JWT_SECRET: 'jwt-secret',
      JWT_JWKS_URL: 'https://example.supabase.co/auth/v1/.well-known/jwks.json',
      CORS_ORIGINS: 'https://scout.example',
    },
  );
  assert.deepEqual(workerBindingsToApiEnv({ JWT_SECRET: 'from-node-name' }), { JWT_SECRET: 'from-node-name' });
  assert.deepEqual(workerBindingsToApiEnv({ SUPABASE_JWT_SECRET: 'worker', JWT_SECRET: 'node' }), { JWT_SECRET: 'worker' });
});

test('/health and /api/* go through Hono and do not call ASSETS', async () => {
  const { env, seen } = assetBinding('<html></html>');
  const health = await worker.fetch(new Request('https://cricscout.test/health'), env);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { ok: true, service: 'cricscout-api' });

  const me = await worker.fetch(new Request('https://cricscout.test/api/me'), env);
  assert.equal(me.status, 401);
  const leagues = await worker.fetch(new Request('https://cricscout.test/api/leagues'), env);
  assert.equal(leagues.status, 200);
  assert.deepEqual(await leagues.json(), { leagues: [] });
  assert.deepEqual(seen, []);
});

test('non-API requests fall back to env.ASSETS.fetch', async () => {
  const { env, seen } = assetBinding('<!doctype html>');
  const res = await worker.fetch(new Request('https://cricscout.test/scouting'), env);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'text/html; charset=utf-8');
  assert.equal(await res.text(), '<!doctype html>');
  assert.deepEqual(seen, ['/scouting']);

  const home = await worker.fetch(new Request('https://cricscout.test/'), env);
  assert.equal(home.status, 200);
  assert.deepEqual(seen, ['/scouting', '/']);
});

test('a non-API request without ASSETS is a 404', async () => {
  const res = await worker.fetch(new Request('https://cricscout.test/'), {});
  assert.equal(res.status, 404);
  assert.equal(await res.text(), 'Not Found');
});

test('SUPABASE_JWT_SECRET authorizes /api/me through the worker', async () => {
  const token = await new SignJWT({
    app_status: 'approved',
    app_role: 'player',
    grants: [],
    tagged_team_ids: [],
    mv: 1,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject('player-1')
    .setIssuedAt()
    .setExpirationTime('10m')
    .sign(new TextEncoder().encode(SECRET));

  const res = await worker.fetch(
    new Request('https://cricscout.test/api/me', { headers: { Authorization: `Bearer ${token}` } }),
    { SUPABASE_JWT_SECRET: SECRET },
  );
  assert.equal(res.status, 200);
  const body = (await res.json()) as { id: string; status: string };
  assert.equal(body.id, 'player-1');
  assert.equal(body.status, 'approved');
});

test('CORS_ORIGINS from the Worker binding is applied to /api preflight', async () => {
  const res = await worker.fetch(
    new Request('https://cricscout.test/api/me', {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://scout.example',
        'Access-Control-Request-Method': 'GET',
        'Access-Control-Request-Headers': 'Authorization',
      },
    }),
    { CORS_ORIGINS: 'https://scout.example' },
  );
  assert.equal(res.status, 204);
  assert.equal(res.headers.get('access-control-allow-origin'), 'https://scout.example');
});

test('wrangler.jsonc publishes one Worker for the web build and the API', () => {
  const raw = readFileSync(join(import.meta.dirname, '../wrangler.jsonc'), 'utf8');
  const stripped = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const config = JSON.parse(stripped) as {
    name: string;
    main: string;
    compatibility_date: string;
    compatibility_flags: string[];
    assets: {
      directory: string;
      binding: string;
      not_found_handling: string;
      run_worker_first: string[];
    };
    env: {
      production: {
        name: string;
        assets: { directory: string; binding: string; not_found_handling: string; run_worker_first: string[] };
      };
    };
  };
  assert.equal(config.name, 'cricscout-beta');
  assert.equal(config.main, 'src/worker.ts');
  assert.equal(config.compatibility_date, '2026-12-02');
  assert.ok(config.compatibility_flags.includes('nodejs_compat'));
  assert.equal(config.assets.directory, '../web/dist');
  assert.equal(config.assets.binding, 'ASSETS');
  assert.equal(config.assets.not_found_handling, 'single-page-application');
  assert.deepEqual(config.assets.run_worker_first, ['/api/*', '/health']);
  assert.equal(config.env.production.name, 'cricscout-prod');
  assert.deepEqual(config.env.production.assets, config.assets);
  assert.doesNotMatch(raw, /service_role/i);
  assert.doesNotMatch(raw, /eyJ[A-Za-z0-9_-]{10,}/);
});
