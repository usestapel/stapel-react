import { join } from "node:path";
import { defineConfig } from "vitest/config";

// Point the suite at another antd install (an unpacked `node_modules/antd`)
// to measure a version before adopting it.
const antdDir = process.env.STAPEL_ANTD_DIR;

export default defineConfig({
  test: {
    testTimeout: 30_000,
    hookTimeout: 30_000,
    projects: [
      {
        extends: true,
        resolve: {
          alias: antdDir ? [{ find: /^antd$/, replacement: join(antdDir, "lib/index.js") }] : [],
        },
        test: { name: "antd", environment: "node", include: ["test/**/*.test.{ts,tsx}"] },
      },
      {
        // The palette gate again, on the antd a scaffolded project starts with.
        extends: true,
        resolve: { alias: [{ find: /^antd$/, replacement: "antd-scaffold" }] },
        test: {
          name: "antd-scaffold",
          environment: "node",
          include: ["test/paletteContrast.test.ts"],
        },
      },
    ],
  },
});
