import { createHash } from 'node:crypto'
import * as vscode from 'vscode'
import { compareVersions } from './version'

// The server publishes the newest extension next to itself (see scripts/build-extension-release.mjs),
// so mentors release an update by deploying the server. WPILib's VS Code turns off the Marketplace's
// update checks, so the extension checks its own server instead.

const CHECK_EVERY_MS = 6 * 60 * 60 * 1000
const INSTALLED_KEY = 'frcMentor.installedUpdate'

interface Release {
  version: string
  sha256: string
}

export class Updater {
  private checking = false

  constructor(
    private readonly extension: vscode.ExtensionContext,
    private readonly serverUrl: () => string | undefined,
  ) {}

  /** Checks now, then every few hours while VS Code stays open. */
  start(): void {
    // Never replace a copy someone is developing or testing.
    if (this.extension.extensionMode !== vscode.ExtensionMode.Production) {
      return
    }
    void this.check()
    const timer = setInterval(() => void this.check(), CHECK_EVERY_MS)
    this.extension.subscriptions.push({ dispose: () => clearInterval(timer) })
  }

  async check(): Promise<void> {
    const server = this.serverUrl()
    if (!server || this.checking) {
      return
    }
    this.checking = true
    try {
      const response = await fetch(`${server}/extension/latest.json`, { cache: 'no-store' })
      if (!response.ok) {
        return
      }
      const release = (await response.json()) as Partial<Release>
      const running = String(this.extension.extension.packageJSON.version)
      if (typeof release.version !== 'string' || typeof release.sha256 !== 'string' || compareVersions(release.version, running) <= 0) {
        return
      }
      // Installed already and waiting for a reload: don't download it again.
      if (this.extension.globalState.get<string>(INSTALLED_KEY) === release.version) {
        return
      }
      await this.install(server, release as Release)
    } catch (error) {
      // Offline, or the server is down: try again at the next check.
      console.warn('FRC Mentor update check failed', error)
    } finally {
      this.checking = false
    }
  }

  private async install(server: string, release: Release): Promise<void> {
    const response = await fetch(`${server}/extension/frc-mentor.vsix`, { cache: 'no-store' })
    if (!response.ok) {
      return
    }
    const bytes = new Uint8Array(await response.arrayBuffer())
    if (createHash('sha256').update(bytes).digest('hex') !== release.sha256) {
      // A partial download, or the server is mid-deploy.
      return
    }
    const file = vscode.Uri.joinPath(this.extension.globalStorageUri, `frc-mentor-${release.version}.vsix`)
    await vscode.workspace.fs.createDirectory(this.extension.globalStorageUri)
    await vscode.workspace.fs.writeFile(file, bytes)
    await vscode.commands.executeCommand('workbench.extensions.installExtension', file)
    await this.extension.globalState.update(INSTALLED_KEY, release.version)
    await vscode.workspace.fs.delete(file).then(undefined, () => undefined)
    const choice = await vscode.window.showInformationMessage(
      `FRC Mentor updated to ${release.version}. Reload VS Code to finish.`,
      'Reload now',
    )
    if (choice === 'Reload now') {
      await vscode.commands.executeCommand('workbench.action.reloadWindow')
    }
  }
}
