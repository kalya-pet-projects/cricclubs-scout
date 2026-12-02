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

/**
 * Uncompressed P-256 SPKI always starts with this prefix: ecPublicKey
 * (1.2.840.10045.2.1) plus prime256v1 (1.2.840.10045.3.1.7). RSA SPKI does not.
 */
const P256_SPKI_PREFIX = 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgA';

function spkiAlg(pem: string): 'RS256' | 'ES256' {
  const body = pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  return body.startsWith(P256_SPKI_PREFIX) ? 'ES256' : 'RS256';
}

function spkiFor(pem: string): Promise<CryptoKey> {
  let key = spkiCache.get(pem);
  if (!key) {
    key = importSPKI(pem, spkiAlg(pem));
    spkiCache.set(pem, key);
  }
  return key;
}

function supabaseJwks(url: string): string {
  return `${url.replace(/\/$/, '')}/auth/v1/.well-known/jwks.json`;
}

const HMAC_ALGS = ['HS256'] as const;
const ASYMMETRIC_ALGS = ['RS256', 'ES256'] as const;

/**
 * Verify HS256 with the shared secret, or RS256/ES256 with an SPKI public key or JWKS.
 * The secret verifier pins algorithms to HS256 only.
 * The JWKS and SPKI verifier pins algorithms to RS256 and ES256 only.
 * `alg=none` is rejected, and the two verifiers never share a key.
 */
export function createJoseVerifier(env: ApiEnv): TokenVerifier {
  return async (token: string): Promise<AccessClaims> => {
    const header = decodeProtectedHeader(token);
    const options: JWTVerifyOptions = {};
    if (env.JWT_ISSUER) options.issuer = env.JWT_ISSUER;
    if (env.JWT_AUDIENCE) options.audience = env.JWT_AUDIENCE;

    if (header.alg === 'HS256') {
      if (!env.JWT_SECRET) throw new Error('missing jwt secret');
      options.algorithms = [...HMAC_ALGS];
      const { payload } = await jwtVerify(token, new TextEncoder().encode(env.JWT_SECRET), options);
      return parseClaims(payload);
    }

    if (header.alg === 'RS256' || header.alg === 'ES256') {
      options.algorithms = [...ASYMMETRIC_ALGS];
      const key = await asymmetricKey(env);
      const { payload } = await jwtVerify(token, key, options);
      return parseClaims(payload);
    }

    throw new Error('unsupported alg');
  };
}

async function asymmetricKey(env: ApiEnv): Promise<CryptoKey | ReturnType<typeof createRemoteJWKSet>> {
  if (env.JWT_JWKS_URL) return jwksFor(env.JWT_JWKS_URL);
  if (env.JWT_PUBLIC_KEY) return spkiFor(normalizePem(env.JWT_PUBLIC_KEY));
  if (env.SUPABASE_URL) return jwksFor(supabaseJwks(env.SUPABASE_URL));
  throw new Error('missing asymmetric key');
}
