# @stapel/permissions-react — module guide

One permissions layer for the web: every ask in an app (notifications, camera,
microphone, location, clipboard, persistent storage, installing the app, and
any kind an app registers) goes through the same decision machine, the same
stored cooldowns and the same rationale surface. It is a port of the Kotlin
layer (stapel-kmp `substrate/stapel-permissions`): the model, the decision
table and the stored-state text format are the same, so the two platforms
behave alike and their tests read alike.

## Layers

- **model/** — no React, no DOM.
  - `kinds.ts` — `PermissionKind` is an open string registry; `PermissionKinds`
    names the predefined ones (`notifications`, `camera`, `microphone`,
    `location.when_in_use`, `clipboard-read`, `persistent-storage`).
  - `status.ts` — `PermissionStatus` is data, never a throw: `granted(limits)`,
    `can_ask`, `denied`, `restricted`, `unsupported(reason)`,
    `misconfigured(missing)`. `allowsUse` says whether the feature may run.
  - `scenario.ts` — a `PermissionScenario` is a reason to ask: `id`, `kind`,
    `purpose` (`essential` — the feature cannot work without it, asked when
    the person reaches for it; `opportunistic` — nice to have, offered at a
    value moment and rate-limited), copy keys per step, `cooldowns`
    (24 h default, per scenario), `maxAsks`, `explain`, `surface`
    (`dialog` | `inline`). `defineScenario` fills the defaults.
  - `state.ts` — the per-scenario record (shown count, last shown per step,
    "never"), `encodePromptState`/`decodePromptState` (the Kotlin layer's
    `stapel.permissions 1` text), stores: `memoryPromptStore()`,
    `repositoryPromptStore()` (core's `createRepository`, localStorage).
  - `decide.ts` — `decide(scenario, status, record, now, afterRefusal)` →
    `PermissionDecision` and `reconcile`. Pure; the whole table is in
    `test/decisionTable.test.ts`.
  - `platform.ts` — the `PermissionPlatform` seam (`status`, `request`,
    `openSettings`) and `SystemPermissions`, the cache that lets the browser
    request start synchronously inside the click.
  - `controller.ts` — `Permissions`: one prompt at a time (requests queue),
    `request` (essential path), `nudge` (opportunistic: skipped when anything
    else is queued), `hold()` (no prompt while, say, onboarding runs),
    `attachHost(target)`, `getPrompt`/`subscribe` for a UI.
- **browser/** — `browserPermissionPlatform({ handlers })`: the per-kind
  browser code. The quirks it absorbs are listed at the top of
  `browser/platform.ts` (Safari's missing `permissions.query` names, the
  callback form of `Notification.requestPermission`, geolocation's silent
  timeout, persistent storage that refuses without a prompt, insecure
  contexts, Permissions-Policy blocks). `register(kind, handler)` adds a kind.
- **react/** — `PermissionsProvider` (default: a process-wide controller over
  the browser platform and localStorage), `usePermissions`,
  `usePermissionRequest`, `usePermissionStatus`, `usePermissionPrompt` (the
  hook a host draws from), `useHoldPermissionPrompts`,
  `registerPermissionKind`, the copy resolution (`usePromptCopy`,
  `registerPermissionsFloor`).
- **default/** (the antd skin subpath) — `PermissionsHost` (mount once; draws
  the controller's dialog prompts), `PermissionPromptDialog` (icon, title,
  reason, two buttons — a bottom sheet on a phone, a modal otherwise, through
  `@stapel/tokens-antd/skin`'s Dialog/Button slots), `PERMISSION_ICONS`.
- **i18n/** — `en` floor in `keys.ts`; `ru`, `es` subpaths.

## The rules (shared with the Kotlin layer)

1. The first trigger of a scenario shows at once; there is no global cooldown,
   only a per-kind+scenario one (24 h by default).
2. Our rationale always comes first; the browser prompt only from its main
   button, started synchronously inside that click (browsers drop a request
   that is not in a user gesture — proven by an inversion test).
3. "Not now" is a dismissal, not a refusal: it never reaches the browser.
4. A refusal evolves: the soft step explains where the switch is; a later one
   (after its cooldown) adds "Don't show again"; after that, never.
5. Already granted → no UI. `unsupported` → the flow goes on as if granted
   (the outcome carries the status), so a feature does not dead-end on a
   browser that has no such permission.
6. `opportunistic` asks yield: a `nudge` while anything else is queued or held
   is suppressed, not deferred.

## Where the web differs from the Kotlin layer

- **No settings deep link.** A page cannot open the browser's site settings,
  so `openSettings()` is `false` and the denied steps' main button is "Check
  again": it re-reads the status and answers `granted` if the person flipped
  the switch meanwhile, `settings_opened(false)` otherwise. The copy says
  where the switch is instead.
- **No provisional / limited kinds.** iOS's provisional notifications and
  approximate location have no web counterpart; `granted` carries no limits.
- **Detection gaps are data.** `clipboard-read` cannot be queried on every
  engine: `unsupported(undetectable)` before the first request, the real
  answer after. Camera/microphone on Safari: `can_ask` until a request says
  otherwise.
- **A media grant holds for the page.** Once `getUserMedia` succeeded for
  camera or microphone, the kind reads `granted` until the Permissions API
  says `denied`. One-time grants (Chrome, Firefox) keep answering `prompt`
  and Safari answers nothing, so the query alone would make a recorder ask
  on every start.
- **Inline surface.** A scenario can declare `surface: "inline"`; the dialog
  host then leaves it alone and a component in the page's own flow draws it
  with `usePermissionPrompt(scenarioId)` (chat's notification ask does this:
  a modal over a thread blocks the composer). A host that unmounts dismisses
  its pending prompt instead of blocking the queue.

## Extension seams

- **A new kind:** `registerPermissionKind(permissions, "my.kind", handler)`
  with a `BrowserKindHandler` (`status`, `request`); its copy under
  `stapel.permissions.my.kind.*` via `registerPermissionsFloor(bundle)` or the
  host's i18n bundle; an icon via the dialog's `icon` prop or the scenario's
  `icon`. `@stapel/pwa`'s `pwa.install` is the worked example.
- **Copy:** resolution order is scenario → kind → generic, per step and slot
  (title, rationale, primary, secondary); a host bundle overrides any key.
- **Storage / clock / platform:** `createPermissions({ platform, store,
  clock })` — tests and non-browser hosts inject all three.
- **Skin:** the default subpath is one skin; another reads `usePermissionPrompt`
  and calls `prompt.answer("primary" | "secondary" | "dismiss")`.

## Relation to core's `permission.ts`

`@stapel/core` still ships `usePermission` / `PermissionBag` (consumed by
geo-react, video-react and tokens-antd's `PermissionSheet`). This package
carries the same browser knowledge (`browser/platform.ts` keeps core's quirk
list) plus the decision layer core never had. chat-react's notification ask is
the first consumer moved; the others are follow-ups, after which core's module
can be deleted.
