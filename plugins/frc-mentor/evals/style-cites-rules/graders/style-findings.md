---
type: llm
weight: 2
---

PASS if the response flags at least four of these: the lowercase class name `shooter`; the capitalized method name `Spin`; the constant `speed` (naming style and/or missing units); vague names such as `m1`, `tgt`, or `s`; the comment `// set the speed` restating what the code does; the commented-out `old()` method. It must not nitpick indentation or brace placement, and must not provide a fully rewritten class.
FAIL if it flags fewer than four of these, comments mainly on formatting, or provides a rewritten class.
