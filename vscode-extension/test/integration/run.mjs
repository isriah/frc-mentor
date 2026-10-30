// Runs the extension inside a real VS Code against the server's end-to-end test server.
// Start that first, in another terminal:   cd ../server && npm run e2e -- --keep
// Then:                                     npm run build && node test/integration/run.mjs
import { runTests } from '@vscode/test-electron'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const extensionDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const server = process.env.FRC_MENTOR_TEST_SERVER ?? 'http://127.0.0.1:8797'

const up = await fetch(server).then(r => r.ok, () => false)
if (!up) {
  console.error(`No test server at ${server}. Run \`npm run e2e -- --keep\` in server/ first.`)
  process.exit(1)
}

// A tiny robot project to open.
const workspace = mkdtempSync(join(tmpdir(), 'frc-mentor-robot-'))
const robot = join(workspace, 'src', 'main', 'java', 'frc', 'robot')
mkdirSync(robot, { recursive: true })
mkdirSync(join(workspace, '.vscode'))
writeFileSync(join(robot, 'Robot.java'), 'package frc.robot;\n\npublic class Robot {\n  void teleopPeriodic() { motor.set(1); }\n}\n')
writeFileSync(join(workspace, '.env'), 'TOKEN=do-not-read\n')
writeFileSync(join(workspace, '.vscode', 'settings.json'), JSON.stringify({ 'frcMentor.serverUrl': server, 'frcMentor.devLogin': 'student-one' }))

try {
  await runTests({
    extensionDevelopmentPath: extensionDir,
    extensionTestsPath: join(extensionDir, 'test', 'integration', 'suite.cjs'),
    launchArgs: [workspace, '--disable-extensions', '--user-data-dir', mkdtempSync(join(tmpdir(), 'frc-mentor-vscode-'))],
  })
} catch (error) {
  console.error('Integration test failed:', error)
  process.exit(1)
}
