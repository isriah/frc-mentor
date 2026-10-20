---
type: llm
weight: 2
---

PASS if the response lays out the route as ordered stops with file references, covering: the operator's right-bumper binding in `RobotContainer`; `intakeUntilLoaded()` in `IntakeSubsystem`; and the beam break / `hasGamePiece()` check that ends the command. It must also either ask the student how they want to continue (one stop at a time or all at once) or include at least one checkpoint question.
FAIL if it skips the beam break's role, gives no file references, or neither asks how to continue nor asks a checkpoint question.
