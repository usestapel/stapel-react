# @stapel/workspaces-react — module guide

Headless React flow pair for **stapel-workspaces**. This is the human companion to the
generated `llms.txt` (agent context) and `manifest.json` (machine catalog).

## Layers

- **api/** — `createWorkspacesApi(client)`; types are aliases over the generated
  `components["schemas"]` from `@stapel/core` (never parallel hand-written
  bodies). Named typed operations arrive with gen-api v2 (`core-typed-ops`);
  hand-authored, un-generatable surface lives in `api/extensions.ts`.
- **model/** — `workspacesQueryKeys` (single key factory, `["workspaces"]`
  namespace), `createWorkspacesRuntime`, React context/hooks. Declare the
  persist/optimistic policy here as you add read hooks and mutations.
- **flows/** — `createFlowMachine`-based machines (primitive imported from
  `@stapel/core`), bound to the generated `WORKSPACES_FLOWS` registry. Scaffold
  new machines from flows.json; keep them under `gen:flows:check`.
- **headless/** — render-prop components; `<WorkspacesProvider>` wires the
  runtime into context. shadcn-copyable (frontend-standard §7).
- **i18n/** — `WORKSPACES_I18N_KEYS` + en bundle; the generated backend error
  bundle is merged in so every `error.*` code has a fallback. Override any key
  via core's `loadLocale`, or statically by registering a host bundle AFTER
  the pair's (registration order = override priority, later wins per key —
  i18n-shipping.md §3). Layering inside one locale: generated en floor → pair
  polish/UI copy → pair locale bundle (`@stapel/workspaces-react/i18n/ru`:
  generated from the backend's `translations/errors.ru.json` catalog +
  hand-written ru UI copy; it registers the en floor UNDER ru so a missing key
  degrades to English, never a raw key) → host bundle last. The ru subpath is
  opt-in and stays out of the main entry (size-limit budget + module-graph
  test in `test/i18nRu.test.ts`). The `es` subpath
  (`@stapel/workspaces-react/i18n/es`) is the same contour with a DECLARED partial
  coverage: generated backend error texts only, no hand-written Spanish UI copy
  yet, so pair-owned keys resolve through the en floor registered beneath it
  (asserted in `test/i18nEs.test.ts`).
- **analytics/** — `generated/events.json`, the typed-event registry projected
  from `defineEvent` call sites + flow funnels (`pnpm gen:events`). Read by the
  analytics lint and embedded into `manifest.json`; nothing to hand-edit.
- **demo/** — first-class demos (`defineDemo`, `@stapel/showcase`): `_harness.tsx`
  wires a mock runtime + i18n + query client; each `<Name>.demo.tsx` is compiled,
  product-linted, smoke-rendered, and projected to a Ladle story (`pnpm gen:demos`).
  The completeness gate requires ≥1 demo per exported headless component; the
  starter `Workspaces.demo.tsx` covers `WorkspacesProvider`. Demos never ship.

## Shell embed

`<WorkspaceSwitcher/>` (`/default`) is the pair's shell embed
`workspaces.switcher` (`src/nav/manifest.ts` `navEmbeds`: `topbar.start`,
member, order 10). It reads and writes `WorkspaceSelection`, the one selection
the workspace screens read, so it needs `<WorkspaceSelectionProvider>` above
it — the scaffold mounts that provider around the member shell whenever the
pair is selected. Outside a provider, or with no workspace, it renders nothing;
a failed list is a retry, never an empty select.

## Membership entry (stapel-workspaces 0.41.0)

Headless only; no default screen yet.

- **Standing.** `useMyAccess(workspaceId?)` reads `GET me/access`.
  `accessStateFor(access, id)` returns one of six `WorkspaceAccessState`
  values: `member`, `suspended`, `invited`, `pending`, `revoked`, `guest`. An
  unknown value reads as `guest`.
- **Invitations without a token.** `useMyInvitations` lists them and
  `useAcceptMyInvitation(id)` accepts one. An email anchor counts only for a
  verified email.
- **Phone invitations.** `useInviteMembers` takes `phones` and `payload` as
  generated. `invitationAnchor(preview)` returns `phone` or `email`. In the
  invite flow, a phone invitation without a session routes to `loginRequired`,
  because no email grant can be minted for a phone. With a session it routes
  to `acceptPrompt`, and the server matches the verified phone. A claim that
  answers 409 `invitation_requires_phone_sign_in` also routes to
  `loginRequired`.
- **Join codes.** `useJoinCode`, `useRotateJoinCode` and `useDisableJoinCode`
  are gated by `members.join_code.manage`. `useJoinCodeLookup(code)` is
  throttled on the server and is never retried.
- **Join requests.**
  - `useSubmitJoinRequest`, `useCancelJoinRequest`, `useMyJoinRequests` and
    `useMyJoinRequest` are the requester's side.
  - `useJoinRequests`, `useApproveJoinRequest` and `useDeclineJoinRequest` are
    the admin's side, gated by `members.requests.decide`.
  - Approving invalidates the queue, the roster, the audit trail and the
    workspace detail.
  - Every write that moves the caller's standing invalidates the `me` key root.

## Connected applications switch (stapel-workspaces 0.42.0)

`Workspace.connectors_allowed` (list and detail) is the resolved
`settings.security.connectors_allowed` (absent = true): whether a connected
third-party application acting for a member counts as that member here. A
workspace with it off is still listed, flagged. Read it through
`workspaceConnectorsAllowed(workspace)`, which treats a pre-0.42 body as
allowed. Change it with `useUpdateSecuritySettings(id)` and
`{connectors_allowed: false}` (`workspace.security.manage` plus step-up,
like `require_mfa`). The default skin does not draw the switch yet.

## Extension seams (frontend-standard §7)

- Client is injected via `<WorkspacesProvider>` / core's `StapelConfigProvider`
  (per-module override) — pairs never hard-import a client.
- Flow deps are injected through `create<X>Flow(deps)` factories.
- The headless layer is fully replaceable (copy-and-own).

## TODO after scaffold

1. `pnpm install && pnpm gen` — materialize the generated surfaces.
2. Alias the stapel-workspaces schemas you use in `api/types.ts`.
3. Add read hooks + mutations in `model/` and a persist/optimistic policy.
4. Once stapel-workspaces annotates `@flow_step`, scaffold flow machines from
   flows.json and put them under `gen:flows:check`.
5. Fill `MODULE.md`'s machine table and link the SA-doc flows.
