---
name: digest
description: Weekly teaching digest for mentors. Reviews the robot-code changes from a period (default the last 7 days), finds recurring mistakes and wins by topic, and suggests what to teach at the next meeting. Run from the frc-mentor repo.
argument-hint: "[robot repo: owner/repo or local path] [days, default 7]"
disable-model-invocation: true
allowed-tools:
  - Bash(gh pr list *)
  - Bash(gh pr view *)
  - Bash(gh pr diff *)
  - Bash(gh issue list *)
  - Bash(git log *)
  - Bash(git show *)
---

# Teaching digest

Arguments: $ARGUMENTS. The first is the robot repo, as a GitHub `owner/repo` or a local path. The second is the number of days to cover, default 7. If no repo was given, ask for it.

This digest is for mentors. It describes **topics, not people**: don't rank or compare students, and don't name students in the findings. Links to pull requests and commits are fine, since mentors need them to follow up.

## 1. Load the team's standards

Read these from the frc-mentor repo you're running in. If they aren't there, ask the mentor where the repo is.

- `${CLAUDE_PROJECT_DIR}/plugins/frc-mentor/skills/ref-style-guide/SKILL.md`
- `${CLAUDE_PROJECT_DIR}/plugins/frc-mentor/skills/ref-feature-catalog/SKILL.md` (the index), plus each `${CLAUDE_PROJECT_DIR}/plugins/frc-mentor/skills/ref-features-*/SKILL.md` it points to
- `${CLAUDE_PROJECT_DIR}/plugins/frc-mentor/skills/ref-season/SKILL.md`
- `${CLAUDE_PROJECT_DIR}/plugins/frc-mentor/skills/review/SKILL.md` (the review tiers and the list of common problems)

## 2. Collect the period's changes

- **GitHub repo (preferred):** use `gh pr list --repo <repo> --state all --search "updated:>=<start date>"` with `--json` fields for number, title, URL, and state. For each pull request, read its diff (`gh pr diff`) and its review comments (`gh pr view --comments`), including any comments from the mentor's GitHub reviews.
- **Local path without GitHub:** use `git -C "<path>" log --since="<N> days ago"` with stats, then `git -C "<path>" show <sha>` for each commit's changes.
- If the frc-mentor repo is on GitHub, count the `mentor-feedback` issues opened during the period: `gh issue list --repo <frc-mentor repo> --label mentor-feedback`.

Judge only the changed lines (with enough surrounding context to understand them), not the whole codebase.

## 3. Analyze

- Tag every problem with a review tier (robot-breaking, will-hurt-later, polish) and, where one applies, a style-guide rule ID.
- Group by **topic** (for example "units", "blocking loops", "missing current limits", "comments that say what instead of why") and count how often each appears.
- Note **wins**: good practices that show up, especially ones that were taught recently.
- Read human review comments too: what did mentors keep pointing out?

## 4. Write the digest

Output it in this format, then offer to save it to `${CLAUDE_PROJECT_DIR}/digests/<YYYY-MM-DD>.md`:

```text
# Teaching digest: <repo>, <start date> to <end date>
<N> pull requests / commits reviewed.

## Safety first
Every robot-breaking or safety finding, each with a link and one line on the risk. "None this week" if none.

## Teach next meeting (top 3 topics)
For each topic:
- How often it came up (count), with 1-2 example links
- Why it matters on the robot (one sentence)
- A 15-minute lesson: the concept, one reading link (from the catalog or official docs), and a hands-on exercise on the team's own code

## Going well
2-4 specific good practices that showed up.

## Mentor tool health
Count of mentor-feedback issues opened, and any pattern among them. Candidate new catalog entries or style rules suggested by this period's code.

## Notes
What this digest couldn't see (for example, work that wasn't pushed, or pull requests without reviews).
```

Keep it short enough to read in five minutes.
