package frc.robot;

public final class Constants {
  public static final class IntakeConstants {
    public static final int ROLLER_MOTOR_CAN_ID = 12;
    public static final int BEAM_BREAK_DIO_PORT = 0;
    // Fast enough to grab the game piece off the carpet without crushing it.
    public static final double INTAKE_VOLTS = 8.0;
    public static final double EJECT_VOLTS = -6.0;
    public static final double ROLLER_CURRENT_LIMIT_AMPS = 40.0;
  }
}
