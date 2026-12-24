---
"@stapel/chat-react": minor
---

Pairs stapel-chat 0.20.0 (workspace boundary, disabled conversation kinds).

### Upgrade

- **Backend range: `>=0.18 <0.21`** (was `>=0.18 <0.19`). Nothing changes on the wire for hosts on older backends.
- **New texts** (en, ru, es): `error.403.chat_workspace_boundary`, `error.403.chat_kind_disabled`, `error.503.chat_workspaces_unavailable`, `error.400.chat_too_many_participants`, and `chat.transport.degraded.workspace_boundary` for the kick of that name. A host with its own bundles adds them.
- After a send, edit, delete, hide or unhide refused with one of the two 403 codes, the conversation is read again and the composer follows the server's `can_post`. A direct thread across a boundary still answers `can_post: true`: the composer stays and the refusal is shown.
- The default thread now shows a refused edit or delete (any code, on every backend); before, both failed silently. A failed line in a read-only thread states its error.
- `ChatCapabilities`: `workspace_boundary`, `disabled_kinds_readable`, and the fields 0.19 added (`max_group_participants`, `blocks_enforced`, `direct_message_push`, `viewing_lease_s`) are optional, because older backends omit them.
- **Compile-time break for TypeScript hosts:** conversation `kind` and `membership` (responses and request bodies), message `kind`, participant `role` and `ChatCapabilities.chat_kinds` are now string unions, as the 0.19 schema declares them. Code that puts a plain `string` into one of them (creating a conversation with a computed `kind`, hand-built fixtures) or compares one with another literal needs to narrow it. Nothing changes at runtime.
- Socket writers: `CHAT_WS_ERRORS` gains `workspaceBoundary` and `kindDisabled`, `CHAT_KICK_REASONS` gains `workspaceBoundary`, and `chatSocketRefusalKey(code)` gives the i18n key for a refusal that has one.
