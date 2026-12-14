#!/usr/bin/env bun
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

const DEFAULT_REF = "v1.10.0";
const VENDORED_SOURCES = ["harness.ts", "plan.ts", "report.ts"] as const;
const DEFAULT_REPO = "https://github.com/earendil-works/pi";

const USAGE = `Vendor the unpublished pi-evals harness into tests/evals/vendor/pi-evals.

Usage:
  bun .agents/skills/sync-pi-evals/scripts/sync-pi-evals.ts [--ref <tag|branch|sha>] [--repo <url>]

Env:
  PI_EVALS_REF   same as --ref (default ${DEFAULT_REF})
  PI_EVALS_REPO  same as --repo (default ${DEFAULT_REPO})`;

const { values } = parseArgs({
  options: {
    ref: { type: "string" },
    repo: { type: "string" },
    help: { type: "boolean", short: "h" },
  },
});

if (values.help) {
  console.log(USAGE);
  process.exit(0);
}

const ref = values.ref ?? process.env.PI_EVALS_REF ?? DEFAULT_REF;
const repo = values.repo ?? process.env.PI_EVALS_REPO ?? DEFAULT_REPO;

const repoRoot = resolve(import.meta.dir, "../../../..");
const vendorDir = join(repoRoot, "tests/evals/vendor/pi-evals");
const patchDir = join(repoRoot, "tests/evals/patches");
const vendorDirFromRoot = "tests/evals/vendor/pi-evals";

class SyncError extends Error {}

function fail(message: string): never {
  throw new SyncError(message);
}

function git(args: readonly string[], cwd = repoRoot) {
  const result = Bun.spawnSync(["git", ...args], {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
  });
  return {
    ok: result.exitCode === 0,
    stdout: result.stdout.toString().trim(),
    stderr: result.stderr.toString().trim(),
  };
}

function gitOrFail(args: readonly string[], cwd = repoRoot): string {
  const result = git(args, cwd);
  if (!result.ok) fail(`git ${args.join(" ")} failed:\n${result.stderr}`);
  return result.stdout;
}

function cloneAt(target: string): void {
  console.log(`==> Cloning ${repo} at ${ref}`);
  const shallow = git([
    "clone",
    "--depth",
    "1",
    "--branch",
    ref,
    "--quiet",
    repo,
    target,
  ]);
  if (shallow.ok) return;

  console.log("    (not a tag or branch, retrying as a commit SHA)");
  gitOrFail(["clone", "--quiet", repo, target]);
  gitOrFail(["checkout", "--quiet", ref], target);
}

async function copyHarness(upstream: string): Promise<void> {
  const src = join(upstream, "packages/evals/src");
  const missing = VENDORED_SOURCES.filter(
    (file) => !existsSync(join(src, file)),
  );
  if (missing.length > 0) {
    fail(`missing ${missing.join(", ")} at ${ref}: upstream layout changed`);
  }

  console.log(`==> Copying harness into ${vendorDirFromRoot}`);
  await rm(vendorDir, { recursive: true, force: true });
  await mkdir(vendorDir, { recursive: true });
  for (const file of VENDORED_SOURCES) {
    await cp(join(src, file), join(vendorDir, file));
  }
  await cp(
    join(upstream, "packages/evals/package.json"),
    join(vendorDir, "upstream-package.json"),
  );
}

async function applyPatches(): Promise<void> {
  console.log("==> Applying patches");
  const patches = (await readdir(patchDir))
    .filter((name) => name.endsWith(".patch"))
    .sort();
  if (patches.length === 0) fail(`no patches found in ${patchDir}`);

  for (const patch of patches) {
    console.log(`    ${patch}`);
    const applied = git([
      "apply",
      `--directory=${vendorDirFromRoot}`,
      join(patchDir, patch),
    ]);
    if (!applied.ok) {
      fail(`
Patch failed to apply: ${patch}
${applied.stderr}
Upstream moved. Re-derive it by hand against the newly vendored harness.ts,
regenerate with 'diff -u', and commit the updated patch. Do not skip it:
the evals depend on every change it makes.`);
    }
  }
}

async function writeSyncRecord(sha: string): Promise<void> {
  const record = { ref, sha, syncedAt: new Date().toISOString() };
  await writeFile(
    join(repoRoot, "tests/evals/vendor/SYNC.json"),
    `${JSON.stringify(record, null, 2)}\n`,
  );
}

const upstream = await mkdtemp(join(tmpdir(), "pi-evals-"));
try {
  cloneAt(upstream);
  const sha = gitOrFail(["rev-parse", "HEAD"], upstream);
  await copyHarness(upstream);
  await applyPatches();
  await writeSyncRecord(sha);
  console.log(`==> Synced ${ref} (${sha})`);
  console.log(
    "    Next: bun run typecheck:evals (free), then reconcile deps per the skill.",
  );
} catch (error) {
  if (!(error instanceof SyncError)) throw error;
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await rm(upstream, { recursive: true, force: true });
}
