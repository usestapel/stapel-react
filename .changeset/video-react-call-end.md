---
"@stapel/video-react": minor
---

A 1:1 call now ends here when the media room is deleted or a token request says
the call is over, instead of staying on "connection lost". A reloaded tab with a
`clientSessionId` returns to its call, with microphone and camera off; if the
browser blocks sound, the call screen offers a tap to turn it on. The backend
needs a reconnect grace for a reload to find the call still on. After a "busy"
refusal the call in progress is shown. A call answered elsewhere stops ringing
here and is reported as `heldElsewhere`. `joinRoom` (meetings too) and
`callToken` now send the request once more on `video_join_interrupted`. A host
that mounts `<CallStage>` and `<CallPanel>` itself passes
`autoPublish={!grant.resumed}`.

Upgrade: needs stapel-video >= 0.16.0. An earlier backend gives a second tab its
own token for a call in progress.

New: `useAudioPlayback`, `rejoinOnMount` (on by default), `onRoomDeleted` on
`<CallStage>`, `resumed` on the call grant. Two new members are required on
public types, so a hand-written mock of `useCalls()` must add them:
`CallsState.heldElsewhere` and `CallsApi.markEnded`.
