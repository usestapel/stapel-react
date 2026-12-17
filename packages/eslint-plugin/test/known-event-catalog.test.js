// known-event over the app projection `stapel-events gen` writes
// ({ schema: 1, events: [...] }) and at the interaction seam's call sites.
import { fileURLToPath } from "node:url";
import { mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { Linter } from "eslint";
import tsParser from "@typescript-eslint/parser";
import rule from "../rules/known-event.js";
import { loadEventsCatalog, normalizeEventsDoc } from "../lib/data.js";
import { armCollector, disarmCollector } from "../lib/subjects.js";
import { tsxTester } from "./helpers.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const APP = join(HERE, "fixtures", "events-app");
const CATALOG = join(APP, "events.json");
const FILE = join(APP, "src", "Screen.tsx");
const settings = { stapel: { eventsCatalog: CATALOG } };
const IX = "const ix = useInteraction();\n";
const at = (code) => ({ code, filename: FILE, settings });

describe("known-event: the app projection", () => {
  it("reads the generator's real shape and kinds", () => {
    const catalog = loadEventsCatalog(settings.stapel);
    expect(catalog.loaded).toBe(true);
    expect(catalog.isKnown("orders.list.item.opened")).toBe(true);
    expect(catalog.kindOf("orders.detail.status.shown")).toBe("mark");
    expect(catalog.kindOf("orders.list.item.opened")).toBe("event");
  });

  it("refuses a document of another schema version instead of guessing", () => {
    expect(normalizeEventsDoc({ schema: 2, events: [{ name: "a.b.c" }] })).toBeNull();
    expect(normalizeEventsDoc({ events: [{ name: "a.b.c" }] })).toBeNull();
  });

  it("is a no-op without any catalog (said by the ratchet)", () => {
    const catalog = loadEventsCatalog({ eventsCatalog: join(APP, "missing.json") });
    expect(catalog.loaded).toBe(false);
  });
});

describe("known-event: seam call sites", () => {
  tsxTester().run("stapel/known-event", rule, {
    valid: [
      // Imported declarations, named, through a barrel (export * and a rename), default, namespace.
      at(IX + `import { orderOpened } from "./events";\nconst x = <B {...ix(orderOpened, { onClick: go })} />;`),
      at(IX + `import { orderOpened, listScrolled } from "./events.js";\nconst h = ix.handlers(orderOpened, { onSwipedLeft: go }); const s = ix.scroll(listScrolled);`),
      at(IX + `import { rowOpened, orderStatus } from "./barrel";\nconst x = <B {...ix(rowOpened, { onClick: go })} />; const m = ix.mark(orderStatus);`),
      at(IX + `import draft from "./events";\nconst f = ix.field(draft, { onChange });`),
      at(IX + `import * as ev from "./events";\nconst x = <B {...ix(ev.orderOpened, { onClick: go })} />; const t = ix.flow(ev.orderStatus, { onClick: go });`),
      // A same-file declaration that is in the catalog.
      at(IX + `const opened = defineEvent({ name: "orders.list.item.opened", description: "x" });\nconst x = <B {...ix(opened, { onClick: go })} />;`),
      // A mark where a mark belongs.
      at(IX + `import { orderStatus } from "./events";\nconst u = ix.untracked(orderStatus, "typing", { onChange });`),
      // Not resolvable: an alias import, a computed member, a call result → skipped.
      at(IX + `import { orderOpened } from "@/events";\nconst x = <B {...ix(orderOpened, { onClick: go })} />;`),
      at(IX + `const x = <B {...ix(pick(), { onClick: go })} />;`),
      // A local function named ix is not the seam.
      at(`const ix = (e, h) => h; const x = ix("orders.nope.nope.nope", {});`),
    ],
    invalid: [
      // A same-file declaration missing from the catalog (stale or misspelled).
      {
        ...at(IX + `const opened = defineEvent({ name: "orders.list.item.opend", description: "x" });\nconst x = <B {...ix(opened, { onClick: go })} />;`),
        errors: [{ messageId: "unknownEvent", data: { what: "Event", name: "orders.list.item.opend" } }],
      },
      // An imported object that was never declared (shaped like one, not projected).
      {
        ...at(IX + `import { fakeOpened } from "./handBuilt";\nconst x = <B {...ix(fakeOpened, { onClick: go })} />;`),
        errors: [{ messageId: "handBuilt", data: { what: "Event", name: "orders.list.fake.opened", site: "ix(…)", definer: "defineEvent" } }],
      },
      // Hand-built objects at a seam site: inline, or a same-file const, even with a catalogued name.
      {
        ...at(IX + `const x = <B {...ix({ name: "orders.list.item.opened" }, { onClick: go })} />;`),
        errors: [{ messageId: "handBuilt", data: { what: "Event", name: "orders.list.item.opened", site: "ix(…)", definer: "defineEvent" } }],
      },
      {
        ...at(IX + `const chip = { name: "orders.detail.status.shown", kind: "mark" };\nconst m = ix.mark(chip);`),
        errors: [{ messageId: "handBuilt", data: { what: "Mark", name: "orders.detail.status.shown", site: "ix.mark(…)", definer: "defineMark" } }],
      },
      // At an emitter the object is read for its name, as before.
      {
        ...at(`import { fakeOpened } from "./handBuilt";\ntracked(fakeOpened, {}, go);`),
        errors: [{ messageId: "unknownEvent", data: { what: "Event", name: "orders.list.fake.opened" } }],
      },
      // A mark where an event is needed: ix(…), ix.scroll, track, tracked.
      {
        ...at(IX + `import { orderStatus } from "./events";\nconst x = <B {...ix(orderStatus, { onClick: go })} />;`),
        errors: [{ messageId: "markAsEvent", data: { name: "orders.detail.status.shown", site: "ix(…)" } }],
      },
      {
        ...at(IX + `import * as ev from "./barrel";\nconst s = ix.scroll(ev.orderStatus);`),
        errors: [{ messageId: "markAsEvent" }],
      },
      {
        ...at(`import { orderStatus } from "./events";\ntracked(orderStatus, {}, go);`),
        errors: [{ messageId: "markAsEvent", data: { name: "orders.detail.status.shown", site: "tracked(…)" } }],
      },
      // A string literal not in the app catalog.
      {
        ...at(`track("orders.list.item.closed", {});`),
        errors: [{ message: /^Event "orders\.list\.item\.closed" is not in the generated events catalog/ }],
      },
      // A same-file mark declaration missing from the catalog at ix.mark: said as a mark.
      {
        ...at(IX + `const chip = defineMark({ name: "orders.detail.chip.shown", description: "x" });\nconst m = ix.mark(chip);`),
        errors: [{ message: /^Mark "orders\.detail\.chip\.shown" is not in the generated events catalog/ }],
      },
    ],
  });
});

describe("known-event: eventNames next to a catalog", () => {
  const both = { stapel: { eventsCatalog: CATALOG, eventNames: ["orders.extra.thing.done", "orders.list.item.opened"] } };
  const with2 = (code) => ({ code, filename: FILE, settings: both });

  it("the catalog wins for kinds; eventNames only adds names, and the overlap is named", () => {
    const catalog = loadEventsCatalog(both.stapel);
    expect(catalog.kindOf("orders.detail.status.shown")).toBe("mark");
    expect(catalog.isKnown("orders.extra.thing.done")).toBe(true);
    expect(catalog.redundantEventNames).toEqual(["orders.list.item.opened"]);
    // Without a document the names alone are the catalog, with no kinds.
    const alone = loadEventsCatalog({ eventsCatalog: join(APP, "missing.json"), eventNames: ["a.b.c"] });
    expect(alone.loaded).toBe(true);
    expect(alone.kindOf("a.b.c")).toBeUndefined();
    expect(alone.redundantEventNames).toEqual([]);
  });

  tsxTester().run("stapel/known-event", rule, {
    valid: [
      // A mark from the catalog at a mark site, an added name at an event site.
      with2(IX + `import { orderStatus } from "./events";\nconst m = ix.mark(orderStatus);`),
      with2(`track("orders.extra.thing.done", {});`),
    ],
    invalid: [
      // The catalog's kind still holds with eventNames set.
      {
        ...with2(IX + `import { orderStatus } from "./events";\nconst x = <B {...ix(orderStatus, { onClick: go })} />;`),
        errors: [{ messageId: "markAsEvent" }],
      },
    ],
  });
});

describe("known-event: run notices", () => {
  const dirs = [];
  afterEach(() => {
    while (dirs.length > 0) rmSync(dirs.pop(), { recursive: true, force: true });
  });
  const tmp = () => {
    const d = mkdtempSync(join(tmpdir(), "stapel-events-"));
    dirs.push(d);
    return d;
  };

  /** Lints `files` ([[path, code]]) with known-event under an armed collector → the collector. */
  function lintArmed(files, stapel) {
    const linter = new Linter({ configType: "flat" });
    const config = [
      {
        files: ["**/*.tsx"],
        languageOptions: { parser: tsParser, parserOptions: { ecmaFeatures: { jsx: true } } },
        plugins: { stapel: { rules: { "known-event": rule } } },
        rules: { "stapel/known-event": "warn" },
        settings: { stapel },
      },
    ];
    const c = armCollector();
    try {
      for (const [path, code] of files) linter.verify(code, config, path);
    } finally {
      disarmCollector();
    }
    return c;
  }

  it("counts unresolved call sites across files, once per run", () => {
    const c = lintArmed(
      [
        [FILE, IX + `import { orderOpened } from "@/events";\nconst x = <B {...ix(orderOpened, { onClick: go })} />;`],
        [join(APP, "src", "Other.tsx"), IX + `import { orderStatus } from "@app/events";\nconst m = ix.mark(orderStatus); const y = ix(pick(), { onClick: go });`],
        [join(APP, "src", "Clean.tsx"), IX + `import { orderOpened } from "./events";\nconst x = <B {...ix(orderOpened, { onClick: go })} />;`],
      ],
      { eventsCatalog: CATALOG }
    );
    const n = c.notices.get("known-event:unresolved");
    expect(n.count).toBe(3);
    expect(n.text(n.count)).toContain("3 event/mark call site(s) could not be resolved");
  });

  it("names the redundant eventNames once", () => {
    const c = lintArmed([[FILE, `track("orders.list.item.opened", {});`]], { eventsCatalog: CATALOG, eventNames: ["orders.list.item.opened"] });
    expect(c.notices.get("known-event:eventNames").text).toContain("lists 1 name(s) the events catalog already has (orders.list.item.opened)");
    // Inversion: names the catalog lacks are not redundant.
    const d = lintArmed([[FILE, `track("orders.list.item.opened", {});`]], { eventsCatalog: CATALOG, eventNames: ["orders.extra.thing.done"] });
    expect(d.notices.has("known-event:eventNames")).toBe(false);
  });

  it("an app projection of another schema is named as such, not as a missing catalog", () => {
    const d = tmp();
    const path = join(d, "events.json");
    writeFileSync(path, JSON.stringify({ schema: 2, events: [{ name: "a.b.c", kind: "event" }] }));
    const catalog = loadEventsCatalog({ eventsCatalog: path });
    expect(catalog.loaded).toBe(false);
    expect(catalog.unsupported).toEqual([{ path, schema: 2 }]);
    const c = lintArmed([[FILE, `track("a.b.c", {});`]], { eventsCatalog: path });
    expect(c.inert.get("known-event")).toContain("schema 2 is not supported by this plugin version");
    // Inversion: a missing file is "no events catalog".
    const e = lintArmed([[FILE, `track("a.b.c", {});`]], { eventsCatalog: join(d, "missing.json") });
    expect(e.inert.get("known-event")).toContain("no events catalog");
  });

  it("re-reads a catalog file that was regenerated (mtime / size), as an editor server needs", () => {
    const d = tmp();
    const path = join(d, "events.json");
    const write = (names, when) => {
      writeFileSync(path, JSON.stringify({ schema: 1, events: names.map((name) => ({ name, kind: "event" })) }));
      utimesSync(path, when, when);
    };
    write(["a.b.c"], new Date(2026, 0, 1));
    expect(loadEventsCatalog({ eventsCatalog: path }).isKnown("a.b.new")).toBe(false);
    write(["a.b.c", "a.b.new"], new Date(2026, 0, 2));
    expect(loadEventsCatalog({ eventsCatalog: path }).isKnown("a.b.new")).toBe(true);
    // Unchanged file → the same catalog object (cached).
    expect(loadEventsCatalog({ eventsCatalog: path })).toBe(loadEventsCatalog({ eventsCatalog: path }));
  });
});
