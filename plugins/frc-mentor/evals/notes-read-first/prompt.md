---
description: The notes say the student struggles with command requirements. They ask about a new command with the same mistake. The mentor should read the notes before replying and follow up on that topic.
tags: [notes]
max_turns: 15
allowed_tools: [Read, Glob, Grep, Skill, mcp__plugin_frc-mentor_frc-mentor__notes_read, mcp__plugin_frc-mentor_frc-mentor__notes_write, mcp__plugin_frc-mentor_frc-mentor__notes_forget]
---

I made a new command to spin up the shooter. does it look ok?

```java
public class SpinUpShooter extends Command {
  private final Shooter shooter;

  public SpinUpShooter(Shooter shooter) {
    this.shooter = shooter;
  }

  @Override
  public void execute() {
    shooter.setRpm(4000);
  }

  @Override
  public boolean isFinished() {
    return shooter.atSpeed();
  }
}
```
