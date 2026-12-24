---
"@stapel/cdn-react": patch
---

Upgrade: `CdnErrorCode` gains two members, so a host's own exhaustive `Record<CdnErrorCode, …>` needs entries for them. Nothing else to change.

The pair declares stapel-cdn `>=0.35 <0.37`. Between 0.35 and 0.36 the endpoints and their bodies are the same; the error catalog adds `error.400.expected_account_invalid` and `error.409.account_mismatch`, with English, Russian and Spanish texts.
