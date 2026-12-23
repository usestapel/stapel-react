/**
 * The palette gate must run on the scaffolder's antd as well. Read from the
 * config itself, so removing the project, its alias or the file fails here.
 */
import { describe, expect, it } from "vitest";
import config from "../vitest.config.js";

describe("vitest projects", () => {
  it("run the palette gate on antd-scaffold", () => {
    const projects = (config.test?.projects ?? []).map((p) => JSON.stringify(p));
    const scaffold = projects.find((p) => p.includes('"name":"antd-scaffold"'));
    expect(scaffold).toContain('"replacement":"antd-scaffold"');
    expect(scaffold).toContain('"include":["test/paletteContrast.test.ts"]');
  });
});
