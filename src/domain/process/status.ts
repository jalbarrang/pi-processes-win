/**
 * Domain: the lifecycle states a managed process can be in.
 *
 * Pure data and predicates only — no Effect, no node, no pi. This is the
 * vocabulary the rest of the system speaks.
 */

export const PROCESS_STATUSES = [
  "running",
  "terminating",
  "terminate_timeout",
  "exited",
  "killed",
] as const;

export type ProcessStatus = (typeof PROCESS_STATUSES)[number];

/**
 * Statuses whose process may still have a live OS process behind it.
 * `terminate_timeout` stays live: the record was finalised as a failed kill,
 * but the tree may still be running.
 */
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

/** A kill that has been requested but not yet resolved. */
export function isTerminating(status: ProcessStatus): boolean {
  return status === "terminating" || status === "terminate_timeout";
}
