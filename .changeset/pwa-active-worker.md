---
"@stapel/pwa": patch
---

`usePwa().registration` is null until the service worker is active.

What you notice:

- On a first visit `registration` appears once the worker is active, not as
  soon as `register()` answers. A worker update in an open tab does not clear it.
- Subscribing waits for an active worker for about 10 s at most. This covers
  `enablePush`, `subscribePush`, `pushTokenSeams().getToken` and the FCM
  `getToken` / `toToken`, including the time the seams' `registration()` takes.
- When no worker gets active, the error is named `ServiceWorkerNotActiveError`.
  `enablePush` answers it as `{ type: "subscribe_failed", error }`, and
  `getPushToken` rejects with it.
- A seam whose `registration()` answers no registration (for example
  `usePwa().registration` while it is null) gets the same error at once.

Fixed:

- The first press on a first visit ended in `subscribe_failed` ("no active
  Service Worker").
- A press hung for ever when no worker got active or when `register()` failed.
  A failed `register()` is tried again on the next press.
- After the service worker was unregistered in an open tab, every press failed
  until a reload. The next press registers it again.
- An essential ask with no sheet (no `PermissionsHost`, or `explain: false`)
  reached `Notification.requestPermission()` after several awaits, outside the
  press that Safari requires. `enablePush` asks inside the press, unless an
  Android install offer comes first or the stored prompt state has not loaded.

Known limits:

- Checked in Chromium with a real service worker; the unit tests use a
  stand-in. Not checked in Safari, in Firefox or on a slow phone.
- `currentToken` waits on your `registration()` itself, so with
  `navigator.serviceWorker.ready` it stays pending while no worker is active.
- The seams' `getToken` does not open the permission prompt inside the press for
  you: ask for the permission first.
- An opportunistic ask with `explain: false` still goes through the permissions
  layer, which awaits before it asks.
- The direct ask does not wait behind another prompt and is not counted in the
  prompt history.
- A stand-in registration in your own tests needs an `active` property.
