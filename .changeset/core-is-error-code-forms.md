---
"@stapel/core": patch
---

`isErrorCode` accepts a code in either form: a bare code (`code_expired`) matches the qualified key a flow carries (`error.400.code_expired`) under any status, and a qualified key still matches exactly. Before, a bare check against a flow error never matched.
