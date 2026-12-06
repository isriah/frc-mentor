import { rectangle, type Polygon } from './geometry'

// The robot comes from PathPlanner's settings.json (size with bumpers, speed limits), plus what
// PathPlanner doesn't know, from the team's autocheck.json: which side does what, and height.

export interface Robot {
  /** The outline with bumpers, in the robot frame: x forward, y left, meters. */
  outline: Polygon
  length: number
  width: number
  /** Names for the four sides, such as { front: 'intake' }, used in messages. */
  sides: Partial<Record<Side, string>>
  /** Height in meters, for overhead field elements. Unknown unless the team sets it. */
  height?: number
  maxVelocity: number
  maxAcceleration: number
  /** Radians per second. */
  maxAngularVelocity: number
}

export type Side = 'front' | 'back' | 'left' | 'right'

export interface PathPlannerSettings {
  robotWidth?: number
  robotLength?: number
  bumperOffsetX?: number
  bumperOffsetY?: number
  holonomicMode?: boolean
  defaultMaxVel?: number
  defaultMaxAccel?: number
  defaultMaxAngVel?: number
}

export interface RobotOverrides {
  sides?: Partial<Record<Side, string>>
  height?: number
}

export function robotFrom(settings: PathPlannerSettings, overrides: RobotOverrides = {}): Robot {
  const length = settings.robotLength ?? 0.9
  const width = settings.robotWidth ?? 0.9
  const dx = settings.bumperOffsetX ?? 0
  const dy = settings.bumperOffsetY ?? 0
  return {
    outline: rectangle(-length / 2 + dx, -width / 2 + dy, length / 2 + dx, width / 2 + dy),
    length,
    width,
    sides: overrides.sides ?? {},
    height: overrides.height,
    maxVelocity: settings.defaultMaxVel ?? 3,
    maxAcceleration: settings.defaultMaxAccel ?? 3,
    maxAngularVelocity: ((settings.defaultMaxAngVel ?? 540) * Math.PI) / 180,
  }
}

/** Names the part of the robot at a point in the robot frame, like "back-left corner" or "intake side". */
export function partName(robot: Robot, local: { x: number; y: number }): string {
  const halfLength = robot.length / 2
  const halfWidth = robot.width / 2
  const nearX = Math.abs(Math.abs(local.x) - halfLength) < 0.03
  const nearY = Math.abs(Math.abs(local.y) - halfWidth) < 0.03
  const fb: Side = local.x >= 0 ? 'front' : 'back'
  const lr: Side = local.y >= 0 ? 'left' : 'right'
  const label = (side: Side) => (robot.sides[side] ? `${robot.sides[side]} (${side})` : side)
  if (nearX && nearY) return `${fb}-${lr} corner`
  if (nearX) return `${label(fb)} side`
  if (nearY) return `${label(lr)} side`
  return 'body'
}
