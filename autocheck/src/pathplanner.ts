import { radians, wrapAngle, type Pose, type Vec } from './geometry'
import type { Robot } from './robot'

// Turns PathPlanner autos and paths into a timeline of robot poses. The curve is PathPlanner's
// (cubic Bezier segments between waypoints). Heading and timing are close to PathPlannerLib's, not
// identical: heading is interpolated by distance between rotation targets, and speed follows a
// simple profile from the path's limits, slowing where the turn rate would pass the robot's limit.

export interface PathFile {
  waypoints: { anchor: Vec; prevControl: Vec | null; nextControl: Vec | null }[]
  rotationTargets?: { waypointRelativePos: number; rotationDegrees: number }[]
  pointTowardsZones?: {
    fieldPosition: Vec
    rotationOffset?: number
    minWaypointRelativePos: number
    maxWaypointRelativePos: number
  }[]
  constraintZones?: { minWaypointRelativePos: number; maxWaypointRelativePos: number; constraints: { maxVelocity: number } }[]
  eventMarkers?: { name: string; waypointRelativePos: number }[]
  globalConstraints?: { maxVelocity: number; maxAcceleration: number; maxAngularVelocity: number; unlimited?: boolean }
  useDefaultConstraints?: boolean
  goalEndState?: { velocity: number; rotation: number }
  idealStartingState?: { velocity: number; rotation: number } | null
}

export interface AutoCommand {
  type: string
  data: { pathName?: string; name?: string; waitTime?: number; commands?: AutoCommand[] }
}

export interface AutoFile {
  command: AutoCommand
  resetOdom?: boolean
}

export interface Sample extends Pose {
  t: number
  /** Meters per second. */
  speed: number
  /** Radians per second, signed. */
  turnRate: number
  path: string | null
}

export interface Marker {
  t: number
  label: string
  kind: 'path' | 'command' | 'wait' | 'event'
}

export interface PathRun {
  name: string
  start: number
  end: number
  startPose: Pose
  endPose: Pose
  /** Where the turn rate limit makes the robot slower than the path's speed limit allows. */
  slowdowns: { t0: number; t1: number; neededTurnRate: number; slowestSpeed: number; unlimitedSpeed: number }[]
}

export interface Timeline {
  auto: string
  samples: Sample[]
  markers: Marker[]
  paths: PathRun[]
  notes: string[]
}

export type PathLoader = (name: string) => PathFile | undefined

const STEP = 0.01 // meters between samples along a path

function bezier(p0: Vec, p1: Vec, p2: Vec, p3: Vec, t: number): Vec {
  const u = 1 - t
  const a = u * u * u
  const b = 3 * u * u * t
  const c = 3 * u * t * t
  const d = t * t * t
  return { x: a * p0.x + b * p1.x + c * p2.x + d * p3.x, y: a * p0.y + b * p1.y + c * p2.y + d * p3.y }
}

interface CurvePoint extends Vec {
  s: number
  /** PathPlanner's waypoint-relative position: 1.5 is halfway between the 2nd and 3rd waypoints. */
  wrp: number
}

/** The path's curve, resampled every STEP meters along it. */
export function curve(path: PathFile): CurvePoint[] {
  const fine: CurvePoint[] = []
  let s = 0
  for (let i = 0; i < path.waypoints.length - 1; i++) {
    const a = path.waypoints[i]!
    const b = path.waypoints[i + 1]!
    const p1 = a.nextControl ?? a.anchor
    const p2 = b.prevControl ?? b.anchor
    for (let k = i === 0 ? 0 : 1; k <= 400; k++) {
      const t = k / 400
      const p = bezier(a.anchor, p1, p2, b.anchor, t)
      const prev = fine[fine.length - 1]
      if (prev) s += Math.hypot(p.x - prev.x, p.y - prev.y)
      fine.push({ ...p, s, wrp: i + t })
    }
  }
  const total = fine[fine.length - 1]?.s ?? 0
  const out: CurvePoint[] = []
  let j = 0
  const count = Math.max(1, Math.ceil(total / STEP))
  for (let k = 0; k <= count; k++) {
    const target = (total * k) / count
    while (j < fine.length - 2 && fine[j + 1]!.s < target) j++
    const p = fine[j]!
    const q = fine[Math.min(j + 1, fine.length - 1)]!
    const f = q.s > p.s ? (target - p.s) / (q.s - p.s) : 0
    out.push({ x: p.x + (q.x - p.x) * f, y: p.y + (q.y - p.y) * f, s: target, wrp: p.wrp + (q.wrp - p.wrp) * f })
  }
  return out
}

function headings(path: PathFile, points: CurvePoint[], startHeading: number): number[] {
  const last = path.waypoints.length - 1
  const targets = [
    { wrp: 0, heading: path.idealStartingState ? radians(path.idealStartingState.rotation) : startHeading },
    ...(path.rotationTargets ?? [])
      .filter(r => r.waypointRelativePos > 0 && r.waypointRelativePos < last)
      .map(r => ({ wrp: r.waypointRelativePos, heading: radians(r.rotationDegrees) })),
    { wrp: last, heading: radians(path.goalEndState?.rotation ?? 0) },
  ].sort((a, b) => a.wrp - b.wrp)
  // Target positions as distances along the path.
  const sAt = (wrp: number) => points.find(p => p.wrp >= wrp - 1e-9)?.s ?? points[points.length - 1]!.s
  const ts = targets.map(t => ({ ...t, s: sAt(t.wrp) }))
  return points.map(p => {
    const zone = (path.pointTowardsZones ?? []).find(z => p.wrp >= z.minWaypointRelativePos && p.wrp <= z.maxWaypointRelativePos)
    if (zone) {
      return Math.atan2(zone.fieldPosition.y - p.y, zone.fieldPosition.x - p.x) + radians(zone.rotationOffset ?? 0)
    }
    let i = ts.findIndex(t => t.s >= p.s)
    if (i <= 0) return ts[0]!.heading
    const a = ts[i - 1]!
    const b = ts[i]!
    const f = b.s > a.s ? (p.s - a.s) / (b.s - a.s) : 1
    return a.heading + wrapAngle(b.heading - a.heading) * f
  })
}

/** Forward and backward passes of a speed profile along the samples. */
function profile(limits: number[], step: number, accel: number, startSpeed: number, endSpeed: number): number[] {
  const v = limits.slice()
  v[0] = Math.min(v[0]!, startSpeed)
  for (let i = 1; i < v.length; i++) v[i] = Math.min(v[i]!, Math.sqrt(v[i - 1]! ** 2 + 2 * accel * step))
  v[v.length - 1] = Math.min(v[v.length - 1]!, endSpeed)
  for (let i = v.length - 2; i >= 0; i--) v[i] = Math.min(v[i]!, Math.sqrt(v[i + 1]! ** 2 + 2 * accel * step))
  return v
}

/** One path from a start time, as samples plus where the turn rate limit slows it down. */
export function runPath(name: string, path: PathFile, robot: Robot, t0: number, startHeading: number): { samples: Sample[]; run: PathRun } {
  const points = curve(path)
  const heading = headings(path, points, startHeading)
  const useDefaults = path.useDefaultConstraints || !path.globalConstraints || path.globalConstraints.unlimited
  const maxVelocity = useDefaults ? robot.maxVelocity : path.globalConstraints!.maxVelocity
  const maxAcceleration = useDefaults ? robot.maxAcceleration : path.globalConstraints!.maxAcceleration
  const maxTurnRate = useDefaults ? robot.maxAngularVelocity : radians(path.globalConstraints!.maxAngularVelocity)
  const step = points.length > 1 ? points[1]!.s - points[0]!.s : STEP

  const zoneLimits = points.map(p => {
    const zone = (path.constraintZones ?? []).find(z => p.wrp >= z.minWaypointRelativePos && p.wrp <= z.maxWaypointRelativePos)
    return Math.min(maxVelocity, zone ? zone.constraints.maxVelocity : Infinity)
  })
  // Turning faster than the robot can means slowing down: speed <= turn rate limit / heading change per meter.
  const turnPerMeter = heading.map((h, i) => {
    const prev = heading[Math.max(0, i - 1)]!
    const next = heading[Math.min(heading.length - 1, i + 1)]!
    const span = Math.max(step, (Math.min(heading.length - 1, i + 1) - Math.max(0, i - 1)) * step)
    return Math.abs(wrapAngle(next - prev)) / span
  })
  const startSpeed = path.idealStartingState?.velocity ?? 0
  const endSpeed = path.goalEndState?.velocity ?? 0
  const unlimited = profile(zoneLimits, step, maxAcceleration, startSpeed, endSpeed)
  const speed = profile(
    zoneLimits.map((v, i) => (turnPerMeter[i]! > 1e-6 ? Math.min(v, maxTurnRate / turnPerMeter[i]!) : v)),
    step,
    maxAcceleration,
    startSpeed,
    endSpeed,
  )

  const samples: Sample[] = []
  let t = t0
  for (let i = 0; i < points.length; i++) {
    if (i > 0) {
      const average = (speed[i - 1]! + speed[i]!) / 2
      t += average > 1e-6 ? step / average : 0
    }
    samples.push({ t, x: points[i]!.x, y: points[i]!.y, heading: heading[i]!, speed: speed[i]!, turnRate: 0, path: name })
  }
  for (let i = 0; i < samples.length; i++) {
    const a = samples[Math.max(0, i - 1)]!
    const b = samples[Math.min(samples.length - 1, i + 1)]!
    samples[i]!.turnRate = b.t > a.t ? wrapAngle(b.heading - a.heading) / (b.t - a.t) : 0
  }

  const slowdowns: PathRun['slowdowns'] = []
  for (let i = 0; i < samples.length; i++) {
    if (unlimited[i]! - speed[i]! < 0.3) continue
    const last = slowdowns[slowdowns.length - 1]
    const needed = turnPerMeter[i]! * unlimited[i]!
    if (last && samples[i]!.t - last.t1 < 0.05) {
      last.t1 = samples[i]!.t
      last.neededTurnRate = Math.max(last.neededTurnRate, needed)
      last.slowestSpeed = Math.min(last.slowestSpeed, speed[i]!)
      last.unlimitedSpeed = Math.max(last.unlimitedSpeed, unlimited[i]!)
    } else {
      slowdowns.push({ t0: samples[i]!.t, t1: samples[i]!.t, neededTurnRate: needed, slowestSpeed: speed[i]!, unlimitedSpeed: unlimited[i]! })
    }
  }
  const first = samples[0]!
  const lastSample = samples[samples.length - 1]!
  return {
    samples,
    run: {
      name,
      start: first.t,
      end: lastSample.t,
      startPose: { x: first.x, y: first.y, heading: first.heading },
      endPose: { x: lastSample.x, y: lastSample.y, heading: lastSample.heading },
      slowdowns,
    },
  }
}

/**
 * Plays an auto's command tree. Paths and waits have known lengths; named commands don't, so they
 * take no time here. In parallel, deadline and race groups the path sets the length, since it's the
 * only part with a known duration.
 */
export function runAuto(name: string, auto: AutoFile, loadPath: PathLoader, robot: Robot): Timeline {
  const timeline: Timeline = { auto: name, samples: [], markers: [], paths: [], notes: [] }
  let pose: Pose | null = null

  const hold = (t0: number, t1: number) => {
    if (!pose || t1 <= t0) return
    for (const t of [t0, t1]) timeline.samples.push({ t, ...pose, speed: 0, turnRate: 0, path: null })
  }

  const play = (command: AutoCommand, t0: number): number => {
    const data = command.data ?? {}
    switch (command.type) {
      case 'path': {
        const pathName = data.pathName ?? '?'
        const path = loadPath(pathName)
        if (!path) {
          timeline.notes.push(`Path "${pathName}" isn't in the pathplanner/paths folder, so it was skipped.`)
          return t0
        }
        const { samples, run } = runPath(pathName, path, robot, t0, pose?.heading ?? 0)
        timeline.samples.push(...samples)
        timeline.paths.push(run)
        timeline.markers.push({ t: t0, label: pathName, kind: 'path' })
        const points = path.eventMarkers?.length ? curve(path) : []
        for (const marker of path.eventMarkers ?? []) {
          // Samples line up one-to-one with curve points, so the marker's point gives its time.
          const index = points.findIndex(p => p.wrp >= marker.waypointRelativePos)
          timeline.markers.push({ t: samples[index < 0 ? samples.length - 1 : index]!.t, label: marker.name, kind: 'event' })
        }
        pose = run.endPose
        return run.end
      }
      case 'named':
        timeline.markers.push({ t: t0, label: data.name ?? '?', kind: 'command' })
        return t0
      case 'wait': {
        const end = t0 + (data.waitTime ?? 0)
        timeline.markers.push({ t: t0, label: `wait ${data.waitTime ?? 0}s`, kind: 'wait' })
        hold(t0, end)
        return end
      }
      case 'sequential': {
        let t = t0
        for (const child of data.commands ?? []) t = play(child, t)
        return t
      }
      case 'parallel':
      case 'deadline':
      case 'race': {
        const children = data.commands ?? []
        const paths = children.filter(c => c.type === 'path' || c.type === 'sequential' || c.type === 'wait')
        if (children.filter(c => c.type === 'path').length > 1) {
          timeline.notes.push(`A ${command.type} group runs more than one path at once; only the first is drawn.`)
        }
        let end = t0
        for (const child of children.filter(c => !paths.includes(c))) play(child, t0)
        for (const child of paths) end = Math.max(end, play(child, t0))
        if (command.type !== 'parallel' && children.some(c => c.type === 'named')) {
          timeline.notes.push(`A ${command.type} group could end its path early if a named command finishes first; this assumes the path runs to the end.`)
        }
        return end
      }
      default:
        timeline.notes.push(`Skipped a "${command.type}" command this checker doesn't know.`)
        return t0
    }
  }

  play(auto.command, 0)
  timeline.samples.sort((a, b) => a.t - b.t)
  timeline.notes = [...new Set(timeline.notes)]
  return timeline
}
