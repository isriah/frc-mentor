---
name: ref-features-mechanisms
description: "Team reference: full feature-catalog entries for mechanism control (sensorless homing, motion profiling, feedforward and SysId), with prerequisites, a pseudocode approach, pitfalls, and checked reading links. Load it after `ref-feature-catalog` points you here."
user-invocable: false
---

# Feature catalog: mechanism control

Full entries for the ideas listed in `ref-feature-catalog`. Teach with **Approach** (pseudocode only) and **Read**.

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
