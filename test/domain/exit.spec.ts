import { describe, expect, it } from "bun:test";

import { classifyExit, formatSignalInfo } from "../../src/domain/process/exit";

describe("classifyExit", () => {
  it("treats a zero exit as success with no signal", () => {
    expect(classifyExit(0, null, "posix")).toEqual({
      reason: "exit",
      success: true,
      signal: null,
      note: null,
    });
  });

  it("maps a POSIX signal to its number and description", () => {
    const result = classifyExit(null, "SIGTERM", "posix");
    expect(result.reason).toBe("signal");
    expect(result.success).toBe(false);
    expect(result.signal).toEqual({
      name: "SIGTERM",
      number: 15,
      description: "termination request",
    });
  });

  it("marks Node-reported Windows signals as synthetic", () => {
    const result = classifyExit(null, "SIGTERM", "win32");
    expect(result.reason).toBe("signal");
    expect(result.signal?.number).toBeNull();
    expect(result.signal?.description).toContain("TerminateProcess");
  });

  it("explains a Windows Ctrl+C death instead of reporting a crash", () => {
    // 0xC000013A arrives through Node as a signed int32.
    const result = classifyExit(-1073741510, null, "win32");
    expect(result.reason).toBe("exit");
    expect(result.success).toBe(false);
    expect(result.signal).toBeNull();
    expect(result.note).toContain("Ctrl+C");
  });

  it("renders unknown Windows 0xC000... codes in hex", () => {
    expect(classifyExit(0xc0000017, null, "win32").note).toBe(
      "exit code 0xC0000017",
    );
  });

  it("does not invent a note for an ordinary Windows exit code", () => {
    expect(classifyExit(1, null, "win32").note).toBeNull();
    expect(classifyExit(1, null, "win32").success).toBe(false);
  });

  it("does not add Windows notes on posix", () => {
    expect(classifyExit(0xc0000017, null, "posix").note).toBeNull();
  });
});

describe("formatSignalInfo", () => {
  it("falls back to the signal name when unknown", () => {
    expect(formatSignalInfo("SIGUSR9", "posix")).toEqual({
      name: "SIGUSR9",
      number: null,
      description: "SIGUSR9",
    });
  });
});
