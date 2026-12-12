import { truncateToWidth } from "@aliou/pi-utils-ui";
import { visibleWidth } from "@earendil-works/pi-tui";

const ESC = String.fromCodePoint(0x001b);
const BEL = String.fromCodePoint(0x0007);
const ST = String.fromCodePoint(0x009c);
const RESET = `${ESC}[0m`;
const C1_DCS = String.fromCodePoint(0x0090);
const C1_SOS = String.fromCodePoint(0x0098);
const C1_OSC = String.fromCodePoint(0x009d);
const C1_PM = String.fromCodePoint(0x009e);
const C1_APC = String.fromCodePoint(0x009f);
const C1_STRING_INTRODUCERS = [C1_DCS, C1_SOS, C1_OSC, C1_PM, C1_APC];

const DISPLAY_CONTROL_CHARS = /[\u0000-\u0008\u000a-\u001f\u007f-\u009f]/gu;

const SGR_PARAMS = /^[0-9;:]*$/u;

const TAB_WIDTH = 8;

export function sanitizeForDisplay(text: string): string {
  if (!text.includes(ESC) && !hasC1StringIntroducer(text)) {
    return cleanPlainText(text, 0).text;
  }

  let out = "";
  let cursor = 0;
  let column = 0;
  let keptSgr = false;

  while (cursor < text.length) {
    const sequenceAt = findNextSequenceStart(text, cursor);
    if (sequenceAt === -1) {
      const chunk = cleanPlainText(text.slice(cursor), column);
      if (chunk.resetsRow) {
        out = "";
        keptSgr = false;
      }
      out += chunk.text;
      break;
    }
    const chunk = cleanPlainText(text.slice(cursor, sequenceAt), column);
    if (chunk.resetsRow) {
      out = "";
      keptSgr = false;
    }
    out += chunk.text;
    column = chunk.column;

    if (text[sequenceAt] === ESC) {
      const sequence = readEscapeSequence(text, sequenceAt);
      if (sequence.isSgr) {
        out += text.slice(sequenceAt, sequence.end);
        keptSgr = true;
      }
      cursor = sequence.end;
    } else {
      cursor = readC1StringSequence(text, sequenceAt).end;
    }
  }

  if (!keptSgr || out.endsWith(RESET)) return out;
  return `${out}${RESET}`;
}

export function truncateForDisplay(text: string, width: number): string {
  return closeSgr(truncateToWidth(sanitizeForDisplay(text), width, "…"));
}

export function plainTextForDisplay(text: string): string {
  return stripSgr(sanitizeForDisplay(text));
}

const SGR = new RegExp(`${ESC}\\[[0-9;:]*m`, "gu");

export function stripSgr(text: string): string {
  return text.replace(SGR, "");
}

export function closeSgr(text: string): string {
  if (!text.includes(ESC) || text.trimEnd().endsWith(RESET)) return text;
  return `${text}${RESET}`;
}

function cleanPlainText(
  text: string,
  column: number,
): { text: string; column: number; resetsRow: boolean } {
  const carriageReturn = text.lastIndexOf("\r");
  const resetsRow = carriageReturn !== -1;
  const visibleText = resetsRow ? text.slice(carriageReturn + 1) : text;
  const startColumn = resetsRow ? 0 : column;
  const clean = visibleText.replace(DISPLAY_CONTROL_CHARS, "");
  if (!clean.includes("\t")) {
    return {
      text: clean,
      column: startColumn + visibleWidth(clean),
      resetsRow,
    };
  }

  const parts = clean.split("\t");
  let out = parts[0] ?? "";
  let col = startColumn + visibleWidth(out);
  for (const part of parts.slice(1)) {
    const spaces = TAB_WIDTH - (col % TAB_WIDTH);
    out += " ".repeat(spaces) + part;
    col += spaces + visibleWidth(part);
  }
  return { text: out, column: col, resetsRow };
}

function findNextSequenceStart(text: string, cursor: number): number {
  let next = text.indexOf(ESC, cursor);
  for (const introducer of C1_STRING_INTRODUCERS) {
    const index = text.indexOf(introducer, cursor);
    if (index !== -1 && (next === -1 || index < next)) next = index;
  }
  return next;
}

function hasC1StringIntroducer(text: string): boolean {
  return C1_STRING_INTRODUCERS.some((introducer) => text.includes(introducer));
}

function readEscapeSequence(
  text: string,
  start: number,
): { end: number; isSgr: boolean } {
  const next = text[start + 1];
  if (next === undefined) return { end: text.length, isSgr: false };

  if (next === "[") return readControlSequence(text, start);

  if (next === "]" || next === "_") {
    return { end: findStringTerminator(text, start + 2, true), isSgr: false };
  }

  if (next === "P" || next === "X" || next === "^") {
    return { end: findStringTerminator(text, start + 2, false), isSgr: false };
  }

  if (next >= "\u0020" && next <= "\u002f") {
    return { end: Math.min(start + 3, text.length), isSgr: false };
  }

  return { end: start + 2, isSgr: false };
}

function readC1StringSequence(text: string, start: number): { end: number } {
  const introducer = text[start];
  const allowBel = introducer === C1_OSC || introducer === C1_APC;
  return { end: findStringTerminator(text, start + 1, allowBel) };
}

function findStringTerminator(
  text: string,
  from: number,
  allowBel: boolean,
): number {
  for (let index = from; index < text.length; index++) {
    if (allowBel && text[index] === BEL) return index + 1;
    if (text[index] === ST) return index + 1;
    if (text[index] === ESC && text[index + 1] === "\\") return index + 2;
  }
  return text.length;
}

function readControlSequence(
  text: string,
  start: number,
): { end: number; isSgr: boolean } {
  let index = start + 2;
  const paramStart = index;
  while (
    index < text.length &&
    text[index] >= "\u0030" &&
    text[index] <= "\u003f"
  ) {
    index++;
  }
  const paramEnd = index;
  while (
    index < text.length &&
    text[index] >= "\u0020" &&
    text[index] <= "\u002f"
  ) {
    index++;
  }
  const hasIntermediates = index > paramEnd;
  const final = text[index];
  if (final === undefined || final < "\u0040" || final > "\u007e") {
    return { end: text.length, isSgr: false };
  }

  const isSgr =
    final === "m" &&
    !hasIntermediates &&
    SGR_PARAMS.test(text.slice(paramStart, paramEnd));
  return { end: index + 1, isSgr };
}
