import { describe, expect, test } from 'claude-code/testing'

const NOTES = 'C:\\Users\\student\\.claude\\agent-memory\\frc-mentor-mentor'
const ROOT = 'C:\\robot'

describe('edit guard', () => {
  // Answers the project root the guard asks for, and counts the tool calls the guard lets through.
  function setUp(on: Parameters<Parameters<typeof test>[1]>[1]) {
    const runs = { count: 0 }
    on('session.root', () => ({ value: ROOT }))
    on('tool.call', () => {
      runs.count += 1
      return { result: 'done' }
    })
    return runs
  }

  test('blocks writes and edits to project files', async ($, on) => {
    const runs = setUp(on)

    const write = await $.tool.call({ tool: 'Write', file_path: 'C:/robot/src/main/java/frc/robot/Robot.java', content: 'x' })
    const edit = await $.tool.call({ tool: 'Edit', file_path: 'src/main/java/frc/robot/RobotContainer.java', old_string: 'a', new_string: 'b' })

    expect(runs.count).toBe(0)
    expect(JSON.stringify(write)).toContain("Mentor mode can't change robot code")
    expect(JSON.stringify(edit)).toContain("Mentor mode can't change robot code")
  })

  test('blocks file writes to the old notes folder (notes go through the MCP notes tools now)', async ($, on) => {
    const runs = setUp(on)

    const write = await $.tool.call({ tool: 'Write', file_path: `${NOTES}\\MEMORY.md`, content: '- [Hood review](hood.md)' })
    await $.tool.call({ tool: 'Edit', file_path: `${NOTES}/hood.md`.replace(/\\/g, '/'), old_string: 'a', new_string: 'b' })
    await $.tool.call({ tool: 'Write', file_path: 'C:\\Users\\student\\.frc-mentor\\notes\\pid.md', content: 'x' })

    expect(runs.count).toBe(0)
    expect(JSON.stringify(write)).toContain("Mentor mode can't change robot code")
  })

  test('leaves the MCP notes and feedback tools alone', async ($, on) => {
    const runs = setUp(on)

    await $.tool.call({ tool: 'mcp__plugin_frc-mentor_frc-mentor__notes_write', topic: 'pid', content: 'x', summary: 's' })
    await $.tool.call({ tool: 'mcp__plugin_frc-mentor_frc-mentor__file_feedback', title: 't', body: 'b' })

    expect(runs.count).toBe(2)
  })

  test('lets the mentor write teaching files in ai-sandbox', async ($, on) => {
    const runs = setUp(on)

    await $.tool.call({ tool: 'Write', file_path: `${ROOT}\\ai-sandbox\\pid-demo.html`, content: '<html></html>' })
    await $.tool.call({ tool: 'Write', file_path: 'ai-sandbox/state-machine.svg', content: '<svg/>' })
    await $.tool.call({ tool: 'Write', file_path: `${ROOT}/ai-sandbox/notes/homing.md`, content: '# Homing' })
    await $.tool.call({ tool: 'Write', file_path: `${ROOT}\\ai-sandbox\\.gitignore`, content: '*' })

    expect(runs.count).toBe(4)
  })

  test('blocks robot code and other file types in ai-sandbox', async ($, on) => {
    const runs = setUp(on)

    await $.tool.call({ tool: 'Write', file_path: `${ROOT}\\ai-sandbox\\Intake.java`, content: 'class Intake {}' })
    await $.tool.call({ tool: 'Write', file_path: `${ROOT}\\ai-sandbox\\build.gradle`, content: '' })
    await $.tool.call({ tool: 'Write', file_path: `${ROOT}\\ai-sandbox\\demo.py`, content: '' })

    expect(runs.count).toBe(0)
  })

  test('blocks a sandbox folder that is not at the project root', async ($, on) => {
    const runs = setUp(on)

    await $.tool.call({ tool: 'Write', file_path: `${ROOT}\\src\\main\\java\\ai-sandbox\\page.html`, content: '' })
    await $.tool.call({ tool: 'Write', file_path: 'D:\\other\\ai-sandbox\\page.html', content: '' })

    expect(runs.count).toBe(0)
  })

  test('blocks paths that step back out with ..', async ($, on) => {
    const runs = setUp(on)

    await $.tool.call({ tool: 'Write', file_path: `${NOTES}\\..\\..\\..\\robot\\Robot.java`, content: 'x' })
    await $.tool.call({ tool: 'Write', file_path: `${ROOT}\\ai-sandbox\\..\\src\\notes.md`, content: 'x' })

    expect(runs.count).toBe(0)
  })

  test('leaves reading alone', async ($, on) => {
    const runs = setUp(on)

    await $.tool.call({ tool: 'Read', file_path: 'C:/robot/src/main/java/frc/robot/Robot.java' })

    expect(runs.count).toBe(1)
  })
})
