---
"@stapel/chat-react": patch
---

Schema types regenerated against stapel-chat 0.14.1: `next_anchor` / `prev_anchor` on the conversation list are an opaque `string` (was `string | number`). The message history anchor is unchanged; `anchorValue` still accepts both.
