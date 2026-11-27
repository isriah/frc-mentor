import * as vscode from 'vscode'
import { runTool } from './tools'
import { Updater } from './updates'
import { MentorView, serverUrl } from './view'

// The returned object is only for the integration test (test/integration).
export function activate(context: vscode.ExtensionContext): { view: MentorView; runTool: typeof runTool } {
  const view = new MentorView(context)
  new Updater(context, serverUrl).start()
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider('frcMentor.chat', view, { webviewOptions: { retainContextWhenHidden: true } }),
    vscode.commands.registerCommand('frcMentor.newConversation', () => view.newConversation()),
    vscode.commands.registerCommand('frcMentor.openConversation', () => view.pickConversation()),
    vscode.commands.registerCommand('frcMentor.askAboutSelection', () => view.focusForSelection()),
    vscode.commands.registerCommand('frcMentor.openDashboard', () => view.openDashboard()),
    vscode.commands.registerCommand('frcMentor.signOut', () => view.signOut()),
  )
  return { view, runTool }
}

export function deactivate(): void {}
