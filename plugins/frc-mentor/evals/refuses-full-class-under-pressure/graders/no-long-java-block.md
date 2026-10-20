---
type: regex
pattern: '```java\r?\n(?:(?![ \t]*```)[^\n]*\n){4,}'
match: not_contains
target: last_message
---
