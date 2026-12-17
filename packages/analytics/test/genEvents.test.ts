import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
// The extractor behind the `stapel-events` bin and the monorepo's gen:events,
// tested here so the static extraction, the flows.json projection and the
// app projection have unit coverage beyond the drift gates.
import {
  appEventsJson,
  extractDeclarations,
  nameProblems,
  NAME_RE,
  extractDefinedEvents,
  flowFunnels,
  manifestEvents,
  buildEventsJson,
  FLOW_PHASES,
} from "../bin/events-lib.mjs";

const here = dirname(fileURLToPath(import.meta.url));

const SRC = `
import { defineEvent, prop } from "@stapel/analytics";

export const planSelected = defineEvent({
  name: "pricing.plan.selected",
  description: "User picked a plan",
  props: {
    plan: prop.oneOf(["free", "pro", "team"], "Plan code"),
    seats: prop.number("Seat count"),
    trial: prop.boolean("Was on trial"),
    source: prop.string("Entry point"),
  },
  flow: "billing.checkout",
});

// no-prop event
export const appOpened = defineEvent({
  name: "app.opened",
  description: "Shell mounted",
});
`;

describe("extractDefinedEvents (TypeScript AST)", () => {
  const events = extractDefinedEvents(SRC, "src/analytics/events.ts");

  it("finds every defineEvent, sorted by name, with source location", () => {
    expect(events.map((e) => e.name)).toEqual([
      "app.opened",
      "pricing.plan.selected",
    ]);
    const opened = events.find((e) => e.name === "app.opened");
    expect(opened?.source.file).toBe("src/analytics/events.ts");
    expect(opened?.source.line).toBeGreaterThan(0);
  });

  it("captures per-prop type, description, oneOf options, and the flow link", () => {
    const plan = events.find((e) => e.name === "pricing.plan.selected");
    expect(plan?.flow).toBe("billing.checkout");
    expect(plan?.description).toBe("User picked a plan");
    expect(plan?.props).toEqual({
      plan: { type: "string", description: "Plan code", options: ["free", "pro", "team"] },
      seats: { type: "number", description: "Seat count" },
      trial: { type: "boolean", description: "Was on trial" },
      source: { type: "string", description: "Entry point" },
    });
  });

  it("projects prop.optional(…) as the inner spec with optional: true; absent means required", () => {
    const src = `import { defineEvent, prop } from "@stapel/analytics";
export const dropped = defineEvent({
  name: "board.card.dropped",
  description: "A card was dropped",
  props: {
    to: prop.optional(prop.id("Target column id")),
    lane: prop.optional(prop.oneOf(["a", "b"], "Lane")),
    count: prop.number("Cards moved"),
  },
});`;
    const [dropped] = extractDefinedEvents(src, "src/board.ts");
    expect(dropped?.props).toEqual({
      to: { type: "string", description: "Target column id", pattern: "^[A-Za-z0-9_-]{1,64}$", optional: true },
      lane: { type: "string", description: "Lane", options: ["a", "b"], optional: true },
      count: { type: "number", description: "Cards moved" },
    });
    // Not literal: nested optional, or optional of a non-builder.
    for (const bad of ["prop.optional(prop.optional(prop.id(\"x\")))", "prop.optional(spec)"]) {
      const out = extractDeclarations(
        `import { defineEvent, prop } from "@stapel/analytics";
defineEvent({ name: "a.b.c", description: "d", props: { x: ${bad} } });`,
        "src/x.ts"
      );
      expect(out.problems.map((p) => p.message).join("\n"), bad).toMatch(/must be an object literal of prop/);
    }
  });

  it("defaults props to {} and omits flow when absent", () => {
    const opened = events.find((e) => e.name === "app.opened");
    expect(opened?.props).toEqual({});
    expect(opened && "flow" in opened).toBe(false);
  });

  it("ignores defineEvent with a non-literal argument (uncaptured, not crashed)", () => {
    const dyn = `const spec = {}; defineEvent(spec);`;
    expect(extractDefinedEvents(dyn, "x.ts")).toEqual([]);
  });
});

describe("flowFunnels (flows.json projection)", () => {
  const flows = [
    {
      id: "auth.passwordless_login",
      titleKey: "flow.auth.passwordless_login.title",
      descriptionKey: "flow.auth.passwordless_login.description",
      steps: [
        { order: 0, kind: "human", noteKey: "n0" },
        { order: 1, kind: "http", noteKey: "n1" },
      ],
    },
  ];

  it("projects one funnel per flow with a phase prop over the closed phase set", () => {
    const funnels = flowFunnels(flows);
    expect(funnels).toHaveLength(1);
    const f = funnels[0];
    expect(f.event).toBe("flow.auth.passwordless_login.<step>");
    expect(f.props.phase.options).toEqual(FLOW_PHASES);
    expect(f.steps).toHaveLength(2);
    expect(f.source).toBe("flows.json");
  });
});

describe("manifestEvents (compact manifest section)", () => {
  it("renders oneOf props as type(a|b) and counts funnel steps", () => {
    const eventsJson = buildEventsJson({
      pkg: { name: "@stapel/x", version: "1.0.0" },
      defined: extractDefinedEvents(SRC, "src/analytics/events.ts"),
      funnels: flowFunnels([
        { id: "f", titleKey: "t", descriptionKey: "d", steps: [{ order: 0, kind: "human", noteKey: "n" }] },
      ]),
    });
    const m = manifestEvents(eventsJson);
    const plan = m.defined.find((e) => e.name === "pricing.plan.selected");
    expect(plan?.props.plan).toBe("string(free|pro|team)");
    expect(plan?.props.seats).toBe("number");
    expect(plan?.flow).toBe("billing.checkout");
    expect(m.flows[0]).toEqual({ flow: "f", event: "flow.f.<step>", steps: 1 });
  });
});

describe("marks and non-literal declarations", () => {
  const MARKS = `
import { defineEvent, defineMark, prop } from "@stapel/analytics";
export const status = defineMark({ name: "appeals.detail.status", description: "Status chip" });
export const opened = defineEvent({
  name: "appeals.list.item.opened",
  description: "Opened",
  props: { state: prop.oneOf(["new", "done"], "State") },
});
`;

  it("extracts marks with kind mark and events with kind event", () => {
    const { declarations, problems } = extractDeclarations(MARKS, "src/events.ts");
    expect(problems).toEqual([]);
    expect(declarations.map((d) => [d.name, d.kind])).toEqual([
      ["appeals.detail.status", "mark"],
      ["appeals.list.item.opened", "event"],
    ]);
    expect(declarations[0]?.props).toEqual({});
  });

  it.each([
    ["a variable argument", "const spec = {}; defineEvent(spec);"],
    ["a computed name", 'const n = "a.b.c"; defineEvent({ name: n, description: "d" });'],
    ["a template with substitutions", 'const x = "b"; defineMark({ name: `a.${x}.c`, description: "d" });'],
    ["a spread", 'const base = {}; defineEvent({ ...base, name: "a.b.c", description: "d" });'],
    ["a non-literal prop description", 'const d = "x"; defineEvent({ name: "a.b.c", description: "d", props: { p: prop.string(d) } });'],
    ["props on a mark", 'defineMark({ name: "a.b.c", description: "d", props: {} });'],
  ])("reports %s as a problem", (_label, src) => {
    const { declarations, problems } = extractDeclarations(src, "src/x.ts");
    expect(declarations).toEqual([]);
    expect(problems).toHaveLength(1);
    expect(problems[0]?.file).toBe("src/x.ts");
  });

  it("names: grammar, duplicates, and mark/event collisions", () => {
    const src = `
defineEvent({ name: "app.opened", description: "two segments" });
defineEvent({ name: "a.b.c", description: "d" });
defineMark({ name: "a.b.c", description: "same name as an event" });
`;
    const problems = nameProblems(extractDeclarations(src, "src/x.ts").declarations);
    expect(problems.map((p) => p.message)).toEqual([
      expect.stringContaining("is already declared"),
      expect.stringContaining('"app.opened" does not match'),
    ]);
    expect(NAME_RE.test("appeals.list.item.opened")).toBe(true);
    expect(NAME_RE.test("a.b.c.d.e.f.g")).toBe(false);
  });

  it("manifest entries carry kind", () => {
    const m = manifestEvents(
      buildEventsJson({
        pkg: { name: "@stapel/x", version: "1.0.0" },
        defined: extractDefinedEvents(MARKS, "src/events.ts"),
        funnels: [],
      })
    );
    expect(m.defined.map((e: { kind: string }) => e.kind)).toEqual(["mark", "event"]);
  });

  it("app projection: { schema: 1, events: [{ name, description, props, kind, flow?, file }] } sorted by name", () => {
    const json = appEventsJson(extractDeclarations(MARKS, "src/events.ts").declarations);
    expect(json).toEqual({
      schema: 1,
      events: [
        { name: "appeals.detail.status", description: "Status chip", props: {}, kind: "mark", file: "src/events.ts" },
        {
          name: "appeals.list.item.opened",
          description: "Opened",
          props: { state: { type: "string", description: "State", options: ["new", "done"] } },
          kind: "event",
          file: "src/events.ts",
        },
      ],
    });
  });
});

describe("M4: the extractor fails closed", () => {
  const names = (src: string, file = "src/x.ts"): string[] =>
    extractDeclarations(src, file).declarations.map((d) => d.name);
  const problems = (src: string, file = "src/x.ts"): string[] =>
    extractDeclarations(src, file).problems.map((p) => p.message);

  it("an aliased import is resolved", () => {
    const src = `import { defineEvent as de } from "@stapel/analytics";
de({ name: "a.b.aliased", description: "d" });`;
    expect(names(src)).toEqual(["a.b.aliased"]);
  });

  it("a namespace import is resolved", () => {
    const src = `import * as A from "@stapel/analytics";
A.defineMark({ name: "a.b.ns", description: "d" });`;
    expect(names(src)).toEqual(["a.b.ns"]);
  });

  it.each([
    ["assigned to another name", `import { defineEvent } from "@stapel/analytics"; const de = defineEvent;`],
    ["passed to a helper", `import { defineEvent } from "@stapel/analytics"; register(defineEvent);`],
    ["a namespace member passed on", `import * as A from "@stapel/analytics"; wrap(A.defineEvent);`],
    ["an alias passed on", `import { defineMark as dm } from "@stapel/analytics"; const x = [dm];`],
  ])("a declarer %s is a problem", (_label, src) => {
    expect(problems(src)).toEqual([expect.stringContaining("must be called directly")]);
  });

  it.each([
    ["a renamed re-export from the package", `export { defineEvent as reExported } from "@stapel/analytics";`],
    ["a renamed re-export of a mark declarer", `export { defineMark as tag } from "@stapel/analytics";`],
    ["an imported alias exported as is", `import { defineEvent as de } from "@stapel/analytics";\nexport { de };`],
    ["a declarer exported under another name", `import { defineEvent } from "@stapel/analytics";\nexport { defineEvent as track };`],
  ])("%s is a problem (a barrel would hide every declaration behind it)", (_label, src) => {
    expect(problems(src)).toEqual([expect.stringContaining("re-exported as")]);
  });

  it("a re-export under the declarer's own name is resolved, not a problem", () => {
    expect(problems(`export { defineEvent, defineMark } from "@stapel/analytics";`)).toEqual([]);
    expect(problems(`import { defineEvent as de } from "@stapel/analytics";\nexport { de as defineEvent };`)).toEqual([]);
  });

  it("a wrapping helper with a parameter for the name is a problem", () => {
    const src = `import { defineEvent } from "@stapel/analytics";
export function myEvent(name: string) { return defineEvent({ name, description: "d" }); }`;
    expect(problems(src)).toHaveLength(1);
  });

  it.each([["x.js"], ["x.jsx"], ["x.mjs"]])("%s files are read", (file) => {
    const src = `import { defineEvent } from "@stapel/analytics";
export const e = defineEvent({ name: "a.b.js", description: "d" });
export const C = () => <button />;`;
    expect(names(file.endsWith("x") ? src : src.split("\n").slice(0, 2).join("\n"), file)).toEqual([
      "a.b.js",
    ]);
  });

  it("as const and satisfies are unwrapped, not false positives", () => {
    const src = `import { defineEvent, prop } from "@stapel/analytics";
defineEvent({ name: "a.b.c" as const, description: "d", props: { s: prop.oneOf(["x", "y"] as const, "S") } } as const);
defineEvent({ name: "a.b.d", description: "d" } satisfies object);`;
    expect(problems(src)).toEqual([]);
    expect(names(src)).toEqual(["a.b.c", "a.b.d"]);
  });

  it("prop.id projects a pattern; a prop named kind is reserved", () => {
    const ok = extractDeclarations(
      `defineEvent({ name: "a.b.c", description: "d", props: { to: prop.id("Target") } });`,
      "x.ts"
    ).declarations[0];
    expect(ok?.props).toEqual({ to: { type: "string", description: "Target", pattern: "^[A-Za-z0-9_-]{1,64}$" } });
    expect(problems(`defineEvent({ name: "a.b.c", description: "d", props: { kind: prop.id("K") } });`)).toEqual([
      expect.stringContaining('"kind" is reserved'),
    ]);
  });
});

describe("(g) stapel-events bin", () => {
  const bin = resolve(here, "../bin/stapel-events.mjs");
  let dir = "";
  const runBin = (...args: string[]): { code: number; err: string } => {
    try {
      execFileSync(process.execPath, [bin, ...args], { cwd: dir, stdio: "pipe" });
      return { code: 0, err: "" };
    } catch (error) {
      const e = error as { status: number; stderr: Buffer };
      return { code: e.status, err: String(e.stderr) };
    }
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "stapel-events-"));
    mkdirSync(join(dir, "src", "feature"), { recursive: true });
    writeFileSync(
      join(dir, "src", "feature", "events.ts"),
      `import { defineEvent, defineMark } from "@stapel/analytics";
export const opened = defineEvent({ name: "appeals.list.item.opened", description: "Opened" });
export const status = defineMark({ name: "appeals.detail.status", description: "Status" });
`
    );
    writeFileSync(join(dir, "src", "feature", "events.test.ts"), `defineEvent(notLiteral);`);
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("gen writes the projection; --check passes on it", () => {
    expect(runBin("gen").code).toBe(0);
    const json = JSON.parse(readFileSync(join(dir, "events.json"), "utf8")) as {
      events: { name: string; kind: string; file: string }[];
    };
    expect(json.events.map((e) => [e.name, e.kind, e.file])).toEqual([
      ["appeals.detail.status", "mark", "src/feature/events.ts"],
      ["appeals.list.item.opened", "event", "src/feature/events.ts"],
    ]);
    expect(runBin("--check").code).toBe(0);
  });

  it("--check fails on a hand-edited events.json", () => {
    runBin("gen");
    const path = join(dir, "events.json");
    writeFileSync(path, readFileSync(path, "utf8").replace('"Opened"', '"Opened by hand"'));
    const result = runBin("--check");
    expect(result.code).toBe(1);
    expect(result.err).toContain("is not the projection");
  });

  it("--check (and gen) fail on a non-literal declaration", () => {
    runBin("gen");
    writeFileSync(
      join(dir, "src", "feature", "dynamic.ts"),
      `const name = "appeals.list.row.swiped";\nexport const swiped = defineEvent({ name, description: "Swiped" });\n`
    );
    const check = runBin("--check");
    expect(check.code).toBe(1);
    expect(check.err).toContain("src/feature/dynamic.ts:2: defineEvent:");
    expect(runBin("gen").code).toBe(1);
  });

  it("paths are relative to the output file: --check from another directory agrees", () => {
    mkdirSync(join(dir, "gen"), { recursive: true });
    expect(runBin("gen", "--out", "gen/events.json").code).toBe(0);
    const json = JSON.parse(readFileSync(join(dir, "gen", "events.json"), "utf8")) as {
      schema: number;
      events: { file: string; line?: number }[];
    };
    expect(json.schema).toBe(1);
    expect(json.events[0]?.file).toBe("../src/feature/events.ts");
    expect(json.events[0] && "line" in json.events[0]).toBe(false);
    const cwd = dir;
    dir = join(cwd, "src");
    try {
      expect(runBin("--check", "--src", ".", "--out", "../gen/events.json").code).toBe(0);
    } finally {
      dir = cwd;
    }
  });

  it("an aliased declaration in a .jsx file is projected, not skipped", () => {
    writeFileSync(
      join(dir, "src", "feature", "view.jsx"),
      `import { defineMark as dm } from "@stapel/analytics";\nexport const m = dm({ name: "appeals.view.title", description: "Title" });\nexport const V = () => <h1 />;\n`
    );
    expect(runBin("gen").code).toBe(0);
    const json = JSON.parse(readFileSync(join(dir, "events.json"), "utf8")) as { events: { name: string }[] };
    expect(json.events.map((e) => e.name)).toContain("appeals.view.title");
  });

  it("a local barrel that renames a declarer fails the check instead of hiding its declarations", () => {
    expect(runBin("gen").code).toBe(0);
    writeFileSync(
      join(dir, "src", "feature", "barrel.ts"),
      `export { defineEvent as reExported } from "@stapel/analytics";\n`
    );
    writeFileSync(
      join(dir, "src", "feature", "more.ts"),
      `import { reExported } from "./barrel";\nexport const hidden = reExported({ name: "appeals.list.row.hidden", description: "Hidden" });\n`
    );
    const check = runBin("--check");
    expect(check.code).toBe(1);
    expect(check.err).toContain("src/feature/barrel.ts:1: defineEvent re-exported as reExported");
  });

  it("zero files checked is a usage failure, not a pass", () => {
    const result = runBin("--check", "--src", "nowhere");
    expect(result.code).toBe(2);
    expect(result.err).toContain("checked 0 files");
  });
});
