Here's the route from button to motor:

1. `RobotContainer.java:41`: the operator's right bumper runs `intakeUntilLoaded()`.
2. `IntakeSubsystem.java:28`: `intakeUntilLoaded()` spins the rollers until `hasGamePiece()` is true.
3. `IntakeSubsystem.java:45`: `hasGamePiece()` reads the beam break.

Want to go one stop at a time, or see it all at once?
