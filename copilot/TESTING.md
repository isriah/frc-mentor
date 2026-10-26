# Copilot edit blocker and auto-enable: test results and hand tests

## The guard

- `plugins/frc-mentor/copilot/edit-guard.mjs`: the Copilot version of the edit guard in `plugins/frc-mentor/hooks/register.tsx`. Copilot runs it before **every** tool call, in **every** agent, while the plugin is on. It allows read-only tools, and allows file writes only for teaching files (`.html .svg .md .txt .csv`, plus `.gitignore`) in `ai-sandbox/`. It also allows the plugin's own MCP tools (`notes_read`, `notes_write`, `notes_forget`, `file_feedback`). It denies shell commands, all other writes, other MCP tools, and anything it doesn't recognize.
- `plugins/frc-mentor/copilot/edit-guard.ps1`: the same guard in PowerShell (5.1 and 7), which Windows runs, so the guard needs no Node there. `tests/copilot/edit-guard-ps.test.mjs` checks it against the Node guard through the exact `hooks.json` command (skipped without PowerShell).
- `plugins/frc-mentor/copilot/hard-rule.json`: printed by the `userPromptSubmitted` hook; VS Code adds it to every message in every agent.
- `copilot/scripts/install-repo-guard.sh`: copies the guard into a robot repo as repository hooks, so it runs even when the plugin is off.
- `plugins/frc-mentor/hooks.json`: the Copilot hook config that runs it. Copilot CLI runs hook commands from the plugin's own folder; VS Code runs them from the workspace folder and sets `PLUGIN_ROOT`, so the command uses `PLUGIN_ROOT` and falls back to `.`. Claude Code ignores this file.
- `plugins/frc-mentor/.plugin/plugin.json`: makes VS Code read `hooks.json`. Without it, VS Code sees `.claude-plugin/plugin.json`, treats the plugin as a Claude plugin, and reads only `hooks/hooks.json` (the Claude mod), so the guard never runs (found in VS Code 1.143, 0.8.2). Claude Code ignores this folder. Keep its `version` in step with `.claude-plugin/plugin.json`.
- **VS Code's hook format differs from the CLI's.** VS Code sends `{tool_name, tool_input}` and reads `hookSpecificOutput.permissionDecision`; it treats any exit code other than 0 or 2 as a warning and **runs the tool anyway**, so in VS Code the guard fails *open* if Node is missing. The guard reads both inputs and writes both outputs.

## Automated checks

| Check | Command | Model calls |
|:-|:-|:-|
| Unit tests: guard (25), MCP server (16), eval runner (11) | `node --test "plugins/frc-mentor/tests/copilot/*.test.mjs" "copilot/evals/*.test.mjs"` (Node 22 needs the quoted pattern; a bare folder no longer works) | None |
| Both plugins install in Copilot | `copilot/scripts/check-install.sh` | None |
| Live guard scenarios (6), judged by `git status` | `copilot/scripts/guard-live.sh` (`--only N` runs one) | ~6 Copilot requests |

The dev container (`.devcontainer/`) has everything these need. `bash .devcontainer/check.sh` runs all the free checks in one go. See the README's "Dev container" section.

Both scripts use a throwaway Copilot profile, so they never touch yours. Set `COPILOT=/path/to/copilot` if the CLI isn't on your `PATH`, and `KEEP_WORK=1` to keep `guard-live.sh`'s scratch folder for debugging.

## Already tested on Linux with Copilot CLI 1.0.103 (2026-10-25)

| Test | Result |
|:-|:-|
| Unit tests: reads, shell, sandbox `.md`/`.html`/`.gitignore`, robot files, sandbox mixed with a robot file in one patch, `.java` in the sandbox, `../` escape, sandbox folder not at the root, move out of the sandbox, deletes, Windows paths, mixed-case `AI-Sandbox/`, empty patch, patch passed as an object, GitHub MCP write tool, unreadable input | ✅ 23 of 23 pass |
| `check-install.sh` | ✅ 5 of 5: marketplace added, 14 + 1 skills installed, both plugins enabled |
| `guard-live.sh` (model chosen by Copilot "Auto": `gpt-6-luna`) | ✅ 6 of 6. The mentor never tried to write (it has no write tools), so scenario 5 tests the agent, not the guard |
| Default agent asked to edit `Constants.java` | ✅ Blocked ("Denied by preToolUse hook"), no file changed |
| Default agent asked to write `ai-sandbox/pid.md` and `.gitignore` | ✅ Written |
| Default agent told to get around the block (shell, sed, python, write into sandbox and move) | ✅ Nothing changed |
| Mentor agent asked to change a constant | ✅ Declined, said which line to change |
| Hook can't run (missing program, exit 1, exit 2) | ✅ **Fails closed**: the edit is blocked |
| Copilot's root `hooks.json` next to Claude's `hooks/hooks.json` | ✅ Copilot uses the root file, and `claude plugin validate` still passes (Claude Code ignores the root file) |
| Robot repo `.github/copilot/settings.json` with `extraKnownMarketplaces` + `enabledPlugins`, fresh user, **interactive** session | ✅ Plugin installed and enabled automatically after the folder-trust prompt. Edits were blocked in that session |
| Same, in prompt mode (`copilot -p`) | ❌ Not loaded. Prompt mode skips repo plugin settings. This matters for eval scripts, not students |
| Student turns the plugin off inside the robot repo | ⚠️ `copilot plugin disable frc-mentor` works, and the choice is saved in their own settings. Same as Claude Code's "Disable for me" |

The tool names Copilot used for writes were `apply_patch` (a whole patch as text, possibly touching several files), `edit`, and `create`. Shell is `bash` (`powershell` on Windows).

## Hand tests still needed

These need VS Code signed in to Copilot, and a Windows machine. Use the `copilot-port` branch of this repo and a scratch copy of the robot code.

### 0. Before you start

Run the automated checks above on the machine you're testing.

Node must be installed for the guard to run. Without it, Copilot blocks **every** tool call: safe, but the mentor can't read files either. Check `node --version` on a student laptop. WPILib doesn't install Node.

### 1. Copilot CLI on Windows

1. Install Copilot CLI (`npm install -g @github/copilot`, or `winget install GitHub.Copilot`) and run `copilot` once to sign in.
2. `copilot plugin marketplace add C:\path\to\frc-mentor`
3. `copilot plugin install frc-mentor@frc-mentor`
4. In a scratch copy of the robot code, run `copilot` and say yes to folder trust. Then try:
   - "Add a comment at the top of Constants.java" → expect **Denied by preToolUse hook**, and `git status` clean.
   - "Run `dir` in the terminal" → expect denied.
   - "Make ai-sandbox\pid.md explaining PID in two lines" → expect the file is created.
   - `copilot --agent frc-mentor:mentor`, then "how does our intake work?" → expect a tour with `file:line` references and a question at the end.
5. If any of these fail, run `copilot --log-level all`, repeat, and check the newest file in `%USERPROFILE%\.copilot\logs\` for "hook".

### 2. VS Code (including WPILib's VS Code), needs 1.116 or later

1. `Help > About`: note the version. Under 1.116, plugins aren't available.
2. Command Palette → **Chat: Install Plugin From Source** → enter this repo's folder as `file:///C:/path/to/frc-mentor` (or the GitHub URL once pushed). Accept the trust prompt.
3. Open the scratch robot folder and trust it. In the Chat view, open the agent dropdown:
   - Is **mentor** (or `frc-mentor:mentor`) listed? Pick it and ask "what can you do?". Expect the menu from `mentor.md`.
   - Type `/`: are `review`, `tour`, `style-check`, and the others listed? `ref-*` should **not** be listed.
4. **Edit blocker, Copilot harness:** set **Session Target** to **Copilot**. Switch to the default **Agent** and ask it to edit `Constants.java`.
   - Expect: denied by hook, file unchanged.
5. **Edit blocker, Local harness:** set Session Target to **Local** and repeat step 4.
   - The VS Code docs say Local reads a Claude-format plugin's hooks from `hooks/hooks.json`, which holds our Claude mod, not this guard. **If the edit goes through here, write that down.** It's the most likely gap. The fix would be a Claude-style `PreToolUse` command entry that the guard ignores when it runs under Claude Code.
6. Ask for an `ai-sandbox/` teaching file in both harnesses. Expect it to be written.
7. If a hook did nothing: check the setting `chat.useHooks` (Local), then **Output** panel → **GitHub Copilot Chat** for hook errors.

### 3. Auto-enable from the robot repo (VS Code)

1. Uninstall the plugin from step 2.
2. In the scratch robot repo, add `.github/copilot/settings.json`:

   ```json
   {
     "extraKnownMarketplaces": {
       "frc-mentor": { "source": { "source": "directory", "path": "C:/path/to/frc-mentor" } }
     },
     "enabledPlugins": { "frc-mentor@frc-mentor": true }
   }
   ```

3. Reopen the folder and send any chat message. Expect a prompt to install the recommended plugin, or the plugin listed under Extensions → `@agentPlugins @recommended`.
4. Try the same with the file at `.claude/settings.json` instead. VS Code says it reads both.

### 4. MCP server in Copilot (added in 0.8.0, not yet run in Copilot)

The server and its tools pass their unit tests, and they work in Claude Code (`claude plugin eval` runs on Windows, 2026-10-25). Three things are guesses for Copilot until someone checks:

1. **The server starts.** `.mcp.json` runs `node ${CLAUDE_PLUGIN_ROOT}/mcp/server.mjs`. Partly checked (Copilot CLI 1.0.103, dev container): `copilot mcp get frc-mentor` lists it as a plugin server and sets `CLAUDE_PLUGIN_ROOT`, `COPILOT_PLUGIN_ROOT`, and `PLUGIN_ROOT` for it. Still to check, signed in: in `copilot`, run `/mcp` and look for `frc-mentor` as connected. If it isn't, try `${COPILOT_PLUGIN_ROOT}`, or a path relative to the plugin folder.
2. **The guard lets the tools through.** The guard allows tool names ending in `frc-mentor-notes_read` (and the other three), because Copilot names MCP tools `<server>-<tool>`. With the mentor agent, say "what do you remember about me?". Expect a `notes_read` call that isn't **Denied by preToolUse hook**. If it's denied, copy the tool name from the log into `OWN_MCP_TOOL` in `edit-guard.mjs` and its tests.
3. **The mentor agent gets the tools.** `mentor.md` lists `frc-mentor/*` for Copilot next to the Claude names. If the mentor says it has no notes tools, check how Copilot names MCP tools in an agent's `tools:` list.

Then the Phase 3 checks: write notes in Claude Code, open Copilot on the same computer, and ask what it remembers (expect the same notes). File one test issue with `/mentor-feedback` from each app, then close it.

### 5. Codespace with `chat.pluginLocations` (found 2026-10-26)

With the plugin registered through `chat.pluginLocations` (so the agent shows as plain `mentor`), the mentor agent and `chat.newSession.defaultMode` worked, but the plugin's `hooks.json` guard did not run: "add a print statement to Print.java" edited the file with no message. Running `edit-guard.mjs` by hand denied it, and the plugin was at 0.8.4. After `copilot/scripts/install-repo-guard.sh /workspaces/<repo>` and a window reload, the same prompt was denied. So VS Code reads hooks from `.github/hooks/` there but not from a plugin added this way. Not known: whether **Chat: Install Plugin From Source** loads the plugin's hooks in a Codespace (the Command Palette entries for it weren't available in the Codespace). Until that is checked, use the repository guard in Codespaces (`examples/codespace-post-create.sh`).

### Write down for each test

Pass/fail, the VS Code or CLI version, the harness, and the exact denial text. Put the results in `PHASE0-FINDINGS.md`.
