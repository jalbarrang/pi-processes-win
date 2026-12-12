import type { Theme } from "@earendil-works/pi-coding-agent";

import type { ProcessInfo } from "../../src/types";
import { truncateForDisplay } from "./display-text";
import { MAX_TAB_NAME, statusDot } from "./ui";

export { MAX_TAB_NAME, statusDot as renderProcessTabDot };

export function renderProcessTab(
  process: ProcessInfo,
  active: boolean,
  theme: Theme,
): string {
  const dot = statusDot(process, active, theme);
  const label = truncateForDisplay(process.name, MAX_TAB_NAME);
  return active
    ? theme.bg("selectedBg", ` ${dot} ${theme.fg("accent", label)} `)
    : ` ${dot} ${theme.fg("dim", label)} `;
}
