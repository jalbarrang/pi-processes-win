import {
  Context,
  Effect,
  Exit,
  Fiber,
  HashMap,
  Layer,
  Option,
  PubSub,
  Ref,
  Scope,
  Stream,
} from "effect";
import type { RuntimePlatform } from "../domain/process/exit";
import { classifyExit, formatSignalInfo } from "../domain/process/exit";
import { asProcessId, type ProcessId } from "../domain/process/id";
import { isFinishedStatus, isLiveStatus } from "../domain/process/status";
import type { ShellPreference } from "../domain/shell";
import type {
  KillResult,
  ManagerEvent,
  ProcessInfo,
  ProcessStatus,
  WriteResult,
} from "../types";
import {
  FINISHED_RECORD_GRACE_MS,
  MAX_FINISHED_RECORDS,
  START_EXIT_GRACE_MS,
} from "./limits";
import { ProcessOutput } from "./output";
import { type ChildHandle, Logs, Spawner, type SpawnOutcome } from "./ports";
import {
  formatProcess,
  type ManagedProcessRecord,
  type ProcessLogPaths,
} from "./records";

const KILL_EXIT_WAIT = "2 seconds";

export interface StartInput {
  readonly name: string;
  readonly command: string;
  readonly cwd: string;
  readonly env?: NodeJS.ProcessEnv | undefined;
  readonly onSpawn?: ((info: ProcessInfo) => void) | undefined;
}

export interface AdoptInput {
  readonly name: string;
  readonly command: string;
  readonly cwd: string;
  readonly handle: ChildHandle;
  readonly initialStdout?: Buffer | undefined;
  readonly initialStderr?: Buffer | undefined;
  readonly startTime?: number | undefined;
}

export interface KillOptions {
  readonly signal?: NodeJS.Signals | undefined;
  readonly timeoutMs?: number | undefined;
}

export interface WriteOptions {
  readonly end?: boolean | undefined;
}

export interface ProcessSupervisorShape {
  readonly start: (input: StartInput) => Effect.Effect<ProcessInfo>;
  readonly adopt: (input: AdoptInput) => Effect.Effect<ProcessInfo>;
  readonly list: () => Effect.Effect<ProcessInfo[]>;
  readonly get: (id: string) => Effect.Effect<ProcessInfo | null>;
  readonly rename: (
    id: string,
    name: string,
  ) => Effect.Effect<ProcessInfo | null>;
  readonly output: (
    id: string,
    tailLines: number,
  ) => Effect.Effect<{
    stdout: string[];
    stderr: string[];
    status: ProcessStatus;
  } | null>;
  readonly combinedOutput: (
    id: string,
    tailLines: number,
  ) => Effect.Effect<Array<{ type: "stdout" | "stderr"; text: string }> | null>;
  readonly fullOutput: (
    id: string,
  ) => Effect.Effect<{ stdout: string; stderr: string } | null>;
  readonly logFiles: (id: string) => Effect.Effect<ProcessLogPaths | null>;
  readonly fileSize: (
    id: string,
  ) => Effect.Effect<{ stdout: number; stderr: number } | null>;
  readonly kill: (
    id: string,
    options?: KillOptions,
  ) => Effect.Effect<KillResult>;
  readonly write: (
    id: string,
    data: string,
    options?: WriteOptions,
  ) => Effect.Effect<WriteResult>;
  readonly clearFinished: () => Effect.Effect<number>;
  readonly killAll: () => Effect.Effect<void>;
  readonly shutdown: () => Effect.Effect<void>;
  readonly events: Stream.Stream<ManagerEvent>;
}

export interface SupervisorOptions {
  readonly platform?: RuntimePlatform;
  readonly getShellPath?: () => string | undefined;
  readonly getShellKind?: () => ShellPreference | undefined;
  readonly startExitGraceMs?: number;
  readonly onEvent?: (event: ManagerEvent) => void;
}

export class ProcessSupervisor extends Context.Service<
  ProcessSupervisor,
  ProcessSupervisorShape
>()("pi-processes/ProcessSupervisor") {}

function randomProcessId(isTaken: (id: string) => boolean): ProcessId {
  for (;;) {
    const bytes = globalThis.crypto.getRandomValues(new Uint8Array(2));
    const id = `proc_${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
    if (!isTaken(id)) return asProcessId(id);
  }
}

function emptyInfo(id: string): ProcessInfo {
  return {
    id,
    name: "(unknown)",
    pid: -1,
    command: "",
    cwd: "",
    startTime: 0,
    endTime: null,
    status: "exited",
    exitCode: null,
    success: false,
    stdoutFile: "",
    stderrFile: "",
    endReason: null,
    signal: null,
    errorMessage: null,
  };
}

export function layer(
  options: SupervisorOptions = {},
): Layer.Layer<ProcessSupervisor, never, Spawner | Logs> {
  const platform =
    options.platform ?? (process.platform === "win32" ? "win32" : "posix");
  const startExitGraceMs = options.startExitGraceMs ?? START_EXIT_GRACE_MS;
  const getShellPath = options.getShellPath ?? (() => undefined);
  const getShellKind = options.getShellKind ?? (() => undefined);

  return Layer.effect(
    ProcessSupervisor,
    Effect.gen(function* () {
      const spawner = yield* Spawner;
      const logs = yield* Logs;
      const registry = yield* Ref.make(
        HashMap.empty<ProcessId, ManagedProcessRecord>(),
      );
      const fibers = yield* Ref.make(
        HashMap.empty<ProcessId, Fiber.Fiber<void>>(),
      );
      const handles = yield* Ref.make(HashMap.empty<ProcessId, ChildHandle>());
      const events = yield* PubSub.unbounded<ManagerEvent>();
      const scope = yield* Scope.make();

      let completionSequence = 0;

      const publish = (event: ManagerEvent): void => {
        Effect.runSync(PubSub.publish(events, event));
        options.onEvent?.(event);
      };

      const output = new ProcessOutput({
        emit: publish,
        logStore: logs,
        throttleMs: 50,
      });

      const pathsOf = (record: ManagedProcessRecord): ProcessLogPaths => ({
        stdoutFile: record.stdoutFile,
        stderrFile: record.stderrFile,
        combinedFile: record.combinedFile,
      });

      const flushLogs = (record: ManagedProcessRecord): Effect.Effect<void> =>
        Effect.gen(function* () {
          output.flush(record);
          yield* Effect.promise(() => logs.finish(pathsOf(record)));
        });

      const recordOf = (
        id: ProcessId,
      ): Effect.Effect<ManagedProcessRecord | undefined> =>
        Effect.map(Ref.get(registry), (map) =>
          Option.getOrUndefined(HashMap.get(map, id)),
        );

      const publishChanged = (reason: "updated" | "cleared"): void => {
        publish({ type: "processes_changed", reason });
      };

      const reapFinished = (): Effect.Effect<void> =>
        Effect.gen(function* () {
          const map = yield* Ref.get(registry);
          const finished = Array.from(HashMap.values(map))
            .filter(
              (record) =>
                isFinishedStatus(record.status) && record.endTime !== null,
            )
            .sort(
              (a, b) =>
                (a.endTime ?? 0) - (b.endTime ?? 0) ||
                (a.completionSequence ?? 0) - (b.completionSequence ?? 0),
            );
          const overflow = finished.length - MAX_FINISHED_RECORDS;
          if (overflow <= 0) return;
          const cutoff = Date.now() - FINISHED_RECORD_GRACE_MS;
          let removed = 0;
          for (const record of finished.slice(0, overflow)) {
            if ((record.endTime ?? Number.POSITIVE_INFINITY) > cutoff) break;
            logs.removeLogs(pathsOf(record));
            output.clear(record.id);
            yield* Ref.update(registry, HashMap.remove(asProcessId(record.id)));
            yield* Ref.update(fibers, HashMap.remove(asProcessId(record.id)));
            removed += 1;
          }
          if (removed > 0) publishChanged("cleared");
        });

      const transition = (
        record: ManagedProcessRecord,
        status: ProcessStatus,
      ): Effect.Effect<void> =>
        Effect.gen(function* () {
          if (record.status === status) return;
          record.status = status;
          if (!isFinishedStatus(status)) {
            publishChanged("updated");
            return;
          }
          completionSequence += 1;
          record.completionSequence ??= completionSequence;
          publish({ type: "process_ended", info: formatProcess(record) });
          yield* reapFinished();
        });

      const finalizeKilled = (
        record: ManagedProcessRecord,
      ): Effect.Effect<void> =>
        Effect.gen(function* () {
          if (record.endTime !== null) return;
          record.endTime = Date.now();
          record.exitCode = null;
          record.success = false;
          record.endReason = record.lastSignalSent ? "signal" : "lost";
          record.signal = record.lastSignalSent
            ? formatSignalInfo(record.lastSignalSent, platform)
            : null;
          yield* flushLogs(record);
          yield* transition(record, "killed");
        });

      const finalizeExit = (
        record: ManagedProcessRecord,
        code: number | null,
        signal: string | null,
      ): Effect.Effect<void> =>
        Effect.gen(function* () {
          if (record.endTime !== null) {
            yield* flushLogs(record);
            return;
          }
          const classification = classifyExit(code, signal, platform);
          const terminatedByUs =
            signal === null && code !== 0 && record.lastSignalSent !== null;
          record.exitCode = code;
          record.endTime = Date.now();
          if (terminatedByUs && record.lastSignalSent) {
            record.success = false;
            record.endReason = "signal";
            record.signal = formatSignalInfo(record.lastSignalSent, platform);
          } else {
            record.success = classification.success;
            record.endReason = classification.reason;
            record.signal = classification.signal;
            if (!classification.success && classification.note) {
              record.errorMessage = classification.note;
            }
          }
          yield* flushLogs(record);
          yield* transition(
            record,
            terminatedByUs || classification.reason === "signal"
              ? "killed"
              : "exited",
          );
        });

      const onChunk = (
        record: ManagedProcessRecord,
        source: "stdout" | "stderr",
        chunk: Uint8Array,
      ): void => {
        const buffer = Buffer.from(chunk);
        if (source === "stdout") {
          logs.appendStdout(record.stdoutFile, buffer);
          output.onStdoutChunk(record, buffer);
          return;
        }
        logs.appendStderr(record.stderrFile, buffer);
        output.onStderrChunk(record, buffer);
      };

      const consume = (
        reader: (
          onChunk: (chunk: Uint8Array) => void,
          drain?: () => Promise<void>,
        ) => Effect.Effect<void>,
        handler: (chunk: Uint8Array) => void,
        drain?: () => Promise<void>,
      ): Effect.Effect<void> =>
        reader(handler, drain).pipe(Effect.orElseSucceed(() => undefined));

      const trackHandle = (
        id: ProcessId,
        record: ManagedProcessRecord,
        handle: ChildHandle,
      ): Effect.Effect<void, never, Scope.Scope> =>
        Effect.gen(function* () {
          record.pid = handle.pid;
          yield* Ref.update(handles, HashMap.set(id, handle));
          let settled = false;
          yield* Effect.addFinalizer(() =>
            Effect.gen(function* () {
              yield* Ref.update(handles, HashMap.remove(id));
              if (settled) return;
              handle.kill();
              yield* Effect.timeoutOption(handle.exited, KILL_EXIT_WAIT);
            }),
          );
          publish({ type: "process_started", info: formatProcess(record) });
          const paths = pathsOf(record);
          yield* Effect.forkScoped(
            consume(
              handle.consumeStdout,
              (chunk) => onChunk(record, "stdout", chunk),
              () => logs.waitForDrain(paths, "stdout"),
            ),
          );
          yield* Effect.forkScoped(
            consume(
              handle.consumeStderr,
              (chunk) => onChunk(record, "stderr", chunk),
              () => logs.waitForDrain(paths, "stderr"),
            ),
          );
          const exit = yield* handle.exited;
          settled = true;
          yield* Effect.uninterruptible(
            finalizeExit(record, exit.code, exit.signal),
          );
        });

      const runProcess = (
        id: ProcessId,
        record: ManagedProcessRecord,
        request: {
          command: string;
          cwd: string;
          env: NodeJS.ProcessEnv;
        },
      ): Effect.Effect<void> =>
        Effect.gen(function* () {
          const spawned: SpawnOutcome = yield* spawner.spawn({
            ...request,
            shellPath: getShellPath(),
            shellKind: getShellKind(),
          });
          if ("_tag" in spawned) {
            record.exitCode = -1;
            record.success = false;
            record.endReason = "spawn_error";
            record.errorMessage = spawned.message;
            record.endTime = Date.now();
            logs.appendErrorLine(record.stderrFile, spawned.message);
            publish({ type: "process_started", info: formatProcess(record) });
            yield* flushLogs(record);
            yield* transition(record, "exited");
            return;
          }
          yield* trackHandle(id, record, spawned);
        }).pipe(
          Effect.scoped,
          Effect.onInterrupt(() => finalizeKilled(record)),
          Effect.orElseSucceed(() => undefined),
        );

      const createRecord = (
        name: string,
        command: string,
        cwd: string,
        paths: ProcessLogPaths,
        pid: number,
        startTime: number,
      ): ManagedProcessRecord => ({
        id: "",
        name,
        pid,
        command,
        cwd,
        startTime,
        endTime: null,
        status: "running",
        exitCode: null,
        success: null,
        stdoutFile: paths.stdoutFile,
        stderrFile: paths.stderrFile,
        combinedFile: paths.combinedFile,
        endReason: null,
        signal: null,
        errorMessage: null,
        stdin: null,
        stdinClosed: false,
        lastSignalSent: null,
        completionSequence: null,
        stdoutPendingLine: Buffer.alloc(0),
        stderrPendingLine: Buffer.alloc(0),
        stdoutLineOverflowed: false,
        stderrLineOverflowed: false,
        appendedLines: [],
        droppedLineCount: 0,
      });

      const register = (
        record: ManagedProcessRecord,
        program: Effect.Effect<void>,
      ): Effect.Effect<void> =>
        Effect.gen(function* () {
          yield* Ref.update(
            registry,
            HashMap.set(asProcessId(record.id), record),
          );
          const fiber = yield* Effect.forkIn(program, scope);
          yield* Ref.update(fibers, HashMap.set(asProcessId(record.id), fiber));
        });
      const waitForEnd = (id: ProcessId): Effect.Effect<void> =>
        Effect.gen(function* () {
          for (;;) {
            const record = yield* recordOf(id);
            if (!record || isFinishedStatus(record.status)) return;
            yield* Effect.sleep("20 millis");
          }
        });

      const start = (input: StartInput): Effect.Effect<ProcessInfo> =>
        Effect.gen(function* () {
          const map = yield* Ref.get(registry);
          const id = randomProcessId((candidate) =>
            HashMap.has(map, asProcessId(candidate)),
          );
          const paths = logs.createLogs(id);
          const record = createRecord(
            input.name,
            input.command,
            input.cwd,
            paths,
            -1,
            Date.now(),
          );
          record.id = id;
          yield* register(
            record,
            runProcess(id, record, {
              command: input.command,
              cwd: input.cwd,
              env: input.env ?? process.env,
            }),
          );
          input.onSpawn?.(formatProcess(record));
          yield* Effect.race(
            Effect.sleep(`${startExitGraceMs} millis`),
            waitForEnd(id),
          );
          return formatProcess(record);
        });

      const adopt = (input: AdoptInput): Effect.Effect<ProcessInfo> =>
        Effect.gen(function* () {
          const map = yield* Ref.get(registry);
          const id = randomProcessId((candidate) =>
            HashMap.has(map, asProcessId(candidate)),
          );
          const paths = logs.createLogs(id);
          const record = createRecord(
            input.name,
            input.command,
            input.cwd,
            paths,
            input.handle.pid,
            input.startTime ?? Date.now(),
          );
          record.id = id;
          if (input.initialStdout?.length) {
            logs.appendStdout(record.stdoutFile, input.initialStdout);
            output.onStdoutChunk(record, input.initialStdout);
          }
          if (input.initialStderr?.length) {
            logs.appendStderr(record.stderrFile, input.initialStderr);
            output.onStderrChunk(record, input.initialStderr);
          }
          yield* register(
            record,
            trackHandle(id, record, input.handle).pipe(
              Effect.scoped,
              Effect.onInterrupt(() => finalizeKilled(record)),
              Effect.orElseSucceed(() => undefined),
            ),
          );
          return formatProcess(record);
        });

      const list = (): Effect.Effect<ProcessInfo[]> =>
        Effect.map(Ref.get(registry), (map) =>
          Array.from(HashMap.values(map)).map((record) =>
            formatProcess(record),
          ),
        );

      const get = (id: string): Effect.Effect<ProcessInfo | null> =>
        Effect.map(recordOf(asProcessId(id)), (record) =>
          record ? formatProcess(record) : null,
        );

      const rename = (
        id: string,
        name: string,
      ): Effect.Effect<ProcessInfo | null> =>
        Effect.gen(function* () {
          const record = yield* recordOf(asProcessId(id));
          if (!record) return null;
          record.name = name;
          publishChanged("updated");
          return formatProcess(record);
        });

      const output2 = (
        id: string,
        tailLines: number,
      ): Effect.Effect<{
        stdout: string[];
        stderr: string[];
        status: ProcessStatus;
      } | null> =>
        Effect.gen(function* () {
          const record = yield* recordOf(asProcessId(id));
          if (!record) return null;
          return {
            stdout: logs.readTailLines(record.stdoutFile, tailLines),
            stderr: logs.readTailLines(record.stderrFile, tailLines),
            status: record.status,
          };
        });

      const combinedOutput = (
        id: string,
        tailLines: number,
      ): Effect.Effect<Array<{
        type: "stdout" | "stderr";
        text: string;
      }> | null> =>
        Effect.gen(function* () {
          const record = yield* recordOf(asProcessId(id));
          if (!record) return null;
          return logs.getCombinedOutput(record.combinedFile, tailLines);
        });

      const fullOutput = (
        id: string,
      ): Effect.Effect<{ stdout: string; stderr: string } | null> =>
        Effect.gen(function* () {
          const record = yield* recordOf(asProcessId(id));
          if (!record) return null;
          return {
            stdout: logs.readFullFile(record.stdoutFile),
            stderr: logs.readFullFile(record.stderrFile),
          };
        });

      const logFiles = (id: string): Effect.Effect<ProcessLogPaths | null> =>
        Effect.gen(function* () {
          const record = yield* recordOf(asProcessId(id));
          return record ? pathsOf(record) : null;
        });

      const fileSize = (
        id: string,
      ): Effect.Effect<{ stdout: number; stderr: number } | null> =>
        Effect.gen(function* () {
          const record = yield* recordOf(asProcessId(id));
          return record ? logs.getFileSize(pathsOf(record)) : null;
        });

      const kill = (
        id: string,
        killOptions?: KillOptions,
      ): Effect.Effect<KillResult> =>
        Effect.gen(function* () {
          const key = asProcessId(id);
          const record = yield* recordOf(key);
          if (!record) {
            return {
              ok: false,
              info: emptyInfo(id),
              reason: "not_found",
            } satisfies KillResult;
          }
          if (!isLiveStatus(record.status)) {
            return {
              ok: true,
              info: formatProcess(record),
            } satisfies KillResult;
          }
          const signal = killOptions?.signal ?? "SIGTERM";
          const timeoutMs = killOptions?.timeoutMs ?? 3000;
          record.lastSignalSent = signal;
          record.status = "terminating";
          publishChanged("updated");

          spawner.signal(record.pid, signal);

          const deadline = Date.now() + timeoutMs;
          while (!isFinishedStatus(record.status) && Date.now() < deadline) {
            yield* Effect.sleep("25 millis");
          }

          if (!isFinishedStatus(record.status) && spawner.isAlive(record.pid)) {
            const handle = Option.getOrUndefined(
              HashMap.get(yield* Ref.get(handles), key),
            );
            handle?.kill();
            const killDeadline = Date.now() + 2000;
            while (
              !isFinishedStatus(record.status) &&
              (spawner.isAlive(record.pid) || record.endTime !== null) &&
              Date.now() < killDeadline
            ) {
              yield* Effect.sleep("25 millis");
            }
          }

          if (!spawner.isAlive(record.pid) && record.endTime === null) {
            yield* finalizeKilled(record);
          }

          if (spawner.isAlive(record.pid)) {
            record.status = "terminate_timeout";
            record.endReason = "kill_timeout";
            record.signal = formatSignalInfo(signal, platform);
            record.success = false;
            record.endTime = record.endTime ?? Date.now();
            yield* flushLogs(record);
            publishChanged("updated");
            return {
              ok: false,
              info: formatProcess(record),
              reason: "timeout",
            } satisfies KillResult;
          }

          return { ok: true, info: formatProcess(record) } satisfies KillResult;
        });

      const write = (
        id: string,
        data: string,
        writeOptions?: WriteOptions,
      ): Effect.Effect<WriteResult> =>
        Effect.gen(function* () {
          const key = asProcessId(id);
          const record = yield* recordOf(key);
          if (!record)
            return { ok: false, reason: "not_found" } satisfies WriteResult;
          if (!isLiveStatus(record.status)) {
            return {
              ok: false,
              reason: "process_exited",
            } satisfies WriteResult;
          }
          const handle = Option.getOrUndefined(
            HashMap.get(yield* Ref.get(handles), key),
          );
          if (!handle)
            return { ok: false, reason: "stdin_closed" } satisfies WriteResult;
          return handle.write(data, writeOptions?.end ?? false)
            ? ({ ok: true } satisfies WriteResult)
            : ({ ok: false, reason: "write_error" } satisfies WriteResult);
        });

      const clearFinished = (): Effect.Effect<number> =>
        Effect.gen(function* () {
          const map = yield* Ref.get(registry);
          let cleared = 0;
          for (const record of HashMap.values(map)) {
            if (!isFinishedStatus(record.status)) continue;
            logs.removeLogs(pathsOf(record));
            output.clear(record.id);
            yield* Ref.update(registry, HashMap.remove(asProcessId(record.id)));
            yield* Ref.update(fibers, HashMap.remove(asProcessId(record.id)));
            cleared += 1;
          }
          if (cleared > 0) publishChanged("cleared");
          return cleared;
        });

      const killAll = (): Effect.Effect<void> =>
        Effect.gen(function* () {
          const map = yield* Ref.get(registry);
          for (const record of HashMap.values(map)) {
            if (isLiveStatus(record.status) && record.lastSignalSent === null) {
              record.lastSignalSent = "SIGKILL";
            }
          }
          const tracked = Array.from(HashMap.values(yield* Ref.get(fibers)));
          yield* Effect.forEach(tracked, (fiber) => Fiber.interrupt(fiber), {
            concurrency: "unbounded",
          });
        });

      const shutdown = (): Effect.Effect<void> =>
        Effect.gen(function* () {
          yield* killAll();
          logs.cleanup();
          yield* Scope.close(scope, Exit.void);
        });

      return ProcessSupervisor.of({
        start,
        adopt,
        list,
        get,
        rename,
        output: output2,
        combinedOutput,
        fullOutput,
        logFiles,
        fileSize,
        kill,
        write,
        clearFinished,
        killAll,
        shutdown,
        events: Stream.fromPubSub(events),
      });
    }),
  );
}
