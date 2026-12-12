import type { ProcessStatus } from "../types";

export function formatRuntime(
  startTime: number,
  endTime: number | null,
  now: number = Date.now(),
): string {
  const end = endTime ?? now;
  const ms = Math.max(0, end - startTime);
  const seconds = Math.floor(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);

  if (hours > 0) {
    return `${hours}h ${minutes % 60}m`;
  }
  if (minutes > 0) {
    return `${minutes}m ${seconds % 60}s`;
  }
  return `${seconds}s`;
}

export function formatStatus(proc: {
  status: string;
  success: boolean | null;
  exitCode: number | null;
}): string {
  switch (proc.status as ProcessStatus) {
    case "running":
      return "running";
    case "terminating":
      return "terminating";
    case "terminate_timeout":
      return "terminate_timeout";
    case "killed":
      return "killed";
    case "exited":
      return proc.success ? "exit(0)" : `exit(${proc.exitCode ?? "?"})`;
    default:
      return proc.status;
  }
}

export function formatTimestamp(ts: number | null): string {
  if (!ts) return "-";
  return new Date(ts).toISOString().replace("T", " ").slice(0, 19);
}
