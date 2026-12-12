export const SHELL_KINDS = ["bash", "pwsh", "powershell", "cmd"] as const;

export type ShellKind = (typeof SHELL_KINDS)[number];

export type ShellPreference = ShellKind | "auto";

export interface ShellSpec {
  readonly kind: ShellKind;
  readonly executable: string;
  readonly argv: string[];
}

export function isShellKind(value: string): value is ShellKind {
  return (SHELL_KINDS as readonly string[]).includes(value);
}
