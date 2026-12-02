---
"@stapel/chat-react": patch
"@stapel/posts-react": patch
---

Regenerated against stapel-chat 0.15.1, stapel-posts 0.2.2 and the stapel-core 0.100.0 catalog: the error bundles gain `error.403.delegation_scope` in en/ru/es. chat-react's test suite now proves a mid-socket 4401 renews the token, reconnects and resumes from the last seq seen.
