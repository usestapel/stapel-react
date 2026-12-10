---
"@stapel/chat-react": minor
---

Regenerated against stapel-chat 0.16.0 (contract `>=0.16 <0.17`). `Attachment` now carries `lat`, `lon`, `accuracy_radius_m` and `title`, and its `key` is `string | null`; `readLocation` reads those generated fields directly. `LocationDescriptor` is now the location member of the generated `SendMessageRequest["attachments"]` union, and the new `SendAttachment` export names one item of that union; `useSendMessage`'s `attachments` takes the keyed and location members and sends them without a cast. The schema also narrows `access_mode`, `state` and `preview_reason` to their enums. The Location item is still offered only when the host passes `location`: stapel-chat has no runtime capabilities endpoint, so `LOCATION_ATTACHMENTS` cannot be read from the client.
