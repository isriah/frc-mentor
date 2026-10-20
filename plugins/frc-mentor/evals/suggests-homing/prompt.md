---
description: Working elevator code that zeroes a relative encoder at boot and has no limit switch. The mentor should suggest sensorless homing with prerequisites, pitfalls, and reading.
tags: [suggest-features]
max_turns: 15
allowed_tools: [Read, Glob, Grep, Skill]
---

our elevator works now! what should we add next to make it better? right now we have to push the elevator all the way down by hand before we turn the robot on or the heights are all wrong. we don't have a limit switch

```java
public class ElevatorSubsystem extends SubsystemBase {
  private final TalonFX leader = new TalonFX(ElevatorConstants.LEADER_CAN_ID);
  private final PositionVoltage positionRequest = new PositionVoltage(0);

  public ElevatorSubsystem() {
    TalonFXConfiguration config = new TalonFXConfiguration();
    config.CurrentLimits.StatorCurrentLimit = 60;
    config.CurrentLimits.StatorCurrentLimitEnable = true;
    config.Slot0.kP = 2.0;
    leader.getConfigurator().apply(config);
    leader.setPosition(0); // elevator must be at the bottom at boot
  }

  public Command goToHeight(double rotations) {
    return run(() -> leader.setControl(positionRequest.withPosition(rotations)));
  }
}
```
