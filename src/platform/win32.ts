import type { ChildProcess } from "node:child_process";
// biome-ignore lint/plugin/@aliou/biome-plugins/pi-no-node-exec: long-lived streaming process management and taskkill/PPID sweeps that pi.exec() does not support
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";

import type { ProcessSignalInfo } from "../types";
import type {
  ExitDescription,
  ProcessPlatform,
  ResolveShellOptions,
  ShellKind,
  ShellSpec,
  SpawnOptions,
} from "./types";

/**
 * Exit codes Windows uses instead of signals. Node reports these as signed
 * 32-bit integers, so look them up through `code >>> 0`.
 */
const WINDOWS_EXIT_NOTES: Record<number, string> = {
  3221225786: "interrupted (Ctrl+C / STATUS_CONTROL_C_EXIT)",
  3221225477: "access violation (0xC0000005)",
  3221225725: "stack overflow (0xC00000FD)",
  3221226505: "fail-fast / stack buffer overrun (0xC0000409)",
  3762504530: "unhandled .NET exception (0xE0434352)",
};

/**
 * PowerShell does not emit UTF-8 on a pipe by default: it honours the console
 * code page (CP850/CP437 here), so `日本語` arrives as `???` and `é` as 0x82.
 * Prepending this to every piped command keeps the logs readable.
 */
const UTF8_BOOTSTRAP =
  "[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); $OutputEncoding=[Text.UTF8Encoding]::new($false); ";

function pathEntries(env: NodeJS.ProcessEnv): string[] {
  const raw = env.PATH ?? env.Path ?? "";
  return raw.split(";").filter((entry) => entry.trim().length > 0);
}

function findOnPath(executable: string, env: NodeJS.ProcessEnv): string | null {
  for (const dir of pathEntries(env)) {
    const candidate = join(dir, executable);
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

function shellKindOf(executable: string): ShellKind {
  // Parse both separators explicitly: this helper also runs on POSIX (CI),
  // where `basename()` would return the whole `C:\...\pwsh.exe` string.
  const name = executable.split(/[\\/]/).pop()?.toLowerCase() ?? "";
  if (name.startsWith("pwsh")) return "pwsh";
  if (name === "powershell.exe") return "powershell";
  if (name === "cmd.exe") return "cmd";
  return "bash";
}

/** Git for Windows, installed anywhere pi itself would find it. */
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

  // Derive from git.exe on PATH: <root>\cmd\git.exe -> <root>\bin\bash.exe
  const git = findOnPath("git.exe", env);
  if (git) {
    const derived = join(dirname(dirname(git)), "bin", "bash.exe");
    if (existsSync(derived)) return derived;
  }

  // `bash.exe` on PATH may be the legacy WSL launcher in System32, which
  // cannot see a `C:\...` cwd. Only accept it when it is not that one.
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
  if (installed && existsSync(installed)) return installed;
  return null;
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
    env.COMSPEC ?? null,
    root ? join(root, "System32", "cmd.exe") : null,
  ].filter((candidate): candidate is string => candidate !== null);
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

function discover(env: NodeJS.ProcessEnv): ShellSpec[] {
  const specs: ShellSpec[] = [];

  const bash = findGitBash(env);
  if (bash) specs.push({ kind: "bash", executable: bash, argv: ["-lc"] });

  const pwsh = findPwsh(env);
  if (pwsh) {
    specs.push({
      kind: "pwsh",
      executable: pwsh,
      argv: ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command"],
    });
  }

  const powershell = findWindowsPowerShell(env);
  if (powershell) {
    specs.push({
      kind: "powershell",
      executable: powershell,
      argv: ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command"],
    });
  }

  const cmd = findCmd(env);
  if (cmd)
    specs.push({ kind: "cmd", executable: cmd, argv: ["/d", "/s", "/c"] });

  return specs;
}

/** Exposed for tests: how a shell must receive a command for UTF-8 output. */
export function bootstrapCommandEncoding(
  shell: Pick<ShellSpec, "kind">,
  command: string,
): string {
  if (shell.kind === "pwsh" || shell.kind === "powershell") {
    return `${UTF8_BOOTSTRAP}${command}`;
  }
  if (shell.kind === "cmd") {
    // cmd.exe has no per-process encoding switch; the code page is console
    // state, so set it inside the command and keep the child's output UTF-8.
    return `chcp 65001>nul & ${command}`;
  }
  return command;
}

function withWindowsEnvDefaults(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const merged: NodeJS.ProcessEnv = { ...env };
  const systemRoot = merged.SystemRoot ?? merged.windir ?? "C:\\Windows";
  merged.SystemRoot = systemRoot;
  merged.windir = systemRoot;
  merged.PATHEXT = merged.PATHEXT ?? ".COM;.EXE;.BAT;.CMD";
  merged.COMSPEC = merged.COMSPEC ?? join(systemRoot, "System32", "cmd.exe");
  return merged;
}

function taskkill(pid: number, tree: boolean): number {
  const args = ["/PID", String(pid)];
  if (tree) args.push("/T");
  args.push("/F");
  const result = spawnSync("taskkill.exe", args, {
    windowsHide: true,
    stdio: "ignore",
  });
  return result.status ?? -1;
}

/**
 * Windows does not reparent orphans: a child keeps its dead parent's pid in
 * PPID, so the tree is still discoverable after the shell exits. `taskkill /T`
 * cannot use that (it starts from a live pid and errors out), so walk PPIDs
 * from the dead root and force-kill every descendant.
 */
function sweepOrphans(rootPid: number): void {
  const script = [
    `$root=${rootPid}`,
    `$procs=Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId`,
    `$seen=@{}`,
    `$queue=@($root)`,
    `$kill=@()`,
    `while($queue.Count -gt 0){`,
    `  $p=$queue[0]; $queue=@($queue | Select-Object -Skip 1)`,
    `  foreach($c in ($procs | Where-Object { $_.ParentProcessId -eq $p })){`,
    `    if(-not $seen.ContainsKey([string]$c.ProcessId)){ $seen[[string]$c.ProcessId]=$true; $kill+=@($c.ProcessId); $queue+=@($c.ProcessId) }`,
    `  }`,
    `}`,
    `foreach($k in $kill){ taskkill /F /PID $k 2>$null | Out-Null }`,
    `$kill -join ','`,
  ].join("; ");

  const shell = process.env.SystemRoot
    ? join(
        process.env.SystemRoot,
        "System32",
        "WindowsPowerShell",
        "v1.0",
        "powershell.exe",
      )
    : "powershell.exe";

  spawnSync(shell, ["-NoProfile", "-NonInteractive", "-Command", script], {
    windowsHide: true,
    stdio: "ignore",
    timeout: 15000,
  });
}

export const win32Platform: ProcessPlatform = {
  id: "win32",

  resolveShell(options: ResolveShellOptions): ShellSpec {
    const env = options.env ?? process.env;
    const configured = options.configuredShellPath;

    if (configured) {
      if (!existsSync(configured)) {
        throw new Error(
          `Configured shellPath does not exist: ${configured}. Set execution.shellPath in /ps:settings to an absolute path.`,
        );
      }
      const spec = shellKindOf(configured);
      const argv =
        spec === "bash"
          ? ["-lc"]
          : spec === "cmd"
            ? ["/d", "/s", "/c"]
            : ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command"];
      return { kind: spec, executable: configured, argv };
    }

    const available = discover(env);

    if (options.preference && options.preference !== "auto") {
      const match = available.find((spec) => spec.kind === options.preference);
      if (match) return match;
      throw new Error(
        `Requested shell "${options.preference}" was not found. Available: ${available.map((spec) => spec.kind).join(", ") || "none"}. Install it or set execution.shellPath.`,
      );
    }

    const first = available[0];
    if (!first) {
      throw new Error(
        "No usable shell found for background processes. Install Git for Windows (Git Bash) or PowerShell 7, or set execution.shellPath.",
      );
    }
    return first;
  },

  spawn(command: string, options: SpawnOptions): ChildProcess {
    const shell = this.resolveShell({
      configuredShellPath: options.shellPath,
      preference: options.shellKind,
      env: options.env,
    });

    return spawn(
      shell.executable,
      [...shell.argv, bootstrapCommandEncoding(shell, command)],
      {
        cwd: options.cwd,
        env: withWindowsEnvDefaults(options.env),
        stdio: ["pipe", "pipe", "pipe"],
        detached: true,
        // Without this, `detached: true` opens a console window for every
        // background command.
        windowsHide: true,
      },
    );
  },

  isAlive(pid: number): boolean {
    if (!Number.isInteger(pid) || pid <= 0) return false;
    try {
      // Signal 0 is a liveness probe on Windows too. PIDs are recycled, so
      // this is a hint; the child's exit event stays authoritative.
      process.kill(pid, 0);
      return true;
    } catch (error) {
      const err = error as NodeJS.ErrnoException;
      return err.code === "EPERM";
    }
  },

  killTree(pid: number, _signal: NodeJS.Signals): void {
    if (!Number.isInteger(pid) || pid <= 0) {
      throw new RangeError("Process ID must be a positive integer");
    }

    // There is no signal delivery on Windows: any signal is TerminateProcess.
    // Be explicit about that instead of pretending to be graceful.
    if (!this.isAlive(pid)) {
      sweepOrphans(pid);
      return;
    }

    const status = taskkill(pid, true);
    if (status === 0) return;

    // /T failed mid-way (usually because the root died while the tree kill
    // ran). Fall back to the PPID walk from whatever state is left.
    if (this.isAlive(pid)) taskkill(pid, false);
    sweepOrphans(pid);
  },

  describeExit(
    code: number | null,
    signal: NodeJS.Signals | null,
  ): ExitDescription {
    return describeWindowsExit(code, signal);
  },
};

/** Exposed for tests. */
export function describeWindowsExit(
  code: number | null,
  signal: NodeJS.Signals | null,
): ExitDescription {
  if (signal) {
    const info: ProcessSignalInfo = {
      name: signal,
      number: null,
      description: `${signal} is synthetic on Windows: the process was terminated (TerminateProcess), not signalled`,
    };
    return { reason: "signal", success: false, signal: info, note: null };
  }

  const note = code === null ? null : (WINDOWS_EXIT_NOTES[code >>> 0] ?? null);
  return {
    reason: "exit",
    success: code === 0,
    signal: null,
    // Numeric Windows codes are meaningless alone: surface the mapping.
    note:
      note ??
      (code !== null && code >>> 0 >= 0xc0000000
        ? `exit code 0x${(code >>> 0).toString(16).toUpperCase()}`
        : null),
  };
}

/** Exposed for tests. */
export const windowsShellDiscovery = {
  discover,
  findGitBash,
  findPwsh,
  shellKindOf,
};
