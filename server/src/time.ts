// Spending days and months follow the team's time zone (TIME_ZONE, default America/New_York), so a
// student's daily limit resets at local midnight, daylight saving included. The database stores UTC
// in SQLite's format ("2026-10-30 14:05:00"), so these turn local boundaries into that format.

interface WallTime {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
}

const formatters = new Map<string, Intl.DateTimeFormat>()

function wallTime(zone: string, date: Date): WallTime {
  let format = formatters.get(zone)
  if (!format) {
    format = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
    formatters.set(zone, format)
  }
  const parts = Object.fromEntries(format.formatToParts(date).map(part => [part.type, Number(part.value)]))
  return { year: parts.year!, month: parts.month!, day: parts.day!, hour: parts.hour!, minute: parts.minute!, second: parts.second! }
}

/** How far the zone's clock is ahead of UTC at that moment, in milliseconds (negative for the Americas). */
function offsetMs(zone: string, date: Date): number {
  const wall = wallTime(zone, date)
  const asUtc = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second)
  return asUtc - Math.floor(date.getTime() / 1000) * 1000
}

/** The moment local midnight starts on a calendar date in the zone. */
function localMidnight(zone: string, year: number, month: number, day: number): Date {
  const midnightAsUtc = Date.UTC(year, month - 1, day)
  // Guess with the offset at UTC midnight, then correct once in case daylight saving changed in between.
  let moment = midnightAsUtc - offsetMs(zone, new Date(midnightAsUtc))
  moment = midnightAsUtc - offsetMs(zone, new Date(moment))
  return new Date(moment)
}

/** A Date in SQLite's UTC text format, to compare with created_at columns. */
export function sqlTime(date: Date): string {
  return date.toISOString().slice(0, 19).replace('T', ' ')
}

/** When today started in the zone, as SQLite UTC text. */
export function startOfToday(zone: string, now = new Date()): string {
  const wall = wallTime(zone, now)
  return sqlTime(localMidnight(zone, wall.year, wall.month, wall.day))
}

/** When this month started in the zone, as SQLite UTC text. */
export function startOfMonth(zone: string, now = new Date()): string {
  const wall = wallTime(zone, now)
  return sqlTime(localMidnight(zone, wall.year, wall.month, 1))
}

/** The local calendar date ("2026-11-27") of a moment, or of a SQLite UTC time. */
export function localDate(zone: string, moment: Date | string): string {
  const date = typeof moment === 'string' ? new Date(`${moment.replace(' ', 'T')}Z`) : moment
  const wall = wallTime(zone, date)
  return `${wall.year}-${String(wall.month).padStart(2, '0')}-${String(wall.day).padStart(2, '0')}`
}

/** The zone's everyday name for people, like "Eastern Time". */
export function timeZoneName(zone: string): string {
  const part = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longGeneric' })
    .formatToParts(new Date())
    .find(p => p.type === 'timeZoneName')
  return part?.value ?? zone
}

/** Whether the runtime knows the zone, so a typo in TIME_ZONE falls back instead of breaking every request. */
export function isTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone })
    return true
  } catch {
    return false
  }
}
