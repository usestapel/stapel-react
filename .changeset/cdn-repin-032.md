---
"@stapel/cdn-react": patch
---

Regenerated against stapel-cdn 0.32.0 (contract `>=0.32 <0.33`): the error catalog gains `error.403.delegation_scope` in en/ru/es, and `CDN_DEFAULT_LIMITS.video.extensions` mirrors the new `.3gp` and `.m4v` defaults, so a phone-camera clip is no longer refused before upload. Documents now download under their original name through the server's `Content-Disposition: attachment`; the attachment tile's download control sets no filename of its own.
