export interface ApiEnv {
  PORT?: string;
  JWT_SECRET?: string;
  JWT_PUBLIC_KEY?: string;
  JWT_JWKS_URL?: string;
  JWT_ISSUER?: string;
  JWT_AUDIENCE?: string;
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
}

const NAMES = [
  'PORT',
  'JWT_SECRET',
  'JWT_PUBLIC_KEY',
  'JWT_JWKS_URL',
  'JWT_ISSUER',
  'JWT_AUDIENCE',
  'SUPABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY',
] as const;

type EnvName = (typeof NAMES)[number];

interface DenoLike {
  env?: { get?(name: string): string | undefined };
}

function firstString(...values: unknown[]): string | undefined {
  for (const value of values) {
    if (typeof value === 'string' && value.length > 0) return value;
  }
  return undefined;
}

/**
 * Resolve config from Worker/Edge bindings, then Deno.env, then process.env.
 * Core routes call this instead of reading a vendor global themselves.
 */
export function resolveEnv(bindings?: Partial<ApiEnv> | null): ApiEnv {
  const proc = typeof process !== 'undefined' && process.env ? process.env : {};
  const deno = (globalThis as { Deno?: DenoLike }).Deno;
  const out: ApiEnv = {};
  for (const name of NAMES) {
    const value = firstString(bindings?.[name], deno?.env?.get?.(name), proc[name as EnvName]);
    if (value !== undefined) out[name] = value;
  }
  return out;
}

/** Turn a one-line env PEM (`\n` escaped) into a real PEM. */
export function normalizePem(value: string): string {
  if (value.includes('\\n') && !value.includes('\n')) return value.replaceAll('\\n', '\n');
  return value;
}
