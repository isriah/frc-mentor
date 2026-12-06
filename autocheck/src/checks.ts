import { contains, degrees, gap, insideMargin, overlaps, penetration, place, rotate, sub, wrapAngle, type Vec } from './geometry'
import type { Field, FieldElement } from './field'
import type { Sample, Timeline } from './pathplanner'
import { partName, type Robot } from './robot'

export type Severity = 'error' | 'warning' | 'info'

export type Rule = 'start-pose' | 'contact' | 'turn-swing' | 'continuity' | 'turn-rate' | 'crossing' | 'center-keepout'

export interface Finding {
  rule: Rule
  severity: Severity
  t0: number
  t1: number
  path: string | null
  message: string
  /** A field point to mark in the viewer. */
  at?: Vec
}

export interface CheckSettings {
  /** Closer than this to a solid element or wall counts as brushing it, in meters. */
  clearance: number
  /** Gap between one path's end and the next path's start, in meters, before it's flagged. */
  gapTolerance: number
  /** Heading difference between one path's end and the next one's start, in degrees, before it's flagged. */
  headingTolerance: number
  /** Turning faster than this, in degrees per second, makes contact a "corner swing" finding. */
  turningThreshold: number
  rules: Partial<Record<Rule, boolean>>
}

export const DEFAULT_SETTINGS: CheckSettings = {
  clearance: 0.05,
  gapTolerance: 0.05,
  headingTolerance: 5,
  turningThreshold: 30,
  rules: {},
}

const cm = (meters: number) => (Math.abs(meters) < 0.01 ? `${Math.max(1, Math.round(Math.abs(meters) * 1000))} mm` : `${Math.round(Math.abs(meters) * 100)} cm`)
const sec = (t: number) => `${t.toFixed(2)} s`
const span = (t0: number, t1: number) => (t1 - t0 < 0.02 ? `at ${sec(t0)}` : `${sec(t0)}-${sec(t1)}`)

interface Hit {
  key: string
  severity: Severity
  /** Gap to the element; negative is how far the robot overlaps it. */
  distance: number
  local: Vec
  at: Vec
  sample: Sample
}

/** Groups per-sample hits into time ranges with the closest moment of each. */
function intervals(timeline: Timeline, perSample: (s: Sample) => Hit[]) {
  // A range stays open while the hit shows up in consecutive samples (samples are 1 cm apart).
  const open = new Map<string, { first: Sample; last: Sample; worst: Hit; maxTurn: number }>()
  const done: { key: string; first: Sample; last: Sample; worst: Hit; maxTurn: number }[] = []
  for (const sample of timeline.samples) {
    const seen = new Set<string>()
    for (const hit of perSample(sample)) {
      seen.add(hit.key)
      const current = open.get(hit.key)
      if (current) {
        current.last = sample
        current.maxTurn = Math.max(current.maxTurn, Math.abs(sample.turnRate))
        if (hit.distance < current.worst.distance) current.worst = hit
      } else {
        open.set(hit.key, { first: sample, last: sample, worst: hit, maxTurn: Math.abs(sample.turnRate) })
      }
    }
    for (const [key, current] of open) {
      if (!seen.has(key)) {
        done.push({ key, ...current })
        open.delete(key)
      }
    }
  }
  for (const [key, current] of open) done.push({ key, ...current })
  return done.sort((a, b) => a.first.t - b.first.t)
}

function localPoint(sample: Sample, at: Vec): Vec {
  return rotate(sub(at, sample), -sample.heading)
}

/** Contact with solid elements and walls; with the robot turning, a corner swinging into something. */
function contact(timeline: Timeline, field: Field, robot: Robot, settings: CheckSettings): Finding[] {
  const solids = field.elements.filter(e => e.kind === 'solid')
  const groups = intervals(timeline, sample => {
    const outline = place(robot.outline, sample)
    const hits: Hit[] = []
    const wall = insideMargin(outline, field.length, field.width)
    if (wall.distance < settings.clearance) {
      hits.push({ key: 'the field wall', severity: wall.distance <= 0 ? 'error' : 'warning', distance: wall.distance, local: localPoint(sample, wall.closest), at: wall.closest, sample })
    }
    for (const element of solids) {
      const g = gap(outline, element.outline)
      if (g.distance < settings.clearance) {
        const distance = g.distance > 0 ? g.distance : -penetration(outline, element.outline)
        hits.push({ key: `the ${element.name}`, severity: distance <= 0 ? 'error' : 'warning', distance, local: localPoint(sample, g.closest), at: g.closest, sample })
      }
    }
    return hits
  })
  const autoStart = timeline.samples[0]?.t ?? 0
  const findings: Finding[] = []
  for (const { key, first, last, worst, maxTurn } of groups) {
    const part = partName(robot, worst.local)
    const turning = degrees(maxTurn) > settings.turningThreshold
    const severity: Severity = worst.distance <= 0 ? 'error' : 'warning'
    if (first.t === autoStart) {
      // The robot is placed here before the match: report the starting pose, then only a path that makes it worse.
      const start = perStartDistance(timeline, robot, field, key)
      findings.push({
        rule: 'start-pose',
        // Starting against a field element is often on purpose; only overlapping it is a problem.
        severity: start <= 0 ? 'error' : 'info',
        t0: first.t,
        t1: first.t,
        path: first.path,
        message:
          start <= 0
            ? `The starting pose overlaps ${key} by ${cm(start)}, so the robot can't really start there. Move the start pose clear, or odometry starts that far off.`
            : `Starts ${cm(start)} from ${key}.`,
        at: worst.at,
      })
      if (worst.distance >= start - 0.01) continue
    }
    const how =
      severity === 'error'
        ? key === 'the field wall'
          ? `the ${part} goes ${cm(worst.distance)} past the wall`
          : `the ${part} goes ${cm(worst.distance)} into it`
        : `the ${part} comes within ${cm(worst.distance)}`
    const verb = severity === 'error' ? 'Hits' : 'Brushes'
    const turnNote = turning ? ` while turning ${Math.round(degrees(maxTurn))}°/s, so the corners swing out` : ''
    findings.push({
      rule: turning ? 'turn-swing' : 'contact',
      severity,
      t0: first.t,
      t1: last.t,
      path: worst.sample.path,
      message: `${verb} ${key}: ${how} (${span(first.t, last.t)}${turnNote}).`,
      at: worst.at,
    })
  }
  return findings
}

/** The gap (negative: overlap) between the robot at the auto's first pose and one element or the wall. */
function perStartDistance(timeline: Timeline, robot: Robot, field: Field, key: string): number {
  const outline = place(robot.outline, timeline.samples[0]!)
  if (key === 'the field wall') return insideMargin(outline, field.length, field.width).distance
  const element = field.elements.find(e => `the ${e.name}` === key)!
  const g = gap(outline, element.outline)
  return g.distance > 0 ? g.distance : -penetration(outline, element.outline)
}

/** Driving over bumps, under trenches, or into keep-out zones. */
function crossings(timeline: Timeline, field: Field, robot: Robot): Finding[] {
  const zones = field.elements.filter(e => e.kind !== 'solid')
  const byName = new Map(zones.map(e => [e.name, e]))
  const groups = intervals(timeline, sample => {
    const outline = place(robot.outline, sample)
    return zones
      .filter(e => overlaps(outline, e.outline))
      .map(e => ({ key: e.name, severity: 'info' as Severity, distance: 0, local: { x: 0, y: 0 }, at: { x: sample.x, y: sample.y }, sample }))
  })
  return groups.map(({ key, first, last, maxTurn }) => {
    const element = byName.get(key) as FieldElement
    const when = span(first.t, last.t)
    const turning = degrees(maxTurn) > 30 ? `, turning up to ${Math.round(degrees(maxTurn))}°/s` : ''
    if (element.kind === 'keepout') {
      return { rule: 'crossing', severity: 'error', t0: first.t, t1: last.t, path: first.path, message: `Enters ${key}, which is off limits (${when}).`, at: first }
    }
    if (element.kind === 'overhead') {
      if (robot.height !== undefined && element.clearance !== undefined) {
        const fits = robot.height <= element.clearance
        return {
          rule: 'crossing',
          severity: fits ? 'info' : 'error',
          t0: first.t,
          t1: last.t,
          path: first.path,
          message: fits
            ? `Drives under the ${key} (${when}); ${cm(element.clearance - robot.height)} of headroom.`
            : `Drives under the ${key} but is ${cm(robot.height - element.clearance)} too tall for it (${when}).`,
          at: first,
        }
      }
      return {
        rule: 'crossing',
        severity: 'info',
        t0: first.t,
        t1: last.t,
        path: first.path,
        message: `Drives under the ${key} (${when}${turning}). Set the robot's height and the trench clearance to check it fits.`,
        at: first,
      }
    }
    return { rule: 'crossing', severity: 'info', t0: first.t, t1: last.t, path: first.path, message: `Drives over the ${key} (${when}${turning}).`, at: first }
  })
}

/** Where one path ends and the next begins: a gap or heading change makes the robot lurch or snap. */
function continuity(timeline: Timeline, settings: CheckSettings): Finding[] {
  const findings: Finding[] = []
  const paths = [...timeline.paths].sort((a, b) => a.start - b.start)
  for (let i = 1; i < paths.length; i++) {
    const before = paths[i - 1]!
    const after = paths[i]!
    const distance = Math.hypot(after.startPose.x - before.endPose.x, after.startPose.y - before.endPose.y)
    const turn = Math.abs(degrees(wrapAngle(after.startPose.heading - before.endPose.heading)))
    if (distance > settings.gapTolerance) {
      findings.push({
        rule: 'continuity',
        severity: distance > 0.25 ? 'error' : 'warning',
        t0: after.start,
        t1: after.start,
        path: after.name,
        message: `"${after.name}" starts ${cm(distance)} from where "${before.name}" ended, so the robot jerks to catch up at the start.`,
        at: after.startPose,
      })
    }
    if (turn > settings.headingTolerance) {
      findings.push({
        rule: 'continuity',
        severity: turn > 20 ? 'error' : 'warning',
        t0: after.start,
        t1: after.start,
        path: after.name,
        message: `"${after.name}" starts facing ${Math.round(turn)}° differently than "${before.name}" ended, so the robot snaps around at the start.`,
        at: after.startPose,
      })
    }
  }
  return findings
}

/** Turns too sharp for the robot's turn rate limit at the speed the path allows. */
function turnRate(timeline: Timeline, robot: Robot): Finding[] {
  return timeline.paths.flatMap(run =>
    run.slowdowns
      .filter(s => s.unlimitedSpeed - s.slowestSpeed > 0.5)
      .map(s => ({
        rule: 'turn-rate' as const,
        severity: 'warning' as const,
        t0: s.t0,
        t1: s.t1,
        path: run.name,
        message:
          `Turns faster than the robot can at full speed (${span(s.t0, s.t1)}): it would need ${Math.round(degrees(s.neededTurnRate))}°/s, ` +
          `and its limit is ${Math.round(degrees(robot.maxAngularVelocity))}°/s. It has to slow from ${s.unlimitedSpeed.toFixed(1)} to ${s.slowestSpeed.toFixed(1)} m/s here, ` +
          `or it won't finish turning before the end of the path.`,
        at: timeline.samples.find(x => x.t >= s.t0),
      })),
  )
}

/** With only a navgrid: where the robot's center enters a blocked cell. */
function centerKeepout(timeline: Timeline, field: Field): Finding[] {
  if (!field.centerKeepout?.length) return []
  const cells = field.centerKeepout
  const groups = intervals(timeline, sample =>
    cells.some(c => contains(c, sample)) ? [{ key: 'navgrid', severity: 'warning', distance: 0, local: { x: 0, y: 0 }, at: sample, sample }] : [],
  )
  return groups.map(({ first, last }) => ({
    rule: 'center-keepout',
    severity: 'warning',
    t0: first.t,
    t1: last.t,
    path: first.path,
    message: `The robot's center enters a blocked area of the navgrid (${span(first.t, last.t)}).`,
    at: first,
  }))
}

export function check(timeline: Timeline, field: Field, robot: Robot, settings: CheckSettings = DEFAULT_SETTINGS): Finding[] {
  const on = (rule: Rule) => settings.rules[rule] !== false
  const findings = [
    ...contact(timeline, field, robot, settings).filter(f => on(f.rule)),
    ...(on('crossing') ? crossings(timeline, field, robot) : []),
    ...(on('continuity') ? continuity(timeline, settings) : []),
    ...(on('turn-rate') ? turnRate(timeline, robot) : []),
    ...(on('center-keepout') ? centerKeepout(timeline, field) : []),
  ]
  const order: Record<Severity, number> = { error: 0, warning: 1, info: 2 }
  return findings.sort((a, b) => order[a.severity] - order[b.severity] || a.t0 - b.t0)
}
