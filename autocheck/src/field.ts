import { rectangle, type Polygon, type Vec } from './geometry'

// A season's field as data, so nothing about one game is in the code. Each element is a convex
// outline with a kind that says how the checks treat it:
//   solid     the robot must not touch it (hubs, towers, walls inside the field)
//   drivable  the robot drives over it (bumps, ramps); reported as information
//   overhead  the robot drives under it if it's short enough (trenches)
//   keepout   rules forbid entering it during auto
// Elements marked "mirror" also exist rotated or mirrored for the other alliance (see "flip").

export type ElementKind = 'solid' | 'drivable' | 'overhead' | 'keepout'

export interface FieldElement {
  name: string
  kind: ElementKind
  outline: Polygon
  /** Overhead elements: the space under them, in meters. */
  clearance?: number
  /** Where the outline came from and how exact it is, shown with any finding about it. */
  source?: string
}

export interface Field {
  name: string
  length: number
  width: number
  /** How the field maps blue to red: a 180 degree rotation, or a mirror across the center line. */
  flip: 'rotate' | 'mirror'
  elements: FieldElement[]
  /** Places the robot's center may not go, from a PathPlanner navgrid when no field file is used. */
  centerKeepout?: Polygon[]
  notes?: string[]
}

interface ElementFile {
  name: string
  kind: ElementKind
  rect?: [number, number, number, number]
  polygon?: [number, number][]
  clearance?: number
  source?: string
  mirror?: boolean
}

export interface FieldFile {
  name: string
  length: number
  width: number
  flip?: 'rotate' | 'mirror'
  notes?: string[]
  elements: ElementFile[]
}

function flipPoint(p: Vec, field: { length: number; width: number; flip: 'rotate' | 'mirror' }): Vec {
  return field.flip === 'rotate' ? { x: field.length - p.x, y: field.width - p.y } : { x: field.length - p.x, y: p.y }
}

function otherAlliance(name: string): string {
  if (/\bBlue\b/.test(name)) return name.replace(/\bBlue\b/, 'Red')
  if (/\bRed\b/.test(name)) return name.replace(/\bRed\b/, 'Blue')
  return `${name} (other alliance)`
}

export function fieldFrom(file: FieldFile): Field {
  const flip = file.flip ?? 'rotate'
  const field: Field = { name: file.name, length: file.length, width: file.width, flip, elements: [], notes: file.notes }
  for (const element of file.elements) {
    const outline = element.rect
      ? rectangle(...element.rect)
      : (element.polygon ?? []).map(([x, y]) => ({ x, y }))
    if (outline.length < 3) {
      throw new Error(`Field element "${element.name}" needs a rect or a polygon with at least 3 corners.`)
    }
    const base = { name: element.name, kind: element.kind, outline, clearance: element.clearance, source: element.source }
    field.elements.push(base)
    if (element.mirror) {
      field.elements.push({ ...base, name: otherAlliance(element.name), outline: outline.map(p => flipPoint(p, field)) })
    }
  }
  return field
}

export interface NavGrid {
  field_size: { x: number; y: number }
  nodeSizeMeters: number
  grid: boolean[][]
}

/**
 * A field from PathPlanner's navgrid, for seasons without a field file. The grid marks where the
 * robot's center may not go (obstacles already grown by about half a robot), so it can only check
 * the center, not the outline.
 */
export function fieldFromNavGrid(grid: NavGrid): Field {
  const size = grid.nodeSizeMeters
  const keepout: Polygon[] = []
  grid.grid.forEach((row, iy) =>
    row.forEach((blocked, ix) => {
      if (blocked) keepout.push(rectangle(ix * size, iy * size, (ix + 1) * size, (iy + 1) * size))
    }),
  )
  return {
    name: 'PathPlanner navgrid',
    length: grid.field_size.x,
    width: grid.field_size.y,
    flip: 'rotate',
    elements: [],
    centerKeepout: keepout,
    notes: [
      'No field file, so this uses PathPlanner\'s navgrid: it checks only where the robot\'s center goes, in 30 cm blocks. Corners and turns are not checked.',
    ],
  }
}
