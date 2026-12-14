import { fileURLToPath } from "node:url";

import type {
  AgentSession,
  InlineExtension,
} from "@earendil-works/pi-coding-agent";

import processesExtension from "../../extensions/processes/index";
import { createPiCodingAgentHarness } from "./vendor/pi-evals/harness";

export const processesSkillPath = fileURLToPath(
  new URL("../../skills/pi-processes", import.meta.url),
);

type JsonObject = { [key: string]: JsonValue };
type JsonValue = string | number | boolean | null | JsonValue[] | JsonObject;

export type ProcessToolCall = {
  name: string;
  arguments: JsonObject;
};

export type ProcessEvalResult = {
  action: "start" | "update";
  processId: string | null;
  pid: number | null;
  status: string | null;
  ok: boolean;
  watchPatterns: string[];
};

export type ProcessEvalOutput = {
  response: string;
  toolCalls: ProcessToolCall[];
  bashCommands: string[];
  activeTools: string[];
  successfulStarts: number;
  processResults: ProcessEvalResult[];
};

const processesInlineExtension: InlineExtension = {
  name: "pi-processes",
  factory: processesExtension,
};

const processesSkillExtension: InlineExtension = {
  name: "pi-processes-skill",
  hidden: true,
  factory: (pi) => {
    pi.on("resources_discover", () => ({ skillPaths: [processesSkillPath] }));
  },
};

export function createProcessesHarness(name = "processes-extension") {
  return createPiCodingAgentHarness({
    name,
    extensions: [processesInlineExtension],
    output: ({ response, session }) => buildOutput(response, session),
  });
}

export function createProcessesHarnessWithSkill(
  name = "processes-extension-with-skill",
) {
  return createPiCodingAgentHarness({
    name,
    extensions: [processesInlineExtension, processesSkillExtension],
    output: ({ response, session }) => buildOutput(response, session),
  });
}

export function buildOutput(
  response: string,
  session: Pick<AgentSession, "messages" | "getActiveToolNames">,
): ProcessEvalOutput {
  const processResults: ProcessEvalResult[] = [];
  for (const message of session.messages) {
    if (message.role !== "toolResult" || message.toolName !== "process")
      continue;
    const details = message.details as JsonObject | undefined;
    if (details?.action !== "start" && details?.action !== "update") continue;
    const process = isJsonObject(details.process) ? details.process : {};
    const notify = isJsonObject(details.notify) ? details.notify : {};
    const watches = isJsonObject(details.watches) ? details.watches : {};
    const items =
      details.action === "start" ? notify.logMatches : watches.items;
    processResults.push({
      action: details.action,
      processId: typeof process.id === "string" ? process.id : null,
      pid: typeof process.pid === "number" ? process.pid : null,
      status: typeof process.status === "string" ? process.status : null,
      ok:
        !message.isError && (details.action === "start" || details.ok === true),
      watchPatterns: Array.isArray(items)
        ? items.flatMap((item) =>
            isJsonObject(item) && typeof item.pattern === "string"
              ? [item.pattern]
              : [],
          )
        : [],
    });
  }
  return {
    response,
    toolCalls: toolCallsNamed(session, "process"),
    bashCommands: toolCallsNamed(session, "bash")
      .map((call) => call.arguments.command)
      .filter((command): command is string => typeof command === "string"),
    activeTools: session.getActiveToolNames(),
    successfulStarts: successfulStartResults(processResults).length,
    processResults,
  };
}

function toolCallsNamed(
  session: Pick<AgentSession, "messages">,
  toolName: string,
): ProcessToolCall[] {
  const calls: ProcessToolCall[] = [];
  for (const message of session.messages) {
    if (message.role !== "assistant") continue;
    for (const part of message.content) {
      if (part.type !== "toolCall" || part.name !== toolName) continue;
      calls.push({
        name: part.name,
        arguments: (part.arguments ?? {}) as JsonObject,
      });
    }
  }
  return calls;
}

export function callsWithAction(
  calls: ProcessToolCall[],
  action: string,
): ProcessToolCall[] {
  return calls.filter((call) => call.arguments.action === action);
}

export function hasLogMatchWatch(call: ProcessToolCall): boolean {
  const notify = call.arguments.notify;
  if (isJsonObject(notify) && Array.isArray(notify.logMatches)) {
    return notify.logMatches.length > 0;
  }
  const watches = call.arguments.watches;
  if (isJsonObject(watches) && Array.isArray(watches.items)) {
    return watches.items.length > 0;
  }
  return false;
}

function successfulStartResults(
  results: ProcessEvalResult[],
): ProcessEvalResult[] {
  return results.filter(
    (result) =>
      result.action === "start" &&
      result.ok &&
      result.processId !== null &&
      result.pid !== null &&
      Number.isInteger(result.pid) &&
      result.pid > 0 &&
      result.status === "running",
  );
}

export function watchPatternsForStartedProcess(
  results: ProcessEvalResult[],
  updatesOnly = false,
): string[] {
  const starts = successfulStartResults(results);
  return results.flatMap((result) =>
    result.ok &&
    starts.some((start) => start.processId === result.processId) &&
    (result.action === "update" || (!updatesOnly && starts.includes(result)))
      ? result.watchPatterns
      : [],
  );
}

function isJsonObject(value: JsonValue | undefined): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
