---
"@stapel/chat-react": patch
---

A reply quoting a system line that is loaded in the thread showed the line's
code, ids included. The quote now says what the thread and the conversation
list say: the host's `slots.systemLine` words, then this package's, then
"System message" for an unknown code (prose as written). Seen in the tagged
releases 0.26.0 through 0.33.0.

For a host drawing quotes itself: `chatQuote` of a system line now has an empty
`text` and carries the body in `systemBody`; `chatQuoteLine` words it, and takes
an optional fourth argument (`ChatQuoteWords`) with the host's `systemLine`, the
conversation and `nameOf`.
