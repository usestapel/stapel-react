---
"@stapel/realtime": minor
---

Close code 4409 (the session belongs to another account) is now final: the client does not reconnect or refresh the session, and the stream reports `state: "refused"` with `refusal: "account_mismatch"`. New export `CLOSE_ACCOUNT_MISMATCH`. `RealtimeRefusal` has a new member, so an exhaustive `switch` or `Record` over it needs a case for it.
