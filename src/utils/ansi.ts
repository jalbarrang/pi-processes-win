const ESC = String.fromCodePoint(0x001b);
const BEL = String.fromCodePoint(0x0007);

const ANSI_REPLACEMENTS: RegExp[] = [
  new RegExp(`${ESC}\\[[\\x30-\\x3f]*[\\x20-\\x2f]*[\\x40-\\x7e]`, "gu"),

  new RegExp(`${ESC}\\][^${BEL}${ESC}]*(?:${BEL}|${ESC}\\\\)`, "gu"),

  new RegExp(`${ESC}_[^${BEL}${ESC}]*(?:${BEL}|${ESC}\\\\)`, "gu"),
];

const TERMINAL_CONTROL_CHARS = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/gu;

export function hasAnsi(str: string): boolean {
  return str.includes(ESC);
}

export function stripAnsi(str: string): string {
  let clean = str;

  if (str.includes(ESC)) {
    for (const pattern of ANSI_REPLACEMENTS) {
      clean = clean.replace(pattern, "");
    }
  }

  return clean.replace(TERMINAL_CONTROL_CHARS, "");
}
