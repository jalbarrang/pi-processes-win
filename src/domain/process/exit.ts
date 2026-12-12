/**
 * Domain: how a process ended, independent of the operating system.
 *
 * The platform adapter turns raw `(exitCode, signalCode)` pairs into this,
 * so the rest of the system never branches on Windows-vs-POSIX semantics.
 */

export const PROCESS_END_REASONS = [
  "exit",
  "signal",
  "spawn_error",
  "missing_pid",
  "kill_timeout",
  "lost",
] as const;

export type ProcessEndReason = (typeof PROCESS_END_REASONS)[number];

/** Platform identifier for exit classification. */
export type RuntimePlatform = "posix" | "win32";

export interface ProcessSignalInfo {
  name: string;
  /** POSIX signal number, or `null` when the platform has no signals. */
  number: number | null;
  description: string;
}

const SIGNAL_TABLE: Record<string, { number: number; description: string }> = {
  SIGINT: { number: 2, description: "interrupt" },
  SIGTERM: { number: 15, description: "termination request" },
  SIGKILL: { number: 9, description: "forced kill" },
  SIGHUP: { number: 1, description: "terminal hangup" },
  SIGQUIT: { number: 3, description: "quit" },
  SIGABRT: { number: 6, description: "abort" },
  SIGALRM: { number: 14, description: "alarm" },
};

/**
 * Windows exit codes that carry meaning. Node reports them as signed 32-bit
 * integers, so look them up through `code >>> 0`.
 */
const WINDOWS_EXIT_NOTES = new Map<number, string>([
  [0xc000013a, "interrupted (Ctrl+C / STATUS_CONTROL_C_EXIT)"],
  [0xc0000005, "access violation (0xC0000005)"],
  [0xc00000fd, "stack overflow (0xC00000FD)"],
  [0xc0000409, "fail-fast / stack buffer overrun (0xC0000409)"],
  [0xe0434352, "unhandled .NET exception (0xE0434352)"],
]);

export interface ExitClassification {
  reason: "exit" | "signal";
  success: boolean;
  signal: ProcessSignalInfo | null;
  /** Human-readable detail for OS-specific terminations, else `null`. */
  note: string | null;
}

export function formatSignalInfo(
  signal: string,
  platform: RuntimePlatform = "posix",
): ProcessSignalInfo {
  if (platform === "win32") {
    return {
      name: signal,
      number: null,
      description: `${signal} is synthetic on Windows: the process was terminated (TerminateProcess), not signalled`,
    };
  }
  const known = SIGNAL_TABLE[signal];
  return {
    name: signal,
    number: known?.number ?? null,
    description: known?.description ?? signal,
  };
}

/**
 * Classify how a process ended.
 *
 * POSIX reports a real signal; Windows reports a plain exit code (often `1`
 * after `taskkill`) and Node synthesizes a signal name only when it did the
 * killing itself.
 */
export function classifyExit(
  exitCode: number | null,
  signalCode: string | null,
  platform: RuntimePlatform,
): ExitClassification {
  if (signalCode !== null) {
    return {
      reason: "signal",
      success: false,
      signal: formatSignalInfo(signalCode, platform),
      note: null,
    };
  }

  if (exitCode === null) {
    return { reason: "exit", success: false, signal: null, note: null };
  }

  if (platform !== "win32") {
    return {
      reason: "exit",
      success: exitCode === 0,
      signal: null,
      note: null,
    };
  }

  const unsigned = exitCode >>> 0;
  const note =
    WINDOWS_EXIT_NOTES.get(unsigned) ??
    (unsigned >= 0xc0000000
      ? `exit code 0x${unsigned.toString(16).toUpperCase()}`
      : null);

  return { reason: "exit", success: exitCode === 0, signal: null, note };
}
