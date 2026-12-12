#!/usr/bin/env bun
import { execSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

interface PackedFile {
  readonly path: string;
}

interface PackOutput {
  readonly filename: string;
  readonly files: readonly PackedFile[];
}

const required: ReadonlyArray<[RegExp, string]> = [
  [/^package\.json$/, "package.json"],
  [/^dist\/processes\/index\.js$/, "dist/processes entry"],
  [/^dist\/processes-logs\/index\.js$/, "dist/processes-logs entry"],
  [/^dist\/processes-dock\/index\.js$/, "dist/processes-dock entry"],
  [/^dist\/chunks\/.+\.js$/, "shared bundle chunk"],
  [/^schema\.json$/, "schema.json"],
  [/^LICENSE$/, "LICENSE"],
  [/^README\.md$/, "README.md"],
  [/^skills\/pi-processes\/SKILL\.md$/, "bundled skill"],
];

const forbidden: ReadonlyArray<[RegExp, string]> = [
  [/^src\//, "source tree"],
  [/^extensions\//, "extension sources"],
  [/^test\//, "bun specs"],
  [/^tests\//, "eval tests"],
  [/^spike\//, "spike harness"],
  [/^scripts\//, "build scripts"],
  [/^docs\//, "docs"],
  [/^examples\//, "examples"],
  [/^node_modules\//, "installed dependencies"],
  [/^\.github\//, "workflows"],
  [/\.test\.ts$/, "unit test file"],
  [/^bun\.lock$/, "lockfile"],
];

const destination = mkdtempSync(join(tmpdir(), "pi-processes-pack-"));
const npm = process.platform === "win32" ? "npm.cmd" : "npm";

try {
  const raw = execSync(
    `${npm} pack --json --pack-destination "${destination}"`,
    { encoding: "utf8", cwd: process.cwd(), stdio: ["ignore", "pipe", "pipe"] },
  );
  const [packed] = JSON.parse(raw) as [PackOutput];
  const paths = packed.files.map((file) => file.path.replaceAll("\\", "/"));
  const problems: string[] = [];

  for (const [pattern, label] of required) {
    if (!paths.some((path) => pattern.test(path))) {
      problems.push(`missing ${label} (${pattern.source})`);
    }
  }

  for (const [pattern, label] of forbidden) {
    const matches = paths.filter((path) => pattern.test(path));
    if (matches.length > 0) {
      problems.push(
        `unexpected ${label} in the tarball: ${matches.slice(0, 3).join(", ")}`,
      );
    }
  }

  if (problems.length > 0) {
    for (const problem of problems) console.error(problem);
    process.exit(1);
  }

  console.log(
    `${packed.filename}: ${paths.length} files, bundles and skill present, no sources`,
  );
} catch (error) {
  const stderr = (error as { stderr?: Buffer }).stderr;
  if (stderr?.length) console.error(stderr.toString("utf8"));
  throw error;
} finally {
  rmSync(destination, { recursive: true, force: true });
}
