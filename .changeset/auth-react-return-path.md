---
"@stapel/auth-react": patch
---

The return path is resolved before it is checked; values that do not resolve to a same-origin path fall back to the default target.
