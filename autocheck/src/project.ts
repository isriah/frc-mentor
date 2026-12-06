import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { basename, isAbsolute, join } from 'node:path'
import rebuilt2026 from '../fields/2026-rebuilt.json'
import { check, DEFAULT_SETTINGS, type CheckSettings, type Finding, type Rule } from './checks'
import { fieldFrom, fieldFromNavGrid, type Field, type FieldFile, type NavGrid } from './field'
import { runAuto, type AutoFile, type PathFile, type Timeline } from './pathplanner'
import { robotFrom, type Robot, type RobotOverrides } from './robot'

// Everything about a robot project comes from its files: PathPlanner's folder, and an optional
// autocheck.json at the project root for what PathPlanner doesn't know.

/** Field files that ship with the checker, by name. A project can also point at its own file. */
export const BUNDLED_FIELDS: Record<string, FieldFile> = {
  '2026-rebuilt': rebuilt2026 as FieldFile,
}

export interface ProjectConfig {
  /** A bundled field name, a path to a field file, or "navgrid". Default: the bundled field for the WPILib season. */
  field?: string
  /** PathPlanner's folder. Default: src/main/deploy/pathplanner. */
  pathplanner?: string
  robot?: RobotOverrides
  clearance?: number
  gapTolerance?: number
  headingTolerance?: number
  turningThreshold?: number
  rules?: Partial<Record<Rule, boolean>>
}

export interface AutoResult {
  timeline: Timeline
  findings: Finding[]
}

export interface ProjectResult {
  field: Field
  robot: Robot
  autos: AutoResult[]
  notes: string[]
}

function readJson<T>(file: string): T {
  return JSON.parse(readFileSync(file, 'utf8')) as T
}

/** The WPILib season from GradleRIO's version in build.gradle, if there is one. */
function season(root: string): string | undefined {
  const gradle = join(root, 'build.gradle')
  if (!existsSync(gradle)) return undefined
  return /edu\.wpi\.first\.GradleRIO"\s+version\s+"(\d{4})/.exec(readFileSync(gradle, 'utf8'))?.[1]
}

function loadField(root: string, config: ProjectConfig, ppDir: string, notes: string[]): Field {
  let choice = config.field
  if (!choice) {
    const year = season(root)
    choice = Object.keys(BUNDLED_FIELDS).find(name => year && name.startsWith(year))
    if (!choice) {
      choice = 'navgrid'
      notes.push(`No field file for ${year ? `the ${year} season` : 'this season'}, so only the robot's center is checked against PathPlanner's navgrid. Set "field" in autocheck.json.`)
    }
  }
  if (choice === 'navgrid') {
    return fieldFromNavGrid(readJson<NavGrid>(join(ppDir, 'navgrid.json')))
  }
  const bundled = BUNDLED_FIELDS[choice]
  if (bundled) return fieldFrom(bundled)
  const file = isAbsolute(choice) ? choice : join(root, choice)
  if (!existsSync(file)) throw new Error(`Field "${choice}" isn't a bundled field (${Object.keys(BUNDLED_FIELDS).join(', ')}) or a file.`)
  return fieldFrom(readJson<FieldFile>(file))
}

export function checkProject(root: string, only: string[] = []): ProjectResult {
  const configFile = join(root, 'autocheck.json')
  const config = existsSync(configFile) ? readJson<ProjectConfig>(configFile) : {}
  const ppDir = join(root, config.pathplanner ?? join('src', 'main', 'deploy', 'pathplanner'))
  if (!existsSync(join(ppDir, 'autos'))) {
    throw new Error(`No PathPlanner autos in ${ppDir}. Run this in a robot project, or set "pathplanner" in autocheck.json.`)
  }
  const notes: string[] = []
  const settingsFile = join(ppDir, 'settings.json')
  const robot = robotFrom(existsSync(settingsFile) ? readJson(settingsFile) : {}, config.robot)
  if (!existsSync(settingsFile)) notes.push('No PathPlanner settings.json, so the robot is assumed to be 0.9 m square.')
  const field = loadField(root, config, ppDir, notes)
  const settings: CheckSettings = {
    clearance: config.clearance ?? DEFAULT_SETTINGS.clearance,
    gapTolerance: config.gapTolerance ?? DEFAULT_SETTINGS.gapTolerance,
    headingTolerance: config.headingTolerance ?? DEFAULT_SETTINGS.headingTolerance,
    turningThreshold: config.turningThreshold ?? DEFAULT_SETTINGS.turningThreshold,
    rules: config.rules ?? {},
  }

  const pathCache = new Map<string, PathFile | undefined>()
  const loadPath = (name: string) => {
    if (!pathCache.has(name)) {
      const file = join(ppDir, 'paths', `${name}.path`)
      pathCache.set(name, existsSync(file) ? readJson<PathFile>(file) : undefined)
    }
    return pathCache.get(name)
  }

  const names = readdirSync(join(ppDir, 'autos'))
    .filter(f => f.endsWith('.auto'))
    .map(f => basename(f, '.auto'))
    .filter(name => only.length === 0 || only.some(o => o.trim().toLowerCase() === name.trim().toLowerCase()))
    .sort((a, b) => a.localeCompare(b))
  const autos = names.map(name => {
    const timeline = runAuto(name, readJson<AutoFile>(join(ppDir, 'autos', `${name}.auto`)), loadPath, robot)
    return { timeline, findings: check(timeline, field, robot, settings) }
  })
  return { field, robot, autos, notes: [...notes, ...(field.notes ?? [])] }
}
