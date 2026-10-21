import { describe, expect, test } from 'claude-code/testing'

const TOOL = 'mcp__frc-mentor__file_feedback'

describe('file_feedback tool', () => {
  test('files the report with gh and returns the issue link', async ($, on) => {
    const runs: { argv: readonly string[]; stdin?: string }[] = []
    on('process.run', ($, e) => {
      runs.push({ argv: e.argv, stdin: e.init?.stdin as string | undefined })
      return {
        value: {
          exitCode: 0,
          stdout: 'https://github.com/RoboLancers/frc-mentor/issues/7\n',
          stderr: '',
          isStdoutTruncated: false,
          isStderrTruncated: false,
        },
      }
    })

    const result = await $.tool.call({ tool: TOOL, title: 'Recommended Thread.sleep', body: 'Category: Technically wrong' })

    expect(JSON.stringify(result)).toContain('Filed: https://github.com/RoboLancers/frc-mentor/issues/7')
    expect(runs).toHaveLength(1)
    expect(runs[0]?.argv).toEqual([
      'gh', 'issue', 'create', '--repo', 'RoboLancers/frc-mentor',
      '--title', 'Mentor feedback: Recommended Thread.sleep',
      '--label', 'mentor-feedback', '--body-file', '-',
    ])
    expect(runs[0]?.stdin).toBe('Category: Technically wrong')
  })

  test('falls back to the form link when gh fails', async ($, on) => {
    on('process.run', () => ({
      value: { exitCode: 1, stdout: '', stderr: 'HTTP 404: Not Found\n', isStdoutTruncated: false, isStderrTruncated: false },
    }))

    const result = JSON.stringify(await $.tool.call({ tool: TOOL, title: 'x', body: 'y' }))

    expect(result).toContain('Not filed: HTTP 404: Not Found')
    expect(result).toContain('issues/new?template=mentor-feedback.yml')
  })

  test('refuses an empty report without running gh', async ($, on) => {
    let ran = false
    on('process.run', () => {
      ran = true
      return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    })

    const result = JSON.stringify(await $.tool.call({ tool: TOOL, title: '', body: 'y' }))

    expect(ran).toBe(false)
    expect(result).toContain('Not filed')
  })
})
