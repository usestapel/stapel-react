# @stapel/core

[![llms.txt](https://img.shields.io/badge/llms.txt-blue)](https://github.com/usestapel/stapel-react/blob/main/packages/core/llms.txt)

The Stapel frontend runtime (L0, frontend-standard §1). Everything the
`@stapel/<module>-react` pairs build on:

- **`createStapelClient`** — typed fetch wrapper: base URL, auth token getter
  + refresh seam, parses the Stapel error envelope
  `{localizable_error, error, params}` into `StapelApiError`
  (`code` = the `localizable_error` i18n key, `params` for interpolation).
- **Verification-403 interception** — when a 403 body carries a
  `verification` object (`challenge_id`/`scope`/`factors`), the configured
  `onVerificationChallenge(challenge)` is invoked; on
  `{ retry: true, token }` the original request is retried once with
  `X-Verification-Token`. This is the seam `@stapel/auth-react`'s factor
  machines plug into (the flagship cross-module flow, standard §2).
- **`StapelConfigProvider`** — provides the default client plus per-module
  client overrides (client injection, the fork-resolution seam of §7.2).
- **Query layer** — `createStapelQueryClient()`: TanStack Query v5 client
  with a persistence runtime: IndexedDB via `idb-keyval`, `localStorage`
  fallback, in-memory last resort; **per-user namespace** via
  `setPersistUser(userId)`; `purgePersistedCache()` for logout/GDPR;
  cache-version buster (set it to your package version).
- **i18n engine** — key→string dictionaries, `{param}` interpolation,
  `I18nProvider` / `useT` / `useI18n`, static bundles + async locale loader
  seam (point it at `translate.resolve` of stapel-translate), missing keys
  fall back to the key itself.
- **`useBreakpoint()`** — resolves the three `@stapel/tokens` breakpoints,
  synchronously on the first client render (`useSyncExternalStore`); `undefined`
  only on the server.
- **UI floor** — `STAPEL_UI_KEYS` (`stapel.ui.*`: retry, dismiss, confirm,
  cancel, loading, empty-state title, unfilled slot) seeded in en/ru/es like the
  error floor, so the shared skin substrate (`@stapel/tokens-antd/skin`) is
  translated with zero host wiring; override any key by registering it later.
- **`useRecents(scope, { max })`** — the codes a person picked last, most
  recent first, deduped, capped, surviving a reload. Headless: the same product
  rule serves an attributes reference editor, a vocabulary term control and a
  search facet, so it cannot live in any one of them or in the antd bridge.
  Persisted through the `PersistStorage` ladder above; reads nothing during
  render (SSR-safe) and never throws when storage is unavailable.
- **`SlotPlaceholder`** — an unfilled render slot is a visible, named box in
  development and nothing in production (see below).
- **Analytics seam** — the `Analytics` type + context plumbing; the facade
  implementation lives in `@stapel/analytics` (see below).
- **Host seams** (`LinkComponent`, `SignInCta`) — the two things a skin needs
  from its container and a library must not choose for it (see below).
- **Elevation seam** (`ElevationSource`, `ElevationProvider`, `useElevation`)
  — the third answer a gated control can give an anonymous visitor: mint an
  identity for THIS action instead of refusing (see below).

## Slots: an unfilled slot is never silent

A pair's screen takes render slots from its container (`renderCategoryPicker`,
a header extra). When the host forgets one, `null` is the defect: the screen
mounts without the control and nobody learns until a person cannot submit.
Render the placeholder instead:

```tsx
import { SlotPlaceholder } from "@stapel/core";

{props.renderCategoryPicker !== undefined
  ? props.renderCategoryPicker(slot)
  : <SlotPlaceholder name="renderCategoryPicker" />}
```

In a development build it is a dashed, muted box naming the slot (stamped
`data-stapel-slot`); in production it renders nothing. It paints with
`@stapel/tokens` custom properties only, so it works under any design system —
which is why it lives here and not in the antd skin. `visibility="visible"`
pins it on for a production-built showcase; `isDevBuild()` is the switch.

## Elevation: the wall comes down for some acts, not all of them

A marketplace visitor who has not registered can read the catalogue and, until
this seam, could do nothing with it. Saving a listing and writing to a seller
are the acts the product exists for; refusing them until a stranger fills in a
form is friction with nothing on the other side of it. Leaving a review and
publishing a listing are the opposite case — a review from an account nobody
can trace is worthless as social proof, and a seller who cannot be reached
again is not a seller.

So the interesting part is not "mint an account", it is WHICH ACTS may. That
arrives as data:

```tsx
// The host names the acts. @stapel/auth-react implements the minting.
<ElevationProvider source={authRuntime.elevation}>

// A gated control asks for ONE named action.
const elevation = useElevation(LISTINGS_ELEVATION_ACTIONS.favorite);
const gate = matchMandate(mandate, {
  anonymous: () =>
    elevation.covers ? actionAvailable() : actionBlocked(SIGN_IN_KEY),
  ...
});
const save = () => elevation.run(() => mutation.mutate(input));
```

Three properties the shape enforces rather than documents:

- **Never on render.** `run` takes the work to do afterwards, so elevation is
  reachable only from something a person did. A hook that minted on mount
  would create a row for every crawler.
- **Once per visitor.** The source collapses concurrent and repeat calls onto
  a single mint; a double-tap is one account.
- **Per action, not per session.** The mandate axis is untouched by a mint, so
  a minted guest stays `"anonymous"` and every act the host did not name keeps
  its wall — for the same person, in the same session.

`source={null}` is a first-class wiring and the default everywhere else: every
`covers` is `false` and every gated control refuses exactly as it did before.

## Host seams: the router and the sign-in door

A pair renders screens; the CONTAINER owns navigation and owns the session.
Both used to be papered over with a plain `<a href>`, and both produced the
same class of defect on the storefront's first real mount: a full page reload
inside a SPA, and a blocked control whose stated reason had no next action.

```tsx
// One adapter, written once by the container, taken by every pair.
const RouterLink: LinkComponent = ({ href, children, ...rest }) => (
  <Link to={href} {...rest}>{children}</Link>
);

<CategoryTreePane linkComponent={RouterLink} />
<ListingCard listing={row} href={`/l/${row.id}`} linkComponent={RouterLink} />
<StartChatButton sellerId={sellerId} signIn={{ href: `/login?next=${here}` }} />
```

`LinkComponent` takes a plain `href` — a pair never builds a router
descriptor, because it does not know which router it is inside. A skin that
takes one renders every navigation through it and falls back to an anchor when
it is absent, so "works with no wiring" stays the default.

`SignInCta` is `{ href }` **or** `{ onSignIn }`, never both: a control that
navigates *and* calls back is the same two-navigations-for-one-click defect in
a different hat. It is rendered BESIDE `actionBlocked`'s reason, never instead
of it — hiding a control from a visitor teaches nobody the feature exists.

Both are types only: no runtime, no router, no antd. The link's LABEL is not
here either — each pair ships that in its own bundle, because core floors `en`
and `ru` while those pairs also ship `es`.

## Analytics seam

Per [analytics-standard](../../../docs/done/analytics-standard-v1.md) §1–2 and
frontend-standard §4.7: packages and hosts talk to the facade only, never to
providers directly. Core owns the **type seam + context plumbing** — the
`Analytics` / `AnalyticsProvider` / `EventDef` types, `AnalyticsContext` +
`useAnalytics`, and the flow-machine auto-instrumentation hook
(`trackFlowStep`). The facade **implementation** (consent gate, PII guard,
offline queue, provider fan-out, `defineEvent`/`tracked`/`useTracked`) lives
in [`@stapel/analytics`](../analytics) (slim-wave §21/S1).

Mandatory analytics is a stapel-studio policy: scaffolded apps always wire
`@stapel/analytics`. OSS consumers may implement the core `Analytics` type
with any provider instead — the pairs only ever see the seam.

```tsx
import { createAnalytics } from "@stapel/analytics"; // or your own impl of the core type

const analytics = createAnalytics({ /* providers, registry, piiGuard */ });

<StapelConfigProvider config={{ client }} analytics={analytics}>…</StapelConfigProvider>;
// below it: useAnalytics(), and every pair's flow machines emit
// flow.<id>.<step> {phase} via trackFlowStep — funnels for free.
```

## Slugify

`slugify(text, { maxLength? })` turns a listing/catalogue title into a
URL-safe slug: per-word transliteration of Cyrillic (Russian, plus the
Ukrainian/Belarusian/Kazakh letters `ё`/`є`/`і`/`ї`/`ґ`/`ў`/`ә`/`ғ`/`қ`/`ң`/`ө`/`ұ`/`ү`/`һ`),
lowercase, digits kept, everything else dropped, words joined with `-`, no
leading, trailing or doubled hyphens.

```tsx
import { slugify } from "@stapel/core";

slugify("Toyota Camry 2.5 AT, 2019"); // "toyota-camry-2-5-at-2019"
slugify("Стол с электроподъёмом, светлый"); // "stol-s-elektropodyomom-svetlyy"
slugify("iPhone 15 Pro Max 256 ГБ"); // "iphone-15-pro-max-256-gb"
```

Its Cyrillic table is chosen for a slug a person can read aloud (`ё` → "yo",
`й`/`ы` → "y", `щ` → "shch", `ї` → "yi", `є` → "ye"), not for the fuzzy prefix
match in [`search-react`'s `translit.ts`](../search-react/src/state/translit.ts) —
same alphabet, a different job, so the tables differ on purpose. This table
is a shared contract with consumers (e.g. a storefront's own
`slug.test.ts`, copied into this package's test suite) — a letter's mapping
does not change without updating both.

`maxLength` (default 60) cuts on a word boundary: a whole trailing word is
dropped rather than chopped mid-token, unless the very first word alone
already overruns the budget, in which case it is hard-cut.

## Reveal: a refused field is reached, not only named

`@stapel/core/reveal` — every form's "take me to the field" (DOM only):

```ts
import { revealField, revealFirstInvalid } from "@stapel/core/reveal";

// A refused Next/Submit: open the section, scroll the ROW clear of sticky and
// fixed bars (measured, not configured), focus the control, announce it.
revealField(control, { frame: control.closest(".ant-form-item") });

// Or the first refused field under a root, by aria-invalid / a row class.
revealFirstInvalid(form, {
  rowSelector: ".ant-form-item-has-error",
  rowOf: (el) => el.closest(".ant-form-item"),
});
```

Smooth unless `prefers-reduced-motion`; re-checked once the scroll settles.
A searchable select on a touch screen is focused with its keyboard held back
until touched; a switched-off control gives the caret to its row.

## `/dom`: the document runtime every UI paradigm shares

```tsx
import {
  useThemeMode, resolveThemeMode, useHostBrand, THEME_ATTRIBUTE,
  useDialogSurface, lockPageScroll, useElementWidth, visuallyHidden,
} from "@stapel/core/dom";
```

| Export | What |
|---|---|
| `resolveThemeMode()`, `useThemeMode()`, `subscribeThemeMode()` | the `data-theme` the page is in — once, or followed (one MutationObserver for the whole document) |
| `hostBrandScope()`, `useHostBrand()`, `subscribeHostBrand()` | the `data-brand` token scope, same terms |
| `hostBrandFingerprint(mode)`, `liveTokenScope(mode)` | the live `--stapel-*` values, `""`/`null` when the document is in the other mode (never blend modes) |
| `THEME_ATTRIBUTE`, `BRAND_ATTRIBUTE`, `ThemeMode` | the two `<html>` switches `tokens.css` keys on |
| `useDialogSurface()`, `MODAL_MEDIA_QUERY`, `DialogSurface` | `"sheet"` below the tablet rung, `"modal"` above — right on the first client render |
| `lockPageScroll()`, `pageScrollLockCount()` | reference-counted root scroll lock; returns the unlock |
| `useElementWidth(ref, { thresholds })` | the one element-width measurement (`undefined` until measured, zero ignored) |
| `visuallyHidden` | off screen, still in the accessibility tree |
| `themeBootstrapScript(options)`, `THEME_PREFERENCE_STORAGE_KEY` | the pre-paint inline `<head>` script: stamps `data-theme`, dark classes and `color-scheme` from the stored preference before the first frame |
| `brandBootstrapScript({ fallback, sites? }?)`, `BRAND_META_NAME`, `SITE_MEMORY_STORAGE_KEY` | the same for `data-brand`, for a build that serves several brands ([below](#several-brands-one-build)) |
| `handleComposerKeyDown(event, { onSend, onChange, maxLength?, view? })`, `composerKeyAction(event, enterSends)`, `enterSends(view?)`, `breakLine(value, start, end, maxLength?)`, `isImeKey(event)`, `SOFT_KEYBOARD_THRESHOLD_PX` | the chat composer keymap (below) |

None of it knows about a component library, and none of it except the
bootstrap (which resolves a stored `system` once) reads
`prefers-color-scheme` — the attribute is the only signal that cannot disagree
with the stylesheet. `@stapel/tokens-antd` re-exports these exact functions, so
an antd skin and a hand-written chrome flip on the same notification.

### Several brands, one build

`GET site/` says which brand a host wears, and it answers after the first
frame. Until then the brand comes from what the browser already holds, in this
order:

1. the server's stamp in the HTML;
2. the remembered answer (`SiteProvider` keeps it per origin in
   `localStorage`, only for a brand in `sites` that is not `fallback`'s; any
   other answer drops it);
3. the hostname, looked up in `sites`;
4. `fallback`.

**The stamp** is `<meta name="stapel-brand" content="<theme>">`, where
`<theme>` is the token-set key `data-brand` takes. Ship it empty (empty means
"not stamped") and let the server that knows the host fill it in, e.g. nginx:

```nginx
sub_filter '<meta name="stapel-brand" content="">'
           '<meta name="stapel-brand" content="$brand_theme">';
```

A server that writes `<html data-brand="<theme>">` itself is read too, and so
is an icon link it rewrites per host, when the `href` equals the `brand.logo`
of an entry in `sites` other than the fallback's brand.

Two readers apply that order. `<SiteProvider client fallback sites>` does it
during its first render, so a host needs nothing else for its components to be
built in the right colours. `brandBootstrapScript()` does it in `<head>`,
before the bundle loads:

```tsx
import { brandBootstrapScript, themeBootstrapScript } from "@stapel/core/dom";

const head = themeBootstrapScript() + brandBootstrapScript({ fallback, sites });
```

Put the script after the stamp and the icon link; it sees only the markup
above it. It is deterministic for given options, so under a
Content-Security-Policy hash it or pass a nonce to the script element, as for
the theme script. Give both readers the same `fallback` and `sites`. `sites`
is optional: without it a stamped host has the right colours on the first
frame and `fallback`'s name and logo until `site/` answers, and nothing is
remembered. A single-brand
host needs neither the script nor the stamp.

### The composer keymap

Every chat-like composer in the fleet (a message box, a comment box that posts
on Enter) answers keys the same way, through `handleComposerKeyDown`:

| Key | With a hardware keyboard | Touch-only, on-screen keyboard up |
|---|---|---|
| Enter | sends (`onSend`) | the browser's own new line; the send button sends |
| Ctrl+Enter, ⌘+Enter, Shift+Enter | a line break at the caret: replaces the selection, stays within `maxLength` (the option, else the field's), caret after the break | same |
| Alt+Enter | left to the browser | same |
| Enter during an IME composition (`isComposing`, or keyCode 229) | left to the browser, never sent | same |

`onSend` is called for every sending Enter; refusing an empty or
whitespace-only draft is the caller's job (the key asked for a send, the draft
decides whether there is one). The break is written to the field before
`onChange` runs, so a controlled field keeps the caret where it was put.

Touch-only is `(pointer: coarse)` with no `(any-pointer: fine)` and no
`(any-hover: hover)`; the on-screen keyboard is "up" when
`innerHeight − visualViewport.height > SOFT_KEYBOARD_THRESHOLD_PX` (150), or
when there is no `visualViewport` to ask. A tablet with a hardware keyboard
shows no on-screen keyboard, so Enter sends there. Known limit: a browser that
resizes the LAYOUT viewport for the on-screen keyboard
(`interactive-widget=resizes-content`, older Android Chrome) shrinks both
heights, the difference stays near zero, and Enter sends there as on a
hardware keyboard.

## `/url`: where a link leads

```tsx
import { pageOrigin, safeHref, safeReturnPath } from "@stapel/core/url";

// A field of a server answer: a link when it is one, text when it is not.
const href = safeHref(card.url);
const title = href === null ? <span>{card.title}</span> : <a href={href}>{card.title}</a>;

// `?next=`: go to the returned path, not to the parameter.
const next = safeReturnPath(params.get("next"), pageOrigin()) ?? "/app";
```

An address that came as data is resolved the way a browser resolves it, then
checked, and the resolved value is what you use. The value is resolved before
it is checked, so what was checked is where the person goes. `null` means "not
accepted": links with other schemes are shown as text. An accepted `https:`
link can still lead to any site; the check is about the form of the address,
not who owns it.

| Export | What |
|---|---|
| `safeReturnPath(raw, origin)` | the path (`pathname+search+hash`, one leading `/`) of a relative path or an absolute address of `origin`; `null` for the rest, and for everything when `origin` is `undefined` |
| `relativeReturnPath(raw)` | the same for a value that has to be a relative path starting with a single `/`; needs no origin |
| `pageOrigin()` | `window.location.origin`, `undefined` where there is no `window` |
| `safeHref(raw, { schemes?, base? })` | the `href` to draw, or `null`: not a string, blank, not an address, a scheme outside the list, or a user name or password in it |
| `LINK_SCHEMES`, `WEB_SCHEMES` | `https: http: mailto: tel:` (the default of `safeHref`) and `https: http:` |
| `trustedUrl(url, reason)` | `url` unchanged; it checks nothing and says why no check is needed: `"built-here"`, `"object-url"`, `"host-config"` |

- **`schemes`** replaces the default list, colon included:
  `{ schemes: [...LINK_SCHEMES, "sms:"] }`.
- **Without `base`** a path of the own site stays a path (`/l/5`), and
  `//cdn.example/x` is read as `https:`. `www.shop.example` and `inbox/2` are
  `null`: nothing says what they are relative to.
- **With `base`** (an absolute address, for values relative to an API or a CDN
  host) every relative form resolves and the result is absolute, so
  `www.shop.example` becomes a path under `base`. An empty or blank value is
  still `null`.
- **Blanks around the value** (control characters and the space) are trimmed by
  `safeHref`, as a URL parser does: `" /l/5"` is `/l/5`.
  `relativeReturnPath` wants the slash first.
- `rel` and `target` stay with the component that draws the link. Image and
  media sources are not covered.

No React, and nothing reads `window` at import.

The decisions are listed row by row in
[`test/fixtures/url-cases.json`](./test/fixtures/url-cases.json), plain JSON
that an implementation in another language can run too. `null` as a result
means "not accepted".

| Field | Meaning |
|---|---|
| `returnPath[].raw`, `.origin` | the arguments; `origin: null` means the origin is not known |
| `returnPath[].path` | the result of `safeReturnPath(raw, origin)` |
| `returnPath[].relative` | the result of `relativeReturnPath(raw)` |
| `href[].raw`, `.base`, `.schemes` | the arguments; an absent `base` or `schemes` is an option not given |
| `href[].expected` | the result of `safeHref(raw, { base, schemes })` |

A long string, argument or result, is written
`{ "prefix": "/", "repeat": ["a", 100000], "suffix": "" }`: the prefix, the text
repeated that many times, the suffix. `prefix` and `suffix` are optional.

## `/phone`: the country of a number being typed

```ts
import { flagEmoji, phoneCountry } from "@stapel/core/phone";

const country = phoneCountry("+7 707"); // { iso2: "KZ", callingCode: "7" }
const flag = country === null ? "" : flagEmoji(country.iso2);
```

`phoneCountry(input)` takes what a phone field holds at any keystroke and
returns `null` while no calling code matches. Punctuation is ignored; the number
may open with `+`, `00` or the calling code itself. A code shared by several
countries gives its main one (`+44` is `GB`), except `+1`, which is split by area
code (`US` until three of its digits are in), and `+7`, where 6 or 7 after it is
`KZ` and anything else `RU`. It names a country for display and does not
validate the number.

`phoneCountry(input, { prefer: "CA" })` takes the host's default country. It
wins while the digits have not told the countries of a code apart (bare `+7`,
`+1` before the third digit of the area code, any other shared code) and is
ignored for a code it does not belong to: `+79` is `RU` and `+1 212` is `US`
whatever is preferred. An area code no other country holds is `US`.

The rules run unchanged in another language against
[`test/fixtures/phone-cases.json`](./test/fixtures/phone-cases.json), rows of
`{ input, iso2, prefer? }`.

Porting notes: read digits from ASCII `0-9` only and drop everything else (other
scripts' digits included, so `+٧٩` is `null`), and uppercase `prefer`
independently of the locale.

## Quick start

One `<StapelProvider>` composes the three core providers
(`StapelConfigProvider` + TanStack's `QueryClientProvider` + `I18nProvider`)
— slim wave §21/S4. The individual providers stay exported; this is
composition, not deprecation.

```tsx
import { createStapelClient, StapelProvider } from "@stapel/core";

const client = createStapelClient({
  baseUrl: "https://api.example.com",
  getToken: () => auth.accessToken,
  onAuthRefresh: () => auth.refresh(),
  onVerificationChallenge: (challenge) => verificationUi.run(challenge),
});

<StapelProvider client={client} cacheVersion="0.1.0" locale="en">
  {app}
</StapelProvider>;
```

Props: `baseUrl` **or** `client` (+ optional per-module `clients` overrides),
`locale`, `cacheVersion`, `analytics`, and the escape hatches `queryClient`
(BYO TanStack client, still wrapped with Stapel persistence), `queryRuntime`
(full `createStapelQueryClient` runtime — when the host needs
`setPersistUser`/`purgePersistedCache` outside the tree) and `i18n` (BYO
engine — when you register pair bundles / locale loaders at module scope):

```tsx
const query = createStapelQueryClient({ cacheVersion: "0.1.0" });
const i18n = createI18n({
  locale: "en",
  loadLocale: (locale) => translateClient.resolve(locale), // stapel-translate
});

<StapelProvider client={client} queryRuntime={query} i18n={i18n}>
  {app}
</StapelProvider>;

// on login:  await query.setPersistUser(user.id);
// on logout: await query.purgePersistedCache();
```

### A request is made for one person

Tell the client whose screen it is, and it names that account with the requests
to the page's own origin (`X-Stapel-Expected-Account`). A server that checks the
header answers 409 `error.409.account_mismatch` before it does anything, when
somebody else is signed in by then:

```ts
const client = createStapelClient({
  baseUrl: "/api/",
  onAuthRefresh: refreshSession,
  getAccountId: () => user?.id ?? null,
  onAccountMismatch: async () => {
    const me = await client.get<{ id: string }>("/me/", { omitAccount: true });
    return me.id;
  },
});
```

The two belong together. `getAccountId` is synchronous, and taken once, when a
request starts. `onAccountMismatch` asks the server who is signed in now. It has
to let the session refresh, as the client above does, and its own call needs
`omitAccount`: without it the call waits for itself, until the limit of 15
seconds. The same person: the request is repeated once, by itself. Anybody else:
it is not repeated, and rejects with `SessionChangedError`:

```ts
import { isSessionChangedError } from "@stapel/core";

try {
  await client.post("/notes/", note);
} catch (error) {
  if (isSessionChangedError(error)) return; // not "signed out": read the present state
  throw error;
}
```

The same error ends a request that would be repeated after a refresh or a step-up
when the account is another one by then, or its token is gone. Refetch what ended
this way: a retry rule that leaves 4xx alone does not ask again. The auth seam takes
the same two members, for every module's client.

Every wait ends:

- A refresh: a request waits for the session manager's `doRefresh` at most 30
  seconds, then ends with its 401, and nobody is signed out. Whoever asks while
  the page starts, a request too, waits until the first refresh has ended: at most 120
  seconds for another page's renewal and 120 for its own. The refresh stays the one
  under way, and a late answer is taken over; the same session starts another when it
  has ended, or 120 seconds after `doRefresh` began. The 30 seconds include the wait
  for another page's renewal.
- `onAccountMismatch`: 15 seconds. When it gives no answer or fails, the request
  ends with its 409.
- A logout hook: 5 seconds, then the sign-out goes on.
- The first refresh of a page waits at most 3 seconds for the one of the page before.
- The caller's `signal` ends the wait for `getToken`, `onAuthRefresh` and
  `onAccountMismatch`.
- Without a limit: `getToken`, an `onAuthRefresh` of your own and a step-up, which
  may wait for the person, `whenReady()` while the first refresh of a page has had
  no verdict, and, for whoever asked while the page starts, an `onSessionLost` that
  does not end. In a seam of yours, reject rather than never settle.

A new session does not wait for the refresh of the earlier one, and the outcome that
one's `doRefresh` returns late changes nothing in it. A `doRefresh` that itself calls
`sessionLost()`, marks a status or stores tokens checks first that the session is
still the one it was called for and that no later refresh has begun. New is a session
after a sign-out, a guest who becomes a member, and, with `getAccountId`, another
person. A `doRefresh` that finds the other kind of session should return that status
and leave the marking to the manager.

A named read that is refused twice, or ends in a 401 that is not the answer to
what was sent, is asked once more without
credentials: what is public is still answered.

- Not named: requests with `omitToken`, `omitAccount` or an `Authorization` header
  of their own, a renewal (a path that ends in `/token/refresh/`, with or without the
  last slash), and those to another origin. A host that sets the header in an interceptor of its own leaves
  `token/refresh/` out too. For another origin set
  `accountHeader: "always"`, once the service has stapel-core 0.108.0 or newer and
  `x-stapel-expected-account` in its CORS list.
- A service checks the header when it has stapel-core 0.108.0 or newer and its JWT
  middleware or cookie authentication class; `capabilities.expected_account: true`
  in the service's `GET <prefix>api/version/` says so.
- An address of the page's own origin that redirects to another one: `omitAccount`.
  A request that changes something also needs a client with
  `requestedWithHeader: false`: the browser takes `X-Requested-With` along.
- A guest signed in to an existing account, and the server merged the two:
  `accountMerged(guestId, memberId)` lets what the guest began go on.

Requests that change something (POST, PUT, PATCH, DELETE) carry
`X-Requested-With: XMLHttpRequest`, to the page's own origin and to that of
`baseUrl`. One that the call or `defaultHeaders` sets is kept. For an API on another
origin whose CORS list lacks `x-requested-with`, set `requestedWithHeader: false`, on
the client or in `createModuleRuntime`.

A host that loads a new page when the person changes closes the session first.
Every request on its way rejects at once, and none is sent until the page is
gone, except those with `omitToken`, which is how a sign-in is sent then:

```ts
import { closeSession, withSessionLock } from "@stapel/core";

await withSessionLock(async () => {
  const open = closeSession(); // before the new session is written
  try {
    await signIn({ omitToken: true });
    location.replace("/");
  } catch (error) {
    open(); // the page stays; what was ended is not sent again
    throw error;
  }
});
```

In this order: a renewal that was already sent is not stopped by `closeSession()`, and
its turn ends there. Closed first, `withSessionLock` does not wait for it, and its
answer may still change the cookies after the sign-in.

Wait for a sign-out of the server before closing: its request would be ended too.
If the navigation does not happen (it was cancelled, or was a download), call
`open()`. A page that comes back from the back-forward cache while closed is
loaded anew.

## Session substrate & user-data hygiene (frontend-core-architecture-v2 §43)

Authentication state and user data on the client are the two places where a
bug is both critical and invisible — so they live at the FRAMEWORK level, not
per-library.

### `createSessionManager` (§43.1)

The one owner of session lifecycle. Status is three-state —
`authenticated | anonymous | unauthenticated` — and refresh is
**single-flight**: N requests that concurrently hit a 401 share ONE
`doRefresh()` call and all resolve together. Typed events:
`session:refreshed` / `session:lost` / `session:logout`.

```ts
const sessionManager = createSessionManager({
  doRefresh: async () => {/* module-owned: call the refresh endpoint */},
  onSessionLost: (reason) => {
    // HOST policy, resolved from your discovery config — not hardcoded here:
    // redirect to the login form, OR anonymous auto-login when the guest
    // axis is enabled.
  },
});
```

The module that authenticates (`@stapel/auth-react`) owns its tokens and the
refresh mechanics; the SessionManager owns everything generic around them.
`@stapel/auth-react` wires all of this for you (`createAuthRuntime` →
`session.getSessionManager()`).

**Single-flight survives a reload (D413).** Coalescing used to be a promise in
memory, so a full document load threw it away: the fresh manager fired its own
bootstrap refresh while the previous page's rotation was still out, presented
the token that rotation was replacing, and the server — correctly reading a
superseded `jti` as a replayed refresh token — revoked the session. A person
signed out by nothing but a page load. A refresh now leaves a marker
(`stapel:auth:refresh-inflight`, keyed by `REFRESH_INFLIGHT_MARKER_KEY`) in
`sessionStorage` — per-tab, and the one store that survives exactly the thing
that needs surviving — and clears it when the refresh settles, either way. A
manager that BOOTS and finds a marker younger than `refreshHandoffWindowMs`
(default 3 s, `REFRESH_HANDOFF_WINDOW_MS`) waits for the rotation to land — the
marker's removal ends the wait early — and then reads `readSessionHint()`
before deciding whether it needs to refresh at all: a hint that says a session
exists means the rotation already produced one and there is nothing to ask for.
Only a BOOT PROBE pays that wait — a first refresh fired while the manager is
still `"initializing"`, which is the reloaded page and nothing else. A settled
session's 401 refresh, and every manager built with an `initialStatus`, go
straight out as they always did; holding those would have taxed every host with
a second manager (SSR, multi-tenant) and every 401 that lands early in a
page's life. A marker older than the
window is treated as absent (a tab killed mid-rotation must not tax the next
boot), and with no marker, or with `refreshHandoffStorage: null` / a storage
that throws, behaviour is exactly what it always was. The other half of the fix
is a grace window in `stapel-auth` that accepts the immediately-superseded
token instead of treating it as a replay; either half alone narrows the race,
both close it.

```ts
const sessionManager = createSessionManager({
  doRefresh,
  refreshHandoffWindowMs: 3_000,          // the ceiling on the wait, not the wait
  readSessionHint: () =>
    document.cookie.includes("stapel_session=1") ? "authenticated" : null,
});
```

**One renewal at a time in one browser.** The pages of one origin share the
cookies, so they renew one after another, under the Web Lock
`stapel.session-refresh`. A page that had to wait renews too, in its turn, with the
cookies as they are then. When another person has signed in meanwhile, its waiting
request is repeated as that person, unless `getAccountId` and `onAccountMismatch` are
given, the id was known when the request began, and the service checks the header. Nothing to set up; these options exist:

```ts
const sessionManager = createSessionManager({
  doRefresh,
  refreshLockName: "shop.session-refresh", // the same in all applications that share the session
  refreshLimitMs: 120_000, // longer than your proxies wait for the service
  mayRefresh: () => !signOutIsUnfinished(), // asked right before a renewal; `false`: none is sent
});
```

- Without the lock renew: a page whose requests carry a token from `getToken`, a
  browser without Web Locks and a server. The last request of a client with
  `onAuthRefresh` counts, for every session manager of the page; before the first
  one the page takes the lock.
- Many tabs and a slow service: who waits longer than 30 seconds for the turn gets
  their 401, and nobody is signed out.
- A lock that is not given within `refreshLimitMs` is not waited for any longer. A
  page loaded anew waits for it once more.
- Two independent sessions on one origin need two names.
- `onSessionLost` should not wait for the person: what it waits for holds the turn of
  the other pages, up to 120 seconds.

A sign-in and a sign-out change the cookies too. Whoever sends them takes the same
turn, for which `withSessionLock` waits at most 5 seconds:

```ts
import { withSessionLock } from "@stapel/core";

await withSessionLock(() => signInClient.post("/login/", credentials));
```

What runs in it must not wait for a refresh of the session: send it through a
client without `onAuthRefresh`. Inside `doRefresh`, or inside itself,
`withSessionLock` waits its 5 seconds for nothing. Give the name of the lock as
the second argument when you have set one.

### 401 handling lives in the client, not in services (§43.2)

`createStapelClient`'s 401 path: `onAuthRefresh` (wire it to
`SessionManager.refresh()`) → retry the request exactly once → still 401 →
the session is lost. No library writes its own 401 branch — enforced by
`stapel/no-adhoc-401` (`@stapel/eslint-plugin`).

What the code of the 401 decides:

| Code | Refreshed and repeated once |
|---|---|
| `error.401.unauthorized`, `sign_in_required`, `qr_auth_required` | always, when the session can be renewed |
| `error.401.invalid_credentials`, `refresh_invalid`, `refresh_not_provided`, `refresh_revoked`, `share_passcode_required`, `gdpr.closure_token_invalid`, `gdpr.closure_token_expired` | never: it is the answer to what was sent |
| any other, or none | yes, except with `checksProof` |

Set `checksProof: true` on a call that carries a password, a one-time code or a
single-use token:

```ts
await client.post("/pin/verify/", { pin }, { checksProof: true });
```

A `ReadableStream` body is never sent twice: after the refresh the call ends with
its 401, and a request for a step-up reaches the caller as its 403, without
`onVerificationChallenge`.

### Logout-hook registry (§43.3)

`sessionManager.registerLogoutHook(fn)` — run on BOTH explicit `logout()` and
involuntary session loss. Hard rule: put something in a store, you must
register how it comes out. `createRepository(…, { scope: "user" })` and
`createModuleRuntime` register theirs automatically.

### `createRepository` — the one sanctioned client-side store (§43.4)

```ts
const drafts = createRepository("drafts", {
  storage: "indexeddb",   // or "local"; graceful fallback ladder
  scope: "user",          // wiped on logout/loss — NO opt-out; encrypted by default
});
const theme = createRepository("theme", { storage: "local", scope: "app" }); // survives logout
```

Direct `localStorage` / `indexedDB` access is a lint error
(`stapel/no-raw-storage`) — that is what makes wipe-at-logout mechanical: the
teardown happens at the repository layer; a library can forget, the framework
cannot. Contract-tested: after `logout()`, user-scoped data is physically
absent from both stores and the encryption key is dropped.

### Encryption at rest — honest boundaries (§43.5)

User-scoped repositories are encrypted by default: WebCrypto AES-GCM with a
per-session key held in memory only (never persisted). Logout = drop the key,
so even if the wipe didn't finish (tab crash), the leftovers are unreadable.

**The honest boundary (state it, do not oversell it):** frontend encryption
does NOT protect against XSS with code execution — a script running in your
origin can call `repo.get()` like any other code. This is protection against
a shared computer, residual data on disk, and casual access — not more.

From the governing doc (frontend-core-architecture-v2 §43.5):

> Frontend encryption does NOT protect against XSS with code execution —
> it protects against a shared computer, residual data, and casual access —
> and must not be sold as more than that.

## `keepPrevious`: a parameter change is not a first load

`LoadState`'s three arms are three DIFFERENT elements at one position, so
every trip through `loading` unmounts whatever a boundary was rendering. That
is right for a first load and wrong for a parameter change, where a whole
correct page is on the glass and the only news is that a newer one is coming.
The measured cost of getting it wrong (D454, a storefront's `/c/:slug`): a
sibling press rebuilt the filter rail, the facet panel and the segmented
control the person had just pressed, losing its focus and its scroll
position, and drew a skeleton where the page was — twice, out and back.

```tsx
// The memory a screen keeps of the answer it is showing.
const state = useKeptLoad(composed, { keepPrevious: true });

<LoadBoundary state={state}>{(page) => <Page {...page} />}</LoadBoundary>
```

`useKeptLoad` is for a state composed of SEVERAL reads, or built from hooks
shared with surfaces that must not see a stale rung. For ONE query that
TanStack itself keeps the previous answer for (`placeholderData:
keepPreviousData`), the same option is on the adapter:

```tsx
loadStateFromQuery(query, { keepPrevious: true });
```

Both answer `ready` with the data already on screen and set
`LoadReady.refreshing` — on EVERY ready answer once the seam is in play,
`false` included, so a renderer keying its DOM off the field does not grow and
drop a wrapper as the flag comes and goes. `<LoadBoundary>`
(`@stapel/tokens-antd`) stamps `data-stapel-load-refreshing="true"` on the
ready arm while it is true, and a host can dim or announce from there.

Two things are deliberately NOT kept. A first load still reports `loading`,
because there is nothing behind the skeleton. And a REFUSAL passes straight
through on top of however much good data there was: holding the last live
answer over an error is a dead link wearing a working page, which is the same
lie `LoadState` exists to end, one state along. Without the option every one
of these functions behaves exactly as it always did, down to `toStrictEqual`.

## Notes

- Peer deps: `react >= 19`, `@tanstack/react-query ^5`. Only runtime dep:
  `idb-keyval` (+ `@stapel/tokens`).
- Standalone-buildable; the npm tarball ships `src/` (frontend-standard §7).
- TODO(frontend-standard §4.5): precompile with React Compiler at publish so
  consumers outside the Stapel toolchain get baked-in memoization. The package
  is currently hooks-only (no JSX-heavy render paths), so the compiler yields
  nothing yet; wire it into the publish pipeline together with the first
  headless components.
