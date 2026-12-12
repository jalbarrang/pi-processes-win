import type { ChildProcess } from "node:child_process";

import { spawn } from "node:child_process";

import { formatSignalInfo } from "../utils/signals";
import { defaultKnownShellPaths, resolveShellExecutable } from "./shell-paths";
import type {
  ExitDescription,
  ProcessPlatform,
  ResolveShellOptions,
  ShellSpec,
  SpawnOptions,
} from "./types";

export const posixPlatform: ProcessPlatform = {
  id: "posix",

  resolveShell(options: ResolveShellOptions): ShellSpec {
    const executable = resolveShellExecutable({
      configuredShell: options.configuredShellPath,
      knownPaths: defaultKnownShellPaths(options.env ?? process.env),
    });
    return { kind: "bash", executable, argv: ["-lc"] };
  },

  spawn(command: string, options: SpawnOptions): ChildProcess {
    const shell = this.resolveShell({
      configuredShellPath: options.shellPath,
      env: options.env,
    });
    return spawn(shell.executable, [...shell.argv, command], {
      cwd: options.cwd,
      env: options.env,
      stdio: ["pipe", "pipe", "pipe"],

      detached: true,
    });
  },

  isAlive(pgid: number): boolean {
    if (!Number.isInteger(pgid) || pgid <= 0) return false;
    try {
      process.kill(-pgid, 0);
      return true;
    } catch (error) {
      const err = error as NodeJS.ErrnoException;

      return err.code === "EPERM";
    }
  },

  killTree(pgid: number, signal: NodeJS.Signals): void {
    if (!Number.isInteger(pgid) || pgid <= 0) {
      throw new RangeError("Process group ID must be a positive integer");
    }
    process.kill(-pgid, signal);
  },

  describeExit(
    code: number | null,
    signal: NodeJS.Signals | null,
  ): ExitDescription {
    if (signal) {
      return {
        reason: "signal",
        success: false,
        signal: formatSignalInfo(signal),
        note: null,
      };
    }
    return {
      reason: "exit",
      success: code === 0,
      signal: null,
      note: null,
    };
  },
};
