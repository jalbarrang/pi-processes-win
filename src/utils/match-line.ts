export const LINE_MATCH_MODES = ["literal", "regex"] as const;

export type LineMatchMode = (typeof LINE_MATCH_MODES)[number];

export function compileLineMatcher(
  pattern: string,
  mode: LineMatchMode,
): (line: string) => boolean {
  if (pattern.length === 0) {
    return () => false;
  }

  if (mode === "literal") {
    return (line) => line.includes(pattern);
  }

  const regex = new RegExp(pattern);
  return (line) => regex.test(line);
}
