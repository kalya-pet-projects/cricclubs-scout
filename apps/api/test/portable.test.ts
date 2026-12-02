import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import app from '../src/index.ts';

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sourceFiles(path));
    else if (entry.name.endsWith('.ts')) out.push(path);
  }
  return out;
}

test('core sources do not import a vendor runtime', () => {
  const root = join(import.meta.dirname, '../src');
  const files = sourceFiles(root);
  const banned = [/from ['"]@hono\/node-server['"]/, /from ['"]node:/, /from ['"]cloudflare:/, /\bwaitUntil\b/, /\bcaches\b/];
  for (const file of files) {
    if (file.endsWith(`${join('src', 'server.ts')}`)) continue;
    const text = readFileSync(file, 'utf8');
    for (const pattern of banned) {
      assert.equal(pattern.test(text), false, `${file} matches ${pattern}`);
    }
  }
  const index = readFileSync(join(root, 'index.ts'), 'utf8');
  const server = readFileSync(join(root, 'server.ts'), 'utf8');
  const worker = readFileSync(join(root, 'worker.ts'), 'utf8');
  assert.match(index, /export default app/);
  assert.match(server, /@hono\/node-server/);
  assert.doesNotMatch(index, /Deno\.serve/);
  assert.doesNotMatch(index, /\bASSETS\b/);
  assert.doesNotMatch(server, /\bASSETS\b/);
  assert.match(worker, /\bASSETS\b/);
  assert.doesNotMatch(server, /from ['"]\.\/worker\.ts['"]/);
});

test('the worker entry answers /health', async () => {
  const res = await app.request('/health');
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, service: 'cricscout-api' });
});
