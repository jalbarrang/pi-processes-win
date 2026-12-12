import type { ChildProcess } from "node:child_process";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";

import type { ShellKind, ShellPreference, ShellSpec } from "../../domain/shell";

const UTF8_BOOTSTRAP =
  "[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); $OutputEncoding=[Text.UTF8Encoding]::new($false); ";

export interface ResolveShellOptions {
  readonly shellPath?: string | undefined;
  readonly shellKind?: ShellPreference | undefined;
  readonly env?: NodeJS.ProcessEnv;
}

export function defaultPosixShellPaths(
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

function pathEntries(env: NodeJS.ProcessEnv): string[] {
  return (env.PATH ?? env.Path ?? "").split(";").filter((entry) => entry);
}

function findOnPath(executable: string, env: NodeJS.ProcessEnv): string | null {
  for (const entry of pathEntries(env)) {
    const candidate = join(entry, executable);
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

export function shellKindOf(executable: string): ShellKind {
  const name = executable.split(/[\\/]/).pop()?.toLowerCase() ?? "";
  if (name.startsWith("pwsh")) return "pwsh";
  if (name === "powershell.exe") return "powershell";
  if (name === "cmd.exe") return "cmd";
  return "bash";
}

function findGitBash(env: NodeJS.ProcessEnv): string | null {
  const candidates = [
    env.ProgramFiles ? join(env.ProgramFiles, "Git", "bin", "bash.exe") : null,
    env["ProgramFiles(x86)"]
      ? join(env["ProgramFiles(x86)"], "Git", "bin", "bash.exe")
      : null,
    env.LOCALAPPDATA
      ? join(env.LOCALAPPDATA, "Programs", "Git", "bin", "bash.exe")
      : null,
  ].filter((candidate): candidate is string => candidate !== null);

  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }

  const git = findOnPath("git.exe", env);
  if (git) {
    const derived = join(dirname(dirname(git)), "bin", "bash.exe");
    if (existsSync(derived)) return derived;
  }

  const onPath = findOnPath("bash.exe", env);
  if (onPath && !onPath.toLowerCase().includes("\\system32\\")) return onPath;

  return null;
}

function findPwsh(env: NodeJS.ProcessEnv): string | null {
  const onPath = findOnPath("pwsh.exe", env);
  if (onPath) return onPath;
  const installed = env.ProgramFiles
    ? join(env.ProgramFiles, "PowerShell", "7", "pwsh.exe")
    : null;
  return installed && existsSync(installed) ? installed : null;
}

function findWindowsPowerShell(env: NodeJS.ProcessEnv): string | null {
  const root = env.SystemRoot ?? env.windir;
  const candidates = [
    ...(root
      ? [join(root, "System32", "WindowsPowerShell", "v1.0", "powershell.exe")]
      : []),
    findOnPath("powershell.exe", env),
  ].filter((candidate): candidate is string => candidate !== null);
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

function findCmd(env: NodeJS.ProcessEnv): string | null {
  const root = env.SystemRoot ?? env.windir;
  const candidates = [
    env.COMSPEC ?? env.ComSpec ?? null,
    root ? join(root, "System32", "cmd.exe") : null,
  ].filter((candidate): candidate is string => candidate !== null);
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

function argvFor(kind: ShellKind): string[] {
  if (kind === "bash") return ["-lc"];
  if (kind === "cmd") return ["/d", "/s", "/c"];
  return ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command"];
}

export function discoverWindowsShells(env: NodeJS.ProcessEnv): ShellSpec[] {
  const specs: ShellSpec[] = [];
  const bash = findGitBash(env);
  if (bash)
    specs.push({ kind: "bash", executable: bash, argv: argvFor("bash") });
  const pwsh = findPwsh(env);
  if (pwsh)
    specs.push({ kind: "pwsh", executable: pwsh, argv: argvFor("pwsh") });
  const powershell = findWindowsPowerShell(env);
  if (powershell) {
    specs.push({
      kind: "powershell",
      executable: powershell,
      argv: argvFor("powershell"),
    });
  }
  const cmd = findCmd(env);
  if (cmd) specs.push({ kind: "cmd", executable: cmd, argv: argvFor("cmd") });
  return specs;
}

function resolveWindowsShell(
  options: ResolveShellOptions,
  env: NodeJS.ProcessEnv,
): ShellSpec {
  const configured = options.shellPath;
  if (configured) {
    if (!existsSync(configured)) {
      throw new Error(
        `Configured shellPath does not exist: ${configured}. Set execution.shellPath to an absolute path.`,
      );
    }
    const kind = shellKindOf(configured);
    return { kind, executable: configured, argv: argvFor(kind) };
  }

  const available = discoverWindowsShells(env);
  if (options.shellKind && options.shellKind !== "auto") {
    const match = available.find((spec) => spec.kind === options.shellKind);
    if (match) return match;
    throw new Error(
      `Requested shell "${options.shellKind}" was not found. Available: ${available.map((spec) => spec.kind).join(", ") || "none"}.`,
    );
  }

  const [first] = available;
  if (!first) {
    throw new Error(
      "No usable shell found. Install Git for Windows or PowerShell 7, or set execution.shellPath.",
    );
  }
  return first;
}

function resolvePosixShell(
  options: ResolveShellOptions,
  env: NodeJS.ProcessEnv,
): ShellSpec {
  const configured = options.shellPath;
  if (configured && existsSync(configured)) {
    return { kind: "bash", executable: configured, argv: argvFor("bash") };
  }
  for (const candidate of defaultPosixShellPaths(env)) {
    if (existsSync(candidate)) {
      return { kind: "bash", executable: candidate, argv: argvFor("bash") };
    }
  }
  throw new Error(
    "Unable to resolve a shell executable. Set execution.shellPath.",
  );
}

export function resolveShell(options: ResolveShellOptions = {}): ShellSpec {
  const env = options.env ?? process.env;
  return process.platform === "win32"
    ? resolveWindowsShell(options, env)
    : resolvePosixShell(options, env);
}

export function bootstrapCommandEncoding(
  shell: Pick<ShellSpec, "kind">,
  command: string,
): string {
  if (shell.kind === "pwsh" || shell.kind === "powershell") {
    return `${UTF8_BOOTSTRAP}${command}`;
  }
  if (shell.kind === "cmd") return `chcp 65001>nul & ${command}`;
  return command;
}

function withWindowsDefaults(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const merged: NodeJS.ProcessEnv = { ...env };
  const systemRoot = merged.SystemRoot ?? merged.windir ?? "C:\\Windows";
  merged.SystemRoot = systemRoot;
  merged.windir = systemRoot;
  merged.PATHEXT = merged.PATHEXT ?? ".COM;.EXE;.BAT;.CMD";
  merged.COMSPEC = merged.COMSPEC ?? join(systemRoot, "System32", "cmd.exe");
  return merged;
}

export function spawnCommand(
  command: string,
  cwd: string,
  shellPath?: string,
  env: NodeJS.ProcessEnv = process.env,
  shellKind?: ShellPreference,
): ChildProcess {
  const shell = resolveShell({ shellPath, shellKind, env });
  return spawn(
    shell.executable,
    [...shell.argv, bootstrapCommandEncoding(shell, command)],
    {
      cwd,
      env: process.platform === "win32" ? withWindowsDefaults(env) : env,
      stdio: ["pipe", "pipe", "pipe"],
      detached: true,
      windowsHide: process.platform === "win32",
    },
  );
}
