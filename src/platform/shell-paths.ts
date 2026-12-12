import { existsSync } from "node:fs";
import { isAbsolute } from "node:path";

/** POSIX bash locations, in the order pi itself would probe them. */
export function defaultKnownShellPaths(
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  return [
    "/run/current-system/sw/bin/bash",
    "/bin/bash",
    "/usr/bin/bash",
    "/usr/local/bin/bash",
    ...(env.PREFIX ? [`${env.PREFIX}/bin/bash`] : []),
    ...(env.SHELL ? [env.SHELL] : []),
  ];
}

export function isExistingAbsolutePath(
  shell: string | undefined,
): shell is string {
  return typeof shell === "string" && isAbsolute(shell) && existsSync(shell);
}

export function resolveShellExecutable({
  configuredShell,
  knownPaths,
}: {
  configuredShell?: string | undefined;
  knownPaths: string[];
}): string {
  if (isExistingAbsolutePath(configuredShell)) {
    return configuredShell;
  }

  for (const path of knownPaths) {
    if (isExistingAbsolutePath(path)) {
      return path;
    }
  }

  throw new Error(
    "Unable to resolve shell executable. Checked configured shell and known shell paths.",
  );
}
