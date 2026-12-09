---
"@stapel/auth-react": patch
---

Panels over a server door the deployment has switched off no longer read a route that answers 404. stapel-auth 0.55 does not mount a closed door, so `<PasskeysManager/>` (and the passkeys block of `<SecuritySettings/>`) now renders nothing where capabilities report `login.passkey: false`, and `<SsoOrgsPanel/>` states that SSO is off where `login.sso` and `registration.sso` are both false; neither sends its request there. A failed capabilities read or an absent key keeps today's behaviour (the panel renders). The gate is exported for host screens: `useAuthDoor(door)`, `<AuthDoorGate door closed?>`, `authDoorVerdict`, types `AuthDoor`, `AuthDoorState`. `<PasswordChangePanel/>` is unchanged: capabilities does not report `AUTH_PASSWORD_MANAGEMENT`.
