---
"@stapel/cdn-react": patch
---

Upgrade: `CdnErrorCode` gains two members, so a host's own exhaustive `Record<CdnErrorCode, …>` needs entries for them. Nothing else to change.

The pair declares stapel-cdn `>=0.35 <0.39`. The requests it makes are the same from 0.35 to 0.38. The error catalog adds `error.503.video_not_processed` (the upload can be repeated) and `error.503.video_tool_unavailable` (the server cannot take videos), with English, Russian and Spanish texts.

With stapel-cdn 0.38 a new video is private until a holder shows it: its links are signed and expire, so read them again instead of storing them.
