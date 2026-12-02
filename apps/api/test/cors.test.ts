import assert from 'node:assert/strict';
import test from 'node:test';
import { SEEDED_PERIODS, auth, claims, createFixture, dossierEtag, seedWorld } from '../testing/fixture.ts';
import { parseCorsOrigins } from '../src/env.ts';

const DOSSIER = '/api/teams/dabangg/dossier';

function preflight(origin: string, env?: { CORS_ORIGINS?: string }) {
  const { app } = createFixture();
  return app.request(
    DOSSIER,
    {
      method: 'OPTIONS',
      headers: {
        Origin: origin,
        'Access-Control-Request-Method': 'GET',
        'Access-Control-Request-Headers': 'Authorization, Content-Type, If-None-Match',
      },
    },
    env,
  );
}

function allowedHeader(res: Response, name: string): string[] {
  return (res.headers.get(name) ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

test('parseCorsOrigins trims a comma-separated list and defaults when unset', () => {
  assert.deepEqual(parseCorsOrigins(undefined), ['http://localhost:5173']);
  assert.deepEqual(parseCorsOrigins(''), ['http://localhost:5173']);
  assert.deepEqual(parseCorsOrigins('   '), ['http://localhost:5173']);
  assert.deepEqual(parseCorsOrigins(' https://scout.example , https://beta.example '), [
    'https://scout.example',
    'https://beta.example',
  ]);
});

test('default CORS preflight allows the Vite origin without Authorization', async () => {
  const res = await preflight('http://localhost:5173');
  assert.equal(res.status, 204);
  assert.equal(res.headers.get('access-control-allow-origin'), 'http://localhost:5173');
  const headers = allowedHeader(res, 'access-control-allow-headers');
  assert.ok(headers.includes('Authorization'));
  assert.ok(headers.includes('Content-Type'));
  assert.ok(headers.includes('If-None-Match'));
  const methods = allowedHeader(res, 'access-control-allow-methods');
  for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
    assert.ok(methods.includes(method), method);
  }
  assert.equal(res.headers.get('access-control-max-age'), '600');
  assert.equal(res.headers.get('access-control-allow-credentials'), null);
});

test('CORS_ORIGINS allows each listed origin and omits an unlisted one', async () => {
  const env = { CORS_ORIGINS: ' https://scout.example , https://beta.example ' };
  const scout = await preflight('https://scout.example', env);
  assert.equal(scout.status, 204);
  assert.equal(scout.headers.get('access-control-allow-origin'), 'https://scout.example');

  const beta = await preflight('https://beta.example', env);
  assert.equal(beta.status, 204);
  assert.equal(beta.headers.get('access-control-allow-origin'), 'https://beta.example');

  const evil = await preflight('https://evil.example', env);
  assert.equal(evil.status, 204);
  assert.equal(evil.headers.get('access-control-allow-origin'), null);
});

test('GET dossier exposes ETag to the allowed browser origin', async () => {
  const fx = createFixture();
  seedWorld(fx.store);
  const token = fx.token('tagged', claims({ sub: 'player-1', tagged_team_ids: ['dabangg'] }));
  const res = await fx.app.request(DOSSIER, {
    headers: { ...auth(token), Origin: 'http://localhost:5173' },
  });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('etag'), dossierEtag(4, 'dabangg', 'last5', 'self', SEEDED_PERIODS));
  assert.equal(res.headers.get('access-control-allow-origin'), 'http://localhost:5173');
  assert.ok(allowedHeader(res, 'access-control-expose-headers').includes('ETag'));
});
