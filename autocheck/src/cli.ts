import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { checkProject } from './project'
import { textReport } from './report'
import { viewerHtml } from './viewer'

const HELP = `Checks a robot project's PathPlanner autos against the field. Runs locally.

Usage: frc-autocheck [project folder] [options]

  --auto NAME     Check only this auto (repeat for more)
  --html FILE     Also write an animated top-down viewer to FILE
  --json          Print the results as JSON instead of text
  --no-info       Leave out information-only findings (bumps, trenches)

Settings come from autocheck.json in the project folder (all optional):
  { "field": "2026-rebuilt", "robot": { "sides": { "front": "intake" }, "height": 0.6 },
    "clearance": 0.05, "rules": { "crossing": false } }

Exits with 1 when any auto has an error, so it can gate a pull request.`

function main(argv: string[]): number {
  let root = '.'
  const only: string[] = []
  let html: string | undefined
  let json = false
  let showInfo = true
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!
    if (arg === '--help' || arg === '-h') {
      console.log(HELP)
      return 0
    } else if (arg === '--auto') only.push(argv[++i] ?? '')
    else if (arg === '--html') html = argv[++i]
    else if (arg === '--json') json = true
    else if (arg === '--no-info') showInfo = false
    else if (arg.startsWith('-')) {
      console.error(`Unknown option ${arg}.\n\n${HELP}`)
      return 2
    } else root = arg
  }

  const result = checkProject(resolve(root), only)
  if (only.length && result.autos.length === 0) {
    console.error(`No auto named ${only.map(o => `"${o}"`).join(' or ')}.`)
    return 2
  }
  if (html) {
    const file = resolve(html)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, viewerHtml(result))
  }
  if (json) {
    console.log(JSON.stringify(result.autos.map(a => ({ auto: a.timeline.auto, findings: a.findings, notes: a.timeline.notes })), null, 2))
  } else {
    console.log(textReport(result, { showInfo }))
    if (html) console.log(`\nViewer: ${resolve(html)}`)
  }
  return result.autos.some(a => a.findings.some(f => f.severity === 'error')) ? 1 : 0
}

try {
  process.exitCode = main(process.argv.slice(2))
} catch (error) {
  console.error((error as Error).message)
  process.exitCode = 2
}
