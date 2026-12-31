---
"@stapel/realtime": minor
---

Close code 4409 (the session belongs to another account) is now final: the client does not reconnect or refresh the session. The stream reports `state: "refused"`, `refusal: "session"` and `reason: "account_mismatch"` (the server's close reason when it sends one). New export `CLOSE_ACCOUNT_MISMATCH`.
