import { homedir } from "node:os";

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
