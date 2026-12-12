export const PROCESS_STATUSES = [
  "running",
  "terminating",
  "terminate_timeout",
  "exited",
  "killed",
] as const;

export type ProcessStatus = (typeof PROCESS_STATUSES)[number];

export const LIVE_STATUSES: ReadonlySet<ProcessStatus> = new Set([
  "running",
  "terminating",
  "terminate_timeout",
]);

export function isLiveStatus(status: ProcessStatus): boolean {
  return LIVE_STATUSES.has(status);
}

export function isFinishedStatus(status: ProcessStatus): boolean {
  return !LIVE_STATUSES.has(status);
}

export function isTerminating(status: ProcessStatus): boolean {
  return status === "terminating" || status === "terminate_timeout";
}
