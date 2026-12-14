import { spawn } from "node:child_process";

import { describe, expect, it } from "vitest";

import { assignToSessionJob } from "./index";

const onWindows = process.platform === "win32";

describe.skipIf(!onWindows)("session job", () => {
  it("assigns a live child and rejects a pid that cannot be opened", async () => {
    const child = spawn(
      process.execPath,
      ["-e", "setInterval(() => {}, 1000)"],
      {
        stdio: "ignore",
        windowsHide: true,
      },
    );

    try {
      const pid = child.pid;
      expect(typeof pid).toBe("number");

      expect(assignToSessionJob(pid ?? 0)).toBe(true);
      expect(assignToSessionJob(2_147_483_647)).toBe(false);
    } finally {
      child.kill();
    }
  });

  it("ignores pids that are not positive integers", () => {
    expect(assignToSessionJob(0)).toBe(false);
    expect(assignToSessionJob(-5)).toBe(false);
    expect(assignToSessionJob(Number.NaN)).toBe(false);
  });
});
