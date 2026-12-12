export type ProcessId = string & { readonly __processId: unique symbol };

export function asProcessId(raw: string): ProcessId {
  return raw as ProcessId;
}

export const PROCESS_ID_PATTERN = /^proc_[0-9a-f]{4,}$/;

export function isProcessId(raw: string): boolean {
  return PROCESS_ID_PATTERN.test(raw);
}
