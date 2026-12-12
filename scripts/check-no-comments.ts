#!/usr/bin/env bun
import { type Dirent, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";

const ROOTS = ["src", "extensions", "scripts", "examples", "tests", "test"];
const EXCLUDED = ["spike", "node_modules", ".git", "dist"];
const SOURCE_EXTENSIONS = [
  ".ts",
  ".tsx",
  ".mts",
  ".cts",
  ".js",
  ".mjs",
  ".cjs",
];

export interface CommentRange {
  readonly start: number;
  readonly end: number;
  readonly line: number;
}

export function sourceFiles(dir: string): string[] {
  let entries: Dirent[] = [];
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries.flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      const segments = path.split(/[\\/]/);
      return EXCLUDED.some((prefix) => segments.includes(prefix))
        ? []
        : sourceFiles(path);
    }
    return SOURCE_EXTENSIONS.some((extension) => entry.name.endsWith(extension))
      ? [path]
      : [];
  });
}

export function commentRangesIn(file: string): CommentRange[] {
  const text: string = readFileSync(file, "utf8");
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const ranges = new Map<number, { start: number; end: number }>();

  const add = (candidates: readonly ts.CommentRange[] | undefined): void => {
    for (const candidate of candidates ?? []) {
      ranges.set(candidate.pos, { start: candidate.pos, end: candidate.end });
    }
  };

  const visit = (node: ts.Node): void => {
    add(ts.getLeadingCommentRanges(text, node.getFullStart()));
    add(ts.getTrailingCommentRanges(text, node.getEnd()));
    ts.forEachChild(node, visit);
  };

  visit(source);
  add(ts.getLeadingCommentRanges(text, source.end));

  return [...ranges.values()]
    .sort((a, b) => a.start - b.start)
    .map((range) => ({
      ...range,
      line: text.slice(0, range.start).split("\n").length,
    }));
}

function main(): void {
  const findings = ROOTS.flatMap((root) =>
    sourceFiles(root).flatMap((file) =>
      commentRangesIn(file).map((range) => ({ file, line: range.line })),
    ),
  );

  if (findings.length > 0) {
    for (const finding of findings) {
      console.error(
        `${relative(process.cwd(), finding.file)}:${finding.line}  unexpected comment`,
      );
    }
    console.error(
      `\nComments are not allowed in code (${findings.length} found). Make the code self-documenting: names, types and structure instead of prose.`,
    );
    process.exit(1);
  }

  console.log("No comments found.");
}

if (import.meta.main) main();
