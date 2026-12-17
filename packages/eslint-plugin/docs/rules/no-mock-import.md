# `stapel/no-mock-import`

> Product code does not read mock data.

- **Type:** problem
- **Presets:** `canon` (`error`); off in test, resource and mock files.
- **Fixable:** no.
- **Options:** `allow` (glob list, see below).

The canon lets copy, colours and literal test ids live in mock and fixture
files: they are the data a test or a demo needs. That carve-out holds only
while nothing the product ships reads from them. Without this rule a screen
could render `PRODUCT_COPY.title` from `fixtures/copy.fixture.ts` and every
string rule would stay green.

## Reports

An `import`, `export … from`, `import()` or `require()` whose source has

- a DIRECTORY segment `fixtures`, `mocks`, `__mocks__` or `seed`
  (`./fixtures/copy`, `@/seed/users`, `some-pkg/mocks/handlers`);
- a module named `fixtures`, `mocks` or `__mocks__` (`./fixtures`,
  `./fixtures.js`, `../mocks`); a bare package whose last segment is such a
  name too (`@acme/mocks`, `acme/fixtures`): a package that calls itself mock
  data is mock data wherever it is installed from — import it in tests, or
  name it in `allow`;
- a file name with `.fixture.` / `.mock.` in it (`./api.mock`).

A module merely NAMED `seed` (`./lib/seed`, `./random/seed.js`, a PRNG seed)
is not reported, and the `canon` mock globs do not exempt it from the other
rules either: seed data lives in a `seed/` directory.

## Not reported

- **A dev-only bootstrap.** A dynamic `import()` lexically inside a branch
  that only runs off production — the standard mock-worker start in an entry
  file, which the bundler drops from the production build:

  ```ts
  if (import.meta.env.DEV) {
    const { worker } = await import("./mocks/browser");
    await worker.start();
  }
  ```

  Guards understood: `import.meta.env.DEV`, `!import.meta.env.PROD`,
  `process.env.NODE_ENV !== "production"` / `=== "development"` (`process`
  the global: a local binding named `process` is not a guard),
  `import.meta.env.MODE === "development"` (either operand order, `==` /
  `!=` too), a conjunction holding one (`DEV && flag`),
  the `else` branch of the opposite test (`if (import.meta.env.PROD) … else
  …`), and the `&&` / `||` / `?:` expression forms
  (`import.meta.env.DEV && import("./mocks/browser")`). A static `import` or
  `require()` is reported even under a guard: it is bundled either way.

  Vite's `MODE` is a mode NAME, not `NODE_ENV`: `vite build --mode staging`
  is a production build whose `MODE` is `"staging"`. So `MODE !== "production"`
  proves nothing and is reported; only `MODE === "development"` (and the
  `else` of `MODE !== "development"`) counts.

  Reported on purpose: the early-return form (`if (!import.meta.env.DEV)
  return;` followed by `await import("./mocks/browser")`) and a guarded call
  of a function whose own body imports the mock unguarded (`if (DEV)
  startMocks()`). The rule reads the import where it stands; put the
  `import()` itself inside the guard.
- **`allow`.** Globs matched against the source as written, a leading `./`
  removed; a glob without `/` matches the last segment. An entry of only `*`
  and `/` (`"**"`, `"*"`, `"**/*"`) or an empty one is refused with an error
  at start: it would allow every mock import; turn the rule off for those
  files instead, where a reviewer sees it.

  ```js
  "stapel/no-mock-import": ["error", { allow: ["mocks/browser", "**/mocks/handlers"] }]
  ```

  Use it for a mock module the product really ships (a demo mode), and say
  why next to the option.

## Cannot see

- A mock reached through a path alias that hides the directory
  (`@data/copy` mapped onto `src/fixtures/`).
- A mock module re-exported by a product module that is itself a resource
  or test file (those files are exempt by design).
- Data fetched from a mock server at run time.
- A guard through a variable (`const dev = import.meta.env.DEV; if (dev) …`)
  is not followed: reported.
- Whether the bundler really removes the guarded branch (a custom `define`
  that keeps `import.meta.env.DEV` truthy in production).
- Seed data in a module named `seed` outside a `seed/` directory.
