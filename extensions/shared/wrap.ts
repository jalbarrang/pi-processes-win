import { visibleWidth } from "@earendil-works/pi-tui";

export function wrapToWidth(
  text: string,
  maxWidth: number,
  contIndent = 0,
): string[] {
  if (maxWidth <= 0) return [];
  const contWidth = Math.max(1, maxWidth - contIndent);
  if (text.length === 0) return [" ".repeat(maxWidth)];

  if (isPrintableAscii(text)) {
    const rows: string[] = [];
    let rowWidth = maxWidth;
    let index = 0;
    while (index < text.length) {
      const slice = text.slice(index, index + rowWidth);
      rows.push(slice + " ".repeat(rowWidth - slice.length));
      index += rowWidth;
      rowWidth = contWidth;
    }
    return rows;
  }

  const hasAnsi = text.includes("\u001b");
  const hasTabs = text.includes("\t");

  if (!hasAnsi && !hasTabs) {
    return wrapPlainGraphemes(text, maxWidth, contWidth);
  }

  return wrapWithAnsiAndTabs(text, maxWidth, contWidth);
}

function wrapPlainGraphemes(
  text: string,
  firstWidth: number,
  contWidth: number,
): string[] {
  const rows: string[] = [];
  let current = "";
  let width = 0;
  let rowWidth = firstWidth;

  for (const { segment } of segmenter.segment(text)) {
    const segmentWidth = visibleWidth(segment);
    if (width + segmentWidth > rowWidth && current.length > 0) {
      rows.push(current + " ".repeat(rowWidth - width));
      current = "";
      width = 0;
      rowWidth = contWidth;
    }
    current += segment;
    width += segmentWidth;
  }

  rows.push(current + " ".repeat(rowWidth - width));
  return rows;
}

function wrapWithAnsiAndTabs(
  text: string,
  firstWidth: number,
  contWidth: number,
): string[] {
  const ESCAPE = "\u001b";
  const RESET = `${ESCAPE}[0m`;
  const SGR_PATTERN = new RegExp(`${ESCAPE}\\[[0-9;:]*m`, "u");
  const rows: string[] = [];
  let current = "";
  let width = 0;
  let rowWidth = firstWidth;
  let pendingAnsi = "";

  let openSgr = "";

  const flushRow = () => {
    const padded = current + " ".repeat(rowWidth - width);

    if (openSgr && !padded.trimEnd().endsWith(RESET)) {
      rows.push(`${padded}${RESET}`);
    } else {
      rows.push(padded);
    }
    current = "";
    width = 0;
    rowWidth = contWidth;
  };

  let index = 0;
  while (index < text.length) {
    const ansi = readAnsiSequence(text, index);
    if (ansi) {
      pendingAnsi += ansi;

      if (SGR_PATTERN.test(ansi)) {
        if (ansi === RESET) {
          openSgr = "";
        } else {
          openSgr += ansi;
        }
      }
      index += ansi.length;
      continue;
    }

    if (text[index] === "\t") {
      const tabWidth = 3;
      if (width + tabWidth > rowWidth && current.length > 0) {
        if (pendingAnsi) {
          current += pendingAnsi;
          pendingAnsi = "";
        }
        flushRow();

        if (openSgr) {
          current = openSgr;
        }
      }
      if (pendingAnsi) {
        current += pendingAnsi;
        pendingAnsi = "";
      }
      current += "   ";
      width += tabWidth;
      index++;
      continue;
    }

    let end = index;
    while (end < text.length && text[end] !== "\t") {
      const nextAnsi = readAnsiSequence(text, end);
      if (nextAnsi) break;
      end++;
    }

    for (const { segment } of segmenter.segment(text.slice(index, end))) {
      const segmentWidth = visibleWidth(segment);
      if (width + segmentWidth > rowWidth && current.length > 0) {
        if (pendingAnsi) {
          current += pendingAnsi;
          pendingAnsi = "";
        }
        flushRow();

        if (openSgr) {
          current = openSgr;
        }
      }
      if (pendingAnsi) {
        current += pendingAnsi;
        pendingAnsi = "";
      }
      current += segment;
      width += segmentWidth;
    }

    index = end;
  }

  if (pendingAnsi) {
    current += pendingAnsi;
  }
  const padded = current + " ".repeat(rowWidth - width);
  if (openSgr && !padded.trimEnd().endsWith(RESET)) {
    rows.push(`${padded}${RESET}`);
  } else {
    rows.push(padded);
  }

  return rows;
}

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

function isPrintableAscii(text: string): boolean {
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    if (code < 0x20 || code > 0x7e) return false;
  }
  return true;
}

function readAnsiSequence(text: string, index: number): string | null {
  const ESCAPE = "\u001b";
  if (text[index] !== ESCAPE) return null;

  const next = text[index + 1];
  if (next === "[") {
    const code = text.slice(index);
    const pattern = new RegExp(`^${ESCAPE}\\[[0-?]*[ -/]*[@-~]`, "u");
    const match = code.match(pattern);
    return match?.[0] ?? text[index];
  }

  if (next === "]" || next === "_") {
    const rest = text.slice(index);
    const bel = rest.indexOf("\u0007");
    const st = rest.indexOf("\u001b\\");
    const end = [bel, st]
      .filter((value) => value >= 0)
      .sort((a, b) => a - b)[0];
    if (end === undefined) return text[index];
    return rest.slice(0, end + (end === st ? 2 : 1));
  }

  return text.slice(index, Math.min(index + 2, text.length));
}
