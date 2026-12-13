import { describe, expect, it } from "vitest";
import { Effect, Layer, ManagedRuntime } from "effect";

import { type ChildHandle, Spawner } from "./ports";
import { ProcessSupervisor, layer as supervisorLayer } from "./supervisor";
import { logsLayer } from "../infrastructure/log";
import { ProcessLogStore } from "../infrastructure/log/process-log-store";
import type { ProcessLogPaths } from "./records";
import type { ManagerEvent } from "../types";

class SlowFinishLogStore extends ProcessLogStore {
  constructor(private readonly finishDelayMs: number) {
    super();
  }

  override async finish(paths: ProcessLogPaths): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, this.finishDelayMs));
    return super.finish(paths);
  }
}

interface Harness {
  readonly handle: ChildHandle;
  readonly exit: (code: number | null, signal: string | null) => void;
  readonly runtime: ManagedRuntime.ManagedRuntime<ProcessSupervisor, never>;
  readonly store: ProcessLogStore;
  readonly events: ManagerEvent[];
  readonly killed: () => number;
}

function harness(
  platform: "posix" | "win32" = "posix",
  options: {
    killExits?: boolean;
    signalExits?: boolean;
    startExitGraceMs?: number;
    logFinishDelayMs?: number;
  } = {},
): Harness {
  const killExits = options.killExits ?? true;
  let resolveExit: (value: {
    code: number | null;
    signal: string | null;
  }) => void = () => undefined;
  const exited = new Promise<{ code: number | null; signal: string | null }>(
    (resolve) => {
      resolveExit = resolve;
    },
  );

  let alive = true;
  let killCount = 0;
  const events: ManagerEvent[] = [];
  const handle: ChildHandle = {
    pid: 4242,
    exited: Effect.promise(() => exited),
    consumeStdout: () => Effect.succeed(undefined),
    consumeStderr: () => Effect.succeed(undefined),
    write: () => true,
    kill: () => {
      killCount += 1;
      if (!killExits) return;
      alive = false;
      resolveExit({ code: 1, signal: null });
    },
  };

  const store = options.logFinishDelayMs
    ? new SlowFinishLogStore(options.logFinishDelayMs)
    : new ProcessLogStore();
  const spawner = {
    spawn: () => Effect.succeed(handle),
    signal: (_pid: number, signal: string) => {
      if (!options.signalExits) return;
      alive = false;
      resolveExit({ code: null, signal });
    },
    isAlive: () => alive,
  };

  const runtime = ManagedRuntime.make(
    supervisorLayer({
      platform,
      startExitGraceMs: options.startExitGraceMs ?? 5,
      onEvent: (event) => {
        events.push(event);
      },
    }).pipe(
      Layer.provide(
        Layer.mergeAll(Layer.succeed(Spawner, spawner), logsLayer(store)),
      ),
    ),
  );

  return {
    handle,
    exit: (code, signal) => {
      alive = false;
      resolveExit({ code, signal });
    },
    runtime,
    store,
    events,
    killed: () => killCount,
  };
}

function program<A>(
  runtime: ManagedRuntime.ManagedRuntime<ProcessSupervisor, never>,
  f: (supervisor: ProcessSupervisor["Service"]) => Effect.Effect<A>,
): Promise<A> {
  return runtime.runPromise(Effect.flatMap(ProcessSupervisor, f));
}

async function waitForStatus(
  runtime: ManagedRuntime.ManagedRuntime<ProcessSupervisor, never>,
  id: string,
  status: string,
): Promise<string> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const info = await program(runtime, (supervisor) => supervisor.get(id));
    if (info?.status === status) return info.status;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  const info = await program(runtime, (supervisor) => supervisor.get(id));
  return info?.status ?? "missing";
}

describe("ProcessSupervisor", () => {
  it("does not kill the process tree after a clean exit", async () => {
    const test = harness();
    const info = await program(test.runtime, (supervisor) =>
      supervisor.start({ name: "clean", command: "true", cwd: "/tmp" }),
    );

    test.exit(0, null);
    expect(await waitForStatus(test.runtime, info.id, "exited")).toBe("exited");
    expect(test.killed()).toBe(0);

    await test.runtime.dispose();
    test.store.cleanup();
  });

  it("reports a timeout without emitting a second end event", async () => {
    const test = harness("posix", { killExits: false });
    const info = await program(test.runtime, (supervisor) =>
      supervisor.start({ name: "stuck", command: "serve", cwd: "/tmp" }),
    );

    const result = await program(test.runtime, (supervisor) =>
      supervisor.kill(info.id, { timeoutMs: 20 }),
    );

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("timeout");

    const ended = test.events.filter(
      (event) => event.type === "process_ended" && event.info.id === info.id,
    );
    expect(ended).toHaveLength(0);

    const after = await program(test.runtime, (supervisor) =>
      supervisor.get(info.id),
    );
    expect(after?.status).toBe("terminate_timeout");

    await test.runtime.dispose();
    test.store.cleanup();
  });

  it("returns the final status from start when the process exits during the grace window", async () => {
    const test = harness("posix", {
      startExitGraceMs: 2_000,
      logFinishDelayMs: 100,
    });
    const started = program(test.runtime, (supervisor) =>
      supervisor.start({ name: "quick-fail", command: "exit 7", cwd: "/tmp" }),
    );
    test.exit(7, null);

    const info = await started;
    expect(info.status).toBe("exited");
    expect(info.exitCode).toBe(7);

    await test.runtime.dispose();
    test.store.cleanup();
  });

  it("returns the final status from kill once the process exits", async () => {
    const test = harness("posix", {
      signalExits: true,
      logFinishDelayMs: 100,
    });
    const info = await program(test.runtime, (supervisor) =>
      supervisor.start({ name: "server", command: "serve", cwd: "/tmp" }),
    );

    const result = await program(test.runtime, (supervisor) =>
      supervisor.kill(info.id),
    );
    expect(result.ok).toBe(true);
    expect(result.info.status).toBe("killed");

    await test.runtime.dispose();
    test.store.cleanup();
  });

  it("registers a started process and lists it", async () => {
    const test = harness();
    const info = await program(test.runtime, (supervisor) =>
      supervisor.start({ name: "dev", command: "npm run dev", cwd: "/tmp" }),
    );

    expect(info.name).toBe("dev");
    expect(info.pid).toBe(4242);
    expect(info.status).toBe("running");
    expect(info.id).toMatch(/^proc_/);

    const listed = await program(test.runtime, (supervisor) =>
      supervisor.list(),
    );
    expect(listed).toHaveLength(1);

    await test.runtime.dispose();
    test.store.cleanup();
  });

  it("marks a clean exit as success", async () => {
    const test = harness();
    const info = await program(test.runtime, (supervisor) =>
      supervisor.start({ name: "build", command: "true", cwd: "/tmp" }),
    );

    test.exit(0, null);
    expect(await waitForStatus(test.runtime, info.id, "exited")).toBe("exited");

    const ended = await program(test.runtime, (supervisor) =>
      supervisor.get(info.id),
    );
    expect(ended?.success).toBe(true);
    expect(ended?.exitCode).toBe(0);

    await test.runtime.dispose();
    test.store.cleanup();
  });

  it("treats a taskkill style exit as killed, not crashed", async () => {
    const test = harness("win32");
    const info = await program(test.runtime, (supervisor) =>
      supervisor.start({ name: "server", command: "serve", cwd: "/tmp" }),
    );

    const result = await program(test.runtime, (supervisor) =>
      supervisor.kill(info.id, { timeoutMs: 20 }),
    );

    expect(result.ok).toBe(true);
    expect(result.info.status).toBe("killed");
    expect(result.info.endReason).toBe("signal");

    await test.runtime.dispose();
    test.store.cleanup();
  });

  it("records the Windows Ctrl+C exit code as an explanation", async () => {
    const test = harness("win32");
    const info = await program(test.runtime, (supervisor) =>
      supervisor.start({ name: "interrupted", command: "serve", cwd: "/tmp" }),
    );

    test.exit(-1073741510, null);
    expect(await waitForStatus(test.runtime, info.id, "exited")).toBe("exited");

    const ended = await program(test.runtime, (supervisor) =>
      supervisor.get(info.id),
    );
    expect(ended?.errorMessage).toContain("Ctrl+C");

    await test.runtime.dispose();
    test.store.cleanup();
  });

  it("forgets finished processes on clear", async () => {
    const test = harness();
    const info = await program(test.runtime, (supervisor) =>
      supervisor.start({ name: "done", command: "true", cwd: "/tmp" }),
    );
    test.exit(0, null);
    await waitForStatus(test.runtime, info.id, "exited");

    const cleared = await program(test.runtime, (supervisor) =>
      supervisor.clearFinished(),
    );
    expect(cleared).toBe(1);
    expect(
      await program(test.runtime, (supervisor) => supervisor.list()),
    ).toHaveLength(0);
    expect(
      await program(test.runtime, (supervisor) => supervisor.get(info.id)),
    ).toBeNull();

    await test.runtime.dispose();
    test.store.cleanup();
  });

  it("reports kill of an unknown id as not found", async () => {
    const test = harness();
    const result = await program(test.runtime, (supervisor) =>
      supervisor.kill("proc_dead"),
    );

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("not_found");

    await test.runtime.dispose();
    test.store.cleanup();
  });
});
