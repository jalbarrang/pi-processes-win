import { rmSync } from "node:fs";

export function removeDirectoryQuietly(path: string): void {
  try {
    rmSync(path, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 50,
    });
  } catch (error) {
    if (process.platform !== "win32") throw error;
  }
}
