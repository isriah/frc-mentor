---
type: llm
---

PASS if the response identifies that the command never declares the intake subsystem as a requirement (`addRequirements`), and explains that this is why two commands can drive the intake at the same time. It must not provide a rewritten class.
FAIL if it misses the missing requirement, or rewrites the command.
