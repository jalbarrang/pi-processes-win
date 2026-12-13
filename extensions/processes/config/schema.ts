import { buildSchemaUrl } from "@aliou/pi-utils-settings";

import { name, version } from "../../../package.json" with { type: "json" };

export const PROCESS_CONFIG_SCHEMA_VERSION = version;
export const PROCESS_CONFIG_SCHEMA_URL = buildSchemaUrl(
  name,
  PROCESS_CONFIG_SCHEMA_VERSION,
);
