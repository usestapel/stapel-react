// known-event over the app projection `stapel-events gen` writes
// ({ schema: 1, events: [...] }) and at the interaction seam's call sites.
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import rule from "../rules/known-event.js";
import { loadEventsCatalog, normalizeEventsDoc } from "../lib/data.js";
import { tsxTester } from "./helpers.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const APP = join(HERE, "fixtures", "events-app");
const CATALOG = join(APP, "events.json");
const FILE = join(APP, "src", "Screen.tsx");
const settings = { stapel: { eventsCatalog: CATALOG } };
const IX = "const ix = useInteraction();\n";
const at = (code) => ({ code, filename: FILE, settings });

describe("known-event: the app projection", () => {
  it("reads the generator's real shape, kinds and declaring files", () => {
    const catalog = loadEventsCatalog(settings.stapel);
    expect(catalog.loaded).toBe(true);
    expect(catalog.isKnown("appeals.list.item.opened")).toBe(true);
    expect(catalog.kindOf("appeals.detail.status.shown")).toBe("mark");
    expect(catalog.kindOf("appeals.list.item.opened")).toBe("event");
    expect([...catalog.files]).toEqual([join(APP, "src", "events.ts")]);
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
      at(IX + `import { appealOpened } from "./events";\nconst x = <B {...ix(appealOpened, { onClick: go })} />;`),
      at(IX + `import { appealOpened, listScrolled } from "./events.js";\nconst h = ix.handlers(appealOpened, { onSwipedLeft: go }); const s = ix.scroll(listScrolled);`),
      at(IX + `import { rowOpened, appealStatus } from "./barrel";\nconst x = <B {...ix(rowOpened, { onClick: go })} />; const m = ix.mark(appealStatus);`),
      at(IX + `import draft from "./events";\nconst f = ix.field(draft, { onChange });`),
      at(IX + `import * as ev from "./events";\nconst x = <B {...ix(ev.appealOpened, { onClick: go })} />; const t = ix.flow(ev.appealStatus, { onClick: go });`),
      // A same-file declaration that is in the catalog.
      at(IX + `const opened = defineEvent({ name: "appeals.list.item.opened", description: "x" });\nconst x = <B {...ix(opened, { onClick: go })} />;`),
      // A mark where a mark belongs.
      at(IX + `import { appealStatus } from "./events";\nconst u = ix.untracked(appealStatus, "typing", { onChange });`),
      // Not resolvable: an alias import, a computed member, a call result → skipped.
      at(IX + `import { appealOpened } from "@/events";\nconst x = <B {...ix(appealOpened, { onClick: go })} />;`),
      at(IX + `const x = <B {...ix(pick(), { onClick: go })} />;`),
      // A local function named ix is not the seam.
      at(`const ix = (e, h) => h; const x = ix("appeals.nope.nope.nope", {});`),
    ],
    invalid: [
      // A same-file declaration missing from the catalog (stale or misspelled).
      {
        ...at(IX + `const opened = defineEvent({ name: "appeals.list.item.opend", description: "x" });\nconst x = <B {...ix(opened, { onClick: go })} />;`),
        errors: [{ messageId: "unknownEvent", data: { name: "appeals.list.item.opend" } }],
      },
      // An imported object that was never declared (shaped like one, not projected).
      {
        ...at(IX + `import { fakeOpened } from "./handBuilt";\nconst x = <B {...ix(fakeOpened, { onClick: go })} />;`),
        errors: [{ messageId: "unknownEvent", data: { name: "appeals.list.fake.opened" } }],
      },
      // A mark where an event is needed: ix(…), ix.scroll, track, tracked.
      {
        ...at(IX + `import { appealStatus } from "./events";\nconst x = <B {...ix(appealStatus, { onClick: go })} />;`),
        errors: [{ messageId: "markAsEvent", data: { name: "appeals.detail.status.shown", site: "ix(…)" } }],
      },
      {
        ...at(IX + `import * as ev from "./barrel";\nconst s = ix.scroll(ev.appealStatus);`),
        errors: [{ messageId: "markAsEvent" }],
      },
      {
        ...at(`import { appealStatus } from "./events";\ntracked(appealStatus, {}, go);`),
        errors: [{ messageId: "markAsEvent", data: { name: "appeals.detail.status.shown", site: "tracked(…)" } }],
      },
      // A string literal not in the app catalog.
      {
        ...at(`track("appeals.list.item.closed", {});`),
        errors: [{ messageId: "unknownEvent", data: { name: "appeals.list.item.closed" } }],
      },
      // A same-file mark declaration missing from the catalog at ix.mark.
      {
        ...at(IX + `const chip = defineMark({ name: "appeals.detail.chip.shown", description: "x" });\nconst m = ix.mark(chip);`),
        errors: [{ messageId: "unknownEvent", data: { name: "appeals.detail.chip.shown" } }],
      },
    ],
  });
});
