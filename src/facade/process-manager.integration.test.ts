import { describe, expect, it } from "vitest";

import { ProcessManager } from "./process-manager";

const onWindows = process.platform === "win32";

describe.skipIf(!onWindows)("ProcessManager Windows integration", () => {
  it("starts a real process, reports it, and kills the tree", async () => {
    await using manager = new ProcessManager();
    const info = await manager.start(
      "integration",
      `node -e "setInterval(() => {}, 1000)"`,
      process.cwd(),
    );

    expect(info.status).toBe("running");
    expect(info.pid).toBeGreaterThan(0);
    expect(manager.list()).toHaveLength(1);

    const result = await manager.kill(info.id);
    expect(result.ok).toBe(true);
    expect(["killed", "exited"]).toContain(result.info.status);
    expect(
      manager.list().filter((entry) => entry.status === "running"),
    ).toHaveLength(0);
  }, 30000);

  it("captures output written by the process", async () => {
    await using manager = new ProcessManager();
    const info = await manager.start(
      "output",
      `node -e "console.log('hello from the child'); setTimeout(() => process.exit(0), 50)"`,
      process.cwd(),
    );

    await new Promise((resolve) => setTimeout(resolve, 400));
    const output = manager.getOutput(info.id);

    expect(output?.stdout.join("\n")).toContain("hello from the child");
  }, 30000);
});
