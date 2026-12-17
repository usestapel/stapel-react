# `stapel/known-event`

> An event or mark used in code is one the generated catalog knows, and an
> event is used where an event is needed.

- **Type:** suggestion
- **Presets:** `recommended` (`warn`), `canon` (`error`).

## What it reads

The known set comes from generated catalogs, never from the code under lint:

- the `events` section of package manifests (`{ events: { defined: [...], flows: [...] } }`),
  found under the workspace's `packages/*/manifest.json` and, for an app, the
  installed `node_modules/@stapel/*/manifest.json`;
- the app projection the `stapel-events` bin of `@stapel/analytics` writes,
  `{ schema: 1, events: [{ name, description, props, kind, flow?, file }] }`:
  `events.json` next to the package.json of the ESLint working directory, or
  the files named by `settings.stapel.eventsCatalog` (a path or a list,
  relative to the working directory). Another `schema` is not read: the lint
  ratchet says "schema N is not supported by this plugin version" (upgrade the
  plugin), not that no catalog was found.

`settings.stapel.eventsManifests` (documents of either shape) replaces
discovery. Files are re-read when their mtime or size changes, so a
long-running editor ESLint server sees a regenerated catalog.

`settings.stapel.eventNames` (a list of names) only **adds** names: when a
catalog is found (or named by `eventsCatalog`) it wins for kinds, so a mark
stays a mark. Without any catalog the names alone are the catalog, with no
kinds. When the catalog already has some of the names, the ratchet prints once
that they are redundant: remove `eventNames` when the app has an events
catalog. Without any catalog the rule checks nothing and the lint ratchet says
so.

## Call sites

| Site | Needs |
|---|---|
| `track(e, …)`, `tracked(e, …)`, `trackedSubmit(e, …)` (option `emitters`) | an event |
| `ix(e, …)`, `ix.handlers(e, …)`, `ix.field(e, …)`, `ix.scroll(e, …)` | an event |
| `ix.mark(m, …)`, `ix.flow(m, …)`, `ix.untracked(m, …)` | a declared name (a mark) |

`ix` is the seam as `interaction-through-seam` reads it (a binding of
`useInteraction()`, or `ix` destructured from a component's props).

The declaration is read from: a string literal; a same-file
`const x = defineEvent/defineMark({ name: "…" })` (also `as const` /
`satisfies`), or a declaration-shaped object literal (`{ name: "…" }`, never
declared and so never projected); an identifier or namespace member
(`ev.opened`) imported by a relative path from a file that declares it —
named, default and namespace imports, `export { a as b } from` and
`export * from` followed three levels deep, `./x.js` resolved to `./x.ts`.

## Reports

| Message | When |
|---|---|
| `unknownEvent` | the name is not in the catalog: the registry is stale (run `stapel-events gen`, or `pnpm gen:events` in the monorepo), a typo, a removed declaration, or a hand-built object at an emitter. Said as "Mark" at a mark site, "Event" at an event site |
| `handBuilt` | at a seam site, a declaration-shaped object instead of a declaration: inline (`ix({ name: "…" }, …)`), a same-file const or an imported one. Declare it with `defineEvent` / `defineMark` and pass that |
| `markAsEvent` | a mark where an event is needed: it records nothing, so the act would be counted nowhere |

## Cannot see

- Imports through a path alias (`@/events`) or a package name: the rule does
  not read `tsconfig` paths or package exports, so such declarations are
  skipped. The lint ratchet prints once per run how many call sites it could
  not resolve (never failing).
- A declaration built at run time, picked by a call or a computed member
  (`events[name]`, `pick()`), or passed in as a parameter.
- An event used at the wrong element (that the declaration fits the act).
- Flow events (`flow.<id>.<step>`) are matched by their funnel prefix, not per
  step.
