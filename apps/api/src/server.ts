import { serve } from '@hono/node-server';
import app from './index.ts';

const port = Number(process.env.PORT || 8787);
if (!Number.isInteger(port) || port <= 0 || port > 65535) {
  throw new Error('PORT must be an integer from 1 to 65535');
}

serve({ fetch: app.fetch, hostname: '0.0.0.0', port }, (info) => {
  console.log(`cricscout-api listening on ${info.port}`);
});
