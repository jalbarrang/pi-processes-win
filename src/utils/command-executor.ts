import type { ChildProcess } from "node:child_process";

import { getPlatform } from "../platform";
import type { ShellPreference } from "../platform/types";

export {
  defaultKnownShellPaths,
  resolveShellExecutable,
} from "../platform/shell-paths";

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
