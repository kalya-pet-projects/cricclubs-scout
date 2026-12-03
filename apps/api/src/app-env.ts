import type { TokenVerifier } from './auth/jwt.ts';
import type { ApiEnv } from './env.ts';
import type { AppStore } from './store/types.ts';
import type { AccessClaims } from './types.ts';

export type AppEnv = {
  Bindings: ApiEnv;
  Variables: {
    claims?: AccessClaims;
    store: AppStore;
    verify: TokenVerifier;
  };
};
