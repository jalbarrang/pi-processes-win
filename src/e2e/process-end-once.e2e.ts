import { expect } from "vitest";
import { ProcessManager } from "../facade/process-manager";
import { test } from "./fixtures";
import { collectEvents, waitForEnd } from "./utils";

test("emits process_ended once for a process that exits on its own", async ({
  cwd,
}) => {
  await using manager = new ProcessManager();
  const events = collectEvents(manager);

  const info = await manager.start("short-lived", "sleep 0.2; echo done", cwd);

  await waitForEnd(manager, info.id);

  await new Promise((resolve) => setTimeout(resolve, 6000));

  const ended = events.filter(
    (event) => event.type === "process_ended" && event.info.id === info.id,
  );

  expect(ended).toHaveLength(1);
}, 15000);
