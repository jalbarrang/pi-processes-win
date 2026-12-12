import type { ChildProcess } from "node:child_process";

import type { ProcessSignalInfo } from "../types";

export const SHELL_KINDS = ["bash", "pwsh", "powershell", "cmd"] as const;

export type ShellKind = (typeof SHELL_KINDS)[number];

export interface ShellSpec {
  kind: ShellKind;
  executable: string;
  argv: string[];
}

export type ShellPreference = ShellKind | "auto";

export interface ResolveShellOptions {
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

export interface ExitDescription {
  reason: "exit" | "signal";
  success: boolean;
  signal: ProcessSignalInfo | null;

  note: string | null;
}

export interface ProcessPlatform {
  readonly id: "posix" | "win32";

  resolveShell(options: ResolveShellOptions): ShellSpec;

  spawn(command: string, options: SpawnOptions): ChildProcess;

  isAlive(pid: number): boolean;

  killTree(pid: number, signal: NodeJS.Signals): void;

  describeExit(
    code: number | null,
    signal: NodeJS.Signals | null,
  ): ExitDescription;
}
