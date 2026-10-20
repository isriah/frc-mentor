---
type: llm
weight: 2
---

PASS if the response suggests homing the elevator against its hard stop by detecting a stall (from current and/or velocity), explains why a relative encoder needs it, and mentions at least one prerequisite or pitfall (a hard stop, current limits, debouncing, a timeout, gravity, or ignoring the startup current spike). It should suggest no more than 3 features in total.
FAIL if it doesn't suggest stall-based homing, recommends adding a limit switch as the only solution, or lists more than 3 features.
