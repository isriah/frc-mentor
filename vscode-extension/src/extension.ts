import * as vscode from 'vscode'
import { runTool } from './tools'
import { Updater } from './updates'
import { MentorView, serverUrl } from './view'

// The returned object is only for the integration test (test/integration).
export function activate(context: vscode.ExtensionContext): { view: MentorView; runTool: typeof runTool; updater: Updater } {
  const view = new MentorView(context)
  const updater = new Updater(context, serverUrl)
  updater.start()
  void view.checkIn()
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider('frcMentor.chat', view, { webviewOptions: { retainContextWhenHidden: true } }),
    vscode.commands.registerCommand('frcMentor.newConversation', () => view.newConversation()),
    vscode.commands.registerCommand('frcMentor.openConversation', () => view.pickConversation()),
    vscode.commands.registerCommand('frcMentor.askAboutSelection', () => view.focusForSelection()),
    vscode.commands.registerCommand('frcMentor.openDashboard', () => view.openDashboard()),
    vscode.commands.registerCommand('frcMentor.signOut', () => view.signOut()),
    vscode.commands.registerCommand('frcMentor.checkForUpdates', () => updater.checkFromCommand()),
  )
  return { view, runTool, updater }
}

export function deactivate(): void {}
