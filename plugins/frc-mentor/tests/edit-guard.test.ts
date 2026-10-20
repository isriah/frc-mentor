import { describe, expect, test } from 'claude-code/testing'

const NOTES = 'C:\\Users\\student\\.claude\\agent-memory\\frc-mentor-mentor'

describe('edit guard', () => {
  test('blocks writes and edits to project files', async ($, on) => {
    let toolRuns = 0
    on('tool.call', () => {
      toolRuns += 1
      return { result: 'done' }
    })

    const write = await $.tool.call({ tool: 'Write', file_path: 'C:/robot/src/main/java/frc/robot/Robot.java', content: 'x' })
    const edit = await $.tool.call({ tool: 'Edit', file_path: 'src/main/java/frc/robot/RobotContainer.java', old_string: 'a', new_string: 'b' })

    expect(toolRuns).toBe(0)
    expect(JSON.stringify(write)).toContain("Mentor mode can't change project files")
    expect(JSON.stringify(edit)).toContain("Mentor mode can't change project files")
  })

  test('lets the mentor write its notes', async ($, on) => {
    let toolRuns = 0
    on('tool.call', () => {
      toolRuns += 1
      return { result: 'done' }
    })

    await $.tool.call({ tool: 'Write', file_path: `${NOTES}\\MEMORY.md`, content: '- [Hood review](hood.md)' })
    await $.tool.call({ tool: 'Edit', file_path: `${NOTES}/hood.md`.replace(/\\/g, '/'), old_string: 'a', new_string: 'b' })

    expect(toolRuns).toBe(2)
  })

  test('blocks a notes-folder path that steps back out with ..', async ($, on) => {
    let toolRuns = 0
    on('tool.call', () => {
      toolRuns += 1
      return { result: 'done' }
    })

    await $.tool.call({ tool: 'Write', file_path: `${NOTES}\\..\\..\\..\\robot\\Robot.java`, content: 'x' })

    expect(toolRuns).toBe(0)
  })

  test('leaves reading alone', async ($, on) => {
    let toolRuns = 0
    on('tool.call', () => {
      toolRuns += 1
      return { result: 'contents' }
    })

    await $.tool.call({ tool: 'Read', file_path: 'C:/robot/src/main/java/frc/robot/Robot.java' })

    expect(toolRuns).toBe(1)
  })
})
