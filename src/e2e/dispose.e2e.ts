import { expect } from "vitest";

import { ProcessManager } from "../facade/process-manager";
import { test } from "./fixtures";

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

test("has no synchronous dispose, so cleanup cannot be skipped", async () => {
  const manager = new ProcessManager();

  expect(Symbol.dispose in manager).toBe(false);

  await manager.cleanup();
});

test("await using stops the process before the scope exits", async ({
  cwd,
  addScript,
}) => {
  addScript("wait-for-file.sh");
  let pid = 0;

  {
    await using manager = new ProcessManager();
    const info = await manager.start("scoped", "./wait-for-file.sh never", cwd);
    pid = info.pid;

    expect(isAlive(pid)).toBe(true);
  }

  expect(isAlive(pid)).toBe(false);
});
