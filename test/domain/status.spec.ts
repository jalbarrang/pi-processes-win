import { describe, expect, it } from "bun:test";
import {
  ProcessNotFoundError,
  ProcessNotRunningError,
} from "../../src/domain/process/errors";
import { asProcessId, isProcessId } from "../../src/domain/process/id";
import {
  isFinishedStatus,
  isLiveStatus,
  isTerminating,
  PROCESS_STATUSES,
} from "../../src/domain/process/status";

describe("process status", () => {
  it("treats a timed-out termination as live, because the tree may survive", () => {
    expect(isLiveStatus("terminate_timeout")).toBe(true);
  });

  it("separates finished from live statuses exhaustively", () => {
    for (const status of PROCESS_STATUSES) {
      expect(isLiveStatus(status)).toBe(!isFinishedStatus(status));
    }
  });

  it("reports terminating states", () => {
    expect(isTerminating("terminating")).toBe(true);
    expect(isTerminating("terminate_timeout")).toBe(true);
    expect(isTerminating("running")).toBe(false);
  });
});

describe("process ids", () => {
  it("accepts the id format the registry emits", () => {
    expect(isProcessId("proc_1a2b")).toBe(true);
    expect(String(asProcessId("proc_1a2b"))).toBe("proc_1a2b");
  });

  it("rejects ids from other namespaces", () => {
    expect(isProcessId("pid_1a2b")).toBe(false);
    expect(isProcessId("proc_")).toBe(false);
  });
});

describe("domain errors", () => {
  it("carries a tag and the id for the application layer", () => {
    const error = new ProcessNotFoundError("proc_1a2b");
    expect(error._tag).toBe("ProcessNotFound");
    expect(error.id).toBe("proc_1a2b");
    expect(error).toBeInstanceOf(Error);
    expect(error.message).toContain("proc_1a2b");
  });

  it("keeps classes distinguishable", () => {
    expect(new ProcessNotRunningError("proc_1")).not.toBeInstanceOf(
      ProcessNotFoundError,
    );
  });
});
