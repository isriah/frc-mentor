# Changelog

Bump `version` in `plugins/frc-mentor/.claude-plugin/plugin.json` with every change you want users to receive. Users stay on their installed version until it changes.

## Server: work plans for students (2026-12-22)

- **Mentors can give the extension's mentor a work plan.** The dashboard's new **Projects** tab takes a Markdown plan of tasks, for one robot project or any. The mentor sees the headings of each plan that's on when a conversation starts, reads the whole plan when a student works on one of its tasks, and coaches them toward its "done when" without writing the code. Plans can be edited, turned off or deleted.
- Needs a database update before the deploy: `npm run db:migrate:remote`, then `npm run deploy`. No extension update needed. The Claude Code plugin doesn't use plans.

## Server: Sonnet 5.6 by default (2026-12-22)

- **The extension's mentor now defaults to Claude Sonnet 5.6** at medium effort, instead of Opus 5.5, at half the price per token. It's also a choice on the dashboard's **Settings** tab; Opus 5.5, Sonnet 5.5 and Haiku 5.5 are still there. A model already picked on the dashboard overrides this default until someone presses **Use default**. Takes effect for new conversations after a deploy. No extension update needed.

## Other teams can run their own copy (2026-12-06)

- **New `team.json`:** the team name, the GitHub repository, the extension's publisher name, and the server's mentors, GitHub org, time zone and database, in one file. `node scripts/configure-team.mjs` copies them into the marketplace and plugin files, the feedback tool and form link, `wrangler.jsonc` and the extension. `--check` reports mismatches, and the server's bundle step (so deploy, dev and the tests) runs it.
- **New `ADOPTING.md`:** how another team makes its own copy, sets it up, fills in its season and style guide, installs the plugin, runs its own server for students under 18, and pulls in later updates.
- No change to the plugin or extension themselves, so no version bump.

## Auto check prototype (2026-12-06)

- **New `autocheck/`:** checks PathPlanner autos against the field locally, with no API. It sweeps the robot's outline (bumpers included) along each auto and reports contact with field elements and walls (which corner, how deep), corners swinging into things while turning, starting poses that overlap something, paths that don't join up, turns too sharp for the turn rate limit, and bump and trench crossings. It also writes an animated top-down viewer. Robot, field and rules all come from data: PathPlanner's settings, a per-season field file (`fields/2026-rebuilt.json`), and an optional `autocheck.json` in the robot project.
- On 321-Rebuilt-2026's 20 autos it found 3 paths that drive into the hub or a tower and 1 starting pose inside the hub. Not yet in the plugin or extension.
## Standalone extension 0.1.7 (2026-11-30)

- **The dashboard command shows up right away for mentors.** The extension now loads the sign-in when VS Code starts, not only when the Mentor panel opens, so **FRC Mentor: Open mentor dashboard** is in the Command Palette without opening the panel first. Running it before the sign-in has loaded loads it.
- Overlapping sign-in loads (startup and the panel opening) now share one, so a slower one can't undo a newer sign-in.

## Standalone extension 0.1.6 (2026-11-27)

- **Reports its version at startup:** when VS Code starts, a signed-in extension tells the server which version it's running, so the roster is right even for people who haven't opened the Mentor panel since an update.
- The first update delivered by the extension's own update check (0.1.5 confirmed it installs).

## Standalone extension 0.1.5 (2026-11-27)

- No changes except the version: the first release meant to reach people through the extension's own update check, to confirm it works on a real install.

## Standalone extension 0.1.4 (2026-11-27)

- **Fixes self-updating.** 0.1.2 and 0.1.3 downloaded updates but VS Code refused to install them ("No Servers"): the download was saved in the extension's storage folder, which VS Code 1.105 addresses as `vscode-userdata:`, and its installer only takes plain files. Updates now go through a temporary file. Tested installing a newer version in VS Code 1.105.1 (WPILib's) and 1.148. **Anyone on 0.1.2 or 0.1.3 installs 0.1.4 by hand once** from `/install`.
- **FRC Mentor: Check for updates** command, which says what happened, and an **FRC Mentor** log in the Output panel (also saved with VS Code's logs) for update problems.
- The extension now starts when VS Code finishes starting, so the update check runs even if the Mentor panel is never opened.

## Standalone extension 0.1.3 (2026-11-27)

- **Version on the roster:** the extension sends its version with each request, and the dashboard's Roster tab shows the version each person last used, marked "update pending" when it's older than the newest one on the server. Copies before 0.1.3 show "older". New database migration `0005_extension_version.sql`.
- First release that reaches 0.1.2 installs through the extension's own update check.

## 0.7.1 (2026-11-27)

- **The repo moved** from `RoboLancers/frc-mentor` to `isriah/frc-mentor` (a transfer, so history and issues came along). Mentor feedback now files issues there, and the form link, plugin details and README point there. People who added the marketplace from GitHub re-add it from `isriah/frc-mentor`; anyone who needs the plugin or files feedback needs collaborator access. Mentor tools 0.2.1 only updates its repository link.

## Server: limits follow Eastern time (2026-11-27)

- **Spending days and months start at midnight Eastern time** instead of UTC, with daylight saving handled: a student's daily limit resets at local midnight, and the monthly limit at local midnight on the 1st. The dashboard's "Spent today", "Spent this month", cost-per-day chart and roster use the same days. The zone is `TIME_ZONE` in `wrangler.jsonc` (default `America/New_York`). No extension update needed.

## Server: dashboard settings (2026-11-27)

- **Settings tab** on the mentor dashboard: the mentor model (Opus, Sonnet or Haiku 5.5), effort, the daily limit per student and the monthly team limit. Changes take effect without a deploy (model and effort for new conversations, limits right away), survive later deploys, and are listed with who made them. **Use default** goes back to the `wrangler.jsonc` value. New database migration `0004_settings.sql`. No extension update needed.

## Standalone extension 0.1.2 (2026-11-27)

- **Sign in with your GitHub org:** with `GITHUB_ORG` set, active members of that org sign in as students without a mentor adding them. Their sign-in lasts a day and the extension renews it quietly, so people who leave the org lose access within a day. People a mentor adds by hand still get in, and anyone a mentor turns off stays out. The extension now asks GitHub for `read:org` so the server can check membership; people signed in before this sign in once more. New database migration `0003_org_members.sql`.
- **The extension updates itself:** `npm run deploy` now packages the extension and publishes it on the server (`/extension/latest.json`, `/extension/frc-mentor.vsix`). Installed copies check at startup and every 6 hours, install a newer version, and ask to reload.
- **Install page** at `/install`: the download, the steps, and the settings line with the server's address.

## Standalone extension 0.1.1 (2026-11-27)

- **Quieter steps:** the "Reading ...", "Searching ..." lines the mentor shows while it works now fold into one line per group, like "9 steps · Reading DrivetrainConstants.java". Click it to see every step.
- **Server deployed** to Cloudflare for a first mentor test (`server/wrangler.jsonc` now has the team's database ID and mentor login).

## Standalone extension 0.1.0 and mentor tools 0.2.0 (2026-10-30)

The plugin itself is unchanged (still 0.7.0). New alongside it:

- **FRC Mentor VS Code extension** (`vscode-extension/`): the same mentor, prompt and skills in its own panel, for students who can't have a Claude account. Mentor buttons, attached selections, clickable `path:line` references, teaching files in `ai-sandbox/`, a first-run notice, and an always-visible "AI, not a person" banner.
- **FRC Mentor server** (`server/`, a Cloudflare Worker with a D1 database): holds the API key, signs students in with GitHub against a mentor-managed roster, keeps every conversation, screens each student message before the mentor sees it and each reply after, enforces daily and monthly spending limits, and deletes conversations after a retention period. The system prompt is the plugin's `mentor.md` plus `server/prompts/safety.md` and `server/prompts/app.md`.
- **Mentor dashboard** at `/admin`: cost and activity, the flag queue, full transcripts, the roster, the mentor's notes on each student, and report tokens.
- **Mentor tools 0.2.0:** `/frc-mentor-tools:usage-report` reads the server's export and reports topics, what to teach next, mentor mistakes as draft eval cases, safety counts and cost.
- **Cost:** the system prompt and tools are cached for an hour, so conversations that start within an hour of each other share them. Web search is limited to two searches per turn, and the mentor is told to search only for documentation, not to understand the student's code.
- **Each conversation keeps its settings:** the prompt, tools, model and effort it started with. Prompt edits and model or effort changes apply to new conversations, since changing them mid-conversation restarts the cache and invalidates the model's earlier reasoning.
- **One definition of the buttons and sandbox rules:** `plugins/frc-mentor/hooks/shared.ts` holds the mentor buttons and the AI sandbox's folder and file types. The plugin's hooks, the extension and the server all read it, and a server test fails if `mentor.md`'s list of file types drifts from it. The plugin's behavior is unchanged except that `.htm` is no longer accepted as a teaching file (`.html` still is), matching the extension.
- **Haiku for cheap testing:** setting `MENTOR_MODEL=claude-haiku-5-5` works: Haiku conversations get the basic web search and fetch tools, and the cost estimate includes Haiku's higher rate for prompts over 100,000 tokens.
- **Tests:** server unit tests (32), an end-to-end run against fake Claude and GitHub services (44 checks), extension unit tests (10), an integration test inside VS Code (21 checks), and the plugin's own tests (19).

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
