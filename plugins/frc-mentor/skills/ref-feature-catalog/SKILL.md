---
name: ref-feature-catalog
description: "Team reference: curated robot-code feature ideas, each with signs you need it, prerequisites, difficulty, a pseudocode approach, and checked reading links. Load it before suggesting features."
user-invocable: false
---

# Feature catalog

Curated ideas the mentor can suggest. The mentor matches entries to a team's code using **Signs you need it**, checks **Prerequisites**, and teaches with **Approach** (pseudocode only) and **Read**.

> **Maintainers:** this is the file you'll edit most. Every link here should be one you or a reviewer has opened. For **Seen in**, use commit-pinned permalinks to a specific file (press `y` on a GitHub file page to get one) and add a note on what to look at. Once the harvest step exists, it will draft these for review.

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

### FC-01: Sensorless homing (stall detection)

- **What:** At startup or on demand, drive a mechanism gently into its hard stop, detect the stall from motor current and velocity, then set the encoder to the hard stop's known position.
- **Why it matters:** A motor's built-in encoder is relative: at power-on it doesn't know where the mechanism is. If the elevator wasn't fully down at boot, every setpoint is off by that amount. Homing fixes this without a limit switch to wire or fail, and the robot can re-home mid-match after a chain skips.
- **Signs you need it:** An elevator, arm, telescope, or turret that uses a relative encoder and only zeroes it at boot; comments like "make sure the arm is down before enabling"; no limit switch; setpoints that drift after hard hits.
- **Prerequisites:** A hard stop strong enough to push against at low power. Current limits configured (style rule S4). A known position at the hard stop. Nothing pinched along the way.
- **Difficulty:** Beginner to Intermediate
- **Approach:**
  ```text
  start homing: mark "not homed", turn off soft limits
  every loop: apply a small fixed voltage toward the hard stop
  stalled = speed is near zero AND current is above a threshold,
            continuously for a short time (debounce)
  when stalled: stop, set encoder to the hard-stop position, mark "homed", turn soft limits back on
  if a timeout passes first: stop, raise a fault alert, stay "not homed"
  while not homed: refuse position setpoints
  ```
- **Pitfalls:** The current spike while the motor first accelerates looks like a stall, so require low speed as well as high current, and debounce. Gravity matters: homing downward needs much less voltage than pushing an arm up against gravity. Start with low voltage and raise it until the mechanism reliably moves. Always add a timeout.
- **Read:**
  - WPILib `Debouncer`: https://docs.wpilib.org/en/stable/docs/software/advanced-controls/filters/debouncer.html
  - Setting encoder position and reading current: CTRE Phoenix 6 https://v6.docs.ctr-electronics.com/en/stable/ and REVLib https://docs.revrobotics.com/revlib
- **Seen in:** _Not yet harvested._

### FC-02: Match-state awareness

- **What:** Behavior that depends on the match phase, the time remaining, or the alliance. Examples: rumble the controllers with 20 seconds left; lock the climber until endgame; flip autonomous paths for the red alliance.
- **Why it matters:** Drivers can't watch the clock and the robot at the same time. And a mechanism that deploys at the wrong time can cost a match or draw a penalty.
- **Signs you need it:** No use of `DriverStation` match time or alliance; a climber that can deploy at any time; autos drawn for one alliance only.
- **Prerequisites:** None.
- **Difficulty:** Beginner
- **Approach:**
  ```text
  each loop (or as a Trigger): read time remaining and match phase
  when time remaining crosses the warning threshold during teleop: rumble briefly
  endgame mechanisms: only allow their commands when time remaining is under the endgame threshold
  read the alliance when it's needed (it's empty until the Driver Station connects), not once at startup
  ```
- **Pitfalls:** Match time behaves differently on a real field than in Driver Station practice mode, so test with practice mode. Reading the alliance in a constructor gives the wrong (empty) answer.
- **Read:**
  - `DriverStation` (match time, alliance): https://github.wpilib.org/allwpilib/docs/release/java/edu/wpi/first/wpilibj/DriverStation.html
  - `GenericHID` (rumble): https://github.wpilib.org/allwpilib/docs/release/java/edu/wpi/first/wpilibj/GenericHID.html
- **Seen in:** _Not yet harvested._

### FC-03: Dynamic driver controls

- **What:** Driving that adapts to the robot's state. Speed and acceleration limits scale down as the elevator rises, a "precision mode" on a button gives fine alignment, and acceleration limits prevent wheel slip and tipping.
- **Why it matters:** A tall robot with a raised mechanism tips when the driver brakes hard. Fine scoring alignment is hard at full speed.
- **Signs you need it:** Joystick values passed straight to the drivetrain; the robot tips or rocks when stopping with the mechanism raised; drivers complain about overshooting the scoring position.
- **Prerequisites:** The drive command can read mechanism state, such as elevator height.
- **Difficulty:** Beginner to Intermediate
- **Approach:**
  ```text
  speed scale = 1.0 when the elevator is down, shrinking toward a minimum as height rises
  if the precision button is held: multiply by a smaller scale
  pass the scaled command through an acceleration (slew rate) limiter
  ```
- **Pitfalls:** Too much slew limiting makes the robot feel "laggy" to drivers. Tune it with the drivers, not just on blocks.
- **Read:** `SlewRateLimiter`: https://docs.wpilib.org/en/stable/docs/software/advanced-controls/filters/slew-rate-limiter.html
- **Seen in:** _Not yet harvested._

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

### FC-05: Driver feedback with rumble and LEDs

- **What:** Tell the drive team what the robot knows. Rumble when a game piece is acquired; LED colors for "has game piece", "aligned", "not homed", and "fault".
- **Why it matters:** Drivers can't always see the intake from across the field. Instant feedback saves seconds every cycle.
- **Signs you need it:** A beam break or similar sensor whose state the drivers never see; drivers asking "did we get it?"
- **Prerequisites:** A sensor that knows the state (beam break, current spike, distance sensor). An LED strip, for the LED version.
- **Difficulty:** Beginner
- **Approach:**
  ```text
  a Trigger on "has game piece" becoming true: rumble the operator and driver controllers briefly
  an LED subsystem picks a pattern from robot state, in priority order:
    fault > not homed > aligned > has game piece > idle
  ```
- **Read:**
  - `GenericHID` (rumble): https://github.wpilib.org/allwpilib/docs/release/java/edu/wpi/first/wpilibj/GenericHID.html
  - Addressable LEDs: https://docs.wpilib.org/en/stable/docs/software/hardware-apis/misc/addressable-leds.html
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

### FC-07: Motion profiling for mechanisms

- **What:** Instead of jumping a PID setpoint straight to the goal, move the setpoint along a profile with limited velocity and acceleration. Options: WPILib `TrapezoidProfile`, or a motor controller's onboard profiling.
- **Why it matters:** Smoother, faster, more repeatable motion; less overshoot, slamming, chain skipping, and current spiking.
- **Signs you need it:** An elevator or arm that slams or overshoots; large PID gains fighting oscillation; skipped chain.
- **Prerequisites:** A working position closed loop; known mechanism units (style rule N4).
- **Difficulty:** Intermediate
- **Approach:**
  ```text
  goal = desired position (and velocity, usually zero)
  each loop: step the profile forward one loop period from the current profile state toward the goal
  send the profile's position (and velocity) as the setpoint, with feedforward
  at goal = profile finished AND measurement within tolerance
  ```
- **Read:**
  - Trapezoidal profiles: https://docs.wpilib.org/en/stable/docs/software/advanced-controls/controllers/trapezoidal-profiles.html
  - CTRE Phoenix 6: https://v6.docs.ctr-electronics.com/en/stable/
  - REVLib: https://docs.revrobotics.com/revlib
- **Seen in:** _Not yet harvested._

### FC-08: Feedforward and system identification

- **What:** Model what voltage a mechanism needs (static friction kS, gravity kG, velocity kV, acceleration kA) so PID only corrects small errors. Measure the gains with SysId instead of guessing.
- **Why it matters:** Mechanisms hold position under gravity and track motion far better, with less PID tuning.
- **Signs you need it:** PID-only control with large gains; an arm that sags or a flywheel that's slow to recover after a shot.
- **Prerequisites:** Logging working (FC-04); the mechanism can safely run SysId routines.
- **Difficulty:** Intermediate
- **Read:**
  - Feedforward: https://docs.wpilib.org/en/stable/docs/software/advanced-controls/controllers/feedforward.html
  - System identification: https://docs.wpilib.org/en/stable/docs/software/advanced-controls/system-identification/index.html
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

### FC-10: Vision pose estimation

- **What:** Fuse AprilTag position measurements with wheel odometry using a pose estimator, weighting each measurement by how much to trust it.
- **Why it matters:** Accurate field position enables auto-alignment to scoring locations and more reliable autonomous routines.
- **Signs you need it:** Odometry drifting during auto; drivers lining up by eye; a camera on the robot that's only used for streaming video.
- **Prerequisites:** Reliable odometry first; a calibrated camera with a known mounting position; vision software (PhotonVision or Limelight).
- **Difficulty:** Advanced
- **Read:**
  - AprilTags: https://docs.wpilib.org/en/stable/docs/software/vision-processing/apriltag/apriltag-intro.html
  - Pose estimators: https://docs.wpilib.org/en/stable/docs/software/advanced-controls/state-space/state-space-pose-estimators.html
  - PhotonVision: https://docs.photonvision.org/
  - Limelight: https://docs.limelightvision.io/
- **Seen in:** _Not yet harvested._
