import { type Static, type TSchema, type TUnsafe, Type } from "typebox";

import {
  PROCESS_END_REASONS,
  type ProcessEndReason,
  type ProcessSignalInfo,
} from "./domain/process/exit";
import {
  LIVE_STATUSES,
  PROCESS_STATUSES,
  type ProcessStatus,
} from "./domain/process/status";

export {
  LIVE_STATUSES,
  PROCESS_END_REASONS,
  PROCESS_STATUSES,
  type ProcessEndReason,
  type ProcessSignalInfo,
  type ProcessStatus,
};

export interface StringEnumOptions<T extends readonly string[]> {
  readonly description?: string;
  readonly default?: T[number];
}

export function StringEnum<const T extends readonly string[]>(
  values: T,
  options: StringEnumOptions<T> = {},
): TUnsafe<T[number]> {
  return Type.Unsafe<T[number]>({
    ...options,
    type: "string",
    enum: [...values],
  } as TSchema);
}

export const ProcessSignalInfoSchema = Type.Object({
  name: Type.String(),
  number: Type.Union([Type.Integer(), Type.Null()]),
  description: Type.String(),
});

export const ProcessInfoSchema = Type.Object({
  id: Type.String(),
  name: Type.String(),
  pid: Type.Integer(),
  command: Type.String(),
  cwd: Type.String(),
  startTime: Type.Number(),
  endTime: Type.Union([Type.Number(), Type.Null()]),
  status: StringEnum(PROCESS_STATUSES),
  exitCode: Type.Union([Type.Integer(), Type.Null()]),
  success: Type.Union([Type.Boolean(), Type.Null()]),
  stdoutFile: Type.String(),
  stderrFile: Type.String(),
  endReason: Type.Union([StringEnum(PROCESS_END_REASONS), Type.Null()]),
  signal: Type.Union([ProcessSignalInfoSchema, Type.Null()]),
  errorMessage: Type.Union([Type.String(), Type.Null()]),
});

export type ProcessInfo = Static<typeof ProcessInfoSchema>;

export type ProcessRegistryChangeReason = "cleared" | "updated";

export type ManagerEvent =
  | { type: "process_started"; info: ProcessInfo }
  | { type: "process_ended"; info: ProcessInfo }
  | {
      type: "process_output_changed";
      id: string;
      appendedText?: Array<{ type: "stdout" | "stderr"; text: string }>;
      droppedLines?: number;
    }
  | { type: "processes_changed"; reason: ProcessRegistryChangeReason };

export interface AdoptProcessOptions {
  initialStdout?: Buffer;

  initialStderr?: Buffer;

  startTime?: number;
}

export const KILL_FAILURE_REASONS = ["not_found", "timeout", "error"] as const;

export type KillFailureReason = (typeof KILL_FAILURE_REASONS)[number];

export type KillResult =
  | { ok: true; info: ProcessInfo }
  | { ok: false; info: ProcessInfo; reason: KillFailureReason };

export type WriteResult =
  | { ok: true }
  | {
      ok: false;
      reason: "not_found" | "process_exited" | "stdin_closed" | "write_error";
    };
