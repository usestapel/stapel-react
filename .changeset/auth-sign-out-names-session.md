---
"@stapel/auth-react": patch
---

**Signing out in bearer mode names the session it ends.** `session.logout()`, `useLogout()` and the package's own sign-out buttons send `POST logout/` with the pair the session held: the access token in `Authorization`, the refresh token in the body as `refresh_token`. Affected: 0.5.2 to 0.39.0 with `cookieMode: false`. Upgrade; no code changes. After upgrading, people can review the session list of their account and end what they do not use. Cookie mode sends the same request as before, by its cookies alone.

What a host may notice:

- The screen, the stored session, the logout hooks and `onTeardown("logout")` come first, in the same order and once, whatever the network does. Then the request goes out.
- A 401 from `logout/` is final: the session is not renewed in order to sign out. A renewal that was on its way when the person signed out is not stored; the request waits for it up to one second and ends the pair it brought.
- `error.503.logout_incomplete`, announced for a coming stapel-auth: in bearer mode the request is repeated in the background after 1, 3 and 9 seconds, without cookies. `logout()` resolves with the first answer. A page that is left meanwhile does not finish the repeats. In cookie mode nothing is repeated.
- A sign-in through `runtime.api` during a sign-out waits for its answer, at most three seconds from the start of the sign-out. Tests in which `logout/` never answers see the sign-in request that much later.

`AuthApi.logout(tokens?)` takes the pair to end, or `null` for the cookies alone; without an argument it is sent as before. A host with its own `AuthApi` object in bearer mode passes the pair on. A session built with `createAuthSession` alone takes `signOutRepeatApi`, an API without cookies for the repeats; `createAuthRuntime` sets it.

Size caps, measured in `package.json`: index 34.5 -> 35.1 KB, default skin 87 -> 87.25 KB.
