import type { Writable } from "node:stream";

import type {
  ProcessEndReason,
  ProcessInfo,
  ProcessSignalInfo,
  ProcessStatus,
} from "../types";

export interface ProcessLogPaths {
  stdoutFile: string;
  stderrFile: string;
  combinedFile: string;
}

interface ProcessPublicState {
  id: string;
  name: string;
  pid: number;
  command: string;
  cwd: string;
  startTime: number;
  endTime: number | null;
  status: ProcessStatus;
  exitCode: number | null;
  success: boolean | null;
  stdoutFile: string;
  stderrFile: string;
  endReason: ProcessEndReason | null;
  signal: ProcessSignalInfo | null;
  errorMessage: string | null;
}

interface ProcessRuntimeState {
  stdin: Writable | null;
  stdinClosed: boolean;
  lastSignalSent: NodeJS.Signals | null;
  completionSequence: number | null;
}

interface ProcessLogState {
  combinedFile: string;
}

interface ProcessLineBufferState {
  stdoutPendingLine: Buffer;
  stderrPendingLine: Buffer;

  stdoutLineOverflowed: boolean;

  stderrLineOverflowed: boolean;
}

interface ProcessOutputEventBufferState {
  appendedLines: Array<{ type: "stdout" | "stderr"; text: string }>;
  droppedLineCount: number;
}

export interface ManagedProcessRecord
  extends
    ProcessPublicState,
    ProcessRuntimeState,
    ProcessLogState,
    ProcessLineBufferState,
    ProcessOutputEventBufferState {}

export function formatProcess(record: ManagedProcessRecord): ProcessInfo {
  return {
    id: record.id,
    name: record.name,
    pid: record.pid,
    command: record.command,
    cwd: record.cwd,
    startTime: record.startTime,
    endTime: record.endTime,
    status: record.status,
    exitCode: record.exitCode,
    success: record.success,
    stdoutFile: record.stdoutFile,
    stderrFile: record.stderrFile,
    endReason: record.endReason,
    signal: record.signal,
    errorMessage: record.errorMessage,
  };
}
