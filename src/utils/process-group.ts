import { getPlatform } from "../platform";

export function isProcessGroupAlive(pgid: number): boolean {
  if (!Number.isInteger(pgid) || pgid <= 0) return false;
  return getPlatform().isAlive(pgid);
}

export function killProcessGroup(pgid: number, signal: NodeJS.Signals): void {
  if (!Number.isInteger(pgid) || pgid <= 0) {
    throw new RangeError("Process group ID must be a positive integer");
  }
  getPlatform().killTree(pgid, signal);
}
