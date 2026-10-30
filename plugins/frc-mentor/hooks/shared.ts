// The mentor buttons and the AI sandbox rules, in one place. Three things read this file:
//   - this plugin's hooks module (hooks/register.tsx), for Claude Code
//   - the FRC Mentor VS Code extension (vscode-extension/src/), for its panel and file tools
//   - the extension's server (server/src/tools.ts), which checks teaching-file names
// Change the buttons or the allowed file types here, not in those files. Keep it plain data with
// no imports, so all three can load it. agents/mentor.md lists the file types in its own words;
// a server test fails if that list drifts from this one.

export type MentorButton = {
  key: string
  label: string
  // Used where the full labels would wrap onto several rows.
  shortLabel: string
  // The skill the button starts: /frc-mentor:<skill> in Claude Code, /<skill> in the extension.
  skill: string
  // The tooltip, or the help line where tooltips don't show.
  description: string
}

export const MENTOR_BUTTONS: readonly MentorButton[] = [
  {
    key: 'review',
    label: 'Review',
    shortLabel: 'Review',
    skill: 'review',
    description: 'Get feedback on code you wrote: bugs, robot risks, and design.',
  },
  {
    key: 'tour',
    label: 'Tour the code',
    shortLabel: 'Tour',
    skill: 'tour',
    description: 'Walk through how part of the robot code works, from button to motor.',
  },
  {
    key: 'style',
    label: 'Style check',
    shortLabel: 'Style',
    skill: 'style-check',
    description: 'Check naming, comments, and structure against the team style guide.',
  },
  {
    key: 'ideas',
    label: 'Feature ideas',
    shortLabel: 'Ideas',
    skill: 'suggest-features',
    description: 'Get feature ideas that fit this robot, with links to read.',
  },
  {
    key: 'plan',
    label: 'Plan something',
    shortLabel: 'Plan',
    skill: 'brainstorm',
    description: 'Think through how to build something before you write it.',
  },
  {
    key: 'report',
    label: 'Report bad answer',
    shortLabel: 'Report',
    skill: 'mentor-feedback',
    description: 'Tell the mentors one of my answers was wrong or unhelpful.',
  },
]

// Teaching materials (diagrams, interactive pages, explainers) go only in this folder at the top
// of the project, and only as these file types. Never robot code.
export const SANDBOX_FOLDER = 'ai-sandbox'
export const SANDBOX_EXTENSIONS: readonly string[] = ['html', 'svg', 'md', 'txt', 'csv']

/** The allowed file types as people read them: ".html, .svg, .md, .txt, .csv". */
export function sandboxTypesText(): string {
  return SANDBOX_EXTENSIONS.map(extension => `.${extension}`).join(', ')
}
