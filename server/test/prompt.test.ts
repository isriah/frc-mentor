import { describe, expect, it } from 'vitest'
import { MENTOR_BUTTONS, SANDBOX_EXTENSIONS, SANDBOX_FOLDER } from '../../plugins/frc-mentor/hooks/shared'
import { expandCommand, findSkill, formatIdeContext, SKILLS, studentMessageText, SYSTEM_PROMPT } from '../src/prompt'
import { SANDBOX_FILE_NAME } from '../src/tools'

describe('definitions shared with the plugin (plugins/frc-mentor/hooks/shared.ts)', () => {
  it('has every button start a skill students can run', () => {
    for (const button of MENTOR_BUTTONS) {
      expect(findSkill(button.skill)?.userInvocable, `button "${button.label}"`).toBe(true)
      expect(expandCommand(`/${button.skill}`)?.skill.name).toBe(button.skill)
    }
  })

  it("matches mentor.md's own list of teaching-file types", () => {
    expect(SYSTEM_PROMPT).toContain(`${SANDBOX_FOLDER}/`)
    for (const extension of SANDBOX_EXTENSIONS) {
      expect(SYSTEM_PROMPT, `mentor.md should list .${extension}`).toContain(`\`.${extension}\``)
      expect(SANDBOX_FILE_NAME.test(`demo.${extension}`)).toBe(true)
    }
    expect(SANDBOX_FILE_NAME.test('Demo.java')).toBe(false)
  })
})

describe('system prompt', () => {
  it('starts with the plugin mentor instructions and adds the safety and app sections', () => {
    expect(SYSTEM_PROMPT.startsWith('You are a programming mentor')).toBe(true)
    expect(SYSTEM_PROMPT).toContain('## Talking with students safely')
    expect(SYSTEM_PROMPT).toContain('## Running in the FRC Mentor extension')
    expect(SYSTEM_PROMPT).toContain('`ref-style-guide`')
  })

  it('leaves out maintainer comments', () => {
    expect(SYSTEM_PROMPT).not.toContain('<!--')
    expect(SYSTEM_PROMPT).not.toContain('Maintainers:')
  })
})

describe('skills', () => {
  it('bundles every plugin skill, with reference skills hidden from commands', () => {
    const names = SKILLS.map(skill => skill.name)
    expect(names).toEqual(expect.arrayContaining(['review', 'tour', 'style-check', 'brainstorm', 'suggest-features', 'mentor-feedback', 'ref-season']))
    expect(findSkill('ref-season')?.userInvocable).toBe(false)
    expect(findSkill('review')?.userInvocable).toBe(true)
  })

  it('expands button commands with their arguments', () => {
    const expansion = expandCommand('/review src/main/java/frc/robot/subsystems/Hood.java')
    expect(expansion?.skill.name).toBe('review')
    expect(expansion?.text).toContain('Target: src/main/java/frc/robot/subsystems/Hood.java')
    expect(expansion?.text).not.toContain('$ARGUMENTS')
  })

  it('accepts the plugin command spelling too', () => {
    expect(expandCommand('/frc-mentor:tour autos')?.skill.name).toBe('tour')
  })

  it('leaves ordinary messages, unknown commands, and hidden references alone', () => {
    expect(expandCommand('why does my arm fall?')).toBeUndefined()
    expect(expandCommand('/deploy now')).toBeUndefined()
    expect(expandCommand('/ref-season')).toBeUndefined()
  })
})

describe('student messages', () => {
  it('includes notes only on the first message', () => {
    const first = studentMessageText({ message: 'hi', notes: '- knows commands', isFirstMessage: true })
    expect(first.text).toContain('<student_notes>\n- knows commands\n</student_notes>')
    const later = studentMessageText({ message: 'hi', notes: '- knows commands', isFirstMessage: false })
    expect(later.text).toBe('hi')
  })

  it('describes the selection', () => {
    const text = formatIdeContext({
      activeFile: 'src/Hood.java',
      languageId: 'java',
      selection: { startLine: 4, endLine: 5, text: 'motor.set(1);\nwhile (true) {}' },
    })
    expect(text).toContain('`src/Hood.java` open, with lines 4-5 selected')
    expect(text).toContain('```java\nmotor.set(1);')
  })

  it('cuts long selections', () => {
    const big = Array.from({ length: 500 }, (_, i) => `line ${i}`).join('\n')
    const text = formatIdeContext({ activeFile: 'a.java', selection: { startLine: 1, endLine: 500, text: big } })!
    expect(text).toContain('line 299')
    expect(text).not.toContain('line 300')
    expect(text).toContain('The selection was longer')
  })
})
