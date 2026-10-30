import * as path from 'node:path'
import { describe, expect, it } from 'vitest'
import { SANDBOX_EXTENSIONS } from '../../plugins/frc-mentor/hooks/shared'
import { describeToolCall, FILE_REFERENCE, isInsideGit, isSecretPath, numberLines, resolveInside, SANDBOX_FILE_NAME } from '../src/paths'

const root = path.resolve('/robot')

describe('resolveInside', () => {
  it('resolves paths inside the project', () => {
    expect(resolveInside(root, 'src/main/java/Robot.java')).toBe(path.join(root, 'src', 'main', 'java', 'Robot.java'))
    expect(resolveInside(root, './build.gradle')).toBe(path.join(root, 'build.gradle'))
    expect(resolveInside(root, '')).toBe(root)
  })

  it('refuses paths that leave the project', () => {
    expect(resolveInside(root, '../secrets.txt')).toBeUndefined()
    expect(resolveInside(root, 'src/../../x')).toBeUndefined()
    expect(resolveInside(root, '/etc/passwd')).toBeUndefined()
    expect(resolveInside(root, 'C:\\Windows\\win.ini')).toBeUndefined()
  })
})

describe('secret files', () => {
  it('blocks likely secrets and git internals', () => {
    for (const file of ['.env', 'config/.env.local', 'keys/robot.pem', '.ssh/id_rsa', 'credentials.json']) {
      expect(isSecretPath(file)).toBe(true)
    }
    expect(isInsideGit('.git/config')).toBe(true)
  })

  it('allows normal robot files', () => {
    for (const file of ['src/main/java/frc/robot/Robot.java', 'vendordeps/Phoenix6.json', 'build.gradle', 'src/main/deploy/pathplanner/autos/Left.auto']) {
      expect(isSecretPath(file)).toBe(false)
    }
  })
})

describe('numberLines', () => {
  it('numbers the requested range', () => {
    expect(numberLines('a\nb\nc\n', 2, 3)).toBe('2\tb\n3\tc')
  })

  it('says when there is more', () => {
    const text = Array.from({ length: 2500 }, (_, i) => `line ${i + 1}`).join('\n')
    const out = numberLines(text)
    expect(out).toContain('2000\tline 2000')
    expect(out).not.toContain('line 2001')
    expect(out).toContain('Showing lines 1-2000 of 2500')
  })
})

describe('sandbox names', () => {
  it('allows every file type the plugin allows', () => {
    for (const extension of SANDBOX_EXTENSIONS) {
      expect(SANDBOX_FILE_NAME.test(`demo.${extension}`)).toBe(true)
    }
  })

  it('matches the server rule', () => {
    expect(SANDBOX_FILE_NAME.test('state-machine.svg')).toBe(true)
    expect(SANDBOX_FILE_NAME.test('Intake.java')).toBe(false)
    expect(SANDBOX_FILE_NAME.test('../x.html')).toBe(false)
  })
})

describe('file references in replies', () => {
  it('finds path:line references', () => {
    expect(FILE_REFERENCE.exec('src/main/java/frc/robot/subsystems/Hood.java:42')?.slice(1, 3)).toEqual([
      'src/main/java/frc/robot/subsystems/Hood.java',
      '42',
    ])
    expect(FILE_REFERENCE.exec('RobotContainer.java')?.[1]).toBe('RobotContainer.java')
    expect(FILE_REFERENCE.exec('motor.set(0)')).toBeNull()
  })
})

describe('describeToolCall', () => {
  it('says what the mentor is doing', () => {
    expect(describeToolCall({ id: '1', name: 'read_file', input: { path: 'src/Robot.java' } })).toBe('Reading src/Robot.java')
    expect(describeToolCall({ id: '2', name: 'get_diagnostics', input: {} })).toBe('Checking the Problems panel')
  })
})
