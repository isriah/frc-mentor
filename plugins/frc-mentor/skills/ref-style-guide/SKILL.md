---
name: ref-style-guide
description: "Team reference: the team's numbered Java style rules for naming, comments, structure, and logging. Load it before giving any style feedback, and cite its rule IDs."
user-invocable: false
---

# Team Java style guide

> **Starter draft.** Edit this to match how your team actually writes code. The mentor treats this file as the only source of team style rules and cites rules by ID, so keep the IDs stable: when you retire a rule, mark it retired instead of reusing its number.
>
> Rules marked **(team choice)** are reasonable defaults that teams disagree on. Confirm or change them.

Each rule has an ID, the rule itself, a reason, and an example where one helps.

---

## F: Formatting

**F1. A formatter decides formatting, not people.**
Indentation, brace placement, spacing, line wrapping, and import order are handled by an automatic formatter, such as Spotless with google-java-format, run on every build. Reviewers don't comment on formatting.
*Why:* a machine is consistent and fast, and arguing about spacing wastes everyone's time.
*Read:* https://github.com/diffplug/spotless and https://google.github.io/styleguide/javaguide.html

---

## N: Naming

**N1. Classes and enums use PascalCase and are nouns.**
Subsystems end in `Subsystem` (`ElevatorSubsystem`). Command classes, if you write them, are named for what they do (`ScoreCoralCommand`).

**N2. Methods and variables use camelCase. Methods start with a verb, and booleans read as yes/no questions.**
Good: `setTargetHeight`, `isAtGoal`, `hasGamePiece`, `isHomed`.
Bad: `height()` for something that moves the elevator, or `flag` / `done2`.
*Why:* `if (elevator.isAtGoal())` reads like a sentence. `if (elevator.check())` makes the reader open the method to find out what it checks.

**N3. Constants are `static final` and use kCamelCase (team choice).**
Good: `kMaxHeightMeters`, `kLeftMotorCanId`.
Bad: `MAX_HEIGHT` or `maxHeight` for a constant.
This is the style the team's code and most WPILib examples through 2026 use. WPILib switches its own constants to ALL_CAPS in 2027, so revisit this rule at the 2027 kickoff. Either way, use one style per codebase.

**N4. Put units in the name whenever the type doesn't carry them.**
Good: `heightMeters`, `kMaxVelocityRadPerSec`, `kIntakeCurrentLimitAmps`, `timeoutSeconds`.
Bad: `height`, `maxVel`, `limit`.
Alternatively, use WPILib's Java units library (`Distance`, `LinearVelocity`, and so on), and the type carries the unit.
*Why:* unit mix-ups (inches vs. meters, degrees vs. radians, rotations vs. meters) are among the most common bugs that make a robot do something dangerous.
*Read:* https://docs.wpilib.org/en/stable/docs/software/basic-programming/java-units.html

**N5. No prefix on member variables (team choice).**
Write `elevatorMotor`, not `m_elevatorMotor`. WPILib's examples use the `m_` prefix. If your team prefers it, change this rule and use it everywhere.

**N6. Name hardware by what it does, not by its port or ID.**
Good: `kLeftElevatorMotorCanId`, `intakeBeamBreak`.
Bad: `kMotor5`, `dio3`, `talon2`.

**N7. Spell words out.**
Only widely known abbreviations are allowed: `PID`, `CAN`, `ID`, `FF`, `LED`, `PDH`, `IO`. Write `elevatorPosition`, not `elevPos`.

---

## C: Comments

**C1. Comments explain *why*, not *what*.**
The code already says what it does. A comment should say why it does it, especially when the reason isn't obvious.
Bad: `// set speed to 0.3` above a line that sets the speed to 0.3.
Good: `// Slow approach: faster than ~0.3 bounces off the hard stop and reads as stalled too early.`

**C2. Every tuned or measured number has a comment with its units and where it came from.**
Good: `// 0.42 V: kG from SysId on the practice bot, 2/14. Re-run SysId if the carriage changes.`
*Why:* six weeks later, nobody remembers whether 0.42 was measured, guessed, or copied from another team.

**C3. Public methods on subsystems get a Javadoc comment** saying what the method does, the units of its parameters and return value, and any side effects. Example: "Starts moving toward `heightMeters`. Returns immediately; use `isAtGoal()` to check arrival."
Simple getters whose name and units already say everything (`getHeightMeters()`) can skip it.

**C4. Document hardware facts in code.**
Inversions, gear ratios (and how they were derived), sensor mounting direction, and which way is positive.
Good: `// Gear ratio: 9:1 gearbox × (36/18) sprocket = 18:1 motor-to-drum.`

**C5. TODOs have a name and enough context to act on.**
`// TODO(alex): add a timeout here. Homing can stall forever if the hard stop slips.`

**C6. No commented-out code on the main branch.**
Git remembers old code. Delete it.

---

## S: Structure

**S1. No magic numbers in logic.**
Every number with meaning (setpoints, speeds, tolerances, CAN IDs) lives in a named constant (N3, N4) with a comment (C2).

**S2. Subsystems own their hardware.**
Only the subsystem touches its motors and sensors. Commands and other subsystems call the subsystem's methods.
*Why:* when one class owns the hardware, the scheduler's requirements can stop two commands from fighting over the same motor.
*Read:* https://docs.wpilib.org/en/stable/docs/software/commandbased/subsystems.html

**S3. Nothing blocks.**
No `Thread.sleep()`, and no `while` loop that waits for a sensor, anywhere in robot code. Use commands (`waitUntil`, sequences, `isFinished`) or state that is checked every loop.
*Why:* robot code runs a 20 ms loop. Anything that blocks freezes the whole robot, including the ability to stop.

**S4. Every motor has an explicit current limit, and every mechanism with a range of travel has soft limits.**
*Why:* these protect motors, mechanisms, breakers, and people.

**S5. Configure devices in code.**
Apply the full motor-controller configuration from code at startup. Don't rely on settings someone saved once with a vendor tuning tool.
*Why:* a swapped motor controller should just work after the robot code runs.
*Read:* https://v6.docs.ctr-electronics.com/en/stable/docs/api-reference/api-usage/configuration.html and https://docs.revrobotics.com/revlib

**S6. Commands declare their requirements.**
Prefer command factories on the subsystem (`elevator.goToHeight(...)`), which declare requirements automatically.
*Read:* https://docs.wpilib.org/en/stable/docs/software/commandbased/organizing-command-based.html

**S7. Don't create objects or schedule commands inside `periodic()` every loop.**
Create things once, in the constructor or in `RobotContainer`.

---

## L: Logging

**L1. Every closed-loop mechanism logs its setpoint, its measured position or velocity, its applied output (volts or duty cycle), and its current.**
*Why:* "the arm did something weird in match 14" can only be debugged if the data was recorded.
*Read:* https://docs.wpilib.org/en/stable/docs/software/telemetry/datalog.html

**L2. Log state changes and faults with a clear name**, such as `Elevator/Homed` or `Intake/HasGamePiece`, and report disconnected devices visibly. WPILib's `Alert` class does this: https://github.wpilib.org/allwpilib/docs/release/java/edu/wpi/first/wpilibj/Alert.html
