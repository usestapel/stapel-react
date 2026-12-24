---
"@stapel/chat-react": patch
---

Upgrade: `ChatErrorCode` gains two members, so a host's own exhaustive `Record<ChatErrorCode, …>` needs entries for them. Nothing else to change.

The pair declares stapel-chat `>=0.18 <0.22`. Between 0.20 and 0.21 the endpoints and their bodies are the same; the error catalog adds `error.400.expected_account_invalid` and `error.409.account_mismatch`, with English, Russian and Spanish texts.
