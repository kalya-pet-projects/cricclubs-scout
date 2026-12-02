import type { ApiEnv } from '../env.ts';
import type { TokenVerifier } from '../auth/jwt.ts';
import { createJoseVerifier } from '../auth/jwt.ts';
import { InMemoryStore } from './memory.ts';
import { createSupabaseStoreFromEnv } from './supabase.ts';
import type { AppStore } from './types.ts';

export interface AppDeps {
  store: AppStore;
  verify: TokenVerifier;
}

const cache = new Map<string, AppDeps>();

export function createStoreFromEnv(env: ApiEnv): AppStore {
  if (env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY) {
    return createSupabaseStoreFromEnv(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY);
  }
  return new InMemoryStore();
}

export function createDepsFromEnv(env: ApiEnv): AppDeps {
  const key = [
    env.SUPABASE_URL ?? '',
    env.SUPABASE_SERVICE_ROLE_KEY ?? '',
    env.JWT_SECRET ?? '',
    env.JWT_PUBLIC_KEY ?? '',
    env.JWT_JWKS_URL ?? '',
    env.JWT_ISSUER ?? '',
    env.JWT_AUDIENCE ?? '',
  ].join('\n');
  const cached = cache.get(key);
  if (cached) return cached;
  const deps = { store: createStoreFromEnv(env), verify: createJoseVerifier(env) };
  cache.set(key, deps);
  return deps;
}

export function resetRuntimeDeps(): void {
  cache.clear();
}
