import { truncateToWidth } from "@aliou/pi-utils-ui";
import type { Theme } from "@earendil-works/pi-coding-agent";
import { type Component, visibleWidth } from "@earendil-works/pi-tui";

export type ShortcutLabelStyle = "plain" | "dim" | "accent";

export interface ShortcutLabelSegment {
  text: string;
  style?: ShortcutLabelStyle;
}

export interface ShortcutHint {
  key: string;

  label: string | ShortcutLabelSegment[];
}

const SEPARATOR = "  ";

export const SHORTCUTS_KEY = "?";

function styleSegment(
  text: string,
  style: ShortcutLabelStyle,
  theme: Theme,
): string {
  if (text.length === 0) return "";
  if (style === "dim") return theme.fg("dim", text);
  if (style === "accent") return theme.fg("accent", text);
  return text;
}

function segmentsOf(label: ShortcutHint["label"]): ShortcutLabelSegment[] {
  return typeof label === "string" ? [{ text: label }] : label;
}

function isMinimal(hint: ShortcutHint): boolean {
  if (hint.key.length !== 1) return false;
  return segmentsOf(hint.label).some((segment) =>
    segment.text.includes(hint.key),
  );
}

function renderShortcutHint(hint: ShortcutHint, theme: Theme): string {
  if (isMinimal(hint)) {
    const key = theme.fg("accent", theme.bold(hint.key));
    return segmentsOf(hint.label)
      .map((segment) => {
        const style = segment.style ?? "plain";
        return segment.text
          .split(hint.key)
          .map((piece) => styleSegment(piece, style, theme))
          .join(key);
      })
      .join("");
  }

  const label =
    typeof hint.label === "string"
      ? hint.label
      : segmentsOf(hint.label)
          .map((segment) =>
            styleSegment(segment.text, segment.style ?? "plain", theme),
          )
          .join("");
  return `${theme.fg("dim", hint.key)} ${label}`;
}

function renderMoreHint(theme: Theme): string {
  return `${theme.fg("accent", theme.bold(SHORTCUTS_KEY))}${theme.fg("dim", " more")}`;
}

export function renderShortcutHints(
  hints: ShortcutHint[],
  theme: Theme,
  width: number,
): string {
  const rendered = hints.map((hint) => renderShortcutHint(hint, theme));
  const full = rendered.join(SEPARATOR);
  if (visibleWidth(full) <= width) {
    return truncateToWidth(full, width, "", true);
  }

  let line = renderMoreHint(theme);
  for (const hint of rendered) {
    const next = `${line}${SEPARATOR}${hint}`;
    if (visibleWidth(next) > width) break;
    line = next;
  }
  return truncateToWidth(line, width, "", true);
}

export class ShortcutHintsComponent implements Component {
  constructor(
    private readonly getHints: () => ShortcutHint[],
    private readonly theme: Theme,
  ) {}

  render(width: number): string[] {
    return [renderShortcutHints(this.getHints(), this.theme, width)];
  }

  invalidate(): void {}
}
