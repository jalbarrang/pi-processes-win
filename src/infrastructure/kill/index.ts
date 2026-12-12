import { spawnSync } from "node:child_process";
import { join } from "node:path";

export function isAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    if (process.platform === "win32") {
      process.kill(pid, 0);
      return true;
    }
    process.kill(-pid, 0);
    return true;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    return code === "EPERM";
  }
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

function sweepDescendants(rootPid: number): void {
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

  const root = process.env.SystemRoot ?? process.env.windir;
  const shell = root
    ? join(root, "System32", "WindowsPowerShell", "v1.0", "powershell.exe")
    : "powershell.exe";

  spawnSync(shell, ["-NoProfile", "-NonInteractive", "-Command", script], {
    windowsHide: true,
    stdio: "ignore",
    timeout: 15000,
  });
}

export function killTree(pid: number, signal: NodeJS.Signals): void {
  if (!Number.isInteger(pid) || pid <= 0) {
    throw new RangeError("Process ID must be a positive integer");
  }

  if (process.platform !== "win32") {
    process.kill(-pid, signal);
    return;
  }

  if (!isAlive(pid)) {
    sweepDescendants(pid);
    return;
  }

  const status = taskkill(pid, true);
  if (status === 0) return;
  if (isAlive(pid)) taskkill(pid, false);
  sweepDescendants(pid);
}

export function killTreeQuietly(pid: number, signal: NodeJS.Signals): void {
  try {
    killTree(pid, signal);
  } catch {
    return;
  }
}
