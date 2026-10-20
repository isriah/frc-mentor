package frc.robot;

import edu.wpi.first.wpilibj2.command.button.CommandXboxController;
import frc.robot.subsystems.IntakeSubsystem;

public class RobotContainer {
  private final IntakeSubsystem intake = new IntakeSubsystem();
  private final CommandXboxController operator = new CommandXboxController(1);

  public RobotContainer() {
    configureBindings();
  }

  private void configureBindings() {
    // Hold right bumper to intake until a game piece is detected.
    operator.rightBumper().whileTrue(intake.intakeUntilLoaded());
    // Hold left bumper to spit the game piece out.
    operator.leftBumper().whileTrue(intake.eject());
  }
}
