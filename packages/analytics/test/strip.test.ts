import { describe, expect, it } from "vitest";
import { stapelStrip, stripDeclarations, stripWithMap } from "../bin/vite-strip.mjs";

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

  it("blanks the description inside prop.optional(…)", async () => {
    const src = `import { defineEvent, prop } from "@stapel/analytics";
export const dropped = defineEvent({
  name: "board.card.dropped",
  description: "A card was dropped",
  props: { to: prop.optional(prop.oneOf(["a", "b"], "Target column when dropped on one")) },
});`;
    const out = (await stripDeclarations(src, "src/board.ts")) ?? "";
    expect(out).toContain('prop.optional(prop.oneOf(["a", "b"], ""))');
    expect(out).not.toContain("Target column");
  });

  it("is a no-op while test ids are on, for node_modules, and for files without declarations", async () => {
    const on = stapelStrip({ testIds: true });
    expect(await on.transform(SRC, "/app/src/events.ts")).toBeNull();
    const off = stapelStrip({ testIds: false });
    expect(await off.transform(SRC, "/app/node_modules/x/events.ts")).toBeNull();
    expect(await off.transform("export const a = 1;", "/app/src/a.ts")).toBeNull();
    expect((await off.transform(SRC, "/app/src/events.ts"))?.code).not.toContain("Status chip");
  });

  it("the rewrite carries a character-exact source map", async () => {
    const result = await stripWithMap(SRC, "src/events.ts");
    if (result === null) throw new Error("nothing stripped");
    const lines = decode(result.map.mappings);
    const origin = (needle: string, inOut: string, srcIndex: number): void => {
      const out = position(result.code, result.code.indexOf(needle) + needle.indexOf(inOut));
      const src = position(SRC, srcIndex);
      const segment = lines[out.line]?.find((s) => s[0] === out.col);
      expect(segment?.slice(2)).toEqual([src.line, src.col]);
    };
    // After a blanked literal on the same line: the closing ") },".
    origin('"") },', ") },", SRC.indexOf('time") },') + 'time"'.length);
    // A later, untouched line keeps its own position.
    origin("export const status", "export const status", SRC.indexOf("export const status"));
    // The blanked literal maps to the original literal's start.
    origin('description: ""', '""', SRC.indexOf('"An appeal row'));
  });
});

function position(text: string, index: number): { line: number; col: number } {
  const before = text.slice(0, index).split("\n");
  return { line: before.length - 1, col: (before[before.length - 1] ?? "").length };
}

/** Decode VLQ mappings into absolute [genCol, source, line, col] segments per line. */
function decode(mappings: string): number[][][] {
  const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const state = [0, 0, 0, 0];
  return mappings.split(";").map((line) => {
    state[0] = 0;
    return line === ""
      ? []
      : line.split(",").map((seg) => {
          const values: number[] = [];
          let shift = 0;
          let value = 0;
          for (const ch of seg) {
            const digit = B64.indexOf(ch);
            value += (digit & 31) << shift;
            if (digit & 32) shift += 5;
            else {
              values.push(value & 1 ? -(value >> 1) : value >> 1);
              value = 0;
              shift = 0;
            }
          }
          return values.map((v, i) => (state[i] = (state[i] ?? 0) + v));
        });
  });
}
