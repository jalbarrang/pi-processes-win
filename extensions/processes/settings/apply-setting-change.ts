import { setNestedValue } from "@aliou/pi-utils-settings";

import type { ProcessConfig } from "../config";

const BOOLEAN_FIELDS = new Set([
  "interception.blockBackgroundCommands",
  "widget.showStatusWidget",
]);

export function applySettingChange(
  id: string,
  newValue: string,
  config: ProcessConfig,
): ProcessConfig | null {
  const updated = structuredClone(config);

  if (BOOLEAN_FIELDS.has(id)) {
    setNestedValue(updated, id, newValue === "on");
    return updated;
  }

  if (id === "toolExposure") {
    setNestedValue(updated, id, newValue);
    return updated;
  }

  return null;
}
