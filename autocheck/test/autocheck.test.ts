import { describe, expect, it } from 'vitest'
import { check, DEFAULT_SETTINGS } from '../src/checks'
import { fieldFrom, type FieldFile } from '../src/field'
import { gap, overlaps, penetration, rectangle } from '../src/geometry'
import { curve, runAuto, type AutoFile, type PathFile } from '../src/pathplanner'
import { robotFrom } from '../src/robot'

const robot = robotFrom({ robotLength: 0.8, robotWidth: 0.8, defaultMaxVel: 4, defaultMaxAccel: 4, defaultMaxAngVel: 360 })

const boxField: FieldFile = {
  name: 'test field',
  length: 10,
  width: 5,
  flip: 'rotate',
  elements: [{ name: 'Blue box', kind: 'solid', rect: [4, 2, 5, 3], mirror: true }],
}

/** A straight path between two points, with handles a third of the way along. */
function line(from: [number, number], to: [number, number], startDeg = 0, endDeg = 0): PathFile {
  const [x0, y0] = from
  const [x1, y1] = to
  const dx = (x1 - x0) / 3
  const dy = (y1 - y0) / 3
  return {
    waypoints: [
      { anchor: { x: x0, y: y0 }, prevControl: null, nextControl: { x: x0 + dx, y: y0 + dy } },
      { anchor: { x: x1, y: y1 }, prevControl: { x: x1 - dx, y: y1 - dy }, nextControl: null },
    ],
    idealStartingState: { velocity: 0, rotation: startDeg },
    goalEndState: { velocity: 0, rotation: endDeg },
    useDefaultConstraints: true,
  }
}

function autoOf(paths: Record<string, PathFile>): { auto: AutoFile; load: (n: string) => PathFile | undefined } {
  return {
    auto: { command: { type: 'sequential', data: { commands: Object.keys(paths).map(pathName => ({ type: 'path', data: { pathName } })) } } },
    load: name => paths[name],
  }
}

function findingsFor(paths: Record<string, PathFile>) {
  const { auto, load } = autoOf(paths)
  const timeline = runAuto('test', auto, load, robot)
  return { timeline, findings: check(timeline, fieldFrom(boxField), robot, DEFAULT_SETTINGS) }
}

describe('geometry', () => {
  it('measures gaps and overlaps between shapes', () => {
    const a = rectangle(0, 0, 1, 1)
    expect(gap(a, rectangle(1.5, 0, 2, 1)).distance).toBeCloseTo(0.5)
    expect(overlaps(a, rectangle(0.9, 0, 2, 1))).toBe(true)
    expect(penetration(a, rectangle(0.9, 0, 2, 1))).toBeCloseTo(0.1)
    expect(penetration(a, rectangle(1.5, 0, 2, 1))).toBe(0)
  })
})

describe('field files', () => {
  it('adds the other alliance by rotating the field', () => {
    const field = fieldFrom(boxField)
    const red = field.elements.find(e => e.name === 'Red box')!
    expect(red.outline.map(p => [p.x, p.y])).toContainEqual([5, 2])
    expect(red.outline.map(p => [p.x, p.y])).toContainEqual([6, 3])
  })
})

describe('paths', () => {
  it('follows the curve and times it with the speed limits', () => {
    const points = curve(line([1, 1], [4, 1]))
    expect(points[points.length - 1]!.s).toBeCloseTo(3, 2)
    const { timeline } = findingsFor({ p: line([1, 1], [4, 1]) })
    const end = timeline.samples[timeline.samples.length - 1]!.t
    // 3 m from rest to rest at 4 m/s^2 with a 4 m/s cap: a triangle profile, 2 * sqrt(1.5 / 4 * 2)... about 1.73 s.
    expect(end).toBeGreaterThan(1.6)
    expect(end).toBeLessThan(1.9)
  })

  it('turns from the start heading to the end heading along the way', () => {
    const { timeline } = findingsFor({ p: line([1, 1], [4, 1], 0, 90) })
    const middle = timeline.samples[Math.floor(timeline.samples.length / 2)]!
    expect((middle.heading * 180) / Math.PI).toBeGreaterThan(30)
    expect((middle.heading * 180) / Math.PI).toBeLessThan(60)
  })
})

describe('checks', () => {
  it('passes a path that stays clear', () => {
    const { findings } = findingsFor({ p: line([1, 4], [8, 4]) })
    expect(findings.filter(f => f.severity !== 'info')).toEqual([])
  })

  it('finds a path that drives into a solid element, and how deep', () => {
    const { findings } = findingsFor({ p: line([1, 2.5], [8, 2.5]) })
    const hit = findings.find(f => f.rule === 'contact' && f.message.includes('Blue box'))!
    expect(hit.severity).toBe('error')
    expect(hit.message).toMatch(/goes \d+ cm into it/)
  })

  it('warns when the robot brushes past within the clearance', () => {
    // Robot half-width 0.4: center at y = 3.43 leaves 3 cm above the box.
    const { findings } = findingsFor({ p: line([1, 3.43], [8, 3.43]) })
    const brush = findings.find(f => f.message.startsWith('Brushes the Blue box'))!
    expect(brush.severity).toBe('warning')
    expect(brush.message).toContain('3 cm')
  })

  it('reports a starting pose inside an element separately from the drive', () => {
    const { findings } = findingsFor({ p: line([3.7, 2.5], [1, 2.5]) })
    expect(findings.some(f => f.rule === 'start-pose' && f.severity === 'error' && f.message.includes('10 cm'))).toBe(true)
  })

  it('flags paths that do not join up, by position and heading', () => {
    const { findings } = findingsFor({ a: line([1, 4], [3, 4], 0, 0), b: line([3.5, 4], [6, 4], 45, 45) })
    const joins = findings.filter(f => f.rule === 'continuity')
    expect(joins.some(f => f.message.includes('50 cm'))).toBe(true)
    expect(joins.some(f => f.message.includes('45°'))).toBe(true)
  })

  it('flags a turn the robot has to slow down for', () => {
    // A 180 degree turn packed into 0.6 m in the middle of a fast 6 m path needs far more than 360 deg/s.
    const path = { ...line([1, 4], [7, 4], 0, 180), rotationTargets: [{ waypointRelativePos: 0.45, rotationDegrees: 0 }, { waypointRelativePos: 0.55, rotationDegrees: 180 }] }
    const { findings } = findingsFor({ p: path })
    expect(findings.some(f => f.rule === 'turn-rate')).toBe(true)
  })

  it('does not flag a turn spread out enough for the limit', () => {
    // 180 degrees over 2 m peaks around 2.8 m/s, needing about 255 deg/s: under 360.
    const { findings } = findingsFor({ p: line([1, 4], [3, 4], 0, 180) })
    expect(findings.some(f => f.rule === 'turn-rate')).toBe(false)
  })

  it('names the corner that swings into something while turning', () => {
    // Spinning next to the box: center 0.5 m from it, corners reach about 0.57 m out.
    const { findings } = findingsFor({ p: line([3.4, 2.5], [3.45, 2.5], 0, 45) })
    const swing = findings.find(f => f.rule === 'turn-swing' || f.rule === 'start-pose' || f.rule === 'contact')
    expect(swing?.message).toMatch(/corner/)
  })
})
