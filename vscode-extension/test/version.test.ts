import { describe, expect, it } from 'vitest'
import { compareVersions } from '../src/version'

describe('compareVersions', () => {
  it('finds the newer version', () => {
    expect(compareVersions('0.1.2', '0.1.1')).toBeGreaterThan(0)
    expect(compareVersions('0.2.0', '0.1.9')).toBeGreaterThan(0)
    expect(compareVersions('0.1.10', '0.1.9')).toBeGreaterThan(0)
    expect(compareVersions('0.1.1', '0.1.2')).toBeLessThan(0)
  })

  it('treats equal and unreadable versions as no update', () => {
    expect(compareVersions('0.1.1', '0.1.1')).toBe(0)
    expect(compareVersions('0.1', '0.1.0')).toBe(0)
    expect(compareVersions('banana', '0.1.1')).toBe(0)
  })
})
