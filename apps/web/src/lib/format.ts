const HUES = ['#2fd27a', '#ffc83d', '#4cc3ff', '#ff8a95', '#b78cff', '#7ee0c3', '#ffa05c']

export function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0] ?? '').join('').toUpperCase()
}

export function hue(name: string): string {
  const sum = [...name].reduce((total, char) => total + char.charCodeAt(0), 0)
  return HUES[sum % HUES.length] ?? HUES[0]
}

export function resultMark(outcome: string, forfeit: boolean): { code: string; word: string } {
  if (forfeit && outcome === 'W') return { code: 'FW', word: 'Forfeited win' }
  if (forfeit && outcome === 'L') return { code: 'FL', word: 'Forfeited loss' }
  if (outcome === 'W') return { code: 'W', word: 'Win' }
  if (outcome === 'L') return { code: 'L', word: 'Loss' }
  if (outcome === 'T') return { code: 'T', word: 'Tie' }
  if (outcome === 'NR') return { code: 'NR', word: 'No result' }
  if (outcome === 'FW') return { code: 'FW', word: 'Forfeited win' }
  if (outcome === 'FL') return { code: 'FL', word: 'Forfeited loss' }
  return { code: outcome || '–', word: outcome || 'Result' }
}
