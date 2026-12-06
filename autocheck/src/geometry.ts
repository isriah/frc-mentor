// 2D geometry for robot outlines and field elements. Units are meters and radians; field
// coordinates follow WPILib: origin at the blue alliance wall's right corner, x toward red, y left.

export interface Vec {
  x: number
  y: number
}

/** A convex polygon, corners in order (either direction). */
export type Polygon = Vec[]

export interface Pose {
  x: number
  y: number
  heading: number
}

export const add = (a: Vec, b: Vec): Vec => ({ x: a.x + b.x, y: a.y + b.y })
export const sub = (a: Vec, b: Vec): Vec => ({ x: a.x - b.x, y: a.y - b.y })
export const dot = (a: Vec, b: Vec): number => a.x * b.x + a.y * b.y
export const length = (a: Vec): number => Math.hypot(a.x, a.y)

export function rotate(v: Vec, angle: number): Vec {
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  return { x: v.x * c - v.y * s, y: v.x * s + v.y * c }
}

/** A polygon given in the robot's frame (x forward, y left), placed on the field at a pose. */
export function place(shape: Polygon, pose: Pose): Polygon {
  return shape.map(p => add(rotate(p, pose.heading), pose))
}

export function rectangle(x0: number, y0: number, x1: number, y1: number): Polygon {
  return [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ]
}

/** Wraps an angle to (-pi, pi]. */
export function wrapAngle(angle: number): number {
  let a = angle % (2 * Math.PI)
  if (a <= -Math.PI) a += 2 * Math.PI
  if (a > Math.PI) a -= 2 * Math.PI
  return a
}

export const degrees = (radians: number): number => (radians * 180) / Math.PI
export const radians = (deg: number): number => (deg * Math.PI) / 180

function pointToSegment(p: Vec, a: Vec, b: Vec): number {
  const ab = sub(b, a)
  const lengthSquared = dot(ab, ab)
  const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, dot(sub(p, a), ab) / lengthSquared))
  return length(sub(p, add(a, { x: ab.x * t, y: ab.y * t })))
}

/** Whether two convex polygons overlap, by the separating axis test. */
export function overlaps(a: Polygon, b: Polygon): boolean {
  for (const shape of [a, b]) {
    for (let i = 0; i < shape.length; i++) {
      const p = shape[i]!
      const q = shape[(i + 1) % shape.length]!
      const axis = { x: q.y - p.y, y: p.x - q.x }
      let minA = Infinity, maxA = -Infinity, minB = Infinity, maxB = -Infinity
      for (const v of a) {
        const d = dot(v, axis)
        minA = Math.min(minA, d)
        maxA = Math.max(maxA, d)
      }
      for (const v of b) {
        const d = dot(v, axis)
        minB = Math.min(minB, d)
        maxB = Math.max(maxB, d)
      }
      if (maxA <= minB || maxB <= minA) return false
    }
  }
  return true
}

/** How far two overlapping convex polygons overlap: the shortest push that separates them. 0 if apart. */
export function penetration(a: Polygon, b: Polygon): number {
  let least = Infinity
  for (const shape of [a, b]) {
    for (let i = 0; i < shape.length; i++) {
      const p = shape[i]!
      const q = shape[(i + 1) % shape.length]!
      const edge = sub(q, p)
      const axis = { x: edge.y / length(edge), y: -edge.x / length(edge) }
      let minA = Infinity, maxA = -Infinity, minB = Infinity, maxB = -Infinity
      for (const v of a) {
        const d = dot(v, axis)
        minA = Math.min(minA, d)
        maxA = Math.max(maxA, d)
      }
      for (const v of b) {
        const d = dot(v, axis)
        minB = Math.min(minB, d)
        maxB = Math.max(maxB, d)
      }
      const overlap = Math.min(maxA, maxB) - Math.max(minA, minB)
      if (overlap <= 0) return 0
      least = Math.min(least, overlap)
    }
  }
  return least
}

/**
 * The gap between two convex polygons, 0 when they touch or overlap, and the point on the first
 * polygon that comes closest (to say which part of the robot it is).
 */
export function gap(a: Polygon, b: Polygon): { distance: number; closest: Vec } {
  if (overlaps(a, b)) {
    const inside = a.find(v => contains(b, v)) ?? centroid(a)
    return { distance: 0, closest: inside }
  }
  let best = { distance: Infinity, closest: a[0]! }
  for (let i = 0; i < a.length; i++) {
    const p = a[i]!
    for (let j = 0; j < b.length; j++) {
      const d = pointToSegment(p, b[j]!, b[(j + 1) % b.length]!)
      if (d < best.distance) best = { distance: d, closest: p }
    }
  }
  for (let j = 0; j < b.length; j++) {
    const q = b[j]!
    for (let i = 0; i < a.length; i++) {
      const p0 = a[i]!
      const p1 = a[(i + 1) % a.length]!
      const d = pointToSegment(q, p0, p1)
      if (d < best.distance) {
        // The obstacle's corner is nearest the middle of a robot side: report the nearest point on that side.
        const side = sub(p1, p0)
        const t = Math.max(0, Math.min(1, dot(sub(q, p0), side) / dot(side, side)))
        best = { distance: d, closest: add(p0, { x: side.x * t, y: side.y * t }) }
      }
    }
  }
  return best
}

export function contains(polygon: Polygon, p: Vec): boolean {
  let inside = false
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i]!
    const b = polygon[j]!
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}

export function centroid(polygon: Polygon): Vec {
  const sum = polygon.reduce((s, p) => add(s, p), { x: 0, y: 0 })
  return { x: sum.x / polygon.length, y: sum.y / polygon.length }
}

/** How far the polygon stays inside the rectangle [0, length] x [0, width]; negative when it pokes out. */
export function insideMargin(polygon: Polygon, fieldLength: number, fieldWidth: number): { distance: number; closest: Vec } {
  let best = { distance: Infinity, closest: polygon[0]! }
  for (const p of polygon) {
    const d = Math.min(p.x, p.y, fieldLength - p.x, fieldWidth - p.y)
    if (d < best.distance) best = { distance: d, closest: p }
  }
  return best
}
