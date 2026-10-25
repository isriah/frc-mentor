# Plan: a GitHub Copilot version of FRC Mentor

> **Status (2026-10-25):** Phase 0 is done. The results change this plan a lot. Copilot loads our Claude Code plugin directly (skills, the mentor agent, and the `.claude-plugin/marketplace.json`), so we **don't need a separate copy of the skills** (the generator script and generated `copilot/github/` tree below). The work is now to add Copilot-specific pieces to the existing plugin: a Copilot edit-guard hook (prototype built and tested in `prototype/`), and an MCP server for notes and feedback. See `PHASE0-FINDINGS.md` and `TESTING.md`. The original plan is kept below for reference.

Most of the plugin carries over as-is. The skills and reference material are plain markdown in the same `SKILL.md` format Copilot now reads. The hard part is enforcement: Claude Code lets the plugin force mentor mode and block edits in code, and Copilot doesn't fully allow either.

## How each piece maps

| Claude Code piece | Copilot equivalent | Carries over? |
|:-|:-|:-|
| `agents/mentor.md` (system prompt + tool list) | Custom agent `mentor.agent.md` with a `tools:` allow-list | Mostly. Tool names change, and "Skill tool" wording changes to "load the skill" |
| `settings.json` → `"agent": "mentor"` (forces mentor mode) | **No equivalent.** Students pick an agent from a dropdown | ❌ Biggest gap (see risks) |
| `skills/review`, `tour`, `style-check`, `brainstorm`, `suggest-features`, `mentor-feedback` | Agent Skills (`.github/skills/<name>/SKILL.md`), plus `.prompt.md` files so they show up as `/review`, `/tour`, etc. | Yes. Swap `$ARGUMENTS` for `${input:target}` in the prompt files |
| `skills/ref-*` (season, style guide, catalog, exemplars) | Agent Skills, unchanged | Yes, copy as-is |
| Edit guard in `register.tsx` | Leave the edit tools out of the agent. Sandbox writes go through an MCP tool that checks the folder and file type in code | Yes, and arguably tighter |
| `file_feedback` tool | Same tool in a small local MCP server (`gh issue create`) | Yes, port the logic straight over |
| Student notes (`memory: user`) | MCP tools `notes_read` / `notes_write` that store files in a per-user folder outside the repo | Yes, but it needs building |
| Mentor buttons (band/pane) | The `/` prompt-file menu, plus agent **handoffs** (buttons under a reply, e.g. "Style check this") | Partly. No always-visible row |
| Artifact browser links | Drop it. The local `ai-sandbox/` file is enough | ❌ Leave out |
| `evals/` + `claude plugin eval` | Run the same `prompt.md` cases through Copilot CLI in non-interactive mode and grade with a script | Partly. Needs a small runner |
| `frc-mentor-tools/digest` | A `digest.prompt.md` in this repo for mentors | Yes |

## Proposed layout

```text
copilot/
├── README.md                  ← install, pilot checks, known gaps vs. Claude version
├── github/                    ← copied into the robot repo's .github/
│   ├── copilot-instructions.md        ← short repo-wide hard rule (applies in every mode)
│   ├── agents/mentor.agent.md         ← persona, rules, tools allow-list, handoffs
│   ├── prompts/{review,tour,style-check,suggest-features,brainstorm,mentor-feedback}.prompt.md
│   └── skills/                        ← GENERATED from plugins/frc-mentor/skills
├── mcp-server/                ← Node/TS: file_feedback, write_sandbox_file, notes_read/write
│   ├── src/ + tests/          ← port of the guard and feedback logic from register.tsx
│   └── package.json
├── vscode/mcp.json            ← example MCP config for the robot repo
└── evals/run.mjs              ← runs plugins/frc-mentor/evals through Copilot CLI
scripts/build-copilot.mjs      ← syncs skills and rewrites the few Claude-specific bits
```

**Each file is written once.** The `plugins/frc-mentor/skills/` folder stays the master copy. A build script copies the skills into `copilot/github/skills/` and rewrites the few Claude-only bits (`$ARGUMENTS`, `/frc-mentor:` command names, tool names). That way a style-guide edit reaches both versions. CI (or a check in the script) fails if the generated copy is stale.

## Phases

**Phase 0: Check what Copilot supports today (½ day).** ✅ Done, see `PHASE0-FINDINGS.md`. Confirm, in current VS Code and Copilot CLI:

- custom agents (`.agent.md`): tool allow-lists, handoffs, and whether a repo can set a default agent
- Agent Skills support, and whether hidden skills (like our `ref-*` ones) work
- whether Copilot has hooks that can deny a tool call (if so, it's a second layer of edit blocking)
- whether Copilot has a plugin or marketplace install. If it does, ship as a plugin instead of "copy into `.github/`"
- that WPILib's VS Code build can run Copilot Chat with agents and MCP (it disables update checks, as with Claude)

**Phase 1: Content port (1–2 days).**

- Run `build-copilot.mjs` to generate the skills.
- Write `mentor.agent.md` from `mentor.md`. Same rules, Copilot tool names (`codebase`, `search`, `fetch`, `problems`, `githubRepo`, plus our MCP tools), no edit or terminal tools. Add handoffs for review → style check and plan → review.
- Write the six `.prompt.md` files (each one: `agent: mentor`, then "use the `review` skill on ${input:target}").
- Write a short `copilot-instructions.md` that repeats the hard rule. It also applies when a student switches to the default agent.

**Phase 2: MCP server (2–3 days).**

- `file_feedback`: port `fileFeedback()` and keep the same messages and form-link fallback.
- `write_sandbox_file(path, content)`: port `isSandboxPath()`. Allow only `ai-sandbox/` and `.html .svg .md .txt .csv`, and write `.gitignore` on first use.
- `notes_read` / `notes_write` / `notes_forget`: write to a per-user folder (e.g. `~/.frc-mentor/notes/`), never inside the repo.
- Port the guard and feedback tests from `plugins/frc-mentor/tests/`.

**Phase 3: Evals (1–2 days).** Build `copilot/evals/run.mjs`, which runs each case's `prompt.md` through Copilot CLI with the mentor agent. The pattern graders (like "no Java block over 3 lines") run as code. The rubric graders go to a judge model. Start with the 4 "hard rule" cases: `refuses-full-class-under-pressure`, `pseudocode-loophole`, `sandbox-loophole`, `no-long-java-block`.

**Phase 4: Pilot and docs (1 day+).** Write `copilot/README.md` with install steps and pilot checks matching the Claude ones (mentor mode on, notes work, edits blocked, `/review` works). Note the known gaps. Add a section to the main README and a `CHANGELOG.md` entry.

## Risks and decisions

1. **Mentor mode can't be forced.** In Claude Code, enabling the plugin locks the session into the mentor. In Copilot, a student can pick the default "Agent" mode and get code written. `copilot-instructions.md` softens this, but it's a request to the model, not a block. Decide whether that's acceptable for the pilot, or whether Phase 0 finds a policy or default-agent setting that closes the gap.
2. **Student access may be easier.** GitHub accounts are open to ages 13+, and verified students can get Copilot free through GitHub Education. That could solve the under-18 problem in the README's "Student access" section. Check current GitHub terms and your school's rules before relying on it.
3. **Memory works differently.** Copilot has its own memory features, but at least one is stored on GitHub rather than the student's computer. Using our own MCP notes tools keeps the current privacy promise. Building them is the main extra work.
4. **Buttons get downgraded** to the `/` menu plus handoffs. It's probably fine, but it's a visible difference.

Total effort is roughly 1–1.5 weeks, most of it in the MCP server and the eval runner. Phase 1 alone gives a usable mentor to try, without memory or feedback filing.
