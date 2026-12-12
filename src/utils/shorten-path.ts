import { homedir } from "node:os";

/**
 * Replace a home-directory prefix with `~` for display.
 *
 * Windows paths arrive with `\` separators while the tests (and the tool
 * schema) commonly use `/`, so both are accepted and the result is normalized
 * to `~/...` for a consistent look across platforms.
 */
export function shortenPath(path: string, home = homedir()): string {
  const trimmedHome = home.replace(/[\\/]+$/, "");
  if (trimmedHome.length === 0) return path;

  const caseInsensitive = process.platform === "win32";
  const pathForCompare = caseInsensitive ? path.toLowerCase() : path;
  const homeForCompare = caseInsensitive
    ? trimmedHome.toLowerCase()
    : trimmedHome;

  if (pathForCompare === homeForCompare) return "~";

  for (const separator of ["/", "\\"]) {
    if (pathForCompare.startsWith(`${homeForCompare}${separator}`)) {
      return `~/${path.slice(trimmedHome.length + 1)}`;
    }
  }

  return path;
}
