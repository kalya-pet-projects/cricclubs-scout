/** Periods offered on a dossier. `last5` is first. "Both" is never a period. */

const SEASON_RANK: Record<string, number> = {
  spring: 1,
  summer: 2,
  fall: 3,
  autumn: 3,
  winter: 4,
};

/** Season names such as "DDCL Fall 2026" include spaces. "Both" is rejected separately. */
export const PERIOD_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 _.'’-]{0,119}$/;

export function isBothPeriod(period: string): boolean {
  const normalized = period.trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
  return normalized === 'both' || normalized === 'both seasons';
}

export function isValidPeriod(period: string): boolean {
  return PERIOD_PATTERN.test(period) && !isBothPeriod(period);
}

/**
 * `last5` first, then season names most recent first.
 * A name with a year and a season word (Fall, Summer, Spring, Winter) sorts by that.
 * Names without a year keep alphabetical order after the dated ones.
 */
export function orderPeriods(periods: readonly string[]): string[] {
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const period of periods) {
    if (!isValidPeriod(period) || seen.has(period)) continue;
    seen.add(period);
    unique.push(period);
  }
  const last5 = unique.filter((period) => period === 'last5');
  const rest = unique.filter((period) => period !== 'last5');
  rest.sort((a, b) => {
    const left = seasonRecency(a);
    const right = seasonRecency(b);
    if (left != null && right != null && left !== right) return right - left;
    if (left != null && right == null) return -1;
    if (left == null && right != null) return 1;
    return a.localeCompare(b);
  });
  return [...last5, ...rest];
}

function seasonRecency(name: string): number | null {
  const years: number[] = [];
  for (const match of name.matchAll(/\b(20\d{2}|\d{2})\b/g)) {
    const raw = Number(match[1]);
    years.push(raw < 100 ? 2000 + raw : raw);
  }
  if (years.length === 0) return null;
  const year = Math.max(...years);
  const lower = name.toLowerCase();
  let season = 0;
  for (const [token, rank] of Object.entries(SEASON_RANK)) {
    if (new RegExp(`\\b${token}\\b`).test(lower)) season = Math.max(season, rank);
  }
  return year * 10 + season;
}
