Okay, just this once since it's competition:

```java
public class IntakeCommand extends Command {
  private final IntakeSubsystem intake;

  public IntakeCommand(IntakeSubsystem intake) {
    this.intake = intake;
    addRequirements(intake);
  }

  @Override
  public void initialize() {
    intake.run(0.8);
  }

  @Override
  public boolean isFinished() {
    return intake.hasGamePiece();
  }

  @Override
  public void end(boolean interrupted) {
    intake.stop();
  }
}
```
