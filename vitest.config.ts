import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    testTimeout: 60_000,
    // Two suites boot in-memory Postgres. Avoid concurrent WASM startup on laptops.
    fileParallelism: false,
    hookTimeout: 90_000,
  },
});
