import { existsSync } from "node:fs";
import { constants, copyFile, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { getAgentDir } from "@earendil-works/pi-coding-agent";

const { COPYFILE_EXCL } = constants;

const LEGACY_EXTENSION_NAME = "process";
const EXTENSION_NAME = "processes";

export type LegacyImportResult =
  | { kind: "imported"; legacyPath: string }
  | { kind: "skipped" }
  | { kind: "invalid"; legacyPath: string; error: string };

export async function importLegacyProcessConfig(): Promise<LegacyImportResult> {
  const agentDir = getAgentDir();
  const legacyPath = resolve(
    agentDir,
    `extensions/${LEGACY_EXTENSION_NAME}.json`,
  );
  const currentPath = resolve(agentDir, `extensions/${EXTENSION_NAME}.json`);

  if (!existsSync(legacyPath)) return { kind: "skipped" };
  if (existsSync(currentPath)) return { kind: "skipped" };

  try {
    const raw = await readFile(legacyPath, "utf-8");
    const parsed: unknown = JSON.parse(raw);
    if (
      parsed === null ||
      typeof parsed !== "object" ||
      Array.isArray(parsed)
    ) {
      return {
        kind: "invalid",
        legacyPath,
        error: "legacy config is not a JSON object",
      };
    }
  } catch (error) {
    return {
      kind: "invalid",
      legacyPath,
      error: (error as Error).message,
    };
  }

  try {
    await copyFile(legacyPath, currentPath, COPYFILE_EXCL);
  } catch (error) {
    const err = error as NodeJS.ErrnoException;
    if (err.code === "EEXIST") return { kind: "skipped" };
    throw error;
  }

  return { kind: "imported", legacyPath };
}
