/** The suite must meet both ends of the antd range the package declares. */
import { describe, expect, it } from "vitest";
import { version } from "antd";
import pkg from "../package.json";

const { "antd-floor": floor, "antd-latest": latest } = pkg.devDependencies;

describe("the declared antd range", () => {
  it("starts at the antd the floor project runs on", () => {
    expect(`${floor.replace("npm:antd@", ">=")} <7`).toBe(pkg.peerDependencies.antd);
  });

  it("each project runs on its own antd", ({ task }) => {
    const expected: Record<string, string> = { "antd-floor": floor, "antd-latest": latest };
    const name = task.file.projectName ?? "";
    expect(["antd", "antd-floor", "antd-latest"]).toContain(name);
    if (name !== "antd") expect(`npm:antd@${version}`).toBe(expected[name]);
  });
});
