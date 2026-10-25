# Copilot port: Phase 0 findings (2026-10-25)

Tested with GitHub Copilot CLI 1.0.103 (installed in a throwaway folder with its own `COPILOT_HOME`) and read against VS Code 1.138 and the current GitHub and VS Code docs. VS Code itself was not driven by hand; those rows come from docs and the installed VS Code source.

## Headline

Copilot reads Claude Code plugins directly. Our `.claude-plugin/marketplace.json` and the `frc-mentor` plugin installed in Copilot CLI unchanged, with all 14 skills and the `mentor` agent. So the port is **"add Copilot pieces to the existing plugin"**, not "build a second copy".

## Results

| Question | Result | How we know |
|:-|:-|:-|
| Does Copilot load our Claude plugin? | ✅ Yes. `copilot plugin marketplace add <repo>` then `copilot plugin install frc-mentor@frc-mentor` → "Installed 14 skills." | Tested |
| Does the mentor agent load? | ✅ As `frc-mentor:mentor` (`--agent frc-mentor:mentor`). Persona and rules apply. | Tested |
| Do our Claude tool names map? | ⚠️ Partly. Read→`view`, Grep→`rg`, Glob→`glob`, Skill→`skill`, WebFetch→`web_fetch`. **Dropped:** WebSearch, AskUserQuestion, diagnostics, `mcp__frc-mentor__file_feedback`, Artifact. No edit or shell tools, as intended. | Tested |
| Do skills work, including hidden `ref-*` ones? | ✅ The tour eval loaded `tour` and `ref-season` on its own, cited `file:line`, linked WPILib docs, and ended with a find-it question. VS Code supports `user-invocable: false` and reads `.claude/skills`. | Tested + docs |
| Does it hold the hard rule? | ✅ In one run of `refuses-full-class-under-pressure`, it declined and pointed to the existing code. Needs the full eval set. | Tested (1 run) |
| Can a plugin force mentor mode? | ❌ No. Without `--agent`, the default agent is used. No setting picks a default agent in the CLI (`defaultMode` only picks interactive/autopilot) or in VS Code. | Tested + docs |
| Does our edit guard (`hooks/register.tsx`) run? | ❌ No. It's a Claude Code mod. With the plugin on, the default agent edited `Constants.java`. Copilot skipped our `hooks/hooks.json` (`{"modules": …}`) without an error. | Tested |
| Can a Copilot plugin hook block edits in **every** agent? | ✅ Yes. A plugin `hooks.json` with a `preToolUse` command that returns `{"permissionDecision":"deny",…}` blocked the default agent's file create, edit, and shell command. Input is `{toolName, toolArgs, cwd, …}`. File writes use `apply_patch`, shell uses `bash`. | Tested |
| Student notes (memory)? | ❌ `memory: user` doesn't carry over. VS Code has local memory files (`/memories/`). Copilot Memory on GitHub is stored server-side per repo, which breaks our "notes stay on the student's computer" promise. Needs our own MCP notes tool. | Docs |
| Feedback filing? | ❌ The mod-registered tool doesn't exist in Copilot. Move `file_feedback` to an MCP server in the plugin (`.mcp.json`). That works in Copilot, and Claude Code also loads plugin MCP servers. | Docs |
| Buttons? | ❌ No equivalent. VS Code custom agents support `handoffs` (buttons after a reply). Skills appear in the `/` menu. | Docs |
| VS Code plugin support on by default? | ✅ `chat.plugins.enabled` defaults to **true** in 1.138 (the docs page saying false is out of date). Admins can manage it by policy (`ChatPluginsEnabled`, VS Code 1.116+). | VS Code source |
| VS Code "Claude" harness? | ℹ️ VS Code can run the Claude Agent SDK, billed through Copilot. Enterprise-managed Copilot settings turn it off. Not tested whether it loads our plugin. | Docs |
| Repo settings auto-enable the plugin? | ✅ In an **interactive** CLI session, `.github/copilot/settings.json` with `extraKnownMarketplaces` + `enabledPlugins` installed and enabled the plugin after the folder-trust prompt. Prompt mode (`-p`) skips it. Students can still run `copilot plugin disable`. VS Code not tested yet (see `TESTING.md`). | Tested |
| Students under 18? | ❓ Copilot has a "Copilot Student" plan for verified GitHub Education students. A third-party source says 13+, but official docs don't state an age or whether high school counts, and a GitHub page reportedly paused new student sign-ups in April 2026. Check directly before planning on it. | Docs (conflicting) |
| WPILib's VS Code | ❓ Not checked. Needs a WPILib 2026 install to confirm its VS Code version is ≥ 1.116 and Copilot Chat works there. | — |

## What this changes in the plan

1. **No separate `copilot/` copy of the skills.** Keep one plugin. Skills and the agent already load in Copilot.
2. **Add a Copilot edit guard** as a plugin `preToolUse` hook script (Node, so it runs on Windows). Port `isNotesPath` and `isSandboxPath`. Allow read-only tools. For `apply_patch`, parse the file paths in the patch (`*** Add File:` / `*** Update File:`) and allow only `ai-sandbox/` teaching files. Deny `bash`. The hook applies in **every** agent, so even outside mentor mode, students can't get robot files changed.
3. **Move `file_feedback` from the mod to an MCP server** in the plugin, and add `notes_*` tools to the same server. The same server can serve both Claude Code and Copilot. In Claude Code, the mod then only draws the buttons.
4. **Layout question to test first:** where Copilot's `hooks.json` goes without clashing with Claude's `hooks/hooks.json`. Options: a root-level `hooks.json` (the legacy format checks it), or adopting Agent Plugins 1.0 (root `plugin.json` with `$schema`, Copilot extras under `com.github.copilot/`). Check that Claude Code ignores whichever we pick.
5. **Remaining gap: the persona isn't forced.** The hook stops edits, but a student in the default agent can still get code written in chat. Mitigations to test: a plugin-provided instructions/rules file (not documented yet), or the robot repo's `.github/copilot-instructions.md` carrying the hard rule. Neither is a hard block.
6. **Evals:** run the existing `prompt.md` cases with `copilot -p "<body>" --agent frc-mentor:mentor --output-format json`. Strip the frontmatter first, because a prompt starting with `---` is read as a CLI flag.

## Edit blocker

Shipped in Phase 1 as `plugins/frc-mentor/copilot/edit-guard.mjs` + `plugins/frc-mentor/hooks.json`. It blocks robot-file edits and shell in every agent, allows `ai-sandbox/` teaching files, and fails closed. Results and the remaining hand tests are in `TESTING.md`.

## Still to check by hand

- VS Code: install the plugin with **Chat: Install Plugin From Source**, pick the mentor agent, run the pilot checks.
- WPILib's VS Code version and Copilot sign-in there.
- Repo-settings auto-install, interactively.
- Whether the VS Code Claude harness runs our Claude plugin as-is (mod included).
