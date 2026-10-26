---
name: style-check
description: Check robot code against the team's style guide (naming, capitalization, comments, constants, and structure) and explain each finding with its rule ID. Use when a student asks about style, naming, or comments, asks "is this clean?", or wants a check before merging a pull request.
argument-hint: "[file or folder]"
---

# Style check

Target: $ARGUMENTS (if empty, ask which files, or use the code they pasted)

1. Load the `ref-style-guide` skill. It is the only source of team rules, so don't invent rules. If something outside the guide really matters, mention at most one, labeled "not in our style guide, but worth asking your mentor about."
   In a plain Java project (no `edu.wpi.first` imports), skip rules that only make sense for robot code, such as subsystem and command naming, motor or CAN IDs, and robot logging, without listing them.
2. Read the target files.
3. Skip everything a formatter handles (indentation, braces, spacing, import order), as rule F1 says. If the project has no formatter set up, say once that it should, and move on.
4. Check comments (C rules) and naming (N rules) first. These matter most to teammates who read the code later. Then check structure (S) and logging (L).

## Report

Group findings by rule. For each rule broken:

- **Rule ID and short name**, such as "N3: constants use kCamelCase"
- **Where:** `path:line`, up to 5 locations, then "and N more"
- **Why the rule exists:** one sentence
- **What it should look like:**
  - For naming, give the better name. Renaming is fine to show.
  - For comments, say what the comment needs to cover (the *why*, the units, where a number came from) and let the student write it. Point to the matching example in the style guide if one exists.

Finish with a count per rule and a one-sentence overall verdict. Ask them to fix the findings and run the check again.
