import { describe, expect, it } from "vitest";
import { stapelStrip, stripDeclarations } from "../bin/vite-strip.mjs";

const SRC = `import { defineEvent as de, defineMark, prop } from "@stapel/analytics";
export const opened = de({
  name: "appeals.list.item.opened",
  description: "An appeal row was opened from the queue",
  props: { state: prop.oneOf(["new", "done"], "Appeal state at the time") },
});
export const status = defineMark({ name: "appeals.detail.status", description: "Status chip" });
`;

describe("stapelStrip: declaration metadata out of production bundles", () => {
  it("blanks event and prop descriptions and every string of a mark; keeps event names and options", async () => {
    const out = (await stripDeclarations(SRC, "src/events.ts")) ?? "";
    expect(out).toContain('"appeals.list.item.opened"');
    expect(out).toContain('["new", "done"]');
    expect(out).not.toContain("An appeal row was opened");
    expect(out).not.toContain("Appeal state at the time");
    expect(out).not.toContain("appeals.detail.status");
    expect(out).not.toContain("Status chip");
  });

  it("is a no-op while test ids are on, for node_modules, and for files without declarations", async () => {
    const on = stapelStrip({ testIds: true });
    expect(await on.transform(SRC, "/app/src/events.ts")).toBeNull();
    const off = stapelStrip({ testIds: false });
    expect(await off.transform(SRC, "/app/node_modules/x/events.ts")).toBeNull();
    expect(await off.transform("export const a = 1;", "/app/src/a.ts")).toBeNull();
    expect((await off.transform(SRC, "/app/src/events.ts"))?.code).not.toContain("Status chip");
  });
});
