// Packages the VS Code extension and puts it where the server serves it: server/public/extension/.
// The extension checks /extension/latest.json and installs a newer version itself, so deploying
// the server (`npm run deploy`) is how an extension update reaches students. Output is git-ignored.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const repo = join(dirname(fileURLToPath(import.meta.url)), '..')
const extension = join(repo, 'vscode-extension')
const outDir = join(repo, 'server', 'public', 'extension')

const { version } = JSON.parse(readFileSync(join(extension, 'package.json'), 'utf8'))
// Run npm through a shell so npm.cmd works on Windows; cwd keeps paths with spaces out of the command.
const build = spawnSync('npm run package', { cwd: extension, shell: true, stdio: 'inherit' })
if (build.status !== 0) {
  console.error('Packaging the extension failed. Run `npm install` in vscode-extension/ first.')
  process.exit(build.status ?? 1)
}

const vsix = readFileSync(join(extension, `frc-mentor-${version}.vsix`))
mkdirSync(outDir, { recursive: true })
copyFileSync(join(extension, `frc-mentor-${version}.vsix`), join(outDir, 'frc-mentor.vsix'))
const sha256 = createHash('sha256').update(vsix).digest('hex')
writeFileSync(join(outDir, 'latest.json'), JSON.stringify({ version, sha256 }, null, 2) + '\n')
console.log(`Extension ${version} ready to publish (${vsix.length} bytes, sha256 ${sha256.slice(0, 12)}...)`)
