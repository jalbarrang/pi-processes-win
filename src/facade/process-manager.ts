import type { ChildProcess } from "node:child_process";
import { EventEmitter } from "node:events";
import { Effect, Layer, ManagedRuntime } from "effect";
import type { ProcessLogPaths } from "../application/records";
import {
  ProcessSupervisor,
  layer as supervisorLayer,
} from "../application/supervisor";
import type { ShellPreference } from "../domain/shell";
import { defaultLogsLayer } from "../infrastructure/log";
import { handleForChild, spawnerLayer } from "../infrastructure/spawn";
import type {
  AdoptProcessOptions,
  KillResult,
  ManagerEvent,
  ProcessInfo,
  ProcessStatus,
  WriteResult,
} from "../types";

export interface ProcessManagerOptions {
  getConfiguredShellPath?: () => string | undefined;
  getConfiguredShellKind?: () => ShellPreference | undefined;
  startExitGraceMs?: number;
}

type Runtime = ManagedRuntime.ManagedRuntime<ProcessSupervisor, never>;

export class ProcessManager {
  private readonly runtime: Runtime;
  private readonly emitter = new EventEmitter();
  private shutdownPromise: Promise<void> | null = null;

  constructor(options: ProcessManagerOptions = {}) {
    this.runtime = ManagedRuntime.make(
      supervisorLayer({
        getShellPath: options.getConfiguredShellPath,
        getShellKind: options.getConfiguredShellKind,
        startExitGraceMs: options.startExitGraceMs,
        onEvent: (event) => {
          this.emitter.emit("event", event);
        },
      }).pipe(Layer.provide(Layer.mergeAll(spawnerLayer, defaultLogsLayer))),
    );
  }

  private sync<A>(effect: Effect.Effect<A, never, ProcessSupervisor>): A {
    return this.runtime.runSync(effect);
  }

  private async run<A>(
    effect: Effect.Effect<A, never, ProcessSupervisor>,
  ): Promise<A> {
    return this.runtime.runPromise(effect);
  }

  onEvent(listener: (event: ManagerEvent) => void): () => void {
    this.emitter.on("event", listener);
    return () => {
      this.emitter.off("event", listener);
    };
  }

  start(
    name: string,
    command: string,
    cwd: string,
    env?: NodeJS.ProcessEnv,
    onSpawn?: (info: ProcessInfo) => void,
  ): Promise<ProcessInfo> {
    return this.run(
      Effect.flatMap(ProcessSupervisor, (supervisor) =>
        supervisor.start({ name, command, cwd, env, onSpawn }),
      ),
    );
  }

  adopt(
    name: string,
    command: string,
    cwd: string,
    child: ChildProcess,
    options?: AdoptProcessOptions,
  ): ProcessInfo {
    return this.sync(
      Effect.flatMap(ProcessSupervisor, (supervisor) =>
        supervisor.adopt({
          name,
          command,
          cwd,
          handle: handleForChild(child),
          initialStdout: options?.initialStdout,
          initialStderr: options?.initialStderr,
          startTime: options?.startTime,
        }),
      ),
    );
  }

  list(): ProcessInfo[] {
    return this.sync(
      Effect.flatMap(ProcessSupervisor, (supervisor) => supervisor.list()),
    );
  }

  get(id: string): ProcessInfo | null {
    return this.sync(
      Effect.flatMap(ProcessSupervisor, (supervisor) => supervisor.get(id)),
    );
  }

  rename(id: string, name: string): ProcessInfo | null {
    return this.sync(
      Effect.flatMap(ProcessSupervisor, (supervisor) =>
        supervisor.rename(id, name),
      ),
    );
  }

  getOutput(
    id: string,
    tailLines = 100,
  ): { stdout: string[]; stderr: string[]; status: ProcessStatus } | null {
    return this.sync(
      Effect.flatMap(ProcessSupervisor, (supervisor) =>
        supervisor.output(id, tailLines),
      ),
    );
  }

  getCombinedOutput(
    id: string,
    tailLines = 100,
  ): Array<{ type: "stdout" | "stderr"; text: string }> | null {
    return this.sync(
      Effect.flatMap(ProcessSupervisor, (supervisor) =>
        supervisor.combinedOutput(id, tailLines),
      ),
    );
  }

  getFullOutput(id: string): { stdout: string; stderr: string } | null {
    return this.sync(
      Effect.flatMap(ProcessSupervisor, (supervisor) =>
        supervisor.fullOutput(id),
      ),
    );
  }

  getLogFiles(id: string): ProcessLogPaths | null {
    return this.sync(
      Effect.flatMap(ProcessSupervisor, (supervisor) =>
        supervisor.logFiles(id),
      ),
    );
  }

  getFileSize(id: string): { stdout: number; stderr: number } | null {
    return this.sync(
      Effect.flatMap(ProcessSupervisor, (supervisor) =>
        supervisor.fileSize(id),
      ),
    );
  }

  kill(
    id: string,
    options?: { signal?: NodeJS.Signals; timeoutMs?: number },
  ): Promise<KillResult> {
    return this.run(
      Effect.flatMap(ProcessSupervisor, (supervisor) =>
        supervisor.kill(id, options),
      ),
    );
  }

  writeToStdin(
    id: string,
    data: string,
    options?: { end?: boolean },
  ): WriteResult {
    return this.sync(
      Effect.flatMap(ProcessSupervisor, (supervisor) =>
        supervisor.write(id, data, options),
      ),
    );
  }

  clearFinished(): number {
    return this.sync(
      Effect.flatMap(ProcessSupervisor, (supervisor) =>
        supervisor.clearFinished(),
      ),
    );
  }

  killAll(): Promise<void> {
    return this.run(
      Effect.flatMap(ProcessSupervisor, (supervisor) => supervisor.killAll()),
    );
  }

  stopWatcher(): void {
    return;
  }

  cleanup(): Promise<void> {
    this.shutdownPromise ??= this.runtime
      .runPromise(
        Effect.flatMap(ProcessSupervisor, (supervisor) =>
          supervisor.shutdown(),
        ),
      )
      .then(() => this.runtime.dispose())
      .catch(() => undefined);
    return this.shutdownPromise;
  }

  [Symbol.asyncDispose](): Promise<void> {
    return this.cleanup();
  }
}

export type {
  KillResult,
  ManagerEvent,
  ProcessInfo,
  ProcessStatus,
  WriteResult,
};
