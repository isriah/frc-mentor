import { describe, expect, test } from 'claude-code/testing'

const PLUGIN = 'frc-mentor'
const PANE_ID = 'frc-mentor-buttons'

function bandProps(bodyColumns: number, hasSurvey = false) {
  return {
    hasSurvey,
    isWorking: false,
    maxRows: 10,
    bodyColumns,
    scroll: { offset: 0, bodyRows: 9 },
    view: {},
  }
}

function paneProps(bodyColumns: number) {
  return {
    title: 'Ask the mentor',
    isFocused: false,
    bodyColumns,
    placement: 'inline' as const,
    scroll: { offset: 0, bodyRows: 11 },
    view: {},
  }
}

describe('mentor buttons', () => {
  test('the terminal band shows six buttons and a help toggle, no icons', async $ => {
    const narrow = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', component: 'AbovePrompt', props: bandProps(60) })
    const narrowLabels = (await narrow.findAll({ type: 'Button' })).map(b => b.props.label)
    expect(narrowLabels).toEqual(['Review', 'Tour', 'Style', 'Ideas', 'Plan', 'Report', '?'])
    await narrow.unmount()

    const wide = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', component: 'AbovePrompt', props: bandProps(140) })
    expect((await wide.find({ key: 'report' }))?.props.label).toBe('Report bad answer')
    expect((await wide.find({ key: 'help' }))?.props.label).toBe('What do these do?')
    await wide.unmount()
  })

  test('terminal help opens a line per button and closes again', async $ => {
    const band = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', component: 'AbovePrompt', props: bandProps(140) })
    expect(await band.find({ key: 'about-review' })).toBeUndefined()

    await band.press({ key: 'help' })
    expect((await band.find({ key: 'about-review' }))?.text).toMatch(/^Review: Get feedback/)
    expect((await band.find({ key: 'help' }))?.props.label).toBe('Hide help')

    await band.press({ key: 'help' })
    expect(await band.find({ key: 'about-review' })).toBeUndefined()
    await band.unmount()
  })

  test('the desktop band gives each button an info icon with its description as a tooltip', async $ => {
    const band = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', component: 'AbovePrompt', props: bandProps(140) })
    expect(await band.findAll({ type: 'Button' })).toHaveLength(6)
    expect(await band.find({ key: 'help' })).toBeUndefined()

    const icons = await band.findAll({ type: 'Svg' })
    expect(icons).toHaveLength(6)
    expect(icons[0]?.props.isInteractive).toBe(true)
    expect(String(icons[0]?.props.source)).toContain('<title>Review: Get feedback on code you wrote')
    expect(String(icons[5]?.props.alt)).toMatch(/^Report bad answer: /)
    await band.unmount()
  })

  test('the VS Code pane shows the buttons, tooltip links, and help', async $ => {
    const pane = await $.ui.mount({
      plugin: PLUGIN,
      surface: 'vscode',
      component: 'Pane',
      requestId: PANE_ID,
      props: paneProps(70),
    })
    const labels = (await pane.findAll({ type: 'Button' })).map(b => b.props.label)
    expect(labels).toEqual(['Review', 'Tour', 'Style', 'Ideas', 'Plan', 'Report', '?'])
    expect(await pane.findAll({ type: 'Svg' })).toHaveLength(0)
    const tips = await pane.findAll({ type: 'Markdown' })
    expect(tips).toHaveLength(6)
    expect(String(tips[0]?.props.text)).toContain('"Review: Get feedback on code you wrote')
    await pane.unmount()
  })

  test('VS Code leaves the band empty so the buttons live in the pane', async ($, on) => {
    on('ui.render', ($, e) => {
      const { Text } = $.ui.resolve(e)
      return <Text key="engine">engine band</Text>
    })
    const band = await $.ui.mount({ plugin: PLUGIN, surface: 'vscode' as never, component: 'AbovePrompt', props: bandProps(140) })
    expect(await band.findAll({ type: 'Button' })).toHaveLength(0)
    await band.unmount()
  })

  test('/mentor-buttons opens the pane', async ($, on) => {
    const opened: string[] = []
    on('ui.open', ($, e) => {
      opened.push(e.id)
      return { value: { isPlaced: true as const } }
    })

    await $.command.run({ command: 'mentor-buttons' })
    expect(opened).toEqual([PANE_ID])
  })

  test('a press puts the command in an empty prompt box', async ($, on) => {
    const filled: string[] = []
    on('prompt.read', () => ({ value: { text: '', cursor: 0 } }))
    on('prompt.fill', ($, e) => {
      filled.push(e.text)
      return { isFilled: true }
    })

    const band = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', component: 'AbovePrompt', props: bandProps(80) })
    await band.press({ key: 'review' })
    await band.unmount()

    const pane = await $.ui.mount({ plugin: PLUGIN, surface: 'vscode', component: 'Pane', requestId: PANE_ID, props: paneProps(70) })
    await pane.press({ key: 'plan' })
    await pane.unmount()

    expect(filled).toEqual(['/frc-mentor:review ', '/frc-mentor:brainstorm '])
  })

  test('a press keeps what the student typed and swaps an earlier command', async ($, on) => {
    let draft = 'my elevator code'
    const filled: string[] = []
    on('prompt.read', () => ({ value: { text: draft, cursor: draft.length } }))
    on('prompt.fill', ($, e) => {
      filled.push(e.text)
      draft = e.text
      return { isFilled: true }
    })

    const band = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', component: 'AbovePrompt', props: bandProps(80) })
    await band.press({ key: 'review' })
    await band.press({ key: 'style' })
    await band.unmount()

    expect(filled).toEqual(['/frc-mentor:review my elevator code', '/frc-mentor:style-check my elevator code'])
  })

  test('steps aside while a survey holds the band', async ($, on) => {
    // Stands in for the engine drawing the survey.
    on('ui.render', ($, e) => {
      const { Text } = $.ui.resolve(e)
      return <Text key="survey">How is Claude doing this session?</Text>
    })

    for (const surface of ['terminal', 'desktop'] as const) {
      const band = await $.ui.mount({ plugin: PLUGIN, surface, component: 'AbovePrompt', props: bandProps(80, true) })
      expect(await band.findAll({ type: 'Button' })).toHaveLength(0)
      expect(await band.find({ text: /How is Claude doing/ })).toBeDefined()
      await band.unmount()
    }
  })
})
