import type { Migration } from "@aliou/pi-utils-settings";

import type { ProcessConfig } from "../types";

export const PROCESS_CONFIG_VERSION = "0.10.6";

export const configVersionStampMigration: Migration<ProcessConfig> = {
  name: "002-stamp-config-version",
  version: PROCESS_CONFIG_VERSION,
  run: (config) => config,
};
