import { describe, expect, it } from "vitest";

import {
  bootstrapCommandEncoding,
  describeWindowsExit,
  win32Platform,
  windowsShellDiscovery,
} from "./win32";

describe("Windows shell resolution", () => {
  it("infers the shell kind from the executable name", () => {
    expect(
      windowsShellDiscovery.shellKindOf(
        "C:\\Program Files\\Git\\bin\\bash.exe",
      ),
    ).toBe("bash");
    expect(
      windowsShellDiscovery.shellKindOf(
        "C:\\Program Files\\PowerShell\\7\\pwsh.exe",
      ),
    ).toBe("pwsh");
    expect(
      windowsShellDiscovery.shellKindOf(
        "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe",
      ),
    ).toBe("powershell");
    expect(
      windowsShellDiscovery.shellKindOf("C:\\Windows\\System32\\cmd.exe"),
    ).toBe("cmd");
  });

  it("rejects a configured shellPath that does not exist", () => {
    expect(() =>
      win32Platform.resolveShell({
        configuredShellPath: "C:\\nope\\bash.exe",
        env: process.env,
      }),
    ).toThrow(/does not exist/);
  });

  it("fails loudly when a pinned shell is missing", () => {
    expect(() =>
      win32Platform.resolveShell({
        preference: "cmd",
        env: { SystemRoot: "C:\\definitely-missing" } as NodeJS.ProcessEnv,
      }),
    ).toThrow(/Requested shell "cmd" was not found/);
  });
});

describe("PowerShell UTF-8 bootstrap", () => {
  it("prepends the encoding bootstrap for pwsh and Windows PowerShell", () => {
    for (const kind of ["pwsh", "powershell"] as const) {
      const wrapped = bootstrapCommandEncoding({ kind }, "npm run dev");
      expect(wrapped).toContain(
        "[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)",
      );
      expect(wrapped.endsWith("npm run dev")).toBe(true);
    }
  });

  it("leaves bash commands untouched and sets the code page for cmd", () => {
    expect(bootstrapCommandEncoding({ kind: "bash" }, "npm run dev")).toBe(
      "npm run dev",
    );
    expect(bootstrapCommandEncoding({ kind: "cmd" }, "dir")).toBe(
      "chcp 65001>nul & dir",
    );
  });
});

describe("Windows exit classification", () => {
  it("marks a clean exit as success and keeps the reason exit", () => {
    expect(describeWindowsExit(0, null)).toEqual({
      reason: "exit",
      success: true,
      signal: null,
      note: null,
    });
  });

  it("explains STATUS_CONTROL_C_EXIT instead of reporting a fake signal", () => {
    // Node surfaces 0xC000013A as a signed int when a process dies from Ctrl+C.
    const description = describeWindowsExit(-1073741510, null);
    expect(description.reason).toBe("exit");
    expect(description.success).toBe(false);
    expect(description.signal).toBeNull();
    expect(description.note).toContain("Ctrl+C");
  });

  it("explains unknown 0xC000... crash codes in hex", () => {
    expect(describeWindowsExit(0xc0000017, null).note).toBe(
      "exit code 0xC0000017",
    );
  });

  it("flags a Node-reported signal as synthetic termination", () => {
    const description = describeWindowsExit(null, "SIGTERM");
    expect(description.reason).toBe("signal");
    expect(description.success).toBe(false);
    expect(description.signal).toEqual(
      expect.objectContaining({
        name: "SIGTERM",
        number: null,
        description: expect.stringContaining("TerminateProcess"),
      }),
    );
  });
});
