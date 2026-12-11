import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts", "src/**/*.test.ts"],
    environment: "node",
    // unit + guard + e2e smoke in one suite; the smoke test boots the full Hono
    // app in Node against in-memory adapters (better-sqlite3 / Map-KV) and a
    // stub registry backend — no workerd required (docs/ARCHITECTURE.md §7).
    testTimeout: 15000,
  },
});
