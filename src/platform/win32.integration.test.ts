import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { describe, expect, it } from "vitest";

import { win32Platform } from "./win32";

const onWindows = process.platform === "win32";

describe.skipIf(!onWindows)("win32 process lifecycle (integration)", () => {
  it("resolves Git Bash by absolute path, not `bash` on PATH", () => {
    // Regression guard: on a default Windows install `bash.exe` on PATH is the
    // legacy WSL launcher in System32, which cannot use a `C:\...` cwd.
    const shell = win32Platform.resolveShell({ env: process.env });
    expect(shell.executable.toLowerCase()).not.toContain("\\system32\\");
    expect(shell.executable).toMatch(/bash\.exe$/i);
  });
  it("spawns a hidden child, reports it alive, and tree-kills it", async () => {
    const script = `"${process.execPath}" -e "setInterval(()=>{},1000)"`;
    const child = win32Platform.spawn(script, {
      cwd: process.cwd(),
      env: process.env,
    });

    expect(child.pid).toBeTypeOf("number");
    const pid = child.pid as number;
    let exited = false;
    child.once("exit", () => {
      exited = true;
    });

    // Give the shell a moment to exec the child.
    await delay(700);
    expect(win32Platform.isAlive(pid)).toBe(true);

    win32Platform.killTree(pid, "SIGKILL");

    const deadline = Date.now() + 8000;
    while (win32Platform.isAlive(pid) && Date.now() < deadline) {
      await delay(100);
    }

    expect(win32Platform.isAlive(pid)).toBe(false);
    // PID death is immediate; Node's exit notification is a later loop turn.
    await Promise.race([once(child, "exit"), delay(5000)]);
    expect(exited).toBe(true);
  }, 20000);

  it("does not throw when killing an already-dead pid", async () => {
    const child = win32Platform.spawn(
      `"${process.execPath}" -e "process.exit(0)"`,
      { cwd: process.cwd(), env: process.env },
    );
    await delay(900);
    expect(() =>
      win32Platform.killTree(child.pid as number, "SIGKILL"),
    ).not.toThrow();
  }, 20000);
});
