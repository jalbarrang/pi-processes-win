import type { Migration } from "@aliou/pi-utils-settings";

import type { ProcessConfig } from "../types";
import { configVersionStampMigration } from "./000-stamp-config-version";

export {
  configVersionStampMigration,
  PROCESS_CONFIG_VERSION,
} from "./000-stamp-config-version";

export const migrations: Migration<ProcessConfig>[] = [
  configVersionStampMigration,
];
