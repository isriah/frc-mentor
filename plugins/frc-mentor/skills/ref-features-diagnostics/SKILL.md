---
name: ref-features-diagnostics
description: "Team reference: full feature-catalog entries for diagnostics and testing (match logging and replay, fault alerts and systems checks, simulation), with prerequisites, a pseudocode approach, pitfalls, and checked reading links. Load it after `ref-feature-catalog` points you here."
user-invocable: false
---

# Feature catalog: diagnostics and testing

Full entries for the ideas listed in `ref-feature-catalog`. Teach with **Approach** (pseudocode only) and **Read**.

### FC-04: Match logging and replay

- **What:** Record every sensor reading, setpoint, active command, and driver input to a log file on the robot, then review it after the match in AdvantageScope.
- **Why it matters:** It turns "the arm did something weird in match 14" into a graph you can inspect. Dashboards only show the present; logs keep everything.
- **Signs you need it:** Debugging with print statements; values shown on a dashboard but never recorded; nobody can explain a failure after the match.
- **Prerequisites:** Know where your controller saves logs and how to copy them off.
- **Difficulty:** Beginner (WPILib DataLog plus Epilogue annotations) to Advanced (AdvantageKit, which restructures code into an IO layer and enables log replay; easiest to adopt at the start of a season)
- **Approach:**
  ```text
  start the data log when the robot program starts
  for each subsystem: record the setpoint, measurement, applied output, current, and state flags
  record which commands are running
  after each match: pull the log, open it in AdvantageScope, check anything odd
  ```
- **Pitfalls:** Logging too much at a high rate can overload the loop. Give logged values consistent names (`Elevator/HeightMeters`).
- **Read:**
  - DataLog: https://docs.wpilib.org/en/stable/docs/software/telemetry/datalog.html
  - Epilogue annotations: https://docs.wpilib.org/en/stable/docs/software/telemetry/robot-telemetry-with-annotations.html
  - AdvantageKit: https://docs.advantagekit.org/
  - AdvantageScope: https://docs.advantagescope.org/
- **Seen in:** _Not yet harvested._

### FC-06: Fault alerts and a pre-match systems check

- **What:** Visible alerts for disconnected CAN devices, failed homing, or a low battery, plus a "systems check" command the pit crew runs before each match that moves each mechanism briefly and reports pass or fail.
- **Why it matters:** It catches an unplugged CAN cable in the pit instead of on the field.
- **Signs you need it:** No device-connected checks; problems discovered mid-match.
- **Prerequisites:** Device status available from vendor APIs.
- **Difficulty:** Beginner (alerts) to Intermediate (systems check)
- **Approach:**
  ```text
  per device: an alert that turns on when the device reports disconnected or faulted
  systems check command: for each mechanism in turn, move a small distance, confirm the sensor saw the movement, record pass/fail
  show the results on the dashboard
  ```
- **Read:** `Alert`: https://github.wpilib.org/allwpilib/docs/release/java/edu/wpi/first/wpilibj/Alert.html
- **Seen in:** _Not yet harvested._

### FC-09: Simulation and Mechanism2d

- **What:** Run the robot code on a laptop with physics simulation and a 2D drawing of each mechanism.
- **Why it matters:** Students can test logic (state machines, homing, sequences) without waiting for robot time, and without risking the robot.
- **Signs you need it:** The programmers are blocked whenever the robot is being built or fixed.
- **Prerequisites:** Hardware access organized so simulation can replace it (subsystems own hardware, style rule S2).
- **Difficulty:** Intermediate
- **Read:**
  - Simulation: https://docs.wpilib.org/en/stable/docs/software/wpilib-tools/robot-simulation/introduction.html
  - Mechanism2d: https://docs.wpilib.org/en/stable/docs/software/dashboards/glass/mech2d-widget.html
- **Seen in:** _Not yet harvested._
