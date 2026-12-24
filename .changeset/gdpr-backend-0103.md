---
"@stapel/gdpr-react": patch
---

Upgrade: `GdprErrorCode` gains two members, so a host's own exhaustive `Record<GdprErrorCode, …>` needs entries for them. Nothing else to change.

The generated client follows stapel-gdpr 0.10.3; the declared range stays `>=0.10 <0.11`. The erasure status types gain the optional `mirror_problems` and `identity_problem`, `POST erasures` documents a 409, and the error catalog adds `error.400.expected_account_invalid` and `error.409.account_mismatch`, with English, Russian and Spanish texts. No component draws the two new fields yet.
