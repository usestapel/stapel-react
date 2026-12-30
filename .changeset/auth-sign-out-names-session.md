---
"@stapel/auth-react": patch
---

**Signing out in bearer mode names the session it ends.** `session.logout()`, `useLogout()` and the package's own sign-out buttons send `POST logout/` with the pair the session held: the access token in `Authorization`, the refresh token in the body as `refresh_token`. Affected: 0.5.2 to 0.39.0 with `cookieMode: false`. Upgrade; no code changes. After upgrading, people can review the session list of their account and end what they do not use. Cookie mode sends the same request as before, by its cookies alone.

What a host may notice:

- The screen, the stored session, the logout hooks and `onTeardown("logout")` come first, in the same order and once, whatever the network does. The request goes out in the task of `onTeardown`, also when `onTeardown` throws.
- A 401 from `logout/` is final: the session is not renewed in order to sign out.
- From a sign-out until the next session nothing is renewed: a request answered with 401 rejects with it. The next session is any sign-in the host commits, also one it only marks on the session manager (`markAuthenticated()`, `markAnonymous()`). A visitor marked anonymous from `onTeardown` counts once the server has confirmed the sign-out.
- A renewal that was on its way is not stored, whenever it is answered. A second `logout/` ends what it brought, so a server log or a mock can see two.
- The stored session is deleted unless another account's was stored meanwhile, by another tab for example. A host's storage sees a `get` before the `del`.
- `error.503.logout_incomplete`, sent by stapel-auth 0.58.6 and later: in bearer mode the request is repeated in the background after 1, 3 and 9 seconds, without cookies. `logout()` resolves with the first answer. A page that is left meanwhile does not finish the repeats. In cookie mode nothing is repeated.
- A sign-in through `runtime.api`, and `restore()`, wait for a running sign-out and for the renewal it met, at most three seconds from the start of the sign-out; in cookie mode about six, when the renewal is answered late and what it brought is ended. Tests in which `logout/` never answers see the sign-in request that much later.

`AuthApi.logout(tokens?)` takes the pair to end, or `null` for the cookies alone; without an argument it is sent as before. A host with its own `AuthApi` object in bearer mode passes the pair on. A session built with `createAuthSession` alone takes `signOutRepeatApi`, an API without cookies for the repeats and for the pair of a late renewal; `createAuthRuntime` sets it.

- Nothing that takes too long holds a sign-out. The request leaves five seconds after its start at the latest, whether or not the logout hooks and the storage are done; in cookie mode a sign-in that was sent meanwhile gets up to five more to be answered. `logout()` resolves ten seconds after that at the latest, and a later answer is still handled.
- `restore()` waits five seconds for the storage. Then it goes on as if nothing were stored: nothing is deleted, and a later value is not used.

Known limits:

- When the server does not confirm a sign-out in cookie mode, a reload may find the session again.
- Cookie mode names a session by the cookies of the browser, which its tabs share: a sign-out ends the session they belong to at that moment. Once somebody has signed in here, nothing more is sent for the session before: not after logout hooks that took more than three seconds, nor for a renewal answered that late. The person can end that session in the session list.
- An answer to `logout/` or to a renewal that comes after a later sign-in still changes the cookies: the page may then be signed out, or work with the earlier session, until the next sign-in. Three seconds is how long a sign-in waits for them.
- A page that is left does not send the second `logout/`.

Size caps, measured in `package.json`: index 34.5 -> 35.65 KB, default skin 87 -> 87.25 KB.
