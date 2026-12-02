import { app } from './app.ts';

/**
 * Portable Hono app.
 * Cloudflare Workers mount this from `src/worker.ts`.
 * Supabase Edge Functions can serve the same `app.fetch`.
 * Node, Docker, Fly, and Render start `src/server.ts`.
 */
export default app;
