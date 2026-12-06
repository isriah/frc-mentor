// Copies the team's settings from team.json (repo root) into every file that needs them: the
// plugin's marketplace and feedback links, the server's wrangler.jsonc, and the extension's
// publisher. Edit team.json, then run:
//
//   node scripts/configure-team.mjs          update the files
//   node scripts/configure-team.mjs --check  only report files that don't match team.json
//
// The server's `npm run bundle` (and so deploy, dev and the tests) runs the check, so a copy
// can't deploy with another team's settings by accident. See ADOPTING.md.
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const checkOnly = process.argv.includes('--check')

const problems = []
function fail(message) {
  problems.push(message)
}

let team
try {
  team = JSON.parse(readFileSync(join(repoRoot, 'team.json'), 'utf8'))
} catch (error) {
  console.error(`Can't read team.json: ${error.message}`)
  process.exit(2)
}

// ---- Check the values, so nothing malformed lands in a config file.

const LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/
const server = team.server ?? {}

if (typeof team.team !== 'string' || !team.team.trim() || /["\\\n]/.test(team.team)) {
  fail('"team" should be your team name, like "RoboLancers" (no quotes or backslashes).')
}
if (typeof team.repo !== 'string' || !/^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(team.repo)) {
  fail('"repo" should be the GitHub repository that holds your copy, as "owner/name".')
}
if (typeof team.extensionPublisher !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(team.extensionPublisher)) {
  fail('"extensionPublisher" should be lowercase letters, numbers and dashes, like "robolancers".')
}
if (!Array.isArray(server.mentors) || server.mentors.length === 0 || !server.mentors.every(login => typeof login === 'string' && LOGIN.test(login))) {
  fail('"server.mentors" should list at least one GitHub username, like ["your-username"].')
}
if (typeof server.githubOrg !== 'string' || (server.githubOrg !== '' && !LOGIN.test(server.githubOrg))) {
  fail('"server.githubOrg" should be your GitHub organization\'s name, or "" to allow only people on the roster.')
}
let validZone = false
try {
  new Intl.DateTimeFormat('en-US', { timeZone: server.timeZone })
  validZone = typeof server.timeZone === 'string' && server.timeZone.includes('/')
} catch {
  validZone = false
}
if (!validZone) {
  fail('"server.timeZone" should be a time zone name like "America/New_York" or "America/Los_Angeles".')
}
if (typeof server.databaseId !== 'string' || (server.databaseId !== '' && !/^[0-9a-f-]{36}$/.test(server.databaseId))) {
  fail('"server.databaseId" should be the id `wrangler d1 create frc-mentor` printed, or "" until you have one.')
}

if (problems.length > 0) {
  console.error('team.json has problems:\n' + problems.map(p => `  - ${p}`).join('\n'))
  process.exit(2)
}

// ---- Where each value goes. Each pattern has two groups around the value it replaces.

const repoUrl = `https://github.com/${team.repo}`
const mentorsName = `${team.team} programming mentors`

const targets = [
  {
    file: '.claude-plugin/marketplace.json',
    edits: [
      [/("owner":\s*\{\s*"name":\s*")[^"]*(")/, mentorsName],
      [/("url":\s*"https:\/\/github\.com\/)[^"]*(")/, team.repo],
    ],
  },
  ...['frc-mentor', 'frc-mentor-tools'].map(plugin => ({
    file: `plugins/${plugin}/.claude-plugin/plugin.json`,
    edits: [
      [/("author":\s*\{\s*"name":\s*")[^"]*(")/, mentorsName],
      [/("repository":\s*")[^"]*(")/, repoUrl],
    ],
  })),
  {
    file: 'plugins/frc-mentor/hooks/register.tsx',
    edits: [[/(const FEEDBACK_REPO = ')[^']*(')/, team.repo]],
  },
  {
    file: 'plugins/frc-mentor/skills/mentor-feedback/SKILL.md',
    edits: [[/(https:\/\/github\.com\/)[^/\s]+\/[^/\s]+(\/issues\/new\?template=mentor-feedback\.yml)/g, team.repo]],
  },
  {
    file: 'plugins/frc-mentor/tests/feedback-tool.test.ts',
    edits: [
      [/(https:\/\/github\.com\/)[^/\s]+\/[^/\s]+(\/issues\/7)/g, team.repo],
      [/('--repo', ')[^']*(')/, team.repo],
    ],
  },
  {
    file: 'examples/robot-repo-settings.github.json',
    edits: [[/("source":\s*"github",\s*"repo":\s*")[^"]*(")/, team.repo]],
  },
  {
    file: 'server/wrangler.jsonc',
    edits: [
      [/("database_id":\s*")[^"]*(")/, server.databaseId],
      [/("MENTOR_GITHUB_LOGINS":\s*")[^"]*(")/, server.mentors.join(',')],
      [/("GITHUB_ORG":\s*")[^"]*(")/, server.githubOrg],
      [/("TIME_ZONE":\s*")[^"]*(")/, server.timeZone],
    ],
  },
  {
    file: 'vscode-extension/package.json',
    edits: [
      [/("publisher":\s*")[^"]*(")/, team.extensionPublisher],
      [/("repository":\s*\{\s*"type":\s*"git",\s*"url":\s*")[^"]*(")/, repoUrl],
    ],
  },
  {
    file: 'vscode-extension/test/integration/suite.cjs',
    edits: [[/(getExtension\(')[^'.]+(\.frc-mentor'\))/, team.extensionPublisher]],
  },
]

// ---- Apply (or compare).

const changed = []
for (const target of targets) {
  const path = join(repoRoot, target.file)
  const before = readFileSync(path, 'utf8')
  let after = before
  for (const [pattern, value] of target.edits) {
    if (!pattern.test(after)) {
      fail(`${target.file}: couldn't find the place for "${value}" (${pattern}). Was the file reorganized?`)
      continue
    }
    pattern.lastIndex = 0
    after = after.replace(pattern, (_match, start, end) => `${start}${value}${end}`)
  }
  if (after !== before) {
    changed.push(target.file)
    if (!checkOnly) {
      writeFileSync(path, after)
    }
  }
}

if (problems.length > 0) {
  console.error(problems.map(p => `  - ${p}`).join('\n'))
  process.exit(2)
}

if (checkOnly) {
  if (changed.length > 0) {
    console.error(
      `These files don't match team.json:\n${changed.map(f => `  - ${f}`).join('\n')}\n` +
        'Run `node scripts/configure-team.mjs` from the repo root to update them (or fix team.json).',
    )
    process.exit(1)
  }
  console.log(`Team settings match team.json (${team.team}).`)
  process.exit(0)
}

console.log(changed.length > 0 ? `Updated for ${team.team}:\n${changed.map(f => `  - ${f}`).join('\n')}` : `Everything already matches team.json (${team.team}).`)
if (!server.databaseId) {
  console.log('\nNote: server.databaseId is empty. Fill it in before deploying the server (see ADOPTING.md).')
}
console.log(`
Your team's own content is in files you edit by hand (see ADOPTING.md):
  - plugins/frc-mentor/skills/ref-season/SKILL.md          your robot, WPILib version and vendor libraries
  - plugins/frc-mentor/skills/ref-style-guide/SKILL.md     your style rules
  - plugins/frc-mentor/skills/ref-exemplar-repos/SKILL.md  other teams' code you recommend
  - server/PRIVACY.md                                      only if you run the server for students`)
