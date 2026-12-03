import { createApp } from '../src/app.ts';
import type { TokenVerifier } from '../src/auth/jwt.ts';
import type { FplClient } from '../src/fpl/client.ts';
import { dossierCacheKey, quotedEtag } from '../src/dossier/headers.ts';
import { InMemoryStore } from '../src/store/memory.ts';
import type { AccessClaims, DossierPayload, DossierSnapshot, DossierView, UserRecord } from '../src/types.ts';

export const MARKER = {
  strength: 'SELF_ONLY_our_strength',
  weakness: 'SELF_ONLY_our_weakness',
  prepare: 'SELF_ONLY_prepare_next_match',
  beat: 'OPPONENT_ONLY_how_to_beat_them',
};

export function claims(partial: Partial<AccessClaims> & Pick<AccessClaims, 'sub'>): AccessClaims {
  return {
    app_status: 'approved',
    app_role: 'player',
    grants: [],
    tagged_team_ids: [],
    mv: 1,
    ...partial,
  };
}

export function user(partial: Partial<UserRecord> & Pick<UserRecord, 'id'>): UserRecord {
  return {
    status: 'pending',
    role: 'player',
    grants: [],
    tagged_team_ids: [],
    membership_version: 1,
    requested_name: null,
    requested_league: null,
    requested_team: null,
    requested_fpl_team_id: null,
    ...partial,
  };
}

export function dualSnapshot(teamId: string, period = 'last5', version = 4): DossierSnapshot {
  const payload: DossierPayload = {
    overview: { team_id: teamId, period },
    players: [{ name: 'Batter' }],
    player_stats: { batting: [{ name: 'Batter', runs: 40 }] },
    results: [{ id: 'm1', result: 'W' }],
    grounds: ['Ground A'],
    our_strength: MARKER.strength,
    our_weakness: MARKER.weakness,
    prepare_next_match: MARKER.prepare,
    how_to_beat_them: MARKER.beat,
  };
  return { team_id: teamId, period, version, payload };
}

export interface Fixture {
  app: ReturnType<typeof createApp>;
  store: InMemoryStore;
  token(name: string, value: AccessClaims): string;
}

export function createFixture(options?: { fpl?: FplClient }): Fixture {
  const store = new InMemoryStore();
  const tokens = new Map<string, AccessClaims>();
  const verify: TokenVerifier = async (token) => {
    const found = tokens.get(token);
    if (!found) throw new Error('unknown token');
    return found;
  };
  const app = createApp({ store, verify, ...(options?.fpl ? { fpl: options.fpl } : {}) });
  return {
    app,
    store,
    token(name, value) {
      tokens.set(name, value);
      return name;
    },
  };
}

/** `listPeriods` after `seedWorld`: `last5`, then `current`. */
export const SEEDED_PERIODS = ['last5', 'current'] as const;

/** Strong ETag the dossier route should send for this version and period list. */
export function dossierEtag(
  version: number,
  teamId: string,
  period: string,
  view: DossierView,
  periods: readonly string[],
): string {
  return quotedEtag(dossierCacheKey(version, teamId, period, view, periods));
}

export function seedWorld(store: InMemoryStore): void {
  store.addLeague({ id: 'srca', name: 'SRCA USA', code: 'SRCA', cc_code: 'SRCA', cc_league_id: 'srca' });
  store.addLeague({ id: 'ddcl', name: 'DDCL', code: 'DDCL', cc_code: 'DDCL', cc_league_id: 'ddcl' });
  store.addTeam({
    id: 'dabangg',
    league_id: 'srca',
    name: 'Dabangg',
    logo: 'https://media.cricclubs.com/documentsRep/teamLogos/dabangg.jpg',
  });
  store.addTeam({ id: 'goodfellas', league_id: 'srca', name: 'Goodfellas', logo: null });
  store.addTeam({ id: 'warriors', league_id: 'srca', name: 'Warriors', logo: null });
  store.addTeam({
    id: 'chhavas',
    league_id: 'ddcl',
    name: 'Chhavas',
    logo: 'https://media.cricclubs.com/documentsRep/teamLogos/b58e53fa-5031-4279-870b-af5a75971dcb.png',
  });
  for (const id of ['dabangg', 'goodfellas', 'warriors', 'chhavas']) {
    store.putSnapshot(dualSnapshot(id, 'last5', 4));
    store.putSnapshot(dualSnapshot(id, 'current', 5));
  }
}

export function auth(token: string, extra?: Record<string, string>): Record<string, string> {
  return { authorization: `Bearer ${token}`, ...extra };
}

export function hasKey(value: unknown, key: string): boolean {
  if (Array.isArray(value)) return value.some((item) => hasKey(item, key));
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    if (Object.hasOwn(record, key)) return true;
    return Object.values(record).some((item) => hasKey(item, key));
  }
  return false;
}
