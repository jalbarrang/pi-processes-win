import { defineConfig } from "vitest/config";

/**
 * Integration tests spawn real processes on the host, so they must not run
 * under the memfs `node:fs` mock in `tests/setup-mocks.ts`.
 *
 * `pnpm test:windows` on Windows; skipped elsewhere by `describe.skipIf`.
 */
export default defineConfig({
  test: {
    include: ["src/**/*.integration.test.ts"],
    testTimeout: 30000,
    hookTimeout: 30000,
  },
});
