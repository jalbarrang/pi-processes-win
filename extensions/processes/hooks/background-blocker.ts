import type {
  Command,
  Program,
  SimpleCommand,
  Statement,
  Word,
} from "@aliou/sh";
import { parse } from "@aliou/sh";
import type {
  BashToolCallEvent,
  ExtensionAPI,
  ToolCallEventResult,
} from "@earendil-works/pi-coding-agent";

import { t } from "../i18n";

const BACKGROUND_KEYWORDS = new Set(["nohup", "disown", "setsid"]);

function getCommandName(word: Word): string | undefined {
  const firstPart = word.parts?.[0];
  if (firstPart?.type === "Literal") {
    return firstPart.value;
  }
  return undefined;
}

function isBackgroundSimpleCommand(cmd: SimpleCommand): boolean {
  const firstName = cmd.words?.[0] ? getCommandName(cmd.words[0]) : undefined;
  return firstName !== undefined && BACKGROUND_KEYWORDS.has(firstName);
}

function walkCommand(command: Command, isBg: { value: boolean }): void {
  switch (command.type) {
    case "SimpleCommand":
      if (isBackgroundSimpleCommand(command)) {
        isBg.value = true;
      }
      break;

    case "Pipeline":
      for (const stmt of command.commands ?? []) {
        walkStatement(stmt, isBg);
        if (isBg.value) return;
      }
      break;

    case "Logical":
      walkStatement(command.left, isBg);
      if (isBg.value) return;
      walkStatement(command.right, isBg);
      break;

    case "Subshell":
    case "Block":
      for (const stmt of command.body ?? []) {
        walkStatement(stmt, isBg);
        if (isBg.value) return;
      }
      break;

    case "IfClause":
      for (const stmt of command.cond ?? []) {
        walkStatement(stmt, isBg);
        if (isBg.value) return;
      }
      for (const stmt of command.then ?? []) {
        walkStatement(stmt, isBg);
        if (isBg.value) return;
      }
      for (const stmt of command.else ?? []) {
        walkStatement(stmt, isBg);
        if (isBg.value) return;
      }
      break;

    case "WhileClause":
    case "ForClause":
    case "SelectClause":
    case "CStyleLoop":
      for (const stmt of command.body ?? []) {
        walkStatement(stmt, isBg);
        if (isBg.value) return;
      }
      break;

    case "FunctionDecl":
      for (const stmt of command.body ?? []) {
        walkStatement(stmt, isBg);
        if (isBg.value) return;
      }
      break;

    case "CaseClause":
      for (const item of command.items ?? []) {
        for (const stmt of item.body ?? []) {
          walkStatement(stmt, isBg);
          if (isBg.value) return;
        }
      }
      break;

    default:
      break;
  }
}

function walkStatement(stmt: Statement, isBg: { value: boolean }): void {
  if (stmt.background) {
    isBg.value = true;
    return;
  }
  if (stmt.command) {
    walkCommand(stmt.command, isBg);
  }
}

export function isBackgroundCommand(command: string): boolean {
  let program: Program;

  try {
    const result = parse(command);
    program = result.ast;
  } catch {
    return /\s*&\s*$/.test(command);
  }

  const isBg = { value: false };

  for (const stmt of program.body ?? []) {
    walkStatement(stmt, isBg);
    if (isBg.value) return true;
  }

  return false;
}

export function registerBackgroundBlocker(
  pi: ExtensionAPI,
  isEnabled: () => boolean,
): void {
  pi.on("tool_call", (event) => {
    if (!isEnabled()) return;

    if (event.toolName !== "bash") return;

    const bashEvent = event as BashToolCallEvent;
    const command = bashEvent.input.command;

    if (isBackgroundCommand(command)) {
      return {
        block: true,
        reason: t("process.blocker.background_command"),
      } satisfies ToolCallEventResult;
    }
  });
}
