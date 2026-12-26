# FRC Mentor

A Claude Code plugin that turns a session into a programming mentor for our robot code (Java, WPILib command-based). It:

1. **Reviews code** in plain but technical terms, explaining what the robot will physically do
2. **Suggests features** with real performance or usability payoff (sensorless homing, match-aware controls, logging), matched to our code
3. **Checks style** against our team style guide and cites rule IDs
4. **Helps students brainstorm** with questions, pseudocode, and links to reading, including other teams' code
5. **Gives codebase tours** that trace a feature from button to motor, with checkpoint questions
6. **Remembers each student's progress** between sessions (coding skills only; see [Student notes](#student-notes))
7. **Shows students what it can do**, with a row of buttons above the prompt box and suggested next steps (see [Finding what the mentor can do](#finding-what-the-mentor-can-do))

It **never writes code students can paste in**. That rule lives in the mentor's system prompt, and the plugin itself blocks the mentor from changing project files.

A second plugin, **frc-mentor-tools**, is for mentors only. It provides a [weekly teaching digest](#teaching-digest) and a [usage report](#mentor-review-and-reports) for the extension.

The same mentor also comes as a **[standalone VS Code extension](#standalone-extension-students-under-18)** for students who can't have their own Claude account. It runs on the team's API key through a server the team controls, which screens and logs every conversation for mentors to review.

**Another team?** Everything team-specific is in `team.json` and a few reference files. See [ADOPTING.md](ADOPTING.md) to run your own copy.

## What's where

```text
frc-mentor/
├── team.json                           ← the team's settings; `node scripts/configure-team.mjs` copies them into the files below (see ADOPTING.md)
├── .claude-plugin/marketplace.json     ← lets Claude Code install both plugins from this repo
├── .github/ISSUE_TEMPLATE/             ← the mentor-feedback form
├── examples/                           ← settings to drop into the robot-code repo and this repo
├── autocheck/                          ← checks PathPlanner autos against the field, locally (see autocheck/README.md)
├── plugins/
│   ├── frc-mentor/                     ← the student-facing mentor
│   │   ├── .claude-plugin/plugin.json  ← version number (bump it to ship changes)
│   │   ├── settings.json               ← makes "mentor" the session's agent when the plugin is enabled
│   │   ├── agents/mentor.md            ← persona, hard rules, and student-notes rules (the system prompt)
│   │   ├── skills/                     ← review, style-check, suggest-features, brainstorm, tour, mentor-feedback
│   │   │   ├── ref-season/             ← the knowledge, as hidden reference skills: edit these most
│   │   │   ├── ref-style-guide/        ←   numbered team style rules
│   │   │   ├── ref-feature-catalog/    ←   curated feature ideas with reading links
│   │   │   └── ref-exemplar-repos/     ←   other teams' code worth reading
│   │   ├── hooks/register.tsx          ← the mentor buttons, and the guard that blocks project edits
│   │   ├── hooks/shared.ts             ← the buttons and AI sandbox rules, also read by the extension and server
│   │   ├── types/index.d.ts            ← state the buttons keep (for the add-on checker)
│   │   ├── tests/                      ← automated tests for the buttons and the guard
│   │   └── evals/                      ← test cases; run after every change
│   └── frc-mentor-tools/               ← mentors only
│       └── skills/
│           ├── digest/                 ← weekly teaching digest
│           └── usage-report/           ← report on the extension's conversations and cost
├── server/                             ← the standalone extension's backend (Cloudflare Worker + D1)
│   ├── prompts/                        ← extension-only prompt sections: safety, app differences, screening
│   ├── src/                            ← API, chat loop, safety screen, mentor dashboard
│   ├── migrations/                     ← database tables
│   ├── PRIVACY.md                      ← privacy notice draft, served at /privacy
│   └── test/                           ← unit tests, and an end-to-end test with fake Claude and GitHub
├── vscode-extension/                   ← the standalone extension students install
└── scripts/
    ├── configure-team.mjs              ← copies team.json into the plugin, server and extension
    └── build-mentor-bundle.mjs         ← packs mentor.md and the skills for the server
```

The extension uses the plugin's own `mentor.md` and skills, and the buttons and sandbox rules in `hooks/shared.ts`, so editing those changes both. After any change to them, redeploy the server (see [Updating](#updating)).

| You want to... | Edit |
| :- | :- |
| Change how the mentor talks, what it will and won't do, or what it remembers | `plugins/frc-mentor/agents/mentor.md` |
| Change a team style rule | `skills/ref-style-guide/SKILL.md` (keep rule IDs stable) |
| Add a feature idea | `skills/ref-feature-catalog/SKILL.md` (copy the template at the top) |
| Point students at a strong team's code | `skills/ref-exemplar-repos/SKILL.md` |
| Update for a new season or robot | `skills/ref-season/SKILL.md` |
| Change how a review, tour, or style check is structured | `plugins/frc-mentor/skills/<name>/SKILL.md` |
| Change a mentor button, or the AI sandbox's folder or file types (the plugin, extension and server all read these) | `plugins/frc-mentor/hooks/shared.ts` (then run the plugin's tests, and repackage the extension) |
| Change how the buttons are drawn, or the edit guard | `plugins/frc-mentor/hooks/register.tsx` (then run its tests) |
| Change the digest | `plugins/frc-mentor-tools/skills/digest/SKILL.md` |
| Change what the extension's mentor does differently, or its safety rules | `server/prompts/app.md`, `server/prompts/safety.md` |
| Change what the safety screen blocks or flags | `server/prompts/screening.md` (categories), `server/src/screening.ts` (actions) |
| Change the extension's panel or its tools | `vscode-extension/media/`, `vscode-extension/src/tools.ts` |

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
- **Notes work:** finish a short review, then start a new conversation and ask what it remembers. Notes should appear under `~/.claude/agent-memory/` on your computer.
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
- **Where notes live:** plain files under `~/.claude/agent-memory/` on the student's computer. They aren't uploaded anywhere or shared with other computers. Mentors can review them with the student.
- **Student control:** students can ask what the mentor remembers, and ask it to forget.

## Mentor feedback

When the mentor gets something wrong, anyone can run `/frc-mentor:mentor-feedback`. It writes a short report with names removed and offers to file it as a `mentor-feedback` issue in this repo. Filing needs the GitHub CLI (`gh`) signed in with access to the repo; otherwise the mentor gives the issue form link (`.github/ISSUE_TEMPLATE/mentor-feedback.yml`) to paste into. Each report should become an eval case (see [Evals](#evals)).

- **Where reports go:** issues in `github.com/isriah/frc-mentor`. Moving the repo means changing `FEEDBACK_REPO` in `plugins/frc-mentor/hooks/register.tsx` and the form link in the `mentor-feedback` skill.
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
3. Check the files are valid: `claude plugin validate plugins/frc-mentor` (and `plugins/frc-mentor-tools` if you changed it). If you changed `hooks/register.tsx`, also run `claude plugin test plugins/frc-mentor`.
4. Run the evals (below), especially after changing `mentor.md` or a skill.
5. Commit and push. Auto-update is off by default for team marketplaces, so tell people to turn it on once (in `/plugin`, open **Marketplaces**, select `frc-mentor`, then **Enable auto-update**) or to run `/plugin marketplace update frc-mentor` after a release.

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

`claude plugin eval` may still be in early access on some accounts. Student notes aren't covered by evals yet, so test them by hand (see the pilot checks).

**Turning feedback into tests:** when the mentor gives a bad answer, copy the student's message into a new case folder's `prompt.md`. Write a grader that describes a good answer as concrete PASS and FAIL conditions, then fix the plugin until the case passes.

## Rolling out to the team

1. Push this repo to `github.com/isriah/frc-mentor`, where it lives now.
2. In the robot-code repo, commit `.claude/settings.json` based on `examples/robot-repo-settings.github.json`. Because the edit guard lives in the plugin, mentors who need normal Claude in that repo can turn the plugin off for themselves in `/plugins` (**Disable for me**). Anyone who opens the robot code in Claude Code is then prompted to install the mentor.
3. Before students use it, read the age and access notes below.

**The repo is public** (since December 2026), so anyone can install the plugin from it without GitHub access or saved credentials. Filing a mentor-feedback report with the `file_feedback` tool still needs the GitHub CLI signed in (`gh auth login`). **Mentor-feedback reports are public issues**: the mentor removes names, but a report can quote a student's question and a few lines of code. The extension's **Report bad answer** button goes to the server instead and stays private.

### Student access

Anthropic's consumer accounts are for people 18 and older. Anthropic's usage policy lets organizations offer API-based tools to minors only with extra safeguards. So:

- **Students 18 and older** can use their own Claude account with the plugin, like mentors.
- **Younger students** use the [standalone extension](#standalone-extension-students-under-18), which is built around those safeguards. The team, or better the school or district, is then the organization offering access to minors, so check Anthropic's current usage policy and your school's rules first.

## Standalone extension (students under 18)

The extension is the same mentor in its own VS Code panel. Students don't need a Claude account: messages go through the team's server, which holds the API key.

```text
VS Code extension  ──►  FRC Mentor server (Cloudflare Worker)  ──►  Claude API
 (student's laptop)      signs in, screens, logs, limits cost
   runs the file tools    mentor dashboard for adults
```

- **Same mentor.** The server sends the plugin's `mentor.md` as the system prompt, plus `server/prompts/safety.md` (rules for talking with minors) and `server/prompts/app.md` (what's different outside Claude Code). It uses the same skills, buttons and student notes. The mentor still can't change robot code: its only tools read the project, check the Problems panel, search the web, and save teaching files in `ai-sandbox/`.
- **The server owns the conversation.** It keeps the history and builds every request, so a modified extension can't change the prompt or use the API key for anything else.
- **Model:** Claude Sonnet 5.6 at medium effort by default (`MENTOR_MODEL`, `MENTOR_EFFORT` in `server/wrangler.jsonc`). Claude Opus 5.5 costs twice as much per token; mentors can switch to it on the dashboard. If a safety classifier declines a request, the API's server-side fallback retries it on another model automatically. Screening uses Claude Haiku 5.5.

### How it meets Anthropic's requirements for minors

Anthropic's [guidelines for organizations serving minors](https://support.claude.com/en/articles/9307344-responsible-use-of-anthropic-s-models-guidelines-for-organizations-serving-minors) ask for these safeguards:

| Requirement | What the extension does |
| :- | :- |
| Age verification | Only GitHub accounts a mentor adds to the roster can sign in. The roster is the check that users are your students. |
| Content moderation and filtering | A safety screen (Claude Haiku 5.5) reads every student message first. Self-harm, violence, sexual content, harassment and drugs are blocked before they reach the mentor; a crisis message gets the 988 Lifeline and a trusted-adult prompt instead. Every reply is screened afterward and flagged if needed. Replies with more than 3 lines of Java are flagged as rule breaks. |
| Child-safety system prompt | `server/prompts/safety.md` holds the team's rules. **Ask Anthropic for its child-safety system prompt** and add it at the top of that file. |
| Monitoring and reporting | Every conversation is stored and readable in the mentor dashboard. Flags land in a review queue, sorted by severity. Optional Discord alerts for high and urgent flags (without message content). Students report bad answers with the **Report bad answer** button. |
| Telling users it's an AI | A first-run notice students must accept, and a banner above every chat. |
| Following child-safety and privacy laws, stated publicly | `server/PRIVACY.md` is a draft notice, served at `/privacy`. **Have the school or district complete it** (FERPA, state student-privacy laws, consent). |

Conversations are deleted after `RETENTION_DAYS` (365 by default) by a daily job.

### Set it up

1. **API key.** In the [Claude Console](https://platform.claude.com), use or create the organization that should own this (ideally the school's or district's) and add credits. A Claude Pro plan doesn't include API credits. Ask Anthropic for the child-safety system prompt at the same time.
   - **Make a workspace for it.** On the [Workspaces](https://platform.claude.com/settings/workspaces) page, create one named something like "FRC Mentor", select it, and set a monthly limit under **Spend limits**. Anthropic enforces that limit, unlike the server's own limits, which are estimates. The Default Workspace can't have a spend limit.
   - **Create the key** on the [API keys](https://platform.claude.com/settings/keys) page:
     - **Workspace:** the FRC Mentor workspace. This is required: the server doesn't name a workspace on its requests, so a key that isn't limited to one workspace fails on every request.
     - **Linked account:** yourself for testing on your own computer. For the deployed server, use a service account, so the key doesn't stop working if your account leaves the organization. An organization admin creates one on the [Service accounts](https://platform.claude.com/settings/service-accounts) page and adds it to the workspace.
     - **Expiration:** 7 or 30 days for local testing. For the deployed server, a date such as the end of the season, or **Never** if you'll replace it yourself. Anthropic emails you 7 days before a key expires; after that, students see "The mentor server's API key isn't working."
   - Copy the key when it's shown; the Console shows it only once.
2. **Server.** You need a free Cloudflare account. From `server/`:

   ```bash
   npm install
   npx wrangler login
   npx wrangler d1 create frc-mentor
   ```

   Put the printed `database_id` in `server.databaseId` in `team.json`, along with your GitHub username in `server.mentors` (other mentors can be added in the dashboard later) and your team's GitHub organization in `server.githubOrg` (or `""` to allow only people on the roster). Then run `node scripts/configure-team.mjs` from the repo root, which writes them into `wrangler.jsonc`. Run `npm install` in `vscode-extension/` too, since the deploy packages the extension. Then:

   ```bash
   npm run db:migrate:remote
   npx wrangler secret put ANTHROPIC_API_KEY
   npm run deploy
   ```

   On Windows, if PowerShell says running scripts is disabled, use `npx.cmd` instead of `npx`. Optionally `npx wrangler secret put ALERT_WEBHOOK_URL` with a Discord webhook from a mentors-only channel. The deploy prints the server's address, like `https://frc-mentor.<you>.workers.dev`.
3. **Privacy notice.** Fill in the bracketed parts of `server/PRIVACY.md` with the school, then redeploy.
4. **Install it.** Send students to `https://frc-mentor.<you>.workers.dev/install`. The page has the download, the install steps, and the settings line with this server's address. Install it yourself the same way.
5. **Who can sign in.** With `GITHUB_ORG` set, active members of that organization get in as students the first time they sign in, and lose access when they leave it (their sign-in lasts a day, and the extension renews it quietly, which rechecks membership). Add anyone else, such as a mentor outside the org, on the dashboard's **Roster** tab: sign in to the FRC Mentor panel, run **FRC Mentor: Open mentor dashboard** from the Command Palette. Turning someone off there keeps them out even if they're in the org. If sign-ins fail with "GitHub wouldn't confirm your membership", the org restricts third-party apps: an org owner approves **Visual Studio Code** under the org's **Settings → Third-party access → OAuth app policy**.

Students then open the panel, sign in with GitHub, and accept the notice. Selecting code before asking attaches it, like the Claude Code extension; right-click a selection and choose **Ask the mentor about this**, too.

### Limits and cost

- Each student has a daily limit ($2 by default; change one student's on the Roster tab) and the team has a monthly limit ($100). Days and months start at midnight Eastern time (`server.timeZone` in `team.json`, `America/New_York`; daylight saving is handled). Change both on the dashboard's **Settings** tab; `DAILY_LIMIT_USD` and `MONTHLY_LIMIT_USD` in `wrangler.jsonc` are only the starting values.
- A conversation stops taking messages past `MAX_CONTEXT_TOKENS` (250,000), and the student starts a new one.
- Costs in the dashboard are estimates from token counts. Watch them the first week to see what a typical conversation costs with your students; the Claude Console has the actual bill.

### Mentor review and reports

- **Dashboard.** **FRC Mentor: Open mentor dashboard** opens a one-time sign-in link in your browser. It has an overview (cost per day, limits, activity), the flag queue, every conversation with the tools the mentor used, the roster, and the mentor's notes on each student.
- **Work plans.** On the dashboard's **Projects** tab, add a plan of tasks in Markdown: `##` for sections, `###` for tasks, and under each task what's happening, where to look and when it's done. Give the robot project's folder name if it's about one robot, and say in the plan what that robot is if `ref-season` describes a different one. The mentor starts each new conversation with the headings of every plan that's on, and reads the full plan when a student works on a task. Students can get it to repeat anything in a plan, so leave out answers and names. A report token can also add plans (`POST /admin/api/plans` with `title`, `content` and `workspace`, and the `x-frc-mentor: 1` header). Plans you keep in `plans/` here are git-ignored.
- **Weekly report.** On the dashboard's **Reports** tab, create a report token. Set `FRC_MENTOR_URL` and `FRC_MENTOR_TOKEN` where you run Claude Code, then run `/frc-mentor-tools:usage-report` in this repo. It summarizes topics, what to teach next, mentor mistakes (as draft eval cases), safety counts and cost. Reports save to `reports/`, which is git-ignored.

### Updating

- **Model and effort:** change them on the dashboard's **Settings** tab, no deploy needed. Each change is recorded with who made it. `MENTOR_MODEL` and `MENTOR_EFFORT` in `wrangler.jsonc` are the defaults that **Use default** goes back to. Like prompt changes, they apply to new conversations.
- **Mentor behavior** (`mentor.md`, skills, `server/prompts/`): run `npm run deploy` in `server/`. Nothing to reinstall. Changes apply to **new conversations**: a conversation keeps the prompt, tools, model and effort it started with, because changing them partway through restarts the prompt cache and invalidates the model's earlier reasoning. Students get the update when they press **New conversation**.
- **The extension itself:** bump `version` in `vscode-extension/package.json` and run `npm run deploy` in `server/`. The deploy packages the extension and publishes it at `/extension/`. Installed copies check the server when VS Code starts and every 6 hours, install a newer version themselves, and ask the student to reload. **FRC Mentor: Check for updates** checks right away and says what happened; problems are in the **FRC Mentor** log (Output panel). WPILib's VS Code turns off Marketplace update checks, which is why the extension checks its own server.

### Develop and test

From `server/`:

- `npm test`: unit tests.
- `npm run e2e`: runs the real Worker and a local database against fake Claude and GitHub services, and walks through a mentor and a student's whole flow (44 checks, no API key, no cost). Add `-- --keep` to leave it running and get a dashboard link.
- `npm run dev`: a local server on the real API, at `http://127.0.0.1:8787`. First copy `.dev.vars.example` to `.dev.vars` and fill it in, and run `npm run db:migrate:local` once to create the local database.

From `vscode-extension/`:

- `npm test`: unit tests.
- `npm run test:integration`: downloads VS Code, runs the extension in it against the `npm run e2e -- --keep` server, and checks the tools, sign-in, a full conversation, and the panel's buttons (21 checks).
- To try it by hand, open `vscode-extension/` in VS Code, press `F5`, and in the new window set `frcMentor.serverUrl` to `http://127.0.0.1:8797` and `frcMentor.devLogin` to `student-one` while the e2e server is running.

## Roadmap

- [x] Fill in `ref-season` (from the 2026 robot) and settle the style guide's team-choice rules (N3: kCamelCase constants; N5: no `m_` prefix)
- [ ] Replace `ref-season` with the 2027 robot after kickoff, and revisit N3, since WPILib 2027 switches to ALL_CAPS constants
- [ ] Mentor pilot: run the pilot checks; collect bad answers as eval cases
- [ ] Choose exemplar teams, then add a "harvest" command to frc-mentor-tools that drafts catalog "Seen in" entries for review
- [ ] Run the teaching digest weekly on a schedule once the repos are on GitHub, delivered somewhere only mentors can see
- [x] Student access for under-18 students: the standalone extension
- [ ] Extension pilot: deploy the server, get Anthropic's child-safety prompt, complete `PRIVACY.md` with the school, and try it with a few students
- [ ] Student access via GitHub pull-request reviews
- [ ] Optionally let the mentor read `git diff` so students can say "review what I changed today"

### Future ideas

- **Glossary:** one reference file of team-standard, plain-language definitions (CAN, PID, feedforward, odometry, requirements), so every explanation uses the same words
- **Pit testing, log reading, and telemetry debugging:** a dedicated tool to discuss separately. A text Q&A in the pit isn't better than the current process, so this needs a different design.
