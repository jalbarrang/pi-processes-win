import { posixPlatform } from "./posix";
import type { ProcessPlatform } from "./types";
import { win32Platform } from "./win32";

let override: ProcessPlatform | null = null;

export function getPlatform(): ProcessPlatform {
  if (override) return override;
  return process.platform === "win32" ? win32Platform : posixPlatform;
}

/** Swap the platform in tests without touching `process.platform`. */
export function setPlatformForTests(platform: ProcessPlatform | null): void {
  override = platform;
}

export { posixPlatform } from "./posix";
export type {
  ExitDescription,
  ProcessPlatform,
  ResolveShellOptions,
  ShellKind,
  ShellPreference,
  ShellSpec,
  SpawnOptions,
} from "./types";
export { SHELL_KINDS } from "./types";
export { win32Platform } from "./win32";
