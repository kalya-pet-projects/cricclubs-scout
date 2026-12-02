import { app } from './app.ts';

/**
 * Portable entry.
 * Cloudflare Workers call this default export's `fetch`.
 * Supabase Edge Functions can serve the same `app.fetch`.
 * Node, Docker, Fly, and Render start `src/server.ts` instead.
 */
export default app;
