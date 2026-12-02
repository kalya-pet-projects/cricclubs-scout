import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { exportJWK, exportSPKI, generateKeyPair, SignJWT } from 'jose';
import { createApp } from '../src/app.ts';
import { parseClaims } from '../src/auth/claims.ts';
import { createJoseVerifier } from '../src/auth/jwt.ts';
import { InMemoryStore } from '../src/store/memory.ts';
import type { AccessClaims } from '../src/types.ts';
import { SEEDED_PERIODS, auth, claims, dossierEtag, dualSnapshot, seedWorld } from '../testing/fixture.ts';

const SECRET = 'test-secret-test-secret-test-secret';

async function sign(value: AccessClaims, secret = SECRET, alg: 'HS256' = 'HS256', extra?: { issuer?: string; audience?: string; exp?: string }): Promise<string> {
  let builder = new SignJWT({
    app_status: value.app_status,
    app_role: value.app_role,
    grants: value.grants,
    tagged_team_ids: value.tagged_team_ids,
    mv: value.mv,
  })
    .setProtectedHeader({ alg })
    .setSubject(value.sub)
    .setIssuedAt()
    .setExpirationTime(extra?.exp ?? '10m');
  if (extra?.issuer) builder = builder.setIssuer(extra.issuer);
  if (extra?.audience) builder = builder.setAudience(extra.audience);
  return builder.sign(new TextEncoder().encode(secret));
}

function listen(server: Server): Promise<number> {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve((server.address() as AddressInfo).port);
    });
  });
}

test('HS256 verifier enforces R13 claims through the HTTP app', async () => {
  const store = new InMemoryStore();
  seedWorld(store);
  const verify = createJoseVerifier({ JWT_SECRET: SECRET });
  const app = createApp({ store, verify });
  const tagged = claims({ sub: 'player-1', tagged_team_ids: ['dabangg'] });
  const token = await sign(tagged);
  const res = await app.request('/api/teams/dabangg/dossier?view=opponent', { headers: auth(token) });
  assert.equal(res.status, 200);
  const body = (await res.json()) as { view: string; our_strength?: string; how_to_beat_them?: string };
  assert.equal(body.view, 'self');
  assert.equal(body.our_strength, 'SELF_ONLY_our_strength');
  assert.equal(body.how_to_beat_them, undefined);
  assert.equal(res.headers.get('etag'), dossierEtag(4, 'dabangg', 'last5', 'self', SEEDED_PERIODS));
});

test('rejects a bad signature, an expired token, alg none, and incomplete claims', async () => {
  const store = new InMemoryStore();
  seedWorld(store);
  const app = createApp({ store, verify: createJoseVerifier({ JWT_SECRET: SECRET, JWT_ISSUER: 'cricscout', JWT_AUDIENCE: 'cricscout-api' }) });
  const value = claims({ sub: 'player-1', tagged_team_ids: ['dabangg'] });

  const wrong = await sign(value, 'another-secret-another-secret-xxxx');
  const expired = await sign(value, SECRET, 'HS256', { exp: '-1m', issuer: 'cricscout', audience: 'cricscout-api' });
  const wrongIss = await sign(value, SECRET, 'HS256', { issuer: 'other', audience: 'cricscout-api' });
  const ok = await sign(value, SECRET, 'HS256', { issuer: 'cricscout', audience: 'cricscout-api' });
  const none = `${Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url')}.${Buffer.from(JSON.stringify({ sub: 'player-1', app_status: 'approved', app_role: 'admin', grants: [], tagged_team_ids: ['dabangg'], mv: 1 })).toString('base64url')}.`;
  const incomplete = await new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).setSubject('player-1').setIssuedAt().setExpirationTime('10m').sign(new TextEncoder().encode(SECRET));

  for (const token of [wrong, expired, wrongIss, none, incomplete]) {
    const res = await app.request('/api/teams/dabangg/dossier', { headers: auth(token) });
    assert.equal(res.status, 401);
    assert.deepEqual(await res.json(), { error: 'unauthorized' });
  }

  const res = await app.request('/api/me', { headers: auth(ok) });
  assert.equal(res.status, 200);
  assert.equal(((await res.json()) as { id: string }).id, 'player-1');
});

test('RS256 SPKI and JWKS both verify', async () => {
  const { publicKey, privateKey } = await generateKeyPair('RS256', { extractable: true });
  const pem = await exportSPKI(publicKey);
  const value = claims({ sub: 'player-2', grants: [{ league: 'srca', team: '', scope: 'league' }] });
  const token = await new SignJWT({
    app_status: value.app_status,
    app_role: value.app_role,
    grants: value.grants,
    tagged_team_ids: value.tagged_team_ids,
    mv: value.mv,
  })
    .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
    .setSubject(value.sub)
    .setIssuedAt()
    .setExpirationTime('10m')
    .sign(privateKey);

  const store = new InMemoryStore();
  seedWorld(store);
  store.putSnapshot(dualSnapshot('dabangg'));
  const pemApp = createApp({ store, verify: createJoseVerifier({ JWT_PUBLIC_KEY: pem }) });
  const pemRes = await pemApp.request('/api/teams/dabangg/dossier?view=self', { headers: auth(token) });
  assert.equal(pemRes.status, 200);
  assert.equal(((await pemRes.json()) as { view: string }).view, 'opponent');

  const jwk = await exportJWK(publicKey);
  jwk.alg = 'RS256';
  jwk.use = 'sig';
  jwk.kid = 'test-key';
  const server = createServer((_req, res) => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ keys: [jwk] }));
  });
  const port = await listen(server);
  try {
    const jwksApp = createApp({
      store,
      verify: createJoseVerifier({ JWT_JWKS_URL: `http://127.0.0.1:${port}/.well-known/jwks.json` }),
    });
    const jwksRes = await jwksApp.request('/api/teams/goodfellas/dossier', { headers: auth(token) });
    assert.equal(jwksRes.status, 200);
    assert.equal(((await jwksRes.json()) as { view: string }).view, 'opponent');
  } finally {
    await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve(undefined))));
  }
});

test('parseClaims fails closed on a widened scope', () => {
  assert.throws(() => parseClaims({ sub: 'u', app_status: 'approved', app_role: 'player', grants: [{ league: 'srca', team: '', scope: 'everyone' }], tagged_team_ids: [], mv: 1 }));
  assert.throws(() => parseClaims({ sub: 'u', app_status: 'approved', app_role: 'coach', grants: [], tagged_team_ids: [], mv: 1 }));
});

function claimPayload(value: AccessClaims): Record<string, unknown> {
  return {
    app_status: value.app_status,
    app_role: value.app_role,
    grants: value.grants,
    tagged_team_ids: value.tagged_team_ids,
    mv: value.mv,
  };
}

function unsignedToken(payload: Record<string, unknown>, alg = 'none'): string {
  const header = Buffer.from(JSON.stringify({ alg, typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${header}.${body}.`;
}

test('ES256 SPKI and JWKS both verify', async () => {
  const { publicKey, privateKey } = await generateKeyPair('ES256', { extractable: true });
  const pem = await exportSPKI(publicKey);
  const value = claims({ sub: 'player-es', tagged_team_ids: ['dabangg'] });
  const token = await new SignJWT(claimPayload(value))
    .setProtectedHeader({ alg: 'ES256', kid: 'es256-test' })
    .setSubject(value.sub)
    .setIssuedAt()
    .setExpirationTime('10m')
    .sign(privateKey);

  const store = new InMemoryStore();
  seedWorld(store);
  const pemApp = createApp({ store, verify: createJoseVerifier({ JWT_PUBLIC_KEY: pem }) });
  const pemRes = await pemApp.request('/api/teams/dabangg/dossier', { headers: auth(token) });
  assert.equal(pemRes.status, 200);
  assert.equal(((await pemRes.json()) as { view: string }).view, 'self');

  const jwk = await exportJWK(publicKey);
  jwk.alg = 'ES256';
  jwk.use = 'sig';
  jwk.kid = 'es256-test';
  const server = createServer((_req, res) => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ keys: [jwk] }));
  });
  const port = await listen(server);
  try {
    const jwksApp = createApp({
      store,
      verify: createJoseVerifier({ JWT_JWKS_URL: `http://127.0.0.1:${port}/.well-known/jwks.json` }),
    });
    const jwksRes = await jwksApp.request('/api/teams/dabangg/dossier', { headers: auth(token) });
    assert.equal(jwksRes.status, 200);
    assert.equal(((await jwksRes.json()) as { view: string }).view, 'self');
  } finally {
    await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve(undefined))));
  }
});

test('HS256 and ES256 verifiers reject each other and alg none', async () => {
  const { publicKey, privateKey } = await generateKeyPair('ES256', { extractable: true });
  const pem = await exportSPKI(publicKey);
  const value = claims({ sub: 'player-es', tagged_team_ids: ['dabangg'] });
  const esToken = await new SignJWT(claimPayload(value))
    .setProtectedHeader({ alg: 'ES256', kid: 'es256-test' })
    .setSubject(value.sub)
    .setIssuedAt()
    .setExpirationTime('10m')
    .sign(privateKey);
  const hsToken = await sign(value);
  const confused = await sign(value, pem);
  const none = unsignedToken({ ...claimPayload(value), sub: value.sub });

  const store = new InMemoryStore();
  seedWorld(store);
  const hmacApp = createApp({ store, verify: createJoseVerifier({ JWT_SECRET: SECRET }) });
  const spkiApp = createApp({ store, verify: createJoseVerifier({ JWT_PUBLIC_KEY: pem }) });

  for (const token of [esToken, none]) {
    const res = await hmacApp.request('/api/teams/dabangg/dossier', { headers: auth(token) });
    assert.equal(res.status, 401);
    assert.deepEqual(await res.json(), { error: 'unauthorized' });
  }

  for (const token of [hsToken, confused, none]) {
    const res = await spkiApp.request('/api/teams/dabangg/dossier', { headers: auth(token) });
    assert.equal(res.status, 401);
    assert.deepEqual(await res.json(), { error: 'unauthorized' });
  }

  const jwk = await exportJWK(publicKey);
  jwk.alg = 'ES256';
  jwk.use = 'sig';
  jwk.kid = 'es256-test';
  const hmacJwk = {
    kty: 'oct',
    k: Buffer.from(SECRET).toString('base64url'),
    alg: 'HS256',
    use: 'sig',
    kid: 'hmac-test',
  };
  const hsAgainstJwks = await new SignJWT(claimPayload(value))
    .setProtectedHeader({ alg: 'HS256', kid: 'hmac-test' })
    .setSubject(value.sub)
    .setIssuedAt()
    .setExpirationTime('10m')
    .sign(new TextEncoder().encode(SECRET));
  const server = createServer((_req, res) => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ keys: [jwk, hmacJwk] }));
  });
  const port = await listen(server);
  try {
    const jwksApp = createApp({
      store,
      verify: createJoseVerifier({ JWT_JWKS_URL: `http://127.0.0.1:${port}/.well-known/jwks.json` }),
    });
    for (const token of [hsToken, hsAgainstJwks, confused, none]) {
      const res = await jwksApp.request('/api/teams/dabangg/dossier', { headers: auth(token) });
      assert.equal(res.status, 401);
      assert.deepEqual(await res.json(), { error: 'unauthorized' });
    }
    const ok = await jwksApp.request('/api/teams/dabangg/dossier', { headers: auth(esToken) });
    assert.equal(ok.status, 200);
  } finally {
    await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve(undefined))));
  }
});
