# @stapel/drive-react

## 0.5.6

### Patch Changes

- e68e265: `fetchArchiveEntry` now runs through the `@stapel/core` client: it carries the token of the registered auth seam, refreshes once on a 401 and handles step-up verification. A `fetch` you pass is still the one that sends the request.

## 0.5.5

### Patch Changes

- d0c8700: Pairs stapel-docs 0.12.0.

  ### Upgrade

  - **Declared backend range: `>=0.12 <0.13`** (was `>=0.10 <0.11`). stapel-docs 0.11 and 0.12 only add to the wire; this pair sends nothing new, but older backends are outside the declared range.
  - **Two new error keys** with en, ru and es texts: `error.403.delegation_scope` and `error.403.docs_delegated_content`. A host with its own bundles adds them.
  - The regenerated schema types carry the new list parameters (`limit`, `anchor`, `direction`) and the `X-Docs-Has-More` header. The pair does not page the lists.

## 0.5.4

### Patch Changes

- 96d770c: A download opens only a web address. The actions sheet stays open while the address is prepared and shows a failed download. Requires `@stapel/core` 0.39.0 or newer.

## 0.5.3

### Patch Changes

- Contract-pin catch-up: every backend pin moves to its newest release and the
  pairs regenerate against it — schema types, error registries and the ru/es
  bundles now merged over stapel-core 0.99's catalog (`error.429.rate_limit`
  carries `retry_after_display` / `retry_after`; core's
  `error.400.too_many_ids`). orders-react labels the `refunded` status
  stapel-orders 0.2.2 added. tasks-react leaves stapel-attributes' codes to
  their owner's locale, as forms/categories/listings do.

## 0.5.2

### Patch Changes

- Pin restamp to the GDPR-owner releases — stapel-docs 0.10.0 and
  stapel-profiles 0.22.0. Migrations and a core floor upstream; the contracts are
  byte-identical apart from the declared range, so the only change here is the
  manifest and `llms.txt` saying which backend range these pairs are built
  against.

## 0.5.1

### Patch Changes

- 0f905e5: Three defects a live drive e2e walk (2026-09-02) found in the row-actions
  sheet, each with a red-first test:

  - **Rename now refreshes the listing the row came from.** The rename PATCH
    is the docs pair's write and invalidates only the docs keys; a folder row
    is drawn from this pair's own per-rung read (`driveQueryKeys.children`),
    so the old name stayed on screen until a full reload. On success the
    drive namespace is dropped — the same mechanism create-folder and the
    upload queue already use — and the row shows its new name in place.

  - **The actions sheet settles WITH the rename, not before it.** The old
    handler fired the mutation and closed everything in the same tick, so a
    refused rename vanished without a trace. Now the prompt stays up (busy)
    while the PATCH is in flight, everything closes only on success, and a
    refusal returns to the actions sheet with the refusal's own sentence
    (`drive-rename-error`) — retry and dismiss both stay reachable.

  - **The share sheet stops re-rendering while its data settles.** Opening
    any row's sheet fired the docs pair's whole-tree `useFolders` (the move
    picker's read, despite the comment claiming it ran only while the move
    prompt is open), and a document row also kept `RevisionsModal` mounted,
    whose ungated `useDocument` re-read `GET /documents/:id` while closed.
    Both stray reads landed mid-settle and moved the sheet's tree again —
    enough churn on a slow stand to starve a browser driver's actionability
    check on the mint button. The folder list is now read only while the move
    prompt is open, the revisions modal mounts only when History is tapped,
    and a render-count probe test pins the sheet as motionless once its own
    two share listings have settled.

## 0.5.0

### Minor Changes

- e1c517a: The skin component registry — the substrate's second restyle layer (owner
  mandate 2026-08-31; design doc `docs/skin-component-registry.md`).

  `@stapel/tokens-antd/skin` gains `SkinProvider`: a host registers a
  replacement `Button`, `Input` and/or `Dialog` surface ONCE, at the app
  root, and every substrate render below it — `GatedButton`, `ErrorAlert`'s
  retry, `SkinConfirm`'s arms, `RowActions`, `PermissionSheet`, the picker
  footer and search box, `SkinNumberField`, `CountedInput`, `SkinDialog` and
  everything composed on it — draws the host's anatomy instead of antd's.
  Tokens keep answering "what colour"; the registry answers "what IS a
  button". New exports: `SkinProvider`, `SkinButton`, `SkinInput`,
  `useSkinComponents`, and the slot contracts `SkinButtonProps`,
  `SkinInputProps`, `SkinDialogSlotProps` (typed props plus documented
  anatomy duties, checked in dev builds with a loud `console.error` per
  violation). With no provider the markup is byte-identical to 0.14 — pinned
  by pre-change snapshots.

  attributes-react, listings-react and drive-react migrate their default
  skins' direct antd `Button`/plain-`Input` imports to the registry-resolved
  `SkinButton`/`SkinInput` (alias-only import diffs, zero JSX changes) and
  raise their `@stapel/tokens-antd` peer floor to `>=0.15.0`, so a host-level
  registration reskins these pairs completely with no pair wiring.

## 0.4.0

### Minor Changes

- b9d6a09: Proper file viewing — the owner-mandated wave over stapel-docs 0.8.0. A
  drive whose files only downloaded now opens them.

  - **`MediaLightboxPanel`** (slot `mediaLightbox`): tapping a viewable file
    opens it IN PLACE — a photo full-size with tap-to-zoom and the folder's
    other photos one swipe (or arrow, or arrow key) away, stepping through
    the rows the listing already had rather than refetching; audio as an
    inline player; video as a player that can SEEK. Bytes ride the docs
    pair's `MediaViewer` bag: presigned download URL where the store signs
    one (MinIO/S3 honour `Range` on it), the authorized content stream where
    it cannot (the 503 fallback). Editable documents still route to the
    host's `onOpenDocument` — the viewers are additive.
  - **`ArchiveSheetPanel`** (slot `archiveSheet`): a zip opens as a
    compressed folder. ONE listing request (the server reads the central
    directory by ranged reads and refuses past its ceilings rather than
    truncating), the folder illusion done locally by prefix, implied
    directories drawn even when the zip carries no directory rows.
    Encryption is a state: the lock banner, per-entry Locked tags, and a
    password that rides each extraction as the `X-Docs-Archive-Password`
    header — component state for the life of the sheet, stored nowhere,
    never in a URL. Viewable members preview inline from a blob object URL
    (the password is a header no `<img src>` can carry); everything else
    downloads via the browser's own save flow. Refusals render the
    backend's own named sentences (wrong password, ratio, entry count).
  - **Version history from the row**: a document row's action sheet gains
    History, mounting the docs pair's `RevisionsModal` — which, since its
    own viewing slice, previews old revisions of media files inline.
  - `useArchiveListing` + `viewerKindFor` + the archive client
    (`getArchiveListing` / `fetchArchiveEntry`) join the headless surface;
    contract pin regen at v0.8.0 (49 operations, 95 error codes).
  - Size budgets raised deliberately: index 8 → 9 KB (the 95-key en floor +
    the archive client), default 14 → 16 KB (two whole product surfaces,
    12.4 → 15.4 KB measured).

## 0.3.0

### Minor Changes

- 4438ef3: FAB action sheet + create folder.

  The drive FAB no longer opens the file picker directly — it opens the pair's
  bottom sheet (the same `SkinDialog` shape the row actions use) with two
  actions: **Upload files** (the existing behaviour, one tap deeper — it
  triggers the same hidden input) and **New folder** — the docs pair's
  `NameDialog` (exactly the rename prompt's shape) calling `useCreateFolder`
  with the CURRENT folder as the parent, then invalidating the drive listing's
  per-rung key so the new row appears. The empty state gains an Upload button
  that opens the SAME sheet — one affordance, one behaviour. The FAB's label
  becomes "New" (`drive.create.label`); new keys `drive.create.*` /
  `drive.newFolder.*` land in the key table with ru + es translations.

### Patch Changes

- 95cdfac: Regenerated against the stapel-docs v0.7.0 pin (one pin per module):
  `socket_path` lands on the generated document schema, the error registry
  grows to 85 codes (`error.400.docs_invalid_crdt_payload`), and the manifest
  range becomes `>=0.7 <0.8`. No behavior change — the drive product does not
  open live documents; its create surface is untouched (there is still no
  `/types` listing to drive it from, and the live types exist only where the
  backend's `[crdt]` extra is installed).

## 0.2.0

### Minor Changes

- 0db4a6e: The share sheet — the surface 0.1.0 deliberately left a clean seam for.

  0.1.0's note said share-sheet surfaces would land once stapel-docs implemented
  the sharing mechanism, and that the seams were left clean for them: a slot, an
  export, a nav entry that does not move. That is exactly what this is. The
  contract pin moves to stapel-docs 0.6.1 (35 → 44 operations, 77 → 84 error
  codes), the peer floor on `@stapel/docs-react` rises to `>=0.7.0`, and nothing
  in the nav or the screen's shape changed.

  `ShareSheetPanel` is the skin half of `@stapel/docs-react`'s headless
  `ShareSheet`, exactly as `UploadTrayPanel` is the skin half of `UploadTray`,
  reached from a row's Share action. Two sections, because stapel-docs has two
  INDEPENDENT grant sources and a deployment may enable either, both or neither:

  - **Links** — mint a bearer link at a level, copy the URL, see the date it
    stops working and whether anybody has opened it yet (stamped once: evidence
    somebody got in, not a counter), revoke it behind a confirmation, because a
    revoke is terminal and a revoked link never revives.
  - **People** — grant to a user id or to a resolver-backed group reference, at
    a level, removable. The wire NAMES the subject kind rather than inferring it
    from which field is filled: an ACL write that guesses its own meaning is one
    typo away from granting to somebody nobody named.

  Every read and every write is the docs pair's. Nothing of the axis is
  re-implemented here — the same rule that made 0.1.0's trash tab a thin wrapper
  over that pair's `TrashPane`.

  **Three properties this drawing is responsible for.**

  1. A switched-off mode's rows stay VISIBLE, tagged "Paused", under a banner
     saying they were not revoked. The kill switch is a display state, not a
     filter: an admin who cannot see an inert grant believes the access was
     taken away, and re-enabling the mode then restores access nobody expected.
  2. A section the caller may not administer is ABSENT, not a dead form. Both
     listings are themselves the capability gates (`docs.share.whitelist` names
     other people; `docs.share.link` carries live tokens), so a 403 is the
     honest "you may not do this" — and a form whose every submit is refused is
     worse than no form. The two gates are independent, so one section can be
     live while the other is gone.
  3. A refused mint says WHICH refusal it was. `SHARING.LINK.MAX_LEVEL` is
     published by no endpoint in 0.6.1 and the document envelope does not carry
     it, so the sheet cannot check the ceiling before it asks. It offers both
     levels and renders `error.400.docs_share_level`'s own sentence — the one
     that names the remedy — rather than a generic failure. A client-side cap
     invented from nothing would be a second answer to an authorization
     question.

  Share is offered on a DOCUMENT and not on a folder: stapel-docs 0.6 shares a
  document, and a folder has no `/access` or `/links` route at all, so the action
  is absent rather than present and dead.

  The sheet is a slot — `registerDriveSkinComponent("shareSheet", …)` — and
  `DriveRowActions` resolves it through the registry, so a host's replacement is
  used from the row action too; a slot honoured at one call site and hardcoded at
  another is a slot only half the product keeps. It is the entry most likely to
  be swapped after `thumbnail`: a host that resolves group references against
  its own directory wants a people picker where this one takes a raw id.

  There is deliberately no shared-link ROUTE here. The bearer page's URL shape
  and chrome are host composition, `@stapel/docs-react`'s `SharedDocumentView` is
  the seam it is built on, and the one thing this sheet needs from the host is
  `shareLinkUrl` — the function that turns a token into the URL people paste.
  Without it Copy copies the bare token, which is honest; assembling an origin
  and a path this package cannot know would not be.

  Four demos at the strict skin gate (links + people, links-only, suspended,
  mint refused) and 10 tests. The default skin spent the headroom 0.1.0
  earmarked for exactly this: 10.2 → 12.4 KB against a 14 KB budget that was NOT
  raised. en/ru/es copy for all of it.

## 0.1.0

### Minor Changes

- 7588bb1: The phone-first Drive product over stapel-docs 0.5 — first release.

  `@stapel/docs-react` is the pair for stapel-docs plus a desktop-ish file
  manager. This is the product on top of it: the surfaces stapel-docs 0.5.0
  added, the one machine a drive needs that a pair does not, and a single-column
  screen that composes them with the docs pair's existing rows, dialogs and
  trash. `@stapel/docs-react` is a **peer** and nothing of it is duplicated — no
  second client, no second folder model, no second trash. A second implementation
  of a shipped surface is the integration-seam defect this package's whole design
  exists to avoid.

  **The five operations it owns.** `POST`/`DELETE /documents|folders/<id>/star`,
  `GET /starred`, `GET /recents`, `GET /search?q=` and
  `GET /documents/<id>/thumbnail?tier=`, generated against the pinned v0.5.0
  contract — plus one rung read the docs client cannot express
  (`GET /folders?parent_id=`) and one transport it cannot provide.

  **One rung per request.** Opening a folder reads that folder's children and
  that folder's documents, and nothing else: one cache entry per folder id, the
  categories-cascade discipline, never a whole-tree sync. The breadcrumb is
  normally FREE — the navigation that descended already holds the trail, and a
  search hit arrives with its container's chain materialized server-side — so a
  five-deep drive costs five folder reads. Only a cold deep link falls back to
  the docs pair's ancestor walk, which is one extra request, explicit rather than
  hidden in a prefetch.

  **Progress is real.** The presigned PUT runs over `XMLHttpRequest`, because
  `fetch` cannot observe request-body progress in any shipping browser — a file
  manager built on `fetch` can draw a spinner and nothing else. Same ticket
  contract as `@stapel/docs-react`'s `uploadToPutUrl`, same finalize; only the
  transport differs, and a non-2xx resolves as `{ok, status}` rather than
  throwing, because the queue has to tell "the store refused this file" from "the
  network died". The queue runs two files at once and says "waiting" for the
  rest, which is the truth about concurrency 2 — a third row animating a bar at
  0% is a lie a person waits on. Each file carries its own error and its own
  retry, so one refused file does not fail nineteen good ones.

  **A full workspace is not a failed upload.**
  `error.507.docs_workspace_quota` gets its own banner with the two remedies that
  help, and the failed rows deliberately offer no Retry: retrying a full
  workspace is the same refusal one second later, and a button that cannot work
  is worse than no button.

  **Previews decline honestly.** `<img>` at the authorized thumbnail URL — same
  cookie, same `authorize()` gate and same storage seam as the content endpoint,
  so the browser's cache and the response `ETag` do the work a blob round trip
  would undo. Three different refusals (not an image, no Pillow, no cached entry)
  land on one answer, the mime glyph, because to a person looking at a list they
  mean one thing. What never happens is the browser's broken-image placeholder.

  **Skin.** `/default` ships `DriveScreen` — sticky breadcrumb bar, one scrolling
  column with a list/grid toggle, folder tap-through, a bottom action sheet per
  row, a FAB with the upload tray, and the Starred / Recent / Trash tabs — plus
  each part on its own, every one swappable through
  `registerDriveSkinComponent`. The trash tab is deliberately a thin wrapper over
  the docs pair's `TrashPane`, and rename/move reuse that pair's dialogs and its
  `PATCH` writes. Desktop is the same single column capped at a measure: the
  two-pane file manager already exists, and a second one would be two screens to
  fix every bug in.

  Share-sheet surfaces are NOT in this release — they land after stapel-docs
  0.6.0 implements the sharing mechanism; the seams are left clean for them
  (a slot, an export, a nav entry that does not move).

  en in the main entry with the generated floor for all 77 backend codes, `ru`
  and `es` as opt-in subpaths. First npm publish is owner-gated: no trusted
  publisher can exist for a package the registry has never seen (CONTRIBUTING,
  "Publishing a pair for the FIRST time").
