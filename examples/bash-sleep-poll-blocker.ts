import { dirname } from "node:path";

import { parse, type Statement } from "@aliou/sh";
import type {
  BashToolCallEvent,
  ExtensionAPI,
  ToolCallEventResult,
} from "@earendil-works/pi-coding-agent";

interface ProcessStartDetails {
  process?: {
    id?: string;
    stdoutFile?: string;
    stderrFile?: string;
  };
}

function isSleepCommand(command: {
  words?: Array<{ parts?: Array<{ type?: string; value?: string }> }>;
}): boolean {
  const part = command.words?.[0]?.parts?.[0];
  return part?.type === "Literal" && part.value === "sleep";
}

function containsSleep(node: unknown): boolean {
  if (!node || typeof node !== "object") return false;
  const n = node as Record<string, unknown>;
  if (n.type === "SimpleCommand" && isSleepCommand(n as never)) return true;
  for (const value of Object.values(n)) {
    const children = Array.isArray(value) ? value : [value];
    for (const child of children) {
      if (child && typeof child === "object" && containsSleep(child)) {
        return true;
      }
    }
  }
  return false;
}

type SleepPoll = { path: string; processId: string }[] | null;
type LogHit = Exclude<SleepPoll, null>[number];

function matchParsed(command: string, paths: Map<string, string>): SleepPoll {
  let body: Statement[];
  try {
    body = parse(command).ast.body ?? [];
  } catch {
    return null;
  }

  const statements = body.filter(
    (stmt) => stmt.pos && stmt.end,
  ) as Required<Statement>[];
  const sleeping = statements
    .filter((stmt) => containsSleep(stmt.command))
    .map((stmt) => command.slice(stmt.pos.offset, stmt.end.offset));
  if (sleeping.length === 0) return null;

  const hits: SleepPoll = [];
  for (const [path, processId] of paths) {
    const readsLog = statements.some((stmt) =>
      command.slice(stmt.pos.offset, stmt.end.offset).includes(path),
    );
    if (readsLog) hits.push({ path, processId });
  }
  return hits.length > 0 ? hits : null;
}

function matchRaw(command: string, paths: Map<string, string>): SleepPoll {
  if (!/\bsleep\s+\S/.test(command)) return null;
  const hits: SleepPoll = [];
  for (const [path, processId] of paths) {
    if (command.includes(path)) hits.push({ path, processId });
  }
  return hits.length > 0 ? hits : null;
}

function blockReason(hits: LogHit[]): string {
  const targets = hits
    .map((hit) => `- ${hit.path} (process ${hit.processId})`)
    .join("\n");
  return (
    "Blocked: this command sleeps before reading a managed process log:\n" +
    `${targets}\n\n` +
    "pi-processes watches that process and sends an exit notification as " +
    "soon as it finishes, which starts a new turn automatically. Do not " +
    "wait by sleeping: end your turn now and the notification will wake " +
    "you.\n\n" +
    "If you need current output right now, read the log once without a " +
    "sleep (or use the process tool), but do not poll."
  );
}

export default function bashSleepPollBlocker(pi: ExtensionAPI) {
  const logPaths = new Map<string, string>();

  const register = (path: string | undefined, processId: string): void => {
    if (path) logPaths.set(path, processId);
  };

  pi.on("tool_result", (event) => {
    if (event.toolName !== "process" || event.isError) return;
    const proc = (event.structuredContent as ProcessStartDetails | undefined)
      ?.process;
    if (!proc?.id) return;
    register(proc.stdoutFile, proc.id);
    register(proc.stderrFile, proc.id);
    if (proc.stdoutFile) {
      register(`${dirname(proc.stdoutFile)}/${proc.id}-combined.log`, proc.id);
    }
  });

  pi.on("tool_call", (event) => {
    if (event.toolName !== "bash") return;
    const { command } = (event as BashToolCallEvent).input;
    const hits = matchParsed(command, logPaths) ?? matchRaw(command, logPaths);
    if (!hits) return;

    return {
      block: true,
      terminate: true,
      reason: blockReason(hits),
    } satisfies ToolCallEventResult;
  });
}
