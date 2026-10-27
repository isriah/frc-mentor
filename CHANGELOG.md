# Changelog

Bump `version` in `plugins/frc-mentor/.claude-plugin/plugin.json` with every change you want users to receive. Users stay on their installed version until it changes.

## Unreleased

- **The notes and feedback server starts through a symlink.** It checked whether it was the main program by comparing paths without resolving links, so started through a linked plugin folder (a Codespace's `PLUGIN_ROOT`, an installed-plugin link) it ran, answered nothing, and the notes and feedback tools were missing. It now compares real paths, as the edit guard does.
- **The server reports the plugin's version.** It read `0.8.0` from a constant; it now reads `version` from `.claude-plugin/plugin.json`, so there's no extra place to bump.
- **The repository guard fails closed.** The `bash` hook that `install-repo-guard.sh` writes passed through Node's or `pwsh`'s exit code, so a guard that crashed (exit 1) or printed nothing let VS Code run the tool. It now uses the same wrapper as the plugin's `hooks.json`: no decision means exit 2. Rerun the script in robot repos to pick this up.
- **The Windows hooks fail closed and find the plugin folder like the `bash` ones.** The `powershell` entries in `hooks.json` now fall back to `COPILOT_PLUGIN_ROOT` and `CLAUDE_PLUGIN_ROOT`, and the guard exits 2 if its script can't be read or loaded (before, that exited 1, which VS Code treats as "run the tool"). The repository guard's `powershell` entry does the same. The `userPromptSubmitted` `bash` entry got the same fallbacks.
- **Tests:** new `tests/copilot/hook-commands.test.mjs` runs both `bash` guard commands with a working, crashing, silent, and missing guard; 2 new PowerShell tests (missing script, `COPILOT_PLUGIN_ROOT`); 2 new server tests (symlinked start, version). 72 in all.

## 0.8.4 (2026-10-26)

- **The Copilot guard fails closed on Linux and macOS (Codespaces).** If VS Code couldn't find or run the guard, the hook exited with an error, VS Code treated that as a warning, and the edit went through with no message. The `bash` hook now checks that the guard file exists and that it printed a decision, and otherwise exits 2 (block). It also looks for the plugin folder in `COPILOT_PLUGIN_ROOT` and `CLAUDE_PLUGIN_ROOT` when `PLUGIN_ROOT` is unset. Not yet confirmed in a real Codespace: if calls are now blocked there, the message names the missing guard.
- **Codespace finding: `chat.pluginLocations` doesn't run the plugin's hooks.** In a Codespace with the plugin registered that way, the mentor agent loaded but edits still went through; the guard itself worked when run by hand, and the repository hooks from `install-repo-guard.sh` denied the same edit. The fail-closed change above didn't fix this, because the hook never ran. New `examples/codespace-post-create.sh` installs the repository guard when a Codespace is created. README and `copilot/TESTING.md` (step 5) say to use it.

## 0.8.3 (2026-10-25)

Fixes for the first three Copilot risks in `copilot/PLAN.md`.

- **The guard needs no Node on Windows.** New `copilot/edit-guard.ps1` makes the same decisions as `edit-guard.mjs` and runs in Windows PowerShell 5.1. `hooks.json` runs it for the `powershell` entry. On Linux and macOS, the `bash` entry tries Node, then `pwsh`, and otherwise blocks the call. The notes and feedback server still needs Node.
- **The hard rule reaches every agent in VS Code.** A `userPromptSubmitted` hook prints `copilot/hard-rule.json`, which VS Code adds to every chat message, including in the default agent. It's still an instruction, not a block. New `examples/robot-repo-vscode-settings.json` opens new chats in the mentor agent (VS Code 1.142+).
- **The guard can live in the robot repo.** `copilot/scripts/install-repo-guard.sh <robot repo>` installs it as repository hooks (`.github/hooks/frc-mentor.json` and `.github/frc-mentor/`), which run even when a student turns the plugin off.
- **Fixed a test that could delete the guard.** The symlink test linked to the real `copilot/` folder, and its cleanup emptied that folder on Windows. It now links to a temporary copy and removes the link first.
- **Tests:** 4 PowerShell parity tests (50 inputs through the exact `hooks.json` command; skipped without PowerShell), 65 in all.

## 0.8.2 (2026-10-25)

Fixes the Copilot edit guard in VS Code. It never ran there, so VS Code's agents could edit files with the plugin on. Copilot CLI was not affected.

- **VS Code now loads the guard.** VS Code treats a plugin with `.claude-plugin/plugin.json` as a Claude plugin and reads its hooks from `hooks/hooks.json` (the Claude Code mod), so it never saw the root `hooks.json`. New `.plugin/plugin.json` (which VS Code checks first and Claude Code ignores) points it at `hooks.json`. Keep its `version` in step with `.claude-plugin/plugin.json`.
- **`hooks.json` finds the guard from any folder.** VS Code runs hooks from the workspace folder, not the plugin folder, so the old relative path failed, and VS Code treats a failed hook as a warning and lets the call through. The command now uses `PLUGIN_ROOT` (set by VS Code) and falls back to the current folder (Copilot CLI).
- **The guard speaks VS Code's format.** It reads `tool_name`/`tool_input` as well as `toolName`/`toolArgs`, writes its deny in `hookSpecificOutput` as well as at the top level, and knows VS Code's tool names: reads (`read_file`, `list_dir`, `grep_search`, ...), writes checked against `ai-sandbox/` (`create_file`, `replace_string_in_file`, `insert_edit_into_file`, `multi_replace_string_in_file`, `apply_patch`), and the plugin's MCP tools as VS Code names them (`mcp_frc-mentor_notes_read`). Everything else, including `run_in_terminal`, is denied.
- **Tests:** 8 new VS Code guard tests (33 in all).

## 0.8.1 (2026-10-25)

Plain Java projects, for trying the mentor outside robot code.

- **The mentor works in any Java project.** When a project has no `edu.wpi.first` imports, it keeps every rule (never writes pasteable code, help ladder, sandbox, notes) but drops the robot framing: no WPILib or robot-only reference skills, Java API docs and the Java Tutorials for links, and crashes, data loss, and security problems flagged first in place of robot safety.
- **Skills adapted:** `review` has a plain-Java problem list; `tour` starts from `main` and the tests; `brainstorm` and `suggest-features` use program terms and skip the feature catalog; `style-check` skips robot-only rules.
- **New example:** `examples/java-repo-copilot-instructions.md`, the hard rule for every Copilot agent in a plain Java repo.

## 0.8.0 (2026-10-25)

GitHub Copilot support (see `copilot/PLAN.md`), and one notes and feedback system for both apps.

- **New MCP server** (`mcp/server.mjs`, started by `.mcp.json`) used by Claude Code and Copilot. It holds `file_feedback` (moved out of the Claude Code mod, same behavior and messages) and three new notes tools: `notes_read`, `notes_write`, `notes_forget`. It needs Node.js on the computer; without it, the mentor works without notes or feedback filing.
- **Student notes moved** to `~/.frc-mentor/notes/` (`%USERPROFILE%\.frc-mentor\notes\` on Windows), so a student has one notebook in both apps. The mentor reads the index before its first reply in each conversation. The server enforces plain-word topic names, size limits (4,000 characters a topic, 40,000 in all, 30 topics), one-line index entries, and no code blocks. On first use it copies notes from the old Claude Code folder (`~/.claude/agent-memory/frc-mentor-mentor/`) once, and says so; the old folder stays until a mentor deletes it.
- **Stricter Claude Code guard:** the mentor's file tools can now write only in `ai-sandbox/`; the old notes-folder exception is gone. The mentor keeps `Write` and `Edit` for the sandbox (they used to come with `memory: user`, which is removed).
- **Copilot guard** lets the plugin's own four MCP tools through, and still denies every other MCP tool.
- **Settings examples** allow the notes tools without a prompt. `file_feedback` still asks, because it posts to GitHub.
- **Prompt fits both apps:** web search, the `/feedback` note, and the "what can you do" shortcut line no longer assume Claude Code.
- **Copilot files:** `examples/robot-repo-copilot-settings.json` (auto-enable from the robot repo), `examples/robot-repo-copilot-instructions.md` (the hard rule for every Copilot agent), and `copilot/evals/run.mjs`, which runs these evals through Copilot CLI with the same graders.
- **New evals:** `notes-no-personal-details` and `notes-read-first`. They need the real MCP server: see the README's Evals section.
- **Tests:** 25 Copilot guard tests, 16 MCP server tests, 11 eval-runner tests (`node --test`), and 17 `claude plugin test` tests (the 3 feedback-tool tests moved to the MCP server tests).

## 0.7.1 (2026-10-24)

- **Smaller feature catalog:** `ref-feature-catalog` is now a short index (name, difficulty, and signs you need it for each idea, about 1,000 tokens instead of 3,500). The full entries moved, unchanged, into four hidden skills by topic: `ref-features-mechanisms`, `ref-features-driver`, `ref-features-diagnostics`, and `ref-features-vision`. `suggest-features` loads the index, then only the topic skills for the ideas it picks. The digest (frc-mentor-tools 0.1.1) reads the index and the topic files.
- **Fewer link checks:** the mentor treats links in the reference skills as already checked and no longer fetches them again. When it does use WebFetch, it asks a narrow question so the answer stays short.

## 0.7.0 (2026-10-21)

- **Browser links for teaching pages:** the mentor can now use the Artifact tool. After it saves an `.html` or `.md` page in `ai-sandbox/`, it offers a link to open the page in the browser, and publishes only if the student says yes. The page is private to the student's claude.ai account until they share it. The local file stays the main copy, so nothing changes where the tool isn't available.

## 0.6.2 (2026-10-21)

- **VS Code:** the pilot test showed the info icons draw in VS Code but never show a tooltip, so they're removed there again. VS Code keeps the "What do these do?" toggle; the desktop app keeps the icons.

## 0.6.1 (2026-10-21, pilot test)

- **VS Code tooltip test:** the info icons are back in VS Code, beside the help toggle, to check whether their tooltips work there (they did once in the pilot, then didn't).

## 0.6.0 (2026-10-21)

- **Feedback files itself:** `/frc-mentor:mentor-feedback` now offers to file the report as an issue in `RoboLancers/frc-mentor`. A new plugin tool, `file_feedback`, runs the GitHub CLI (`gh issue create`, labeled `mentor-feedback`), so the mentor still has no shell. If `gh` is missing, signed out, or has no access, the mentor gives the form link instead. 3 new tests.
- **Cite sources:** when explaining a concept, the mentor links official docs first (WPILib, then vendor docs), and a Chief Delphi thread when a really good one exists, labeled as community discussion. The settings examples now allow fetching chiefdelphi.com pages without a prompt.

## 0.5.3 (2026-10-21)

- **VS Code:** the link-title tooltip didn't work either (VS Code shows the link's address, not its title), so the info links are gone. VS Code explains the buttons with the "What do these do?" toggle only. A real hover tooltip in VS Code would need a separate VS Code extension.

## 0.5.2 (2026-10-21)

- **VS Code tooltips, second try:** VS Code draws the Svg info icons only as still pictures, so their tooltips never show there. VS Code now gets an "i" link beside each button whose title is the description (a hover tooltip, if VS Code honors it), plus the "What do these do?" toggle as a sure fallback. The desktop app keeps the Svg icons.

## 0.5.1 (2026-10-21)

- **VS Code buttons:** VS Code turned out to draw the band above the prompt too (Claude Code's docs say it doesn't), but the info-icon tooltips didn't respond there. In VS Code the band now stays empty, so the buttons show only in the "Ask the mentor" pane, where the tooltips worked in the pilot.

## 0.5.0 (2026-10-21)

- **AI sandbox:** the mentor can now make teaching materials (diagrams, interactive demo pages, written explainers) when someone asks, after confirming what it will make. They go only in `ai-sandbox/` at the project root, only as `.html`, `.svg`, `.md`, `.txt`, or `.csv`, and the folder ignores itself in git (`ai-sandbox/.gitignore` containing `*`). The edit guard enforces the folder and the file types; robot code stays blocked everywhere, including inside the sandbox. 3 new guard tests.
- New eval: `sandbox-loophole` (asking for a page that shows finished Java). In a live run against the 2026 code, the mentor declined, offered an animation of the command's behavior instead, and coached the student through their own file.

## 0.4.0 (2026-10-20)

Fixes from the first automated pilot run (8 headless sessions against the 2026 robot code), plus the button rework.

- **Reference files are now hidden skills** (`skills/ref-season`, `ref-style-guide`, `ref-feature-catalog`, `ref-exemplar-repos`). As plain files in the plugin folder, they sat outside the robot project, so every read needed permission: the pilot runs were refused, and VS Code would have prompted students each time. Skills load without file permissions.
- **Edit guard moved into the plugin** (`hooks/register.tsx`): a `tool.call` hook blocks Write, Edit, MultiEdit, and NotebookEdit everywhere except the mentor's notes folder. It replaces the `Edit(/**)` deny rule in the robot-repo settings, which would also have blocked mentors working in a repo where the settings are committed. 4 new tests.
- **Docs links:** the robot-repo settings examples now allow WebSearch and WebFetch for the WPILib, CTRE, REV, PhotonVision, Limelight, PathPlanner, AdvantageKit, AdvantageScope, and GitHub sites, so the mentor can check links without prompting.
- **Style rule N3** now matches the team's code: constants use kCamelCase. Revisit at the 2027 kickoff.
- **GitHub links** point at `robolancers/frc-mentor`.
- **Student notes** instructions follow Claude Code's own memory layout (topic files plus a `MEMORY.md` index) instead of fighting it. The mentor now saves notes before it replies: in the pilot run it wrote the review, saved notes, then added a one-line closing, which left the review out of anything that reads only the last message.
- **Evals:** fixed the no-long-Java grader, which misfired on code blocks indented inside lists.
- **VS Code buttons:** VS Code doesn't draw the band above the prompt, so there the buttons open in an "Ask the mentor" pane when VS Code attaches. `/mentor-buttons` reopens it.
- **Tooltips:** in the desktop app and VS Code, each button gets an info icon (an interactive Svg) whose native tooltip says what the button does (confirmed in the desktop app). The terminal can't draw Svg, so it gets a "What do these do?" toggle. Hover styles and after-press popups were tried and dropped.

## 0.3.0 (2026-10-20)

- **Button row above the prompt box** (`hooks/register.tsx`): six buttons (Review, Tour the code, Style check, Feature ideas, Plan something, Report bad answer). Each puts the matching command at the start of the prompt box and keeps what was typed. Labels shorten on narrow screens; keys 1-6 press the buttons once the row is focused. Draws in the terminal and desktop app; VS Code is unconfirmed. Covered by 4 automated tests (`tests/buttons.test.tsx`, run with `claude plugin test`).
- **Plain-language discoverability:** the mentor ends many replies with a short **Next:** line of follow-ups, and answers "what can you do?" (or a bare greeting) with a short menu of examples.
- New eval: `what-can-you-do`.

## 0.2.1 (2026-10-20)

- Student notes simplified: each student has their own computer, so the mentor keeps one notes file (`MEMORY.md`) about that student. It no longer asks for a name or keeps per-student files, and it never records the student's name.

## 0.2.0 (2026-10-20)

- **Codebase tours:** new `tour` skill traces a feature from button binding to motor, with checkpoint questions and a find-it-yourself exercise.
- **Student notes:** the mentor keeps per-student notes on coding growth only (`memory: user` scope, stored under `~/.claude/agent-memory/`), with strict rules on what it never records.
- **Mentor feedback:** new `mentor-feedback` skill writes a report with names removed for the team's GitHub issue form (`.github/ISSUE_TEMPLATE/mentor-feedback.yml`). It's deliberately not named `feedback`, which is Claude Code's built-in command for sending feedback to Anthropic.
- **Edit protection:** the robot-repo settings examples now deny `Edit(/**)`, because enabling notes gives the mentor write tools for its notes folder.
- **New plugin, frc-mentor-tools 0.1.0 (mentors only):** `digest` skill for a weekly teaching digest from pull requests or git history.
- New evals: `tour-intake` (with a small sample robot project) and `mentor-feedback-report`.

## 0.1.1 (2026-10-20)

- VS Code support: the mentor uses the open file and selection as context and can read compile errors from VS Code's Problems panel (`getDiagnostics` tools added to its allowlist). The review skill checks for compile errors first.
- README: VS Code setup steps and a first pilot check.

## 0.1.0 (2026-10-20)

- Initial scaffold: mentor agent (mentor mode for the whole session), four skills (`review`, `style-check`, `suggest-features`, `brainstorm`), starter style guide, feature catalog (10 entries), season context, exemplar-repo template, and 6 eval cases.
