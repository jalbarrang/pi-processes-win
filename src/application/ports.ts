import type { Effect } from "effect";
import { Context } from "effect";

import type { ShellPreference } from "../domain/shell";
import type { ProcessLogPaths } from "./records";

export interface ChildExit {
  readonly code: number | null;
  readonly signal: string | null;
}

export interface ChildHandle {
  readonly pid: number;
  readonly exited: Effect.Effect<ChildExit>;
  readonly consumeStdout: (
    onChunk: (chunk: Uint8Array) => void,
    drain?: () => Promise<void>,
  ) => Effect.Effect<void>;
  readonly consumeStderr: (
    onChunk: (chunk: Uint8Array) => void,
    drain?: () => Promise<void>,
  ) => Effect.Effect<void>;
  readonly write: (data: string, end: boolean) => boolean;
  readonly kill: () => void;
}

export interface SpawnRequest {
  readonly command: string;
  readonly cwd: string;
  readonly env: NodeJS.ProcessEnv;
  readonly shellPath?: string | undefined;
  readonly shellKind?: ShellPreference | undefined;
}

export interface SpawnFailure {
  readonly _tag: "SpawnFailure";
  readonly message: string;
}

export type SpawnOutcome = ChildHandle | SpawnFailure;

export interface LogStorePort {
  createLogs(id: string): ProcessLogPaths;
  appendStdout(file: string, data: Buffer): void;
  appendStderr(file: string, data: Buffer): void;
  appendCombinedLine(
    file: string,
    source: "stdout" | "stderr",
    line: string,
  ): void;
  appendErrorLine(file: string, line: string): void;
  readTailLines(file: string, lines: number): string[];
  readFullFile(file: string): string;
  getCombinedOutput(
    file: string,
    lines: number,
  ): Array<{ type: "stdout" | "stderr"; text: string }>;
  getFileSize(paths: ProcessLogPaths): { stdout: number; stderr: number };
  shouldPause(paths: ProcessLogPaths, source: "stdout" | "stderr"): boolean;
  waitForDrain(
    paths: ProcessLogPaths,
    source: "stdout" | "stderr",
  ): Promise<void>;
  finish(paths: ProcessLogPaths): Promise<void>;
  removeLogs(paths: ProcessLogPaths): void;
  cleanup(): void;
}

export class Spawner extends Context.Service<
  Spawner,
  {
    readonly spawn: (request: SpawnRequest) => Effect.Effect<SpawnOutcome>;
    readonly signal: (pid: number, signal: NodeJS.Signals) => void;
    readonly isAlive: (pid: number) => boolean;
  }
>()("pi-processes/Spawner") {}

export class Logs extends Context.Service<Logs, LogStorePort>()(
  "pi-processes/Logs",
) {}
