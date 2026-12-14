import type { ChildProcess } from "node:child_process";
import { spawn } from "node:child_process";
import { Effect, Layer } from "effect";

import type {
  ChildExit,
  ChildHandle,
  SpawnRequest,
} from "../../application/ports";
import { Spawner } from "../../application/ports";
import { isAlive, killTreeQuietly } from "../kill";
import { assignToSessionJob } from "../job";
import { bootstrapCommandEncoding, resolveShell } from "../shell";

function exitedEffect(child: ChildProcess): Effect.Effect<ChildExit> {
  return Effect.promise(
    () =>
      new Promise<ChildExit>((resolve) => {
        const settle = (code: number | null, signal: string | null) => {
          resolve({ code, signal });
        };
        child.once("close", (code, signal) => settle(code, signal));
        child.once("error", () => settle(-1, null));
        const streamsEnded =
          (child.stdout?.readableEnded ?? true) &&
          (child.stderr?.readableEnded ?? true);
        if (child.exitCode !== null && streamsEnded) {
          settle(child.exitCode, child.signalCode ?? null);
        }
      }),
  );
}

function consumeEffect(
  child: ChildProcess,
  stream: "stdout" | "stderr",
  onChunk: (chunk: Uint8Array) => void,
  drain?: () => Promise<void>,
): Effect.Effect<void> {
  return Effect.promise(async () => {
    const source = stream === "stdout" ? child.stdout : child.stderr;
    if (!source) return;
    for await (const chunk of source) {
      onChunk(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      if (drain) await drain();
    }
  });
}

export function handleForChild(child: ChildProcess): ChildHandle {
  if (typeof child.pid === "number") assignToSessionJob(child.pid);
  return {
    pid: child.pid ?? -1,
    exited: exitedEffect(child),
    consumeStdout: (onChunk, drain) =>
      consumeEffect(child, "stdout", onChunk, drain),
    consumeStderr: (onChunk, drain) =>
      consumeEffect(child, "stderr", onChunk, drain),
    write: (data, end) => {
      const stdin = child.stdin;
      if (!stdin || stdin.destroyed) return false;
      try {
        stdin.write(data);
        if (end) stdin.end();
        return true;
      } catch {
        return false;
      }
    },
    kill: () => {
      if (typeof child.pid === "number") killTreeQuietly(child.pid, "SIGKILL");
    },
  };
}

function spawnHandle(
  request: SpawnRequest,
): { child: ChildProcess } | { _tag: "SpawnFailure"; message: string } {
  try {
    const shell = resolveShell({
      shellPath: request.shellPath,
      shellKind: request.shellKind,
      env: request.env,
    });
    const child = spawn(
      shell.executable,
      [...shell.argv, bootstrapCommandEncoding(shell, request.command)],
      {
        cwd: request.cwd,
        env: request.env,
        stdio: ["pipe", "pipe", "pipe"],
        detached: true,
        windowsHide: process.platform === "win32",
      },
    );
    child.unref();
    return { child };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { _tag: "SpawnFailure", message };
  }
}

function firstSpawnError(child: ChildProcess): Effect.Effect<string> {
  return Effect.promise(
    () =>
      new Promise<string>((resolve) => {
        child.once("error", (error: Error) => resolve(error.message));
        setTimeout(() => resolve("spawn failed"), 2000);
      }),
  );
}

export const spawnerLayer: Layer.Layer<Spawner> = Layer.succeed(Spawner, {
  spawn: (request) =>
    Effect.gen(function* () {
      const spawned = spawnHandle(request);
      if ("_tag" in spawned) return spawned;
      if (spawned.child.pid === undefined) {
        const message = yield* firstSpawnError(spawned.child);
        return { _tag: "SpawnFailure" as const, message };
      }
      return handleForChild(spawned.child);
    }),
  signal: (pid, signal) => {
    if (!Number.isInteger(pid) || pid <= 0) return;
    if (process.platform === "win32") {
      killTreeQuietly(pid, signal);
      return;
    }
    try {
      process.kill(-pid, signal);
    } catch {
      return;
    }
  },
  isAlive,
});
