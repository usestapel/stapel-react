---
"@stapel/workspaces-react": patch
---

Built against stapel-workspaces 0.44.0 (was 0.42.0): contract pin and generated client updated.

- The published backend contract range is now `>=0.44 <0.45`.
- New error code `error.400.phone_invitations_disabled` (en/ru/es strings included).
- The generated types include `GET /workspaces/api/v1/capabilities`; the pair adds no hook or UI for it.
