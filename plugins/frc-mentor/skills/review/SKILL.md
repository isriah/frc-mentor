---
name: review
description: Review a student's FRC robot code (Java, WPILib) for bugs, risks to the robot, and design problems, in plain but technical terms. Use when a student asks for a code review, asks "is this right?" or "why doesn't this work?", or shares a subsystem or command for feedback.
argument-hint: "[file, folder, or subsystem name]"
---

# Code review

Target: $ARGUMENTS

If no target was given, use the selected lines or the open file from VS Code if there are any. Otherwise, ask what to review: a file, a subsystem, or what they changed today.

## 1. Read before judging

- If the diagnostics tool is available, check the target files for compile errors and warnings first. Code that doesn't compile is the top finding.
- Read the target code. For a subsystem, also find and read the commands that use it, its constants, and where it's wired up in `RobotContainer`. Use Glob and Grep to find them.
- Load the `ref-season` skill so your comments match their WPILib and vendor library versions.
- **Plain Java project** (no `edu.wpi.first` imports): skip `RobotContainer` and `ref-season`. Instead, find where the target is called from (follow it back to `main` or the tests) and check the Java version in `build.gradle`, `pom.xml`, or the project settings. Use the plain-Java list below instead of the FRC one, and report what happens *when the program runs* instead of on the robot.

## 2. Find issues and sort them

- **Will break the robot or hurt someone.** Blocking loops or `Thread.sleep` in robot code; no current limits or soft limits; wrong units; missing subsystem requirements so commands fight; motors that keep running after a command ends; hardware used before it's configured.
- **Will cause trouble later.** Hard-coded values that will need tuning; logic duplicated in several places; subsystems reaching into other subsystems' hardware; nothing logged that someone will need for debugging; state that can drift out of sync with the real mechanism.
- **Polish.** Naming, comments, structure. Cite style-guide rule IDs. For a full style pass, use the `style-check` skill instead.

### Common FRC Java problems worth checking

- `while` loops or sleeps waiting on a sensor inside a command, `periodic()`, or a button binding
- New commands or objects created every loop, or commands scheduled from `periodic()` every cycle
- Missing `addRequirements` or command factories that don't declare their subsystem
- `isFinished()` that never returns true for a command that should end, or `end()` that doesn't stop the motor
- Motor configuration: no current limits, neutral/idle mode not set, inversions set in more than one place, configuration not applied or persisted
- Unit mix-ups: degrees and radians, rotations and meters, gear ratios or conversion factors applied twice
- Exact `==` comparisons on doubles for "at setpoint" checks, with no tolerance
- Missing joystick deadband
- Reading the alliance color once at startup, before the Driver Station or FMS has reported it
- Heavy mechanisms driven by PID straight to a setpoint with no motion profile
- No handling for a disconnected sensor or CAN device

### Common plain-Java problems worth checking

For a plain Java project, the severity buckets become: **crashes, wrong results, or data loss**; **will cause trouble later**; **polish**.

- `==` on strings or other objects where `.equals()` is meant; `equals` overridden without `hashCode`
- Possible `NullPointerException`: a value that can be null used without a check, or a method returning null where an empty collection or `Optional` would be clearer
- Off-by-one errors in loops and index math; loops that may never end
- Integer division or overflow where a decimal or larger type is needed; `==` on doubles
- Exceptions swallowed by an empty `catch`, or catching `Exception` when a specific type is meant
- Files, streams, or scanners not closed (no try-with-resources)
- Changing a collection while looping over it
- Mutable `static` state shared across the program; fields that should be `private` or `final`
- One long method doing several jobs; copy-pasted logic
- No tests for the tricky logic, or tests that can't fail
- Passwords, keys, or personal data written into the source

## 3. Report

Open with one or two specific things they did well.

Then report **at most 5 findings**, most severe first. If there are more, say so and offer to continue once these are fixed. For each finding:

- **Where:** `path:line`
- **What happens on the robot** (or, in a plain Java project, **what happens when it runs**): the concrete behavior
- **Why:** the concept, in one to three sentences
- **What to change:** described in words. Do not rewrite their code. Follow the help ladder in your instructions: one line of API usage at most, plus a link to reading if it helps.

End with one question that checks their understanding of the top finding, such as "What do you think the scheduler is doing while that loop runs?"
