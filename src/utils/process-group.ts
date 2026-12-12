import { getPlatform } from "../platform";

/**
 * Check whether a tracked process (POSIX: its process group) is still alive.
 * Never throws: a process that cannot be signalled is reported as alive.
 */
export function isProcessGroupAlive(pgid: number): boolean {
  if (!Number.isInteger(pgid) || pgid <= 0) return false;
  return getPlatform().isAlive(pgid);
}

/**
 * Terminate a process and its descendants.
 *
 * POSIX: sends `signal` to the process group (negative pid).
 * Windows: no signals exist, so this force-terminates the tree with
 * `taskkill /T /F`, then sweeps PPID descendants if the root already exited.
 * The `signal` argument is accepted for signature parity and ignored there.
 */
export function killProcessGroup(pgid: number, signal: NodeJS.Signals): void {
  if (!Number.isInteger(pgid) || pgid <= 0) {
    throw new RangeError("Process group ID must be a positive integer");
  }
  getPlatform().killTree(pgid, signal);
}
