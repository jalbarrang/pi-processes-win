#!/usr/bin/env bun
import { rm } from "node:fs/promises";
import { join, relative } from "node:path";

const root = join(import.meta.dir, "..");
const outdir = join(root, "dist");

await rm(outdir, { recursive: true, force: true });

const result = await Bun.build({
  entrypoints: [
    join(root, "extensions/processes/index.ts"),
    join(root, "extensions/processes-logs/index.ts"),
    join(root, "extensions/processes-dock/index.ts"),
  ],
  root: join(root, "extensions"),
  outdir,
  target: "node",
  format: "esm",
  splitting: true,
  minify: false,
  sourcemap: "none",
  external: ["@earendil-works/*", "typebox", "koffi"],
  naming: {
    entry: "[dir]/index.js",
    chunk: "chunks/[name]-[hash].js",
  },
});

if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}

for (const output of result.outputs) {
  console.log(
    `${relative(root, output.path).replaceAll("\\", "/")}  ${Math.round(output.size / 1024)} KB`,
  );
}
