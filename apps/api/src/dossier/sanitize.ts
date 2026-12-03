import type { DossierPayload, DossierView } from '../types.ts';

const SHARED_KEYS = ['overview', 'players', 'player_stats', 'results', 'grounds'] as const;
const ANONYMOUS_KEYS = ['overview', 'player_stats', 'results'] as const;
const SELF_KEYS = ['our_strength', 'our_weakness', 'prepare_next_match'] as const;
const OPPONENT_KEYS = ['how_to_beat_them'] as const;
const POINT_FIELDS = ['batting', 'bowling', 'fielding', 'total', 'mom'] as const;

/**
 * Copy only the keys allowed for this view.
 * `self` never receives `how_to_beat_them`.
 * `opponent` never receives `our_strength`, `our_weakness`, or `prepare_next_match`.
 * `anonymous` never receives those sections, `grounds`, or scouting `players` cards.
 * Official rankings points needed for Player Stats → Total are copied onto
 * `player_stats.total` as `{ name, official_points }` only.
 * Extra keys on the stored snapshot are dropped. The input object is not modified.
 */
export function sanitizeDossier(payload: DossierPayload, view: DossierView): DossierPayload {
  const source = payload ?? {};
  const out: DossierPayload = {};
  if (view === 'anonymous') {
    for (const key of ANONYMOUS_KEYS) copy(source, out, key);
    const points = officialPoints(source.players);
    if (points.length > 0) {
      const stats = isRecord(out.player_stats) ? { ...out.player_stats } : {};
      if (!Array.isArray(stats.total)) stats.total = points;
      out.player_stats = stats;
    }
    return out;
  }
  for (const key of SHARED_KEYS) copy(source, out, key);
  if (view === 'self') {
    for (const key of SELF_KEYS) copy(source, out, key);
  } else {
    for (const key of OPPONENT_KEYS) copy(source, out, key);
  }
  return out;
}

function officialPoints(players: unknown): Array<{ name: string; official_points: Record<string, number> }> {
  if (!Array.isArray(players)) return [];
  const rows: Array<{ name: string; official_points: Record<string, number> }> = [];
  for (const row of players) {
    if (!isRecord(row)) continue;
    const name = typeof row.name === 'string' ? row.name.trim() : '';
    if (!name || !isRecord(row.official_points)) continue;
    const official: Record<string, number> = {};
    for (const field of POINT_FIELDS) {
      const value = row.official_points[field];
      if (typeof value === 'number' && Number.isFinite(value)) official[field] = value;
    }
    if (Object.keys(official).length === 0) continue;
    rows.push({ name, official_points: official });
  }
  return rows;
}

function copy(source: DossierPayload, target: DossierPayload, key: keyof DossierPayload): void {
  if (source[key] !== undefined) target[key] = source[key];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
