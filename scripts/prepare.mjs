#!/usr/bin/env node
// Cross-platform replacement for `[ -d .git ] && husky || true`:
// `[` does not exist in cmd.exe, so the original prepare script broke every
// `pnpm install` on Windows.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";

if (!existsSync(".git")) process.exit(0);

// Run the locally installed husky binary. `shell: true` resolves husky.cmd on
// Windows and the shell shim on POSIX.
const result = spawnSync("husky", { stdio: "inherit", shell: true });
process.exit(result.status ?? 0);
