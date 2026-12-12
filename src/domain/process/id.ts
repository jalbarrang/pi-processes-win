/**
 * Domain: typed identifiers.
 *
 * A `ProcessId` is a branded string so a raw id from a tool call cannot be
 * passed where a validated one is expected.
 */

export type ProcessId = string & { readonly __processId: unique symbol };

export function asProcessId(raw: string): ProcessId {
  return raw as ProcessId;
}

/** Ids look like `proc_1a2b` (upstream format, random per process). */
export const PROCESS_ID_PATTERN = /^proc_[0-9a-f]{4,}$/;

export function isProcessId(raw: string): boolean {
  return PROCESS_ID_PATTERN.test(raw);
}
