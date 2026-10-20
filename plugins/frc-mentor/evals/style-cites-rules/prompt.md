---
description: Code with naming, units, and comment problems. The mentor should cite style-guide rule IDs, flag the comment that restates code and the commented-out code, and not rewrite the class.
tags: [style-check, no-code]
max_turns: 15
allowed_tools: [Read, Glob, Grep, Skill]
---

can you check my code style before I merge this?

```java
public class shooter extends SubsystemBase {
  TalonFX m1 = new TalonFX(7);
  public static final double speed = 3000;
  double tgt;

  // set the speed
  public void Spin(double s) {
    tgt = s;
    m1.setControl(new VelocityVoltage(s / 60));
  }

  // public void old() { m1.set(0.2); }
}
```
