import type { DossierPayload, TeamView } from '../types.ts';

const SHARED_KEYS = ['overview', 'players', 'player_stats', 'results', 'grounds'] as const;
const SELF_KEYS = ['our_strength', 'our_weakness', 'prepare_next_match'] as const;
const OPPONENT_KEYS = ['how_to_beat_them'] as const;

/**
 * Copy only the keys allowed for this view.
 * `self` never receives `how_to_beat_them`.
 * `opponent` never receives `our_strength`, `our_weakness`, or `prepare_next_match`.
 * Extra keys on the stored snapshot are dropped. The input object is not modified.
 */
export function sanitizeDossier(payload: DossierPayload, view: TeamView): DossierPayload {
  const source = payload ?? {};
  const out: DossierPayload = {};
  for (const key of SHARED_KEYS) copy(source, out, key);
  if (view === 'self') {
    for (const key of SELF_KEYS) copy(source, out, key);
  } else {
    for (const key of OPPONENT_KEYS) copy(source, out, key);
  }
  return out;
}

function copy(source: DossierPayload, target: DossierPayload, key: keyof DossierPayload): void {
  if (source[key] !== undefined) target[key] = source[key];
}
