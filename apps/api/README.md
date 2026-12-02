# cricscout-api

Portable HTTP API for Cric Scout. The same Hono app runs on Node, Docker, Supabase Edge Functions, and Cloudflare Workers.

`src/index.ts` and `src/server.ts` stay free of Cloudflare imports. The Workers entry is `src/worker.ts`.

## Node and Docker

Copy `.env.example` to `.env`. The process reads `JWT_SECRET`, `JWT_JWKS_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and optional `CORS_ORIGINS`.

```bash
npm ci
npm run dev    # http://localhost:8787
npm test
npm run build && npm start
```

Docker uses `src/server.ts` (`node dist/server.js`) and does not start the Worker.

## Cloudflare Workers

One Worker serves both apps on the same origin:

| Path | Handler |
| --- | --- |
| `/api/*`, `/health` | This API (`src/worker.ts` → Hono) |
| everything else | `apps/web` static build (`assets.directory`: `../web/dist`) |

`not_found_handling` is `single-page-application`, so client-side routes fall back to `index.html`. `run_worker_first` is only `/api/*` and `/health`, so those requests hit the API before the asset layer. If a non-API request still reaches the Worker and the `ASSETS` binding is present, the Worker forwards it with `env.ASSETS.fetch(request)`.

| Worker | Wrangler target | Name |
| --- | --- | --- |
| Beta | `npx wrangler deploy --env=` | `cricscout-beta` |
| Production | `npx wrangler deploy --env production` | `cricscout-prod` |

`compatibility_date` is `2026-12-02`. `nodejs_compat` is on because `jose` and `@supabase/supabase-js` use Node built-ins.

### Worker bindings

`src/worker.ts` copies Worker bindings into the env `createApp` already understands:

| Worker binding | Portable env |
| --- | --- |
| `SUPABASE_URL` | `SUPABASE_URL` |
| `SUPABASE_SERVICE_ROLE_KEY` | `SUPABASE_SERVICE_ROLE_KEY` |
| `SUPABASE_JWT_SECRET` | `JWT_SECRET` |
| `SUPABASE_JWKS_URL` | `JWT_JWKS_URL` |
| `CORS_ORIGINS` | `CORS_ORIGINS` |
| `ASSETS` | static asset fetcher (not passed into Hono) |

`SUPABASE_JWKS_URL` is optional. When it is unset and `SUPABASE_URL` is set, RS256 uses `$SUPABASE_URL/auth/v1/.well-known/jwks.json`. Set `SUPABASE_JWT_SECRET` when the project signs access tokens with HS256.

Same-origin browser calls to `/api/...` do not need CORS. Set `CORS_ORIGINS` only for extra browser origins (comma-separated). An empty value uses `http://localhost:5173`.

Secrets stay out of `wrangler.jsonc`. From `apps/api`:

```bash
npx wrangler secret put SUPABASE_URL
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
npx wrangler secret put SUPABASE_JWT_SECRET
```

Optional:

```bash
npx wrangler secret put SUPABASE_JWKS_URL
npx wrangler secret put CORS_ORIGINS
```

Production is a separate Worker. Repeat each command with `--env production`:

```bash
npx wrangler secret put SUPABASE_URL --env production
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY --env production
npx wrangler secret put SUPABASE_JWT_SECRET --env production
npx wrangler secret put SUPABASE_JWKS_URL --env production
npx wrangler secret put CORS_ORIGINS --env production
```

`wrangler secret put` reads the value from the prompt. Do not pass secret values as command arguments, and do not commit `.env` or `.dev.vars`.

### Build and deploy

Build the web app first so `../web/dist` exists. For the Workers deployment, leave `VITE_API_BASE_URL` empty or unset so the client calls relative `/api/...` (see `apps/web/.env.example`).

```bash
cd apps/web && npm ci && npm run build
cd ../api && npm ci
npm run check:worker   # dry-run for the top-level Worker, then --env production
npx wrangler deploy --env=
npx wrangler deploy --env production
```

Pass `--env=` (an empty value) for the top-level `cricscout-beta` Worker. Wrangler warns if you omit `--env` while `env.production` exists. `npm run build:worker` is that beta dry-run (`wrangler deploy --dry-run --env= --outdir dist-worker`). `dist-worker/` and `.wrangler/` are gitignored.

Logs and traces are enabled in both the top-level and production config.
