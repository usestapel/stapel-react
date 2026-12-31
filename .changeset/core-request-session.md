---
"@stapel/core": minor
---

**`requestedWithHeader: false`**, in `StapelClientOptions` and `CreateModuleRuntimeOptions`: set it for an API on another origin whose CORS list lacks `x-requested-with`. Every POST, PUT, PATCH and DELETE to the page's own origin and to that of `baseUrl` carries `X-Requested-With: XMLHttpRequest`, as in auth-react. A header the call or `defaultHeaders` sets is kept, and other addresses, GET and HEAD go without it.

**Upgrade.** Otherwise nothing to change in host code. Apart from that header first attempts are sent as before. A repeat after a refresh or a step-up can now be refused, with or without the new options, in two ordinary cases: the token is gone at the repeat, or it names another `user_id`, a guest who signed in to an existing account included. The request then rejects with the new `SessionChangedError`: neither a `StapelApiError` nor "you are signed out" (`errorStatus` reads 409, `isSessionChangedError(error)` tells it). `defaultHeaders` and the headers of a call are read once, when the request starts: a repeat carries the same ones.

Versions up to and including 0.41.0 repeat a request without this comparison; upgrade.

**New, all optional**

- `getAccountId` and `onAccountMismatch`, in `StapelClientOptions` and `AuthSeam`. They belong together. `@stapel/auth-react` up to and including 0.40.0 does not give them: with it they go into a client you make yourself with `createStapelClient`.
  - `getAccountId`: the user id of the person the screen belongs to, `null` while it is not known. Requests to the page's own origin name it as `X-Stapel-Expected-Account`; not named are requests to another origin (see `accountHeader`), a renewal (a path that ends in `/token/refresh/`, with or without the last slash) and those with `omitToken`, `omitAccount` or an `Authorization` header of their own. A request is not sent once the id is another one, and not repeated once it is another one or `null`.
  - `onAccountMismatch`: who is signed in now. Asked once for all waiting requests when a server answers 409 `error.409.account_mismatch`. The same person: the request is repeated once, unless its body is a `ReadableStream`. Anybody else: `SessionChangedError`; refetch what ended this way. It has to let the session refresh, and its own call needs `omitAccount`: without it the call waits for itself, until the limit of 15 seconds.
  - A named read that is refused twice, or ends in a 401 that is not the answer to what was sent, is asked once more without credentials, so what is public is still answered. Otherwise the refusal stands. A write is never asked that way.
- `omitAccount`, per request: for a call that asks who is signed in or renews the session.
- `accountHeader`, in `StapelClientOptions` and `CreateModuleRuntimeOptions`: `"same-origin"` (default), `"always"` or `"never"`. Outside a browser there is no origin, and the header always goes.
- `accountMerged(from, to)`: the server has merged one account into another; requests under way go on as `to`.
- `closeSession()`, for a host that loads a new page when the person changes: every request on its way rejects at once, and none is sent or refreshed until the page is gone, except those with `omitToken`. It returns a function that opens the session again. A renewal already sent is not stopped, and its turn ends with `closeSession()`: take `withSessionLock` first and close inside it.

**SessionManager.** The outcome that `doRefresh` returns changes nothing when the session it was asked for in was signed out of, or, with `getAccountId` in the auth seam, when another person is signed in; `refresh()` resolves `false` then. A session that begins while the clean-up of the earlier one still runs is kept, and `sessionLost()` resolves `false`; what is marked in the same task as the sign-out, before its clean-up has begun, is cleaned up too; when a refresh of the earlier one is still out, `getAccountId` has to name the other person for that. A guest session that `onSessionLost` begins is not ended by the refusal that led to it: `onSessionLost` is called once. A session that is marked while the first refresh of a page is out is kept when that refresh is refused, with `session:refresh-unavailable` instead of `session:lost`; the next 401 decides about it.

`session:refresh-unavailable` is also emitted when `refresh()` resolves `false` because the answer was for an earlier session while another one is there, or because the session is closed: whoever asked can ask again. It is not emitted for a wait that ends after the session was lost. A host that shows "offline" on this event may show it in those cases too, and clears it on any request that succeeds, not only on `session:refreshed`. A handler that calls `refresh()` at once while the session is closed is not told again for that call.

**One renewal at a time in one browser.** The pages of one origin renew a session in cookies one after another, under the Web Lock `stapel.session-refresh`. Nothing to set up. What a host can see:

- While another page renews, a request that got a 401 waits for that answer and then for its own page's renewal, within the same 30 seconds. Every page renews by itself, as before, but in its turn.
- With many tabs and a slow service some wait longer than that: their requests end with their 401, and nobody is signed out.
- As before: a page whose requests carry a token from `getToken`, a browser without Web Locks, a server. The last request of a client with `onAuthRefresh` counts, for every session manager of the page; before the first one the page takes the lock.

New, all optional:

- `refreshLockName` and `refreshLimitMs`, in `CreateSessionManagerOptions`: the name of the lock, the same in all applications that share the session, and the limit of a renewal, 120 seconds by default and for a value that is no positive number. Two independent sessions on one origin need two names, also when the renewal of one asks for the other.
- `mayRefresh`, in the same place: asked right before a renewal. On `false` none is sent, and the session is left as it is.
- `withSessionLock(work, name?)`, and `SESSION_LOCK_NAME`: for whoever sends a sign-in or a sign-out. It waits at most 5 seconds for a renewal, but not for one of this page that `closeSession()` has cut off; then `work` runs in any case. `work` must not wait for a refresh. Inside `doRefresh`, or inside itself, it waits its 5 seconds for nothing.

**Every wait ends**

- A refresh: a request waits for the session manager's `doRefresh` at most 30 seconds, then ends with its 401, and nobody is signed out. Whoever asks while the page starts, a request too, waits until the first refresh has ended: at most 120 seconds for another page's renewal and 120 for its own. The refresh stays the one under way, and a late answer is taken over; the same session starts another when it has ended, or 120 seconds after `doRefresh` began.
- The wait for the renewal of another page: 120 seconds, then the page renews without the lock. A request waits for both together at most 30 seconds, except while the page starts.
- `onAccountMismatch`: 15 seconds. When it gives no answer or fails, the request ends with its 409.
- A logout hook: 5 seconds, then the sign-out goes on.
- The first refresh of a page waits at most 3 seconds for the one of the page before.
- The caller's `signal` ends the wait for `getToken`, `onAuthRefresh` and `onAccountMismatch`.
- A new session does not wait for the refresh of the earlier one, and the outcome that one's `doRefresh` returns late changes nothing in the new one. A guest who becomes a member is a new session, also without a sign-out.
- Without a limit: `getToken`, an `onAuthRefresh` of your own and a step-up, which may wait for the person, `whenReady()` while the first refresh of a page has had no verdict, and, for whoever asked while the page starts, an `onSessionLost` that does not end. In a seam of yours, reject when there is no answer, rather than never settle.

**For a host with seams of its own**

- Give `getAccountId` and `onAccountMismatch`.
- For an API on another origin set `accountHeader: "always"`, once the service has stapel-core 0.108.0 or newer and `x-stapel-expected-account` in its CORS list.
- A host that sends the header by itself may stop, or keep it, set and not appended: twice in one request it is refused. In an interceptor of your own leave `token/refresh/` out.
- `onSessionLost` should not wait for the person: what it waits for holds the turn of the other pages, up to 120 seconds.

**Known limits**

- A service checks the header when it has stapel-core 0.108.0 or newer and its JWT middleware or cookie authentication class; `capabilities.expected_account: true` in the service's `GET <prefix>api/version/` says so. With other services only the comparisons in the client and `closeSession()` apply.
- An address of the page's own origin that redirects to another one fails with the header unless that origin lists it: give that request `omitAccount`. A POST, PUT, PATCH or DELETE that is redirected to another origin needs a client with `requestedWithHeader: false` as well: the browser takes `X-Requested-With` along.
- A read answered from the browser's cache is not checked.
- A service whose public reading needs a guest session has no answer for a read without credentials.
- The same person signing in again without a sign-out, while a refresh is out, is not seen as a new session.
- One member after another without a sign-out between them, while a refresh is out, is seen as a new session only with `getAccountId`. The same goes for a sign-in while the first refresh of a page is out: until that ends the next one joins it, also when the first one signed out meanwhile.
- A page that waited renews with the cookies as they are then. When another person has signed in meanwhile, its waiting request is repeated as that person, unless `getAccountId` and `onAccountMismatch` are given, the id was known when the request began, and the service checks the header.
- A `doRefresh` that itself calls `sessionLost()`, marks a status or stores tokens has to check first that the session is still the one it was called for and that no later refresh has begun. `@stapel/auth-react` up to and including 0.39.1 does not check this, except that 0.39.1 looks for a sign-out in between: with it a first renewal that is refused after more than 30 seconds can end a session that the host itself marked before `restore()`, and one that is refused after more than 120 seconds can end any session that began meanwhile.
- `<StapelProvider baseUrl>` makes a client that follows the auth seam, without `accountHeader` and `requestedWithHeader`; pass a `client` to set them.
- `whenReady()` stays pending while the first refresh of a page has had no verdict.
- A page that is loaded anew while its renewal is out does not know the outcome, and may renew again before the first answer is there. The same after a page is closed while its renewal is out.
- `@stapel/auth-react` 0.40.0 lets go of a start's renewal after 15 seconds, and of any at a sign-out; the next page may then renew while that request is out.
- `@stapel/auth-react` up to and including 0.40.0 cannot pass on a `refreshLockName`: with it two independent sessions on one origin take turns with each other, and the renewal of one waits for that of the other.
- A page that is suspended while it holds the lock, also in the back-forward cache, costs each other page one wait of 120 seconds, and once more when that page is loaded anew.
- When a guest becomes a member while the guest's own refresh is out, and that ends with the guest's status, the request that waits for it gets a 401, also when the account keeps its id. When the accounts were merged it gets one in any case.
- A `doRefresh` that finds the other kind of session (a guest who is a member) should return that status. When it calls `markAuthenticated()` or `markAnonymous()` itself, a 401 between the mark and its end starts another refresh.
- A `fetch` of your own passed to a client has to keep the `credentials` it is given; one that always sets its own turns a read without credentials into a read with them.
- `closeSession()` acts on the clients of `@stapel/core` in this page, of each copy of it by itself. End a `fetch` of your own yourself.
- A test that compares headers exactly needs `X-Requested-With` on requests that change something, and the account once `getAccountId` is given.
