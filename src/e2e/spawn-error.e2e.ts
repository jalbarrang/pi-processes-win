import { join } from "node:path";

import { expect } from "vitest";
import { ProcessManager } from "../facade/process-manager";
import { test } from "./fixtures";
import { collectEvents } from "./utils";

test("captures async spawn error for a non-existent cwd without crashing", async ({
  cwd,
}) => {
  await using manager = new ProcessManager();
  const events = collectEvents(manager);

  const missingCwd = join(cwd, "does-not-exist");
  const info = await manager.start("missing-cwd", "true", missingCwd);

  await new Promise((r) => setImmediate(r));

  const ended = manager.get(info.id);
  expect(ended).toEqual(
    expect.objectContaining({
      status: "exited",
      success: false,
      exitCode: -1,
      endReason: "spawn_error",
    }),
  );
  expect(ended?.errorMessage).toMatch(/ENOENT/);

  const endedEvents = events.filter((e) => e.type === "process_ended");
  expect(endedEvents).toHaveLength(1);
});
