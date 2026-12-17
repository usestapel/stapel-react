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
  relative to the working directory). Another `schema` is not read.

`settings.stapel.eventNames` (a list of names) or `eventsManifests` (documents
of either shape) override discovery. Without any catalog the rule checks
nothing and the lint ratchet says so.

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
`satisfies`), or a declaration-shaped object literal (`{ name: "…" }`, which was
never projected and so is unknown); an identifier or namespace member
(`ev.opened`) imported by a relative path from a file that declares it —
named, default and namespace imports, `export { a as b } from` and
`export * from` followed three levels deep, `./x.js` resolved to `./x.ts`.

## Reports

| Message | When |
|---|---|
| `unknownEvent` | the name is not in the catalog: the registry is stale (run `stapel-events gen`, or `pnpm gen:events` in the monorepo), a typo, a removed declaration, or a hand-built object |
| `markAsEvent` | a mark where an event is needed: it records nothing, so the act would be counted nowhere |

## Cannot see

- Imports through a path alias (`@/events`) or a package name: the rule does
  not read `tsconfig` paths or package exports, so such declarations are
  skipped.
- A declaration built at run time, picked by a call or a computed member
  (`events[name]`, `pick()`), or passed in as a parameter.
- An event used at the wrong element (that the declaration fits the act).
- Flow events (`flow.<id>.<step>`) are matched by their funnel prefix, not per
  step.
