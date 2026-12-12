// Spawns managed processes through the platform adapter, which uses
// node:child_process directly: process management requires long-lived streaming
// processes with stdin/stdout piping and platform-specific process trees, which
// pi.exec() does not support.
import type { ChildProcess } from "node:child_process";

import { getPlatform } from "../platform";
import type { ShellPreference } from "../platform/types";

export {
  defaultKnownShellPaths,
  resolveShellExecutable,
} from "../platform/shell-paths";

/**
 * Start `command` in `cwd` through the platform shell.
 *
 * POSIX: `bash -lc <command>` in a detached process group.
 * Windows: Git Bash / pwsh / PowerShell / cmd, with the shell resolved from
 * `configuredShell`, `shellKind`, or discovery, in that order.
 */
export function spawnCommand(
  command: string,
  cwd: string,
  configuredShell?: string,
  env: NodeJS.ProcessEnv = process.env,
  shellKind?: ShellPreference,
): ChildProcess {
  return getPlatform().spawn(command, {
    cwd,
    env,
    shellPath: configuredShell,
    shellKind,
  });
}
