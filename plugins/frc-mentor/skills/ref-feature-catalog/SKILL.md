---
name: ref-feature-catalog
description: "Team reference: index of curated robot-code feature ideas, with signs you need each one, its difficulty, and the skill that holds the full entry. Load it before suggesting features."
user-invocable: false
---

# Feature catalog

Curated ideas the mentor can suggest. Match entries to a team's code using **Signs you need it**. Then load only the **Details** skills for the entries you pick: they hold the prerequisites, approach, pitfalls, and reading links.

> **Maintainers:** this index stays short so it's cheap to load. Each full entry lives in the `ref-features-*` skill named in its **Details** line. To add an idea, add the full entry (template below) to the matching `ref-features-*` skill, or start a new one, and add its summary here. Every link here should be one you or a reviewer has opened. For **Seen in**, use commit-pinned permalinks to a specific file (press `y` on a GitHub file page to get one) and add a note on what to look at. Once the harvest step exists, it will draft these for review.

## Entry template

```text
### FC-XX: Name
- What:
- Why it matters:
- Signs you need it:
- Prerequisites:
- Difficulty: Beginner | Intermediate | Advanced
- Approach: (pseudocode, plain language)
- Pitfalls:
- Read: (official docs first; add a Chief Delphi thread if a really good one explains it)
- Seen in: (team, season, permalink, what to look at)
```

---

## Entries

### FC-01: Sensorless homing (stall detection)

- **Details:** `ref-features-mechanisms`
- **Difficulty:** Beginner to Intermediate
- **Signs you need it:** An elevator, arm, telescope, or turret that uses a relative encoder and only zeroes it at boot; comments like "make sure the arm is down before enabling"; no limit switch; setpoints that drift after hard hits.

### FC-02: Match-state awareness

- **Details:** `ref-features-driver`
- **Difficulty:** Beginner
- **Signs you need it:** No use of `DriverStation` match time or alliance; a climber that can deploy at any time; autos drawn for one alliance only.

### FC-03: Dynamic driver controls

- **Details:** `ref-features-driver`
- **Difficulty:** Beginner to Intermediate
- **Signs you need it:** Joystick values passed straight to the drivetrain; the robot tips or rocks when stopping with the mechanism raised; drivers complain about overshooting the scoring position.

### FC-04: Match logging and replay

- **Details:** `ref-features-diagnostics`
- **Difficulty:** Beginner (WPILib DataLog plus Epilogue annotations) to Advanced (AdvantageKit, which restructures code into an IO layer and enables log replay; easiest to adopt at the start of a season)
- **Signs you need it:** Debugging with print statements; values shown on a dashboard but never recorded; nobody can explain a failure after the match.

### FC-05: Driver feedback with rumble and LEDs

- **Details:** `ref-features-driver`
- **Difficulty:** Beginner
- **Signs you need it:** A beam break or similar sensor whose state the drivers never see; drivers asking "did we get it?"

### FC-06: Fault alerts and a pre-match systems check

- **Details:** `ref-features-diagnostics`
- **Difficulty:** Beginner (alerts) to Intermediate (systems check)
- **Signs you need it:** No device-connected checks; problems discovered mid-match.

### FC-07: Motion profiling for mechanisms

- **Details:** `ref-features-mechanisms`
- **Difficulty:** Intermediate
- **Signs you need it:** An elevator or arm that slams or overshoots; large PID gains fighting oscillation; skipped chain.

### FC-08: Feedforward and system identification

- **Details:** `ref-features-mechanisms`
- **Difficulty:** Intermediate
- **Signs you need it:** PID-only control with large gains; an arm that sags or a flywheel that's slow to recover after a shot.

### FC-09: Simulation and Mechanism2d

- **Details:** `ref-features-diagnostics`
- **Difficulty:** Intermediate
- **Signs you need it:** The programmers are blocked whenever the robot is being built or fixed.

### FC-10: Vision pose estimation

- **Details:** `ref-features-vision`
- **Difficulty:** Advanced
- **Signs you need it:** Odometry drifting during auto; drivers lining up by eye; a camera on the robot that's only used for streaming video.
