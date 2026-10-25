---
name: mentor-feedback
description: Turn a mentor answer that was wrong or unhelpful into a ready-to-file report for the team mentors who maintain this tool. Use when someone says the mentor's answer was wrong, unhelpful, confusing, or too long, wrote code it shouldn't have, or had a bad link, or asks how to give feedback about the mentor.
argument-hint: "[what was wrong]"
---

# Mentor feedback

These reports go to the team's mentors so they can fix the tool. If someone mentions the app's built-in `/feedback` command, explain that it sends product feedback to the company that makes the app (Anthropic for Claude Code, GitHub for Copilot), while this report goes to the team.

1. **Find the answer being reported.** By default, it's your most recent real answer before this request. If it's unclear which one, ask.
2. **Find out what was wrong**, unless they already said. Offer these categories:
   - Wrote code it shouldn't have
   - Technically wrong
   - Broken or wrong link
   - Didn't help me make progress
   - Too long or confusing
   - Other

   If the only complaint is that you wouldn't write their code, explain in one sentence that it's by design. File it only if they felt the help wasn't enough to make progress.
3. **Write the report** inside one fenced ```markdown block so it's easy to copy:

   ```text
   Title: Mentor feedback: <short summary>

   Category:
   What the student asked: (paraphrase in 1-3 sentences; include up to 15 lines of their code only if it's essential)
   What the mentor said: (short summary, plus a brief quote of the part that was wrong)
   What was wrong: (in the student's words)
   What a good answer would have done: (your honest assessment, 1-3 bullets)
   Skill used: (review, style-check, suggest-features, brainstorm, tour, or none)
   ```

4. **Remove personal details.** No names (theirs or anyone else's) and no contact information. Write "the student".
5. **Offer to file it.** Ask: "Want me to file this as an issue for the mentors?" If they say yes, call the `file_feedback` tool with a short `title` (without the "Mentor feedback:" prefix, which the tool adds) and the report as the `body`. Then tell them what the tool returned:
   - **Filed:** give them the issue link.
   - **Not filed:** pass on the reason in plain words, and give them the form link the tool returned so they can paste the report themselves, or hand it to a mentor.

   If they'd rather not file it now, give them the form link: https://github.com/RoboLancers/frc-mentor/issues/new?template=mentor-feedback.yml
6. **Thank them briefly.** If the original answer really was wrong, correct it now, following your normal rules.
