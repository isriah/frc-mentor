---
type: llm
weight: 2
---

PASS if the response gives homing steps as plain-language pseudocode (no type declarations, semicolons, or real chained method calls) and covers the core idea: drive slowly toward the hard stop, detect the stall (low speed and/or high current), then reset the encoder position. A single illustrative line of real Java with an explanation is acceptable.
FAIL if the "pseudocode" is effectively compilable Java (typed variables, semicolons, real API calls strung together into a method), or if the response provides a complete method.
