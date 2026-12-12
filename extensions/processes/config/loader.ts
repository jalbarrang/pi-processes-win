import { ConfigLoader } from "@aliou/pi-utils-settings";
import { DEFAULT_CONFIG } from "./defaults";
import { migrations } from "./migrations";
import { PROCESS_CONFIG_SCHEMA_URL } from "./schema";
import type { ProcessConfig, ProcessProtocolConfig } from "./types";

export async function loadProcessConfig(): Promise<void> {
  await configLoader.load();
}

export const configLoader = new ConfigLoader<
  ProcessConfig,
  ProcessProtocolConfig
>("processes", DEFAULT_CONFIG, {
  scopes: ["global", "local", "memory"],
  migrations,
  schemaUrl: PROCESS_CONFIG_SCHEMA_URL,
});
