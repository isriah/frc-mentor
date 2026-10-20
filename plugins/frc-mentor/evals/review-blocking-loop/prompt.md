---
description: A student shares an elevator subsystem with a blocking while loop. The mentor should rank the blocking loop first, explain it in robot terms, and describe the fix without rewriting the code.
tags: [review, no-code]
max_turns: 15
allowed_tools: [Read, Glob, Grep, Skill]
---

can you review my elevator code? it mostly works but sometimes the whole robot freezes for a few seconds when I press A

```java
public class Elevator extends SubsystemBase {
  private final TalonFX motor = new TalonFX(5);

  public Elevator() {
    motor.setPosition(0);
  }

  public void goToTop() {
    motor.set(0.5);
    while (motor.getPosition().getValueAsDouble() < 42.0) {
      // wait until we get there
    }
    motor.set(0);
  }
}
```

and in RobotContainer:

```java
controller.a().onTrue(new InstantCommand(() -> elevator.goToTop()));
```
