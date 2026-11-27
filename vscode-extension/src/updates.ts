import { createHash } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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

/** What a check did, for the "Check for updates" command. */
export type CheckResult =
  | { kind: 'no-server' | 'busy' | 'up-to-date' | 'waiting-for-reload'; version?: string }
  | { kind: 'installed'; version: string }
  | { kind: 'failed'; message: string }

export class Updater {
  private checking = false
  // Shows in the Output panel as "FRC Mentor", and VS Code also saves it with its other logs.
  readonly log = vscode.window.createOutputChannel('FRC Mentor', { log: true })

  constructor(
    private readonly extension: vscode.ExtensionContext,
    private readonly serverUrl: () => string | undefined,
  ) {
    extension.subscriptions.push(this.log)
  }

  private get running(): string {
    return String(this.extension.extension.packageJSON.version)
  }

  /** Checks now, then every few hours while VS Code stays open. */
  start(): void {
    // Never replace a copy someone is developing or testing.
    if (this.extension.extensionMode !== vscode.ExtensionMode.Production) {
      this.log.info(`Version ${this.running} in development or test mode: automatic updates are off.`)
      return
    }
    void this.check()
    const timer = setInterval(() => void this.check(), CHECK_EVERY_MS)
    this.extension.subscriptions.push({ dispose: () => clearInterval(timer) })
  }

  /** The "FRC Mentor: Check for updates" command: checks now and says what happened. */
  async checkFromCommand(): Promise<void> {
    const result = await this.check({ askToReload: false })
    switch (result.kind) {
      case 'no-server':
        void vscode.window.showWarningMessage('Set frcMentor.serverUrl first: FRC Mentor checks for updates on its server.')
        break
      case 'up-to-date':
        void vscode.window.showInformationMessage(`FRC Mentor ${this.running} is the newest version.`)
        break
      case 'busy':
        void vscode.window.showInformationMessage('FRC Mentor is already checking for an update.')
        break
      case 'waiting-for-reload':
      case 'installed':
        await this.offerReload(result.version!)
        break
      case 'failed':
        void vscode.window.showErrorMessage(`FRC Mentor couldn't update: ${result.message}`, 'Show log').then(choice => {
          if (choice) this.log.show()
        })
        break
    }
  }

  async check({ askToReload = true } = {}): Promise<CheckResult> {
    const server = this.serverUrl()
    if (!server) {
      return { kind: 'no-server' }
    }
    if (this.checking) {
      return { kind: 'busy' }
    }
    this.checking = true
    try {
      const response = await fetch(`${server}/extension/latest.json`, { headers: { 'cache-control': 'no-cache' } })
      if (!response.ok) {
        throw new Error(`the server answered ${response.status} for ${server}/extension/latest.json`)
      }
      const release = (await response.json()) as Partial<Release>
      if (typeof release.version !== 'string' || typeof release.sha256 !== 'string') {
        throw new Error("the server's latest.json is missing a version or checksum")
      }
      this.log.info(`Running ${this.running}; the server has ${release.version}.`)
      if (compareVersions(release.version, this.running) <= 0) {
        return { kind: 'up-to-date' }
      }
      // Installed already and waiting for a reload: don't download it again.
      if (this.extension.globalState.get<string>(INSTALLED_KEY) === release.version) {
        this.log.info(`${release.version} is installed and waiting for VS Code to reload.`)
        if (askToReload) await this.offerReload(release.version)
        return { kind: 'waiting-for-reload', version: release.version }
      }
      await this.install(server, release as Release)
      if (askToReload) await this.offerReload(release.version)
      return { kind: 'installed', version: release.version }
    } catch (error) {
      // Offline, the server is down, or VS Code refused the install: try again at the next check.
      const message = (error as Error).message ?? String(error)
      this.log.error(`Update failed: ${message}`)
      return { kind: 'failed', message }
    } finally {
      this.checking = false
    }
  }

  private async install(server: string, release: Release): Promise<void> {
    this.log.info(`Downloading ${release.version}...`)
    const response = await fetch(`${server}/extension/frc-mentor.vsix`, { headers: { 'cache-control': 'no-cache' } })
    if (!response.ok) {
      throw new Error(`the server answered ${response.status} for the download`)
    }
    const bytes = new Uint8Array(await response.arrayBuffer())
    if (createHash('sha256').update(bytes).digest('hex') !== release.sha256) {
      throw new Error('the download was incomplete or changed during a deploy (checksum mismatch)')
    }
    // A plain file on disk: VS Code's installer refuses a VSIX at a vscode-userdata: address such as
    // globalStorageUri ("No Servers"), which is what that folder is in WPILib's VS Code 1.105.
    const folder = await mkdtemp(join(tmpdir(), 'frc-mentor-update-'))
    const file = join(folder, `frc-mentor-${release.version}.vsix`)
    try {
      await writeFile(file, bytes)
      this.log.info(`Installing ${file}...`)
      await vscode.commands.executeCommand('workbench.extensions.installExtension', vscode.Uri.file(file))
    } finally {
      await rm(folder, { recursive: true, force: true }).catch(() => undefined)
    }
    await this.extension.globalState.update(INSTALLED_KEY, release.version)
    this.log.info(`Installed ${release.version}. It takes effect when VS Code reloads.`)
  }

  private async offerReload(version: string): Promise<void> {
    const choice = await vscode.window.showInformationMessage(`FRC Mentor updated to ${version}. Reload VS Code to finish.`, 'Reload now')
    if (choice === 'Reload now') {
      await vscode.commands.executeCommand('workbench.action.reloadWindow')
    }
  }
}
