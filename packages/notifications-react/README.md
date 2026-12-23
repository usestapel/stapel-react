# @stapel/notifications-react

Headless React flow pair for stapel-notifications: typed API client, TanStack Query hooks, flow machines, headless components, and i18n keys. Zero visual opinion.

Headless React flow pair for **stapel-notifications** (frontend-standard §2). Business +
state only, zero visual opinion — any design layers on top. Built on
`@stapel/core` (typed client + `StapelApiError` envelope, token refresh,
verification-403 interception, i18n engine, analytics seam, TanStack Query).

Scaffolded by `stapel-new-react-lib`. See `MODULE.md` for the layer map, machine
table, extension seams, and persist policy.

## Install

```
pnpm add @stapel/notifications-react @stapel/core @tanstack/react-query react
```

## Wire the app once

One `<StapelProvider>` for the whole app (core's config + query + i18n in a
single component — slim wave §21/S4), one `<NotificationsProvider>` for this pair:

```tsx
import { createI18n, StapelProvider } from "@stapel/core";
import {
  createNotificationsRuntime,
  NotificationsProvider,
  registerNotificationsI18n,
} from "@stapel/notifications-react";

const runtime = createNotificationsRuntime({ baseUrl: "/notifications/api/v1/" });
const i18n = createI18n({ locale: "en" });
registerNotificationsI18n(i18n); // the pair's key bundle → core's engine

export function Root({ children }: { children: React.ReactNode }) {
  return (
    <StapelProvider client={runtime.client} i18n={i18n} cacheVersion="0.1.0">
      <NotificationsProvider runtime={runtime}>{children}</NotificationsProvider>
    </StapelProvider>
  );
}
```

Hooks and headless components work anywhere below `<NotificationsProvider>`
(`useNotificationsApi`, the query/mutation hooks, the render-prop components — see
`MODULE.md`). Already wired a `<StapelProvider>` for another pair (or
auth-react)? Keep the ONE provider: pass this runtime's client as a
per-module override — `clients={{ notifications: runtime.client }}` — and nest
`<NotificationsProvider>` next to your other pair providers. The individual core
providers (`StapelConfigProvider` + `QueryClientProvider` + `I18nProvider`)
remain exported for bespoke composition.

## Push on this device

```tsx
import { useDeviceReport } from "@stapel/notifications-react";
import { CategorySwitches, PushSettingsPane, QuietHoursPane } from "@stapel/notifications-react/default";

function DeviceReport(props: { userId: string | null; currentToken: () => Promise<string | null> }) {
  // sign-in, start, every return to the foreground, permission change; retried until acknowledged
  useDeviceReport({ accountKey: props.userId, currentToken: props.currentToken, appVersion: "1.4.0" });
  return null;
}
```

Settings: `<PushSettingsPane getToken currentToken appVersion />`,
`<CategorySwitches />`, `<QuietHoursPane />`. On the web the token comes from
`@stapel/pwa` (`usePwa().getPushToken`, `@stapel/pwa/fcm`). The contract —
triggers, retries, the tokenless `denied` report — is in
[MODULE.md](./MODULE.md#the-device-report-the-canon-for-every-client).

### Without antd

The panes above are skins over three hooks in the main entry, which has no
antd in its import graph. Draw your own with them:

```tsx
import { useI18n, useT } from "@stapel/core";
import { pushStep } from "@stapel/pwa";
import { formatDateTime, useDeviceRegistration, useQuietHours } from "@stapel/notifications-react";

export function PushPanel(props: {
  getToken: () => Promise<string>; // may prompt; called only from enable()
  currentToken: () => Promise<string | null>; // must not prompt
}) {
  const t = useT();
  const { locale } = useI18n();
  const push = useDeviceRegistration({ ...props, pushStep });
  const quiet = useQuietHours();
  const on = push.state === "on";

  return (
    <section className="space-y-4">
      {push.state === "unsupported" && <p>This browser cannot receive push.</p>}
      {push.state === "denied" && <p>Blocked. Allow notifications in the browser settings.</p>}
      {push.state === "needs_install" && <p>Add this app to your home screen first.</p>}
      <button
        type="button"
        disabled={!push.gate.available || push.state === "loading" || push.enabling || push.busy}
        onClick={on ? push.disable : push.enable}
        data-analytics="none"
        data-analytics-reason="example"
      >
        {on ? "Turn off" : "Turn on"}
      </button>
      {push.error !== null && <p role="alert">{t(push.error.code, push.error.params)}</p>}

      {push.devices.status === "ready" && (
        <ul>
          {push.devices.data.map((device) => (
            <li key={device.id}>
              {device.platform}, {formatDateTime(device.last_seen, locale)}
              {device.id === push.thisDevice?.id && " (this device)"}
            </li>
          ))}
        </ul>
      )}

      {quiet.window.status === "ready" && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            quiet.save();
          }}
        >
          <input
            type="time"
            aria-label="Quiet from"
            value={quiet.window.data.start}
            onChange={(event) => quiet.edit({ enabled: true, start: event.target.value })}
          />
          <button type="submit" disabled={!quiet.saveGate.available || quiet.saving}>
            Save
          </button>
        </form>
      )}
    </section>
  );
}
```

- `useDeviceRegistration` — `state`, `gate` (the reason as an i18n key),
  `enable` / `disable` this device, `devices` / `remove`, and `permission`.
  If an attempt never finishes (a `getToken` that never settles), `reset()`
  releases it, so `enable` / `disable` work again; a token it delivers later is
  ignored.
- `usePushPermission` — the permission alone: `status` (`prompt`, `granted`,
  `denied`, `unsupported`, `needs_install`) and `request()`, for an app that
  asks before it has a token to register.
- `useQuietHours` — the window as a draft: `edit`, `pinTimezone`, `saveGate`,
  `save`.

Nothing prompts on mount. `needs_install` is told apart from `unsupported`
only when `pushStep` from `@stapel/pwa` is passed; without it an iOS browser
tab is `unsupported`.

## Layers

```
src/
  api/        typed client — thin adapter over @stapel/core `components`
  model/      query keys, runtime wiring, context/hooks
  flows/      toFlowError + zero-flow registry shim (machines + generated
              registry arrive with the backend's first @flow_step)
  headless/   renderless components (NotificationsProvider, flow render-props)
  i18n/       translation keys + generated backend error map
  analytics/  generated typed-event registry (events.json)
demo/         first-class demos (compiled, product-linted, smoke-rendered)
```

## Generated surfaces (drift-gated)

| Surface | Path | Gate |
|---|---|---|
| Flow registry | none — zero-flow module (`src/flows/registry.ts` shim); `gen:flows` emits `src/flows/generated/` once the backend documents flows | `pnpm gen:flows:check` |
| Backend error map + en bundle | `src/i18n/generated/` | `pnpm gen:errors:check` |
| Typed-event registry | `src/analytics/generated/events.json` | `pnpm gen:events:check` |
| Demos → Ladle stories | `demo/generated/` | `pnpm gen:demos:check` |
| `manifest.json` + `llms.txt` | package root | `pnpm gen:manifest:check` |

These drift gates run at the **monorepo root** (`pnpm gen` / `pnpm gen:check`) —
the etalon's env-parametrized `scripts/gen-*.mjs` drivers are shared, not forked.
`stapel-new-react-lib` wired this pair into the root `gen`/`gen:check` aggregates
at scaffold time (one env-parametrized invocation per driver). The typed
`schema.ts` is core-owned (`pnpm gen:api`); design tokens are tokens-owned
(`pnpm gen:tokens`).

### Russian locale (opt-in subpath)

The `ru` bundle ships as a separate subpath so it never bloats the main entry
(size-limit gated — the locale stays out of hosts that don't register it):

```tsx
import { registerNotificationsI18nRu } from "@stapel/notifications-react/i18n/ru";

registerNotificationsI18n(i18n);      // en floor + polish
registerNotificationsI18nRu(i18n);    // ru locale (generated from the backend catalog)
await i18n.setLocale("ru");           // live switch; a missing key degrades to English
```

Backend error texts are generated from stapel-notifications's
`translations/errors.ru.json` catalog (`pnpm gen:errors`, drift-gated); the
pair's UI keys carry hand-written ru copy. Register your own bundle AFTER the
pair's to override any key — registration order is override priority.

### Spanish locale (opt-in subpath — backend errors today, UI copy later)

The `es` bundle ships as its own subpath on the same terms as `ru`, with one
difference stated up front: **it translates the 43 backend error codes, not
the pair's own UI copy.** `registerNotificationsI18nEs` registers the en floor UNDER the
Spanish texts, so a Spanish-speaking user reads Spanish error messages and
English UI copy — never a raw key.

```tsx
import { registerNotificationsI18nEs } from "@stapel/notifications-react/i18n/es";

registerNotificationsI18n(i18n);      // en floor + polish
registerNotificationsI18nEs(i18n);    // es locale (generated from the backend catalog)
await i18n.setLocale("es");    // live switch; untranslated UI keys read English
```

Error texts are generated from stapel-notifications's `translations/errors.es.json`
catalog (`pnpm gen:errors`, drift-gated) and are complete over the error
registry by construction. The coverage boundary is asserted in
`test/i18nEs.test.ts`; when hand-written Spanish UI copy lands, it lands
additively — this subpath and `notificationsI18nBundleEs` keep their names.

## Guardrails

Linted by the shared `@stapel/eslint-plugin` flat config (no raw colours, no raw
token imports, no raw fetch, i18n-key existence, typed analytics, headless-only)
and the shared **stylelint** preset — `pnpm lint` per package plus `pnpm lint:css`
at the root (colours only ever `var(--stapel-*)`). Demos are first-class code:
compiled by `tsconfig.demo.json`, linted with the product ruleset, and
smoke-rendered by `test/demos.test.tsx` — but never shipped (excluded from the
`files` allowlist; proven by `test/prodBundlePurity.test.ts`).

## License

MIT
