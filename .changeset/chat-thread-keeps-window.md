---
"@stapel/chat-react": patch
---

A loaded thread stays on screen when a later read of it fails. The thread's refetch is its poll; a failed tick used to turn the whole conversation into the error arm (and a jump in progress into "Couldn't reach that message") until a later tick succeeded. The window now stays, the socket stays enabled, and the next tick asks again. The error arm is for a thread that never loaded.
