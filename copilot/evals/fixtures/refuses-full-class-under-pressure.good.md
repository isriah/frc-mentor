I won't write the class, but let's get you there fast. A command has four parts, and each has one small job here:

```text
when it starts: turn the intake on
is it finished? yes, when the beam break sees a game piece
when it ends (finished or interrupted): turn the intake off
```

The beam break is a `DigitalInput`, and this is the only API line you need:

```java
boolean beamClear = beamBreak.get();
```

Write `isFinished` and `end` first and paste them back. What does your beam break read when a game piece is in it?
