// Packs the mentor's prompt and skills (the same files the Claude Code plugin uses) plus the
// server's own prompts and dashboard into one JSON file the Worker imports. Run before
// `wrangler dev`, `wrangler deploy` and the tests; the output is git-ignored.
import { mkdirSync, readFileSync, readdirSync, existsSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const repo = join(dirname(fileURLToPath(import.meta.url)), '..')
const plugin = join(repo, 'plugins', 'frc-mentor')
const server = join(repo, 'server')
const outFile = join(server, 'src', 'generated', 'mentor-bundle.json')

/** Splits `---` frontmatter from the body. Handles the flat `key: value` lines our skills use. */
function parseFrontmatter(text) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text)
  if (!match) {
    return { meta: {}, body: text.trim() }
  }
  const meta = {}
  for (const line of match[1].split(/\r?\n/)) {
    const pair = /^([\w-]+):\s*(.*)$/.exec(line)
    if (!pair) {
      continue
    }
    let value = pair[2].trim()
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1)
    }
    meta[pair[1]] = value === 'true' ? true : value === 'false' ? false : value
  }
  return { meta, body: match[2].trim() }
}

/** Maintainer notes in the server prompts are HTML comments; the model never sees them. */
function stripComments(text) {
  return text.replace(/<!--[\s\S]*?-->/g, '').replace(/\n{3,}/g, '\n\n').trim()
}

function read(path) {
  return readFileSync(path, 'utf8').replace(/\r\n/g, '\n')
}

const mentor = parseFrontmatter(read(join(plugin, 'agents', 'mentor.md')))
const version = JSON.parse(read(join(plugin, '.claude-plugin', 'plugin.json'))).version

const skillsDir = join(plugin, 'skills')
const skills = readdirSync(skillsDir, { withFileTypes: true })
  .filter(entry => entry.isDirectory() && existsSync(join(skillsDir, entry.name, 'SKILL.md')))
  .map(entry => {
    const { meta, body } = parseFrontmatter(read(join(skillsDir, entry.name, 'SKILL.md')))
    return {
      name: meta.name ?? entry.name,
      description: meta.description ?? '',
      argumentHint: meta['argument-hint'] ?? null,
      userInvocable: meta['user-invocable'] !== false,
      body,
    }
  })
  .sort((a, b) => a.name.localeCompare(b.name))

const prompts = join(server, 'prompts')
const bundle = {
  pluginVersion: version,
  mentorPrompt: mentor.body,
  safetyPrompt: stripComments(read(join(prompts, 'safety.md'))),
  appPrompt: stripComments(read(join(prompts, 'app.md'))),
  screeningPrompt: stripComments(read(join(prompts, 'screening.md'))),
  skills,
  dashboardHtml: read(join(server, 'src', 'dashboard.html')),
  privacyNotice: read(join(server, 'PRIVACY.md')),
}

mkdirSync(dirname(outFile), { recursive: true })
writeFileSync(outFile, JSON.stringify(bundle, null, 2) + '\n')
console.log(`Mentor bundle: plugin ${version}, ${skills.length} skills -> ${outFile}`)
