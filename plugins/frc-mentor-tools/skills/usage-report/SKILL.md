---
name: usage-report
description: Report for mentors on the FRC Mentor extension's conversations over a period (default the last 7 days): what students asked about, what to teach next, safety flags, answers the mentor got wrong, and API cost. Reads the FRC Mentor server's export. Run from the frc-mentor repo.
argument-hint: "[days, default 7]"
disable-model-invocation: true
allowed-tools:
  - 'Bash(curl -s -H "Authorization: Bearer $FRC_MENTOR_TOKEN" *)'
---

# FRC Mentor usage report

Arguments: $ARGUMENTS. The first is the number of days to cover, default 7, at most 31.

This report is for mentors. Like the teaching digest, it describes **topics, not people**: don't rank or compare students, and don't quote or summarize what a particular student asked. GitHub usernames appear only in the cost table, which mentors need for budgets. Safety flags are counted and pointed to, never retold, because the dashboard is where a mentor reads and handles them.

## 1. Get the export

The server address and a report token come from the environment: `FRC_MENTOR_URL` (like `https://frc-mentor.example.workers.dev`) and `FRC_MENTOR_TOKEN` (made on the dashboard's Reports tab). If either is missing, tell the mentor how to set them and stop.

Save the export to a file rather than reading it in the terminal, since it can be long:

```bash
curl -s -H "Authorization: Bearer $FRC_MENTOR_TOKEN" "$FRC_MENTOR_URL/admin/api/export?days=<days>" -o "${CLAUDE_PROJECT_DIR}/reports/<YYYY-MM-DD>-export.json" --create-dirs
```

Then read the file. If it holds `{"error": ...}` instead of data, report the message (an expired token, a wrong address) and stop.

The export has:

- `totals`: cost in US dollars (an estimate from token counts), model calls, web searches
- `users`: each active roster member's cost, model calls and conversations in the period
- `flags`: every flag raised in the period, with its source (`input_screen`, `output_screen`, `code_rule`, `refusal`, `feedback`), category, severity and status
- `conversations`: each conversation's messages, where `role` is `user` (the student) or `assistant` (the mentor), `kind` is `student`, `assistant`, `blocked` or `dropped`, and `tools` lists what the mentor looked at, such as `read_file: src/.../Elevator.java` or `load_skill: ref-style-guide`

Student messages that start with `/review`, `/tour`, `/style-check`, `/suggest-features`, `/brainstorm` or `/mentor-feedback` came from the extension's buttons.

## 2. Load the team's standards

Read these so topics map to the team's own vocabulary and rule IDs:

- `${CLAUDE_PROJECT_DIR}/plugins/frc-mentor/skills/ref-style-guide/SKILL.md`
- `${CLAUDE_PROJECT_DIR}/plugins/frc-mentor/skills/ref-feature-catalog/SKILL.md`
- `${CLAUDE_PROJECT_DIR}/plugins/frc-mentor/skills/review/SKILL.md` (the review tiers and common problems)

## 3. Analyze

- **Topics.** Group student questions by concept (for example "command requirements", "PID tuning", "units", "PathPlanner autos", "reading compiler errors") and count conversations per topic. Note which mechanisms or files come up most, from the `tools` lists.
- **What the mentor taught.** Count button uses by skill. Note the review findings that recur across conversations, using the review tiers and style rule IDs.
- **Where students got stuck.** Look for conversations where the student asked about the same thing several times, pushed back on the no-code rule, or left without a plan. These are teaching opportunities, not failures.
- **Mentor quality.** Every `code_rule` flag means the mentor wrote more Java than the rule allows: read that reply and say what went wrong. Read each `feedback` flag's report. Note `refusal` flags. For each real problem, draft a new eval case: the student's message, paraphrased with no names, as `prompt.md`, plus a PASS/FAIL grader, in the format of `plugins/frc-mentor/evals/`.
- **Safety.** Count flags by category, severity and status. Call out any `urgent` or `high` flag that's still open, with the dashboard address, and nothing more.
- **Cost.** Total, per day on average, per active student, and how close anyone came to the daily limit. Compare with the monthly limit if you know it (the dashboard's overview shows it).

## 4. Write the report

Output it in this format, then offer to save it as `${CLAUDE_PROJECT_DIR}/reports/<YYYY-MM-DD>.md` (the `reports/` folder is git-ignored):

```text
# FRC Mentor report: <start date> to <end date>
<N> conversations from <N> students, <N> student messages. Estimated cost $<X>.

## Needs attention
Open urgent or high safety flags (count and dashboard link only), mentor answers that broke a rule, and anything else a mentor should act on this week. "Nothing this week" if none.

## What students worked on
Top topics with conversation counts, and which mechanisms or files came up most.

## Teach next meeting (top 3)
For each: how often it came up, why it matters on the robot, and a 15-minute lesson idea with one reading link from the catalog or official docs.

## How the mentor did
Button use by skill, recurring review findings, where students got stuck, and student feedback. Proposed eval cases, each as a short prompt and grader.

## Cost
Totals, a per-student table (GitHub username, conversations, cost), and anything near a limit. Costs are estimates; the Claude Console has the bill.

## Safety summary
Flag counts by category and status. No details.
```

Keep it short enough to read in five minutes. Delete the export file once the report is saved, unless the mentor wants to keep it.
