# `stapel/no-mock-import`

> Product code does not read mock data.

- **Type:** problem
- **Presets:** `canon` (`error`); off in test, resource and mock files.
- **Fixable:** no.

The canon lets copy, colours and literal test ids live in mock and fixture
files: they are the data a test or a demo needs. That carve-out holds only
while nothing the product ships reads from them. Without this rule a screen
could render `PRODUCT_COPY.title` from `fixtures/copy.fixture.ts` and every
string rule would stay green.

## Reports

An `import`, `export … from`, `import()` or `require()` whose source has a
path segment `fixtures`, `mocks`, `__mocks__` or `seed` (a directory, or a
module of that name: `./fixtures`, `./fixtures.js`), or a file name with
`.fixture.` / `.mock.` in it.

## Cannot see

- A mock reached through a path alias that hides the directory
  (`@data/copy` mapped onto `src/fixtures/`).
- A mock module re-exported by a product module that is itself a resource
  or test file (those files are exempt by design).
- Data fetched from a mock server at run time.
