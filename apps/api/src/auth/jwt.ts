import { createRemoteJWKSet, decodeProtectedHeader, importSPKI, jwtVerify, type JWTVerifyOptions } from 'jose';
import { normalizePem, type ApiEnv } from '../env.ts';
import type { AccessClaims } from '../types.ts';
import { parseClaims } from './claims.ts';

export type TokenVerifier = (token: string) => Promise<AccessClaims>;

const jwksCache = new Map<string, ReturnType<typeof createRemoteJWKSet>>();
const spkiCache = new Map<string, Promise<CryptoKey>>();

function jwksFor(url: string): ReturnType<typeof createRemoteJWKSet> {
  let set = jwksCache.get(url);
  if (!set) {
    set = createRemoteJWKSet(new URL(url));
    jwksCache.set(url, set);
  }
  return set;
}

function spkiFor(pem: string): Promise<CryptoKey> {
  let key = spkiCache.get(pem);
  if (!key) {
    key = importSPKI(pem, 'RS256');
    spkiCache.set(pem, key);
  }
  return key;
}

function supabaseJwks(url: string): string {
  return `${url.replace(/\/$/, '')}/auth/v1/.well-known/jwks.json`;
}

/**
 * Verify HS256 (shared secret) or RS256 (SPKI PEM or JWKS).
 * Algorithm is taken from the token header and pinned again in jwtVerify,
 * so `alg=none` and HMAC/RSA confusion are rejected.
 */
export function createJoseVerifier(env: ApiEnv): TokenVerifier {
  return async (token: string): Promise<AccessClaims> => {
    const header = decodeProtectedHeader(token);
    const options: JWTVerifyOptions = {};
    if (env.JWT_ISSUER) options.issuer = env.JWT_ISSUER;
    if (env.JWT_AUDIENCE) options.audience = env.JWT_AUDIENCE;

    if (header.alg === 'HS256') {
      if (!env.JWT_SECRET) throw new Error('missing jwt secret');
      options.algorithms = ['HS256'];
      const { payload } = await jwtVerify(token, new TextEncoder().encode(env.JWT_SECRET), options);
      return parseClaims(payload);
    }

    if (header.alg === 'RS256') {
      options.algorithms = ['RS256'];
      const key = await rs256Key(env);
      const { payload } = await jwtVerify(token, key, options);
      return parseClaims(payload);
    }

    throw new Error('unsupported alg');
  };
}

async function rs256Key(env: ApiEnv): Promise<CryptoKey | ReturnType<typeof createRemoteJWKSet>> {
  if (env.JWT_JWKS_URL) return jwksFor(env.JWT_JWKS_URL);
  if (env.JWT_PUBLIC_KEY) return spkiFor(normalizePem(env.JWT_PUBLIC_KEY));
  if (env.SUPABASE_URL) return jwksFor(supabaseJwks(env.SUPABASE_URL));
  throw new Error('missing rs256 key');
}
