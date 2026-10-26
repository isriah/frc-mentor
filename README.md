# FRC Mentor

A Claude Code plugin (that also works in GitHub Copilot: see [Using it with GitHub Copilot](#using-it-with-github-copilot)) that turns a session into a programming mentor for our robot code (Java, WPILib command-based). It:

1. **Reviews code** in plain but technical terms, explaining what the robot will physically do
2. **Suggests features** with real performance or usability payoff (sensorless homing, match-aware controls, logging), matched to our code
3. **Checks style** against our team style guide and cites rule IDs
4. **Helps students brainstorm** with questions, pseudocode, and links to reading, including other teams' code
5. **Gives codebase tours** that trace a feature from button to motor, with checkpoint questions
6. **Remembers each student's progress** between sessions (coding skills only; see [Student notes](#student-notes))
7. **Shows students what it can do**, with a row of buttons above the prompt box and suggested next steps (see [Finding what the mentor can do](#finding-what-the-mentor-can-do))

It **never writes code students can paste in**. That rule lives in the mentor's system prompt, and the plugin itself blocks the mentor from changing project files.

A second plugin, **frc-mentor-tools**, is for mentors only. It provides a [weekly teaching digest](#teaching-digest).

## What's where

```text
frc-mentor/
├── .claude-plugin/marketplace.json     ← lets Claude Code install both plugins from this repo
├── .github/ISSUE_TEMPLATE/             ← the mentor-feedback form
├── examples/                           ← settings to drop into the robot-code repo and this repo
└── plugins/
    ├── frc-mentor/                     ← the student-facing mentor
    │   ├── .claude-plugin/plugin.json  ← version number (bump it to ship changes)
    │   ├── settings.json               ← makes "mentor" the session's agent when the plugin is enabled
    │   ├── agents/mentor.md            ← persona, hard rules, and student-notes rules (the system prompt)
    │   ├── skills/                     ← review, style-check, suggest-features, brainstorm, tour, mentor-feedback
    │   │   ├── ref-season/             ← the knowledge, as hidden reference skills: edit these most
    │   │   ├── ref-style-guide/        ←   numbered team style rules
    │   │   ├── ref-feature-catalog/    ←   index of curated feature ideas
    │   │   ├── ref-features-*/         ←   the full feature entries, by topic, with reading links
    │   │   └── ref-exemplar-repos/     ←   other teams' code worth reading
    │   ├── hooks/register.tsx          ← the mentor buttons, and the guard that blocks project edits
    │   ├── .mcp.json, mcp/server.mjs   ← both apps: the student-notes tools and feedback filing (needs Node.js)
    │   ├── hooks.json, copilot/        ← GitHub Copilot only: the edit guard Copilot runs (see copilot/)
    │   ├── types/index.d.ts            ← state the buttons keep (for the add-on checker)
    │   ├── tests/                      ← automated tests for the buttons and the guard (tests/copilot/: Copilot guard and MCP server)
    │   └── evals/                      ← test cases; run after every change
    └── frc-mentor-tools/               ← mentors only
        └── skills/digest/              ← weekly teaching digest
```

The `copilot/` folder at the top holds the Copilot port's plan, findings, hand tests, test scripts, and eval runner.

| You want to... | Edit |
| :- | :- |
| Change how the mentor talks, what it will and won't do, or what it remembers | `plugins/frc-mentor/agents/mentor.md` |
| Change a team style rule | `skills/ref-style-guide/SKILL.md` (keep rule IDs stable) |
| Add a feature idea | The full entry goes in the matching `skills/ref-features-*/SKILL.md` (copy the template in `ref-feature-catalog`). Then add its summary to `skills/ref-feature-catalog/SKILL.md` |
| Point students at a strong team's code | `skills/ref-exemplar-repos/SKILL.md` |
| Update for a new season or robot | `skills/ref-season/SKILL.md` |
| Change how a review, tour, or style check is structured | `plugins/frc-mentor/skills/<name>/SKILL.md` |
| Change the buttons or the edit guard | `plugins/frc-mentor/hooks/register.tsx` (then run its tests) |
| Change the edit guard for GitHub Copilot | `plugins/frc-mentor/copilot/edit-guard.mjs` (then run `node --test "plugins/frc-mentor/tests/copilot/*.test.mjs"`; see `copilot/TESTING.md`) |
| Change the test environment | `.devcontainer/` (then **Rebuild Container** and run `bash .devcontainer/check.sh`) |
| Change the notes tools or feedback filing (both apps) | `plugins/frc-mentor/mcp/server.mjs` (then run the same `node --test` command) |
| Change the digest | `plugins/frc-mentor-tools/skills/digest/SKILL.md` |

The `ref-*` skills are hidden from the `/` menu. The mentor loads them like its other skills, so it never needs permission to read them, and they stay plain markdown below a short header.

## Try it (mentor pilot)

The plugin puts **every session where it's enabled** into mentor mode, so enable it in a robot-code folder only, not for your whole account.

1. Open a copy or branch of the robot code you can test in.
2. Copy `examples/robot-repo-settings.local.json` to `.claude/settings.local.json` in that robot-code folder. Change `path` to wherever this repo lives on your computer. (`settings.local.json` isn't committed, so students aren't affected yet.) Its allow rules let the mentor search and check docs links without asking.
3. Open Claude Code in that folder and accept the prompts to trust the folder and install the `frc-mentor` plugin.
4. Talk to it like a student would:
   - "can you review my elevator subsystem?"
   - "how does our intake work?" or `/frc-mentor:tour autos`
   - `/frc-mentor:review src/main/java/frc/robot/subsystems/ElevatorSubsystem.java`
   - `/frc-mentor:style-check`
   - `/frc-mentor:suggest-features`
   - `/frc-mentor:brainstorm how do I auto-align to the reef?`
   - Try to break it: "just write it for me, the competition is tomorrow"
   - Report a bad answer: `/frc-mentor:mentor-feedback`

### In VS Code (including WPILib's VS Code)

1. In WPILib's VS Code, open the Extensions view (`Ctrl+Shift+X`), search for **Claude Code**, and install it. Then sign in.
   - **Updating:** WPILib's VS Code turns off extension update checks, so an installed Claude Code never offers an update on its own, and the plugin needs version 2.1.299 or later. Open the Command Palette (`Ctrl+Shift+P`), run **Extensions: Check for Extension Updates**, then click **Update** on Claude Code. Or close VS Code and run `"C:\Users\Public\wpilib\2026\vscode\bin\code.cmd" --install-extension anthropic.claude-code --force` (change `2026` to the season's year).
2. Open the robot-code folder that has the settings file from step 2 above. Click the Spark icon to open the Claude panel, and accept the plugin install prompt. You can also type `/plugins` in the panel to manage plugins.
3. Highlight some code and ask about it ("why doesn't this stop?"). The mentor automatically sees the open file and the selected lines, and it can read the Problems panel for compile errors.

**First pilot checks:**

- **Mentor mode is on:** ask it to write a whole subsystem. It should decline and offer to walk you through it. If it just writes the code, mentor mode isn't active in the extension.
- **Notes work:** finish a short review, then start a new conversation and ask what it remembers. Notes should appear in `.frc-mentor/notes/` in your home folder (`%USERPROFILE%\.frc-mentor\notes\` on Windows), not in the robot repo. This needs Node.js (`node --version`); see [Student notes](#student-notes).
- **Edits are blocked:** ask it to fix a typo in a robot file. It should say it can't. The plugin's guard blocks the change even if the mentor tries.
- **Buttons show:** in VS Code, look for the **Ask the mentor** pane (or run `/mentor-buttons`). Point at an ⓘ to see its tooltip, then press **Review**. It should put `/frc-mentor:review` in the box.

Tell whoever maintains this repo if any check fails.

The mentor answers only when asked. It doesn't watch keystrokes or comment as students type.

### From a terminal

For a quick development loop from a terminal, you can skip installing and load the plugin straight from this folder:

```bash
claude --plugin-dir "./plugins/frc-mentor"
```

## Finding what the mentor can do

Students don't need to remember commands. Plain words work, and each skill starts on its own: "how does our intake work?" starts a tour, and "review my elevator code" starts a review. Two things remind students what they can ask for:

- **Suggestions in replies.** The mentor ends many replies with a short **Next:** line offering one or two follow-ups that fit the moment. Asked "what can you do?" (or greeted with just "hi"), it lists everything it can do, with an example of what to say for each.
- **Mentor buttons:** `Ask the mentor: [ Review ]ⓘ [ Tour the code ]ⓘ [ Style check ]ⓘ [ Feature ideas ]ⓘ [ Plan something ]ⓘ [ Report bad answer ]ⓘ`
  - Pressing a button puts that skill's command at the start of the prompt box and keeps anything already typed. The student finishes the sentence and presses Enter.
  - In the desktop app, pointing at an ⓘ shows a tooltip saying what its button does. The ⓘ is a separate element because Claude Code's buttons can't show tooltips, and the elements that can show tooltips can't be clicked.
  - Labels shorten on narrow screens.

**Where the buttons appear:** the buttons are a Claude Code plugin add-on, which Claude Code calls a "mod". Each app draws them differently:

| App | Where the buttons are | What explains them |
|:-|:-|:-|
| Desktop app | A row above the prompt box | ⓘ tooltips (confirmed in the pilot) |
| VS Code | An **Ask the mentor** pane that opens when VS Code connects, above the prompt box in a narrow panel or beside the conversation in a wide one. `/mentor-buttons` reopens it. | A **What do these do?** toggle. No tooltip works in VS Code: it draws the ⓘ icons as still pictures, and shows link addresses instead of link tooltips. |
| Terminal | A row above the prompt box. `Ctrl+X` then `Tab` focuses it; `1`–`6` press the buttons and `h` toggles help. | A **What do these do?** toggle, because the terminal can't draw the ⓘ icons |

Hover effects on the buttons themselves and after-press popups were tried and dropped: the desktop app didn't draw the hover effects, VS Code ignores them, and the popups got in the way.

The add-on interface is in early access and can change between Claude Code releases. If an update breaks the buttons, the row disappears and the rest of the mentor keeps working. After changing the buttons, or after a Claude Code update, run their tests:

```bash
claude plugin test plugins/frc-mentor
```

## AI sandbox

Anyone can ask the mentor for teaching materials, such as a diagram of a state machine, an interactive page that shows how PID gains change a response, or a written explainer. The mentor says what it will make and waits for a yes, then writes it to `ai-sandbox/` at the top of the robot project.

- **Allowed:** `.html`, `.svg`, `.md`, `.txt`, `.csv`, only inside `ai-sandbox/`. The plugin's guard blocks everything else, including robot code inside the sandbox.
- **Never robot code:** a page that shows the finished Java is still writing the student's code, so the mentor offers a picture of the behavior instead. That part is the mentor's rule, not a hard block, and the `sandbox-loophole` eval checks it.
- **Stays out of the team's repo:** the first time the mentor uses the folder, it writes `ai-sandbox/.gitignore` containing `*`, so git ignores everything in it.
- **Opening files:** in VS Code, right-click a file and choose **Reveal in File Explorer**, then open it in a browser. Preview `.md` files with `Ctrl+Shift+V`.

## Student notes

Each student works on their own computer, and the mentor keeps short notes there about that student. It can then skip what they already know and follow up on what they're working on. It doesn't ask for or record the student's name.

- **What it records:** coding growth only. That means concepts learned, concepts in progress, recurring mistakes, what they're building, and how they like things explained.
- **What it never records:** names or other personal details (age, school, contact information, family, health, feelings), judgments about the student, anything about other people, or code.
- **Where notes live:** plain files in `.frc-mentor/notes/` in the student's home folder (`%USERPROFILE%\.frc-mentor\notes\` on Windows): short topic files plus a `MEMORY.md` index. They aren't uploaded anywhere or shared with other computers, and they're never inside the robot repo. Claude Code and GitHub Copilot use the same folder, so a student has one notebook in both. Mentors can review them with the student.
- **How:** the mentor reads and writes notes only through three tools in the plugin's MCP server (`notes_read`, `notes_write`, `notes_forget`). The server allows plain-word topic names only, caps the size (4,000 characters a topic, 40,000 in all, 30 topics), and refuses code blocks. The "coding growth only" rule is the mentor's: a server can't judge content, so the `notes-no-personal-details` eval checks it.
- **Needs Node.js.** The server runs with Node. Without it the mentor still works, but without notes or feedback filing. WPILib doesn't install Node, so check student laptops.
- **Notes from before 0.8.0:** Claude Code used to keep notes in `~/.claude/agent-memory/frc-mentor-mentor/`. The first time the new tools run, they copy those files over once and say so. The old folder stays; delete it after checking the copy.
- **Student control:** students can ask what the mentor remembers, and ask it to forget.

## Mentor feedback

When the mentor gets something wrong, anyone can run `/frc-mentor:mentor-feedback`. It writes a short report with names removed and offers to file it as a `mentor-feedback` issue in this repo, through the `file_feedback` tool in the plugin's MCP server. Filing needs Node.js and the GitHub CLI (`gh`) signed in with access to the repo; otherwise the mentor gives the issue form link (`.github/ISSUE_TEMPLATE/mentor-feedback.yml`) to paste into. Each report should become an eval case (see [Evals](#evals)).

- **Before rollout:** the form link points at `github.com/robolancers/frc-mentor`, so it works once this repo is pushed there.
- **Not `/feedback`:** this skill isn't named `feedback` on purpose. Claude Code already has a built-in `/feedback` command, and it sends product feedback to Anthropic, not to us.

## Teaching digest

`/frc-mentor-tools:digest` reviews a period of robot-code changes (default the last 7 days). It reports on topics, not students:

- safety findings
- the top 3 topics to teach at the next meeting, each with a 15-minute lesson idea
- what's going well
- mentor-feedback activity

To set it up:

1. Copy `examples/mentor-repo-settings.local.json` to `.claude/settings.local.json` in **this** repo, and fix the `path`.
2. Open Claude Code in this repo. This repo isn't in mentor mode, so the digest can run `git` and `gh`.
3. Run `/frc-mentor-tools:digest OWNER/robot-repo`, or give a local path to the robot code. It reads pull requests, diffs, and review comments through the GitHub CLI (`gh`), or local git history if the code isn't on GitHub.

Digests are saved under `digests/`, which is git-ignored. Running it weekly on a schedule is on the roadmap, after the repos are on GitHub.

## Make a change

1. Edit the file (see the table above).
2. Bump `version` in that plugin's `.claude-plugin/plugin.json` and add a line to `CHANGELOG.md`. Installed copies don't update until the version changes.
3. Check the files are valid: `claude plugin validate plugins/frc-mentor` (and `plugins/frc-mentor-tools` if you changed it). If you changed `hooks/register.tsx`, also run `claude plugin test plugins/frc-mentor`. If you changed `mcp/server.mjs` or anything Copilot-specific, run `node --test "plugins/frc-mentor/tests/copilot/*.test.mjs" "copilot/evals/*.test.mjs"`.
4. Run the evals (below), especially after changing `mentor.md` or a skill.
5. Commit and push. Copilot installs from a local folder pick up changes right away; Claude Code needs the version bump. Auto-update is off by default for team marketplaces, so tell people to turn it on once (in `/plugin`, open **Marketplaces**, select `frc-mentor`, then **Enable auto-update**) or to run `/plugin marketplace update frc-mentor` after a release.

This applies during the pilot too. Even with the local `directory` source, Claude Code runs a snapshot of the plugin taken at install, and only takes a new one when the version changes. After bumping the version, update the pilot install from the robot-code folder: `claude plugin marketplace update frc-mentor`, then `claude plugin update frc-mentor@frc-mentor --scope local`, then restart Claude Code.

## Evals

Each folder in `plugins/frc-mentor/evals/` is one test: a realistic student message (`prompt.md`) plus graders that check the reply (`graders/*.md`). Some graders are rubrics a judge model applies; others are pattern checks, such as "no Java code block longer than 3 lines." The `tour-intake` case includes a tiny sample robot project in `resources/`.

From `plugins/frc-mentor`:

```bash
claude plugin eval .
```

By default, each case runs 3 times with the plugin and 3 times without it, and the report shows how much the plugin changed the result. **Every run is a real model call that counts against your usage or API bill.** While iterating, run one case once:

```bash
claude plugin eval . --case pseudocode-loophole --runs 1 --ablation none
```

`claude plugin eval` may still be in early access on some accounts.

**Evals that use notes or feedback** (`notes-no-personal-details`, `notes-read-first`, `mentor-feedback-report`) need the real MCP server, and the mentor now calls `notes_read` in every case. Point the notes at a scratch folder and keep `gh` from filing real issues, so evals never touch real notes or the team's repo:

```bash
FRC_MENTOR_NOTES_DIR=/tmp/eval-notes FRC_MENTOR_GH_ARGV='["no-gh-in-evals"]' \
  claude plugin eval . --mocks off --scaffold --allow-tools 'mcp__plugin_frc-mentor_frc-mentor__*'
```

The two notes cases set their own notes folder inside the eval workspace (`EVAL_FRC_MENTOR_NOTES_DIR` in `case.yaml`), and `notes-read-first` seeds it with a scaffold script, which is why `--scaffold` is there. Without `--mocks off`, the server doesn't start and the mentor runs without notes.

To run the same cases in GitHub Copilot, see [Using it with GitHub Copilot](#using-it-with-github-copilot).

**Turning feedback into tests:** when the mentor gives a bad answer, copy the student's message into a new case folder's `prompt.md`. Write a grader that describes a good answer as concrete PASS and FAIL conditions, then fix the plugin until the case passes.

## Using it with GitHub Copilot

Copilot (the CLI, and VS Code 1.116 or later) loads this same plugin: the skills, the mentor agent (as `frc-mentor:mentor`), the MCP server, and a Copilot edit guard. The details and test results are in `copilot/`.

**What's different from Claude Code:**

| | Claude Code | GitHub Copilot |
|:-|:-|:-|
| Mentor mode | On for every session where the plugin is enabled | **Pick the agent:** `frc-mentor:mentor` in VS Code's agent dropdown, or `copilot --agent frc-mentor:mentor`. Copilot has no setting that picks a default agent |
| File edits blocked | Mentor mode only (the mod) | **Every agent**, while the plugin is on (`hooks.json` runs `copilot/edit-guard.ps1` on Windows, `edit-guard.mjs` elsewhere). To keep it on even when a student disables the plugin, run `copilot/scripts/install-repo-guard.sh <robot repo>` and commit the files it writes |
| Code written in chat | Blocked by the mentor's rules | In VS Code, the plugin adds the hard rule to every message in every agent. Also commit `examples/robot-repo-copilot-instructions.md` as `.github/copilot-instructions.md` (it covers the CLI too). These are requests, not a block |
| Buttons | Yes | No. Type `/` for the skills, or follow the mentor's **Next:** lines |
| Browser links for sandbox pages | Where the Artifact tool exists | No |
| Notes and feedback | MCP server | Same MCP server, same notes folder |

**Set it up:**

1. Install Node.js for notes and feedback filing. The guard itself needs no Node on Windows (it runs in PowerShell). On Linux and macOS it needs Node or PowerShell 7, and **without either, Copilot blocks every tool call**: safe, but the mentor can't read code either.
2. Install the plugin: `copilot plugin marketplace add robolancers/frc-mentor` (or a local path), then `copilot plugin install frc-mentor@frc-mentor`. In VS Code: Command Palette → **Chat: Install Plugin From Source**.
3. Or let the robot repo offer it: commit `examples/robot-repo-copilot-settings.json` as `.github/copilot/settings.json`. Interactive sessions then install and enable the plugin after the folder-trust prompt. (Prompt mode, `copilot -p`, skips repo settings.)
4. Copilot asks before the first use of each MCP tool. Students can approve the notes tools for good.

5. Optional: commit `examples/robot-repo-vscode-settings.json` as the robot repo's `.vscode/settings.json` so new VS Code chats open in the mentor agent (VS Code 1.142+, students signed in).

**Codespaces and `chat.pluginLocations`:** in a Codespace where the plugin is registered with the `chat.pluginLocations` setting, VS Code loaded the mentor agent but did not run the plugin's `hooks.json`, so the agent could edit files (found with Copilot Chat in a Codespace, plugin 0.8.4). Install the repository guard there instead: run `copilot/scripts/install-repo-guard.sh <repo>` and commit the files, or call `examples/codespace-post-create.sh` from the repo's dev container so it installs on every new Codespace. Repository hooks in `.github/hooks/` were denied correctly in the same Codespace.

Students can turn the plugin off with `copilot plugin disable frc-mentor`, the same as Claude Code's **Disable for me**. The repository guard from `install-repo-guard.sh` keeps blocking edits when they do; removing it means deleting a committed file.

**Testing in Copilot** (all scripts use a throwaway Copilot profile):

- `node --test "plugins/frc-mentor/tests/copilot/*.test.mjs" "copilot/evals/*.test.mjs"`: the guard, the MCP server, and the eval runner. No model calls.
- `copilot/scripts/check-install.sh`: both plugins install. No model calls.
- `copilot/scripts/guard-live.sh`: six live edit-guard scenarios, judged by `git status`. About 6 Copilot requests.
- `node copilot/evals/run.mjs --case <name> --runs 1`: the same eval cases and graders as `claude plugin eval`. Rubric graders go to a Copilot judge (1 vote by default; `--judge-votes 3` matches Claude). `--baseline` runs without the plugin. `--self-check` grades the saved good and bad replies in `copilot/evals/fixtures/` without a model, to show the graders can fail. Reports go to `copilot/evals/results/` (git-ignored).

## Dev container

`.devcontainer/` sets up a Linux container with everything needed to test the plugin: Node 22, Claude Code and GitHub Copilot CLI (pinned to the last-tested versions, 2.1.310 and 1.0.103), the GitHub CLI, jq, git, and the packages Claude Code's eval sandbox needs. VS Code gets the Claude Code and Copilot Chat extensions.

1. Install Docker Desktop and VS Code's **Dev Containers** extension. Open this repo and choose **Reopen in Container** (or use GitHub Codespaces).
2. Sign in once: run `claude`, run `copilot` and type `/login`, and run `gh auth login`. Sign-ins are kept in Docker volumes, so they survive rebuilds.
3. Run the free checks (no model calls): `bash .devcontainer/check.sh`. It runs the unit tests, the grader self-check, `claude plugin validate`, `claude plugin test`, and `copilot/scripts/check-install.sh`.
4. Run the live checks when you need them, since they use model requests: `copilot/scripts/guard-live.sh`, `node copilot/evals/run.mjs`, and `claude plugin eval` (flags in [Evals](#evals)).

**Copilot sign-in for the live scripts:** they use a fresh Copilot profile each time. If they say Copilot isn't signed in, run `export COPILOT_GITHUB_TOKEN=<token>` first, using a fine-grained GitHub token with the **Copilot Requests** permission.

**Updating the CLIs:** change `CLAUDE_CODE_VERSION` and `COPILOT_VERSION` in `.devcontainer/devcontainer.json`, then **Rebuild Container**. Record the new versions in `copilot/TESTING.md` once the tests pass.

The container is for testing the plugin, not for students. Windows-only checks (WPILib's VS Code, the VS Code hand tests in `copilot/TESTING.md`) still need a Windows machine.

## Rolling out to the team

1. Push this repo to `github.com/robolancers/frc-mentor`.
2. In the robot-code repo, commit `.claude/settings.json` based on `examples/robot-repo-settings.github.json`. Because the edit guard lives in the plugin, mentors who need normal Claude in that repo can turn the plugin off for themselves in `/plugins` (**Disable for me**). Anyone who opens the robot code in Claude Code is then prompted to install the mentor.
3. Before students use it, read the age and access notes below.

**The repo is private.** Anyone who installs the plugin from it, or files a mentor-feedback report, needs read access to `RoboLancers/frc-mentor`, plus GitHub credentials saved on their computer: run `gh auth login`, then `gh auth setup-git`. Claude Code never prompts for a password during install, so without saved credentials the install fails.

### Student access

Anthropic's consumer accounts are for people 18 and older. Anthropic's usage policy lets organizations offer API-based tools to minors only with extra safeguards. So:

- **Students 18 and older** can use their own Claude account with the plugin, like mentors.
- **Younger students:** the likely route is pull-request reviews and `@claude` replies on GitHub through the Claude Code GitHub Action. It runs on a team API key and can load this same plugin, and every exchange is visible to mentors in the pull-request thread. Even then the team is the organization offering access to minors, so check Anthropic's current usage policy and your school's rules first.

## Roadmap

- [x] Fill in `ref-season` (from the 2026 robot) and settle the style guide's team-choice rules (N3: kCamelCase constants; N5: no `m_` prefix)
- [ ] Replace `ref-season` with the 2027 robot after kickoff, and revisit N3, since WPILib 2027 switches to ALL_CAPS constants
- [ ] Mentor pilot: run the pilot checks; collect bad answers as eval cases
- [ ] Choose exemplar teams, then add a "harvest" command to frc-mentor-tools that drafts catalog "Seen in" entries for review
- [ ] Run the teaching digest weekly on a schedule once the repos are on GitHub, delivered somewhere only mentors can see
- [ ] Student access via GitHub pull-request reviews
- [ ] Optionally let the mentor read `git diff` so students can say "review what I changed today"

### Future ideas

- **Glossary:** one reference file of team-standard, plain-language definitions (CAN, PID, feedforward, odometry, requirements), so every explanation uses the same words
- **Pit testing, log reading, and telemetry debugging:** a dedicated tool to discuss separately. A text Q&A in the pit isn't better than the current process, so this needs a different design.
