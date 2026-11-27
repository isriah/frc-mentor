/** Compares dotted version numbers like 0.1.2: positive when a is newer than b, 0 when equal or unreadable. */
export function compareVersions(a: string, b: string): number {
  const left = a.split('.').map(Number)
  const right = b.split('.').map(Number)
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const difference = (left[i] ?? 0) - (right[i] ?? 0)
    if (difference !== 0) {
      return Number.isFinite(difference) ? difference : 0
    }
  }
  return 0
}
