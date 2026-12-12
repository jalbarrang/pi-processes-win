import type { ToolExposure } from "@earendil-works/pi-coding-agent";

import type { ShellPreference } from "../../../src/platform/types";
import type { ProcessProtocolConfig } from "../../shared/protocol";

export const TOOL_EXPOSURES = [
  "direct",
  "model-only",
  "codemode",
  "deferred",
  "hidden",
] as const satisfies readonly ToolExposure[];

export interface ExecutionConfig {
  shellPath?: string;

  shellKind?: ShellPreference;
}

export interface InterceptionConfig {
  blockBackgroundCommands?: boolean;
}

export interface ProcessListConfig {
  maxPreviewLines?: number;

  maxVisibleProcesses?: number;
}

export interface OutputConfig {
  defaultTailLines?: number;

  maxOutputLines?: number;

  maxOutputBytes?: number;
}

export interface FollowConfig {
  enabledByDefault?: boolean;

  autoHideOnFinish?: boolean;
}

export interface WidgetConfig {
  showStatusWidget?: boolean;

  dockDefaultState?: "closed" | "collapsed" | "expanded";

  dockHeight?: number;
}

export interface ProcessConfig {
  execution?: ExecutionConfig;

  interception?: InterceptionConfig;

  processList?: ProcessListConfig;

  output?: OutputConfig;

  follow?: FollowConfig;

  widget?: WidgetConfig;
  toolExposure?: ToolExposure;
}

export type { ProcessProtocolConfig };
