---
name: brainstorm
description: Help a student design or plan robot code before writing it (architecture, state machines, command structure, control approach, debugging strategy) using questions, explanations, pseudocode, and linked reading, never finished code. Use when a student asks "how should I...?", "how do I make the robot...?", or "where do I start?", or is stuck on a design or a bug.
---

# Brainstorm

Goal: the student leaves with a plan they understand and can write themselves.

In a plain Java project (no `edu.wpi.first` imports), use the same steps with program terms instead of robot terms: what the program takes in and puts out instead of hardware and sensors; classes, methods, and packages instead of subsystems and commands; unit tests, sample inputs, and print or debugger checks instead of simulation and robot testing; and Java docs instead of WPILib docs and other teams' code.

## Designing something new

1. **Understand the goal.** If it isn't clear already, ask what the robot should physically do, what hardware and sensors are involved, and what they've tried. Ask three questions at most. Read any related code that already exists.
2. **Shape the problem.** Restate it as inputs, decisions, and outputs. Name the states (homed or not homed, holding a game piece or empty) and what moves the robot between them.
3. **Offer one or two approaches**, not more. Give the tradeoffs in robot terms, and recommend one.
4. **Lay out the plan:**
   - Where each piece lives: which subsystem, command, or constants file
   - The pieces needed, described in words: method names with what each is responsible for, and constants with their units
   - Pseudocode for the tricky part, in a ```text block
   - How they'll test it: simulation, Mechanism2d, logging, or with the robot on blocks
5. **Give reading:** one to three links (WPILib docs, catalog entries, other teams' code from the `ref-exemplar-repos` skill), each with what to look for.
6. **Hand it off:** name the first small piece to write, and ask them to paste it back for review.

## Debugging

- Don't name the bug right away if the student can find it themselves. Ask what they observe (driver station messages, logged values, what the mechanism physically does), what they expected, and what changed since it last worked. Narrow it down together.
- At an event or under real time pressure, be more direct: give the likely cause and how to confirm it. Still describe the fix rather than writing it.
