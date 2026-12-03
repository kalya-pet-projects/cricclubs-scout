// Same Monday-noon Pacific window as site/app.js. A missing or invalid time stays blank.
const SCAN_TZ = 'America/Los_Angeles'
const SCAN_WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const SCAN_MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

interface ZonedParts {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
}

export function formatScanLine(scannedAt: string | null | undefined, now = new Date(), matchDays?: number[]): string {
  if (typeof scannedAt !== 'string' || scannedAt.trim() === '') return ''
  const last = new Date(scannedAt)
  if (Number.isNaN(last.getTime())) return ''
  const next = nextScanAfter(last, matchDays)
  const tail = next.getTime() <= now.getTime() ? 'New matches may be available' : `Next scan after: ${formatPt(next)}`
  return `Last scanned: ${formatPt(last)} · ${tail}`
}

export function formatPt(date: Date, timeZone = SCAN_TZ): string {
  const parts = zonedParts(date, timeZone)
  const weekday = SCAN_WD[calendarWeekday(parts.year, parts.month, parts.day)] ?? ''
  const hour12 = parts.hour % 12 || 12
  const minute = String(parts.minute).padStart(2, '0')
  return `${weekday} ${SCAN_MON[parts.month - 1]} ${parts.day}, ${hour12}:${minute} ${parts.hour >= 12 ? 'PM' : 'AM'} PT`
}

export function nextScanAfter(scannedAt: Date | string, matchDays?: number[], timeZone = SCAN_TZ): Date {
  const { start, grace } = weekendOpen(matchDays)
  const scanned = scannedAt instanceof Date ? scannedAt : new Date(scannedAt)
  const parts = zonedParts(scanned, timeZone)
  let delta = (start - calendarWeekday(parts.year, parts.month, parts.day) + 7) % 7
  if (delta === 0) delta = 7
  const open = addCalendarDays(parts.year, parts.month, parts.day, delta + grace)
  return zonedWallToUtc(open.year, open.month, open.day, 12, 0, timeZone)
}

function zonedParts(date: Date, timeZone: string): ZonedParts {
  const map: Record<string, string> = {}
  for (const part of new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    weekday: 'short',
  }).formatToParts(date)) {
    map[part.type] = part.value
  }
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour: Number(map.hour),
    minute: Number(map.minute),
    second: Number(map.second),
  }
}

function calendarWeekday(year: number, month: number, day: number): number {
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay()
}

function addCalendarDays(year: number, month: number, day: number, count: number): { year: number; month: number; day: number } {
  const date = new Date(Date.UTC(year, month - 1, day))
  date.setUTCDate(date.getUTCDate() + count)
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() }
}

function zonedWallToUtc(year: number, month: number, day: number, hour: number, minute: number, timeZone: string): Date {
  let utc = Date.UTC(year, month - 1, day, hour, minute, 0)
  for (let i = 0; i < 3; i++) {
    const parts = zonedParts(new Date(utc), timeZone)
    utc += Date.UTC(year, month - 1, day, hour, minute, 0) - Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second)
  }
  return new Date(utc)
}

function weekendOpen(matchDays?: number[]): { start: number; grace: number } {
  const days = matchDays && matchDays.length ? matchDays : [6, 0]
  const set = new Set(days)
  let start = days[0] ?? 6
  for (let day = 0; day < 7; day++) {
    if (set.has(day) && !set.has((day + 6) % 7)) {
      start = day
      break
    }
  }
  let end = start
  for (let i = 1; i < 7 && set.has((start + i) % 7); i++) end = (start + i) % 7
  let grace = 0
  for (let day = start; day !== end; day = (day + 1) % 7) grace++
  return { start, grace: grace + 1 }
}
