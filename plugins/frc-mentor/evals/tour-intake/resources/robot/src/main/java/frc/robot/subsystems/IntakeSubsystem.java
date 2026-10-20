package frc.robot.subsystems;

import com.ctre.phoenix6.configs.TalonFXConfiguration;
import com.ctre.phoenix6.controls.VoltageOut;
import com.ctre.phoenix6.hardware.TalonFX;
import edu.wpi.first.wpilibj.DigitalInput;
import edu.wpi.first.wpilibj2.command.Command;
import edu.wpi.first.wpilibj2.command.SubsystemBase;
import frc.robot.Constants.IntakeConstants;

public class IntakeSubsystem extends SubsystemBase {
  private final TalonFX roller = new TalonFX(IntakeConstants.ROLLER_MOTOR_CAN_ID);
  // Beam break reads false when a game piece blocks the beam.
  private final DigitalInput beamBreak = new DigitalInput(IntakeConstants.BEAM_BREAK_DIO_PORT);
  private final VoltageOut voltageRequest = new VoltageOut(0);

  public IntakeSubsystem() {
    TalonFXConfiguration config = new TalonFXConfiguration();
    config.CurrentLimits.StatorCurrentLimit = IntakeConstants.ROLLER_CURRENT_LIMIT_AMPS;
    config.CurrentLimits.StatorCurrentLimitEnable = true;
    roller.getConfigurator().apply(config);
  }

  /** True when a game piece is in the intake. */
  public boolean hasGamePiece() {
    return !beamBreak.get();
  }

  private void setVolts(double volts) {
    roller.setControl(voltageRequest.withOutput(volts));
  }

  /** Runs the rollers inward until the beam break sees a game piece, then stops. */
  public Command intakeUntilLoaded() {
    return run(() -> setVolts(IntakeConstants.INTAKE_VOLTS))
        .until(this::hasGamePiece)
        .finallyDo(() -> setVolts(0));
  }

  /** Runs the rollers outward while held. */
  public Command eject() {
    return run(() -> setVolts(IntakeConstants.EJECT_VOLTS)).finallyDo(() -> setVolts(0));
  }
}
