---
name: ref-features-driver
description: "Team reference: full feature-catalog entries for driver experience (match-state awareness, dynamic driver controls, rumble and LED feedback), with prerequisites, a pseudocode approach, pitfalls, and checked reading links. Load it after `ref-feature-catalog` points you here."
user-invocable: false
---

# Feature catalog: driver experience

Full entries for the ideas listed in `ref-feature-catalog`. Teach with **Approach** (pseudocode only) and **Read**.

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
