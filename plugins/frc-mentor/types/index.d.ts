// The session state the button row keeps: whether the help lines are open.
export type IsHelpOpen = boolean

declare module 'claude-code' {
  interface PluginState {
    'frc-mentor': { isHelpOpen: IsHelpOpen }
  }
}
