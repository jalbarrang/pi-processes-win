import type { ChildProcess } from "node:child_process";

import type { KillResult, ProcessInfo } from "../../../src/types";

export interface CommandStartPayload {
  name: string;
  command: string;
  cwd?: string;
  reply: (result: CommandStartResult) => void;
}

export type CommandStartResult =
  | { ok: true; process: ProcessInfo }
  | { ok: false; error: string };

export interface CommandKillPayload {
  id: string;
  signal?: NodeJS.Signals;
  timeoutMs?: number;
  reply: (result: KillResult) => void;
}

export interface CommandClearPayload {
  reply: (cleared: number) => void;
}

export interface CommandPinPayload {
  id: string | null;
  reply: (result: CommandPinResult) => void;
}

export type CommandPinResult = { ok: true } | { ok: false; error: string };

export interface CommandAdoptPayload {
  name: string;
  command: string;
  cwd: string;
  child: ChildProcess;

  initialStdout?: Buffer;

  initialStderr?: Buffer;

  startTime?: number;
  reply: (result: CommandAdoptResult) => void;
}

export type CommandAdoptResult =
  | { ok: true; info: ProcessInfo }
  | { ok: false; error: string };
