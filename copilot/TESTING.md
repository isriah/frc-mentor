# Copilot edit blocker and auto-enable: test results and hand tests

## What's in `prototype/`

- `edit-guard.mjs`: the Copilot version of the edit guard in `plugins/frc-mentor/hooks/register.tsx`. Copilot runs it before **every** tool call, in **every** agent, while the plugin is on. It allows read-only tools, and allows file writes only for teaching files (`.html .svg .md .txt .csv`, plus `.gitignore`) in `ai-sandbox/`. It denies shell commands, all other writes, MCP tools, and anything it doesn't recognize.
- `hooks.json`: the Copilot hook config that runs it. Copilot runs hook commands from the plugin's own folder, so the relative path works with both `bash` and `powershell`.

Neither file is in the plugin yet. To try them, copy both in (step 0 below).

## Already tested on Linux with Copilot CLI 1.0.103 (2026-10-25)

| Test | Result |
|:-|:-|
| 13 offline cases (`echo '<json>' \| node edit-guard.mjs`): reads, shell, sandbox `.md`/`.html`/`.gitignore`, robot file, sandbox mixed with robot file in one patch, `.java` in the sandbox, `../` escape, move out of the sandbox, Windows paths, GitHub MCP write tool, unreadable input | ✅ All correct |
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

These need VS Code signed in to Copilot, and a Windows machine. Use a scratch branch of this repo and a scratch copy of the robot code.

### 0. Put the prototype into the plugin (test branch only)

```bash
git switch -c copilot-guard-test
mkdir -p plugins/frc-mentor/copilot
cp copilot/prototype/edit-guard.mjs plugins/frc-mentor/copilot/
cp copilot/prototype/hooks.json plugins/frc-mentor/hooks.json
```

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

### Write down for each test

Pass/fail, the VS Code or CLI version, the harness, and the exact denial text. Put the results in `PHASE0-FINDINGS.md`.
