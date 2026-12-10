---
"@stapel/posts-react": patch
---

`useCreatePost` no longer hands back a stale post on a replay. When the server answers a repeated `client_key` with the first post (`replayed: true`) and the submitted content differs (`title`, `body`, `important`, `expires_at`, `audience`, `images`, `cover`, `category`), the hook sends one update and resolves with the updated post; a failed update rejects. Identical content makes no extra call. The result gains `unconverged` (the create-only fields `status` / `extra` a replay cannot apply); `replayed` stays visible. In-flight sharing is now per kind + `client_key` + `status`, so saving a draft and publishing the same form while a request is on the wire are two requests.
