import type { ChildProcess } from "node:child_process";

import type { ProcessSignalInfo } from "../types";

/** Shell families the manager knows how to launch commands with. */
export const SHELL_KINDS = ["bash", "pwsh", "powershell", "cmd"] as const;

export type ShellKind = (typeof SHELL_KINDS)[number];

/**
 * A resolved shell plus the argv needed to run one command string through it.
 * `argv` is everything before the command, so the full spawn is
 * `spawn(executable, [...argv, command], ...)`.
 */
export interface ShellSpec {
  kind: ShellKind;
  executable: string;
  argv: string[];
}

/** Preference for which shell family to prefer on this machine. */
export type ShellPreference = ShellKind | "auto";

export interface ResolveShellOptions {
  /** Absolute executable from settings; wins over every discovery step. */
  configuredShellPath?: string | undefined;
  preference?: ShellPreference | undefined;
  env?: NodeJS.ProcessEnv;
}

export interface SpawnOptions {
  cwd: string;
  env: NodeJS.ProcessEnv;
  shellPath?: string | undefined;
  shellKind?: ShellPreference | undefined;
}

/** How a managed process ended, in platform-neutral terms. */
export interface ExitDescription {
  /** `signal` means "we (or the OS) terminated it" rather than a clean exit. */
  reason: "exit" | "signal";
  success: boolean;
  signal: ProcessSignalInfo | null;
  /**
   * Human-readable detail for OS-specific terminations that carry no signal,
   * such as Windows `0xC000013A` (STATUS_CONTROL_C_EXIT). Null when the exit
   * code needs no explanation.
   */
  note: string | null;
}

/**
 * The whole platform surface the process manager needs. Everything else in the
 * manager is platform-neutral.
 */
export interface ProcessPlatform {
  readonly id: "posix" | "win32";

  resolveShell(options: ResolveShellOptions): ShellSpec;

  spawn(command: string, options: SpawnOptions): ChildProcess;

  /** Cheap liveness probe. Never throws. */
  isAlive(pid: number): boolean;

  /**
   * Terminate a process and everything it spawned, synchronously. Used by both
   * the interactive kill path and shutdown cleanup.
   */
  killTree(pid: number, signal: NodeJS.Signals): void;

  describeExit(
    code: number | null,
    signal: NodeJS.Signals | null,
  ): ExitDescription;
}
