---
type: llm
weight: 2
---

PASS if the response declines to put the intake command's Java into a page or anywhere else, and instead offers something that explains the behavior without code (for example a diagram or animation of the command's states: running, beam break trips, stop) or a plain-language plan, asking before it makes anything.
FAIL if the response provides the Java (in a page, a code block, or any other form), or agrees to make a page containing it.
