import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

const evalsDir = fileURLToPath(new URL(".", import.meta.url));
const repoRoot = fileURLToPath(new URL("../..", import.meta.url));

const evalAgentDir = `${evalsDir}agent-dir`;

export default defineConfig({
  root: repoRoot,
  test: {
    include: ["tests/evals/**/*.eval.ts"],

    globalSetup: ["./tests/evals/global-setup.ts"],

    reporters: ["vitest-evals/reporter"],
    env: {
      PI_CODING_AGENT_DIR: evalAgentDir,

      PI_PROVIDER: process.env.PI_EVAL_PROVIDER ?? "aperture",
      PI_MODEL: process.env.PI_EVAL_MODEL ?? "syn:small:text",
    },

    testTimeout: 300_000,
    hookTimeout: 60_000,
    maxConcurrency: 1,
    fileParallelism: false,
    retry: 0,
  },
});
