import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, RenderInput } from 'claude-code'

// One button per mentor skill. Pressing one puts the skill's command at the
// start of the prompt box; the student finishes the sentence and presses Enter.
type MentorButton = {
  key: string
  label: string
  shortLabel: string
  command: string
  // The tooltip on the button's info icon, and its help line in the terminal.
  description: string
}

const BUTTONS: readonly MentorButton[] = [
  {
    key: 'review',
    label: 'Review',
    shortLabel: 'Review',
    command: '/frc-mentor:review',
    description: 'Get feedback on code you wrote: bugs, robot risks, and design.',
  },
  {
    key: 'tour',
    label: 'Tour the code',
    shortLabel: 'Tour',
    command: '/frc-mentor:tour',
    description: 'Walk through how part of the robot code works, from button to motor.',
  },
  {
    key: 'style',
    label: 'Style check',
    shortLabel: 'Style',
    command: '/frc-mentor:style-check',
    description: 'Check naming, comments, and structure against the team style guide.',
  },
  {
    key: 'ideas',
    label: 'Feature ideas',
    shortLabel: 'Ideas',
    command: '/frc-mentor:suggest-features',
    description: 'Get feature ideas that fit this robot, with links to read.',
  },
  {
    key: 'plan',
    label: 'Plan something',
    shortLabel: 'Plan',
    command: '/frc-mentor:brainstorm',
    description: 'Think through how to build something before you write it.',
  },
  {
    key: 'report',
    label: 'Report bad answer',
    shortLabel: 'Report',
    command: '/frc-mentor:mentor-feedback',
    description: 'Tell the mentors one of my answers was wrong or unhelpful.',
  },
]

// Below this width the full labels wrap onto several rows, so the short ones are used.
const FULL_LABEL_MIN_COLUMNS = 110

// A mentor command already at the start of the draft, from an earlier press.
const LEADING_COMMAND = /^\/frc-mentor:[\w-]+\s*/

// VS Code draws no band above the prompt, so there the buttons live in this pane.
const PANE_ID = 'frc-mentor-buttons'
const PANE_TITLE = 'Ask the mentor'
const SHOW_BUTTONS_COMMAND = 'mentor-buttons'

// Whether the terminal's line-per-button help is open; kept for the session.
const isHelpOpen = atom({ plugin: 'frc-mentor', key: 'isHelpOpen' } as const, false)

// Mentor mode never changes robot code. The mentor may write only two places: its notes
// folder under ~/.claude/agent-memory/ (student notes give it file tools), and the project's
// ai-sandbox/ folder, for teaching materials such as diagrams, in a few non-code file types.
// The checks go by spelling: they only have to stop the mentor itself.
const FILE_WRITING_TOOLS = ['Write', 'Edit', 'MultiEdit', 'NotebookEdit']
const NOTES_FOLDER_SEGMENT = '/.claude/agent-memory/'
const SANDBOX_FOLDER = 'ai-sandbox'
// `.gitignore` is allowed so the sandbox can ignore itself and never reach the team's repo.
const SANDBOX_FILE = /(\.(html?|svg|md|txt|csv)|^\.gitignore)$/i
const EDIT_DENIED =
  "Mentor mode can't change robot code or project files. Describe the change so the student can make it. " +
  `Teaching materials (.html, .svg, .md, .txt, .csv) can go in the ${SANDBOX_FOLDER}/ folder when asked. ` +
  'A mentor can turn the FRC Mentor plugin off for themselves in /plugins.'

function normalize(path: string): string {
  return path.replace(/\\/g, '/')
}

function hasParentStep(path: string): boolean {
  return path.split('/').includes('..')
}

/** True when `path` is inside the mentor's notes folder. */
function isNotesPath(path: string): boolean {
  const normalized = normalize(path)
  return !hasParentStep(normalized) && normalized.toLowerCase().includes(NOTES_FOLDER_SEGMENT)
}

/** True when `path` is an allowed teaching file inside the project's ai-sandbox/ folder. */
function isSandboxPath(path: string, projectRoot: string): boolean {
  const normalized = normalize(path)
  if (hasParentStep(normalized)) {
    return false
  }
  const root = normalize(projectRoot).replace(/\/+$/, '').toLowerCase()
  const lower = normalized.toLowerCase()
  const isInside =
    lower.startsWith(`${root}/${SANDBOX_FOLDER}/`) ||
    lower.startsWith(`${SANDBOX_FOLDER}/`) ||
    lower.startsWith(`./${SANDBOX_FOLDER}/`)
  const name = normalized.slice(normalized.lastIndexOf('/') + 1)
  return isInside && SANDBOX_FILE.test(name)
}

/** Puts the button's command at the start of the prompt box, keeping whatever the student already typed. */
async function pressButton($: EngineInterface, button: MentorButton): Promise<void> {
  const { text } = await $.prompt.read()
  // Swap out an earlier press's command so presses don't stack up.
  const rest = text.trimStart().replace(LEADING_COMMAND, '')
  await $.prompt.fill({ text: `${button.command} ${rest}`, mode: 'replace' })
}

function escapeXml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/** A small "i" icon whose native tooltip is the button's description; it turns blue under the pointer. */
function infoIconSource(button: MentorButton): string {
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16">',
    `<title>${escapeXml(`${button.label}: ${button.description}`)}</title>`,
    '<style>.ink{fill:#8a8a8a}.ring{fill:none;stroke:#8a8a8a}',
    'svg:hover .ink{fill:#3b82f6}svg:hover .ring{stroke:#3b82f6}</style>',
    '<circle class="ring" cx="8" cy="8" r="6.5" stroke-width="1.3"/>',
    '<circle class="ink" cx="8" cy="4.9" r="1"/>',
    '<rect class="ink" x="7.2" y="6.8" width="1.6" height="4.8" rx="0.6"/>',
    '</svg>',
  ].join('')
}

// Where a tooltip link goes if someone clicks it instead of pointing at it.
const HELP_URL = 'https://github.com/RoboLancers/frc-mentor#finding-what-the-mentor-can-do'

/** A Markdown link whose title (the hover tooltip in a web view) is the button's description. */
function tooltipLink(button: MentorButton): string {
  const title = `${button.label}: ${button.description}`.replace(/"/g, "'")
  return `[ⓘ](${HELP_URL} "${title}")`
}

async function openButtonsPane($: EngineInterface): Promise<void> {
  await $.ui.open({ id: PANE_ID, title: PANE_TITLE })
}

/**
 * The buttons, drawn the same way in the band and the pane. Where the surface draws
 * The desktop app gives each button an info icon (an interactive Svg) with a tooltip.
 * VS Code draws Svg only as a still picture, so there each button gets a Markdown "i"
 * link whose title is the tooltip (being tried in the pilot), plus the help toggle.
 * The terminal has neither, so it gets the help toggle alone.
 */
async function drawButtons($: EngineInterface, e: RenderInput, bodyColumns: number, showLabel: boolean) {
  const table = $.ui.resolve(e)
  const { Box, Button, Text } = table
  // Every app's table names Svg, but only the desktop app makes it interactive.
  const Svg = e.surface === 'desktop' && 'Svg' in table ? table.Svg : undefined
  const Markdown = e.surface === 'vscode' && 'Markdown' in table ? table.Markdown : undefined
  const useFullLabels = bodyColumns >= FULL_LABEL_MIN_COLUMNS

  const label = showLabel ? [<Text dimColor>Ask the mentor:</Text>] : []

  const buttons = BUTTONS.map((button, index) => (
    <Box key={`pair-${button.key}`} flexDirection="row" alignItems="center">
      <Button
        key={button.key}
        label={useFullLabels ? button.label : button.shortLabel}
        hotkey={String(index + 1)}
        onPress={() => pressButton($, button)}
      />
      {Svg
        ? [
            <Svg
              source={infoIconSource(button)}
              alt={`${button.label}: ${button.description}`}
              width={16}
              height={16}
              isInteractive
            />,
          ]
        : []}
      {Markdown
        ? [<Markdown key={`tip-${button.key}`} text={tooltipLink(button)} dimColor />]
        : []}
    </Box>
  ))

  if (Svg) {
    return (
      <Box flexDirection="row" flexWrap="wrap" columnGap={1} alignItems="center">
        {label}
        {buttons}
      </Box>
    )
  }

  const isHelpShown = await read($, isHelpOpen)
  const helpLines = isHelpShown
    ? BUTTONS.map(button => (
        <Box key={`about-${button.key}`}>
          <Text dimColor>
            {button.label}: {button.description}
          </Text>
        </Box>
      ))
    : []

  return (
    <Box flexDirection="column">
      <Box flexDirection="row" flexWrap="wrap" columnGap={1}>
        {label}
        {buttons}
        <Button
          key="help"
          label={isHelpShown ? 'Hide help' : useFullLabels ? 'What do these do?' : '?'}
          hotkey="h"
          dimColor
          onPress={() => update($, isHelpOpen, isOpen => !isOpen)}
        />
      </Box>
      {helpLines}
    </Box>
  )
}

export const register: Register = on => {
  on('tool.call', { tool: FILE_WRITING_TOOLS }, async ($, e, next) => {
    const path = 'file_path' in e ? e.file_path : 'notebook_path' in e ? e.notebook_path : undefined
    if (typeof path !== 'string') {
      return { deny: EDIT_DENIED }
    }
    const isAllowed = isNotesPath(path) || (e.tool !== 'NotebookEdit' && isSandboxPath(path, await $.session.root()))
    return isAllowed ? next(e) : { deny: EDIT_DENIED }
  }).catch(($, e, next) => (next.called ? next(e) : { deny: EDIT_DENIED }))

  on('session.start', async ($, e, next) => {
    await $.command.register({ name: SHOW_BUTTONS_COMMAND, description: "Show the FRC Mentor's buttons" })
    if ((await $.session.surfaces()).includes('vscode')) {
      await openButtonsPane($)
    }
    return next(e)
  })

  // VS Code may attach after the session starts.
  on('session.attach', async ($, e, next) => {
    if (e.surface === 'vscode') {
      await openButtonsPane($)
    }
    return next(e)
  })

  // Reopens the pane after the student closes it (and shows it anywhere, for testing).
  on('command.run', { command: SHOW_BUTTONS_COMMAND }, async $ => {
    await openButtonsPane($)
    return {}
  }).catch(($, e, next) => (next.called ? next(e) : { text: "Couldn't open the mentor's buttons in this app." }))

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    // A survey owns the band while it's up. VS Code draws the band too, but the info
    // icons' tooltips only work in its pane, so there the buttons stay in the pane.
    if (e.props.hasSurvey || e.surface === 'vscode') {
      return next(e)
    }
    return drawButtons($, e, e.props.bodyColumns, true)
  })

  on('ui.render', { component: 'Pane' }, async ($, e, next) => {
    if (e.requestId !== PANE_ID) {
      return next(e)
    }
    return drawButtons($, e, e.props.bodyColumns, false)
  })
}
