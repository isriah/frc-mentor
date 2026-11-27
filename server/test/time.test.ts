import { describe, expect, it } from 'vitest'
import { isTimeZone, localDate, startOfMonth, startOfToday, timeZoneName } from '../src/time'

const NY = 'America/New_York'

describe('team time zone', () => {
  it('starts the day at local midnight in standard time (EST, UTC-5)', () => {
    // 2026-11-27 18:00 Eastern is 23:00 UTC; the day started at 05:00 UTC.
    expect(startOfToday(NY, new Date('2026-11-27T23:00:00Z'))).toBe('2026-11-27 05:00:00')
  })

  it('starts the day at local midnight in daylight time (EDT, UTC-4)', () => {
    expect(startOfToday(NY, new Date('2026-07-04T12:00:00Z'))).toBe('2026-07-04 04:00:00')
  })

  it('keeps the evening on the same local day after UTC midnight', () => {
    // 22:30 Eastern on the 27th is 03:30 UTC on the 28th.
    expect(startOfToday(NY, new Date('2026-11-28T03:30:00Z'))).toBe('2026-11-27 05:00:00')
    expect(localDate(NY, '2026-11-28 03:30:00')).toBe('2026-11-27')
  })

  it('handles the day daylight saving starts', () => {
    // Clocks jump forward at 2:00 on 2026-03-08; midnight that day was still EST.
    expect(startOfToday(NY, new Date('2026-03-08T20:00:00Z'))).toBe('2026-03-08 05:00:00')
    expect(startOfToday(NY, new Date('2026-03-09T20:00:00Z'))).toBe('2026-03-09 04:00:00')
  })

  it('starts the month at local midnight on the 1st', () => {
    expect(startOfMonth(NY, new Date('2026-11-27T23:00:00Z'))).toBe('2026-11-01 04:00:00')
    expect(startOfMonth(NY, new Date('2026-12-01T03:00:00Z'))).toBe('2026-11-01 04:00:00')
  })

  it('names the zone for students', () => {
    expect(timeZoneName(NY)).toBe('Eastern Time')
  })

  it('recognizes real time zones', () => {
    expect(isTimeZone(NY)).toBe(true)
    expect(isTimeZone('Eastern Standard Time')).toBe(false)
  })
})
