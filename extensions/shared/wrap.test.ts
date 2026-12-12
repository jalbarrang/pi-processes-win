import { visibleWidth } from "@earendil-works/pi-tui";
import { describe, expect, it } from "vitest";

import { wrapToWidth } from "./wrap";

const ESC = String.fromCodePoint(0x001b);
const RED = `${ESC}[31m`;
const RESET = `${ESC}[0m`;

describe("wrapToWidth", () => {
  it("returns a single padded row for short text", () => {
    expect(wrapToWidth("hi", 10)).toEqual(["hi        "]);
    expect(wrapToWidth("", 4)).toEqual(["    "]);
  });

  it("wraps a long line into multiple rows", () => {
    const rows = wrapToWidth("the quick brown fox", 10);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toBe("the quick ");
    expect(rows[1]).toBe("brown fox ");
    for (const row of rows) {
      expect(visibleWidth(row)).toBe(10);
    }
  });

  it("returns empty array for zero width", () => {
    expect(wrapToWidth("text", 0)).toEqual([]);
  });

  it("wraps ASCII text at exact column boundaries", () => {
    const rows = wrapToWidth("abcdef", 3);
    expect(rows).toEqual(["abc", "def"]);
  });

  it("never splits a wide character across rows", () => {
    const rows = wrapToWidth("\u65e5\u672c\u8a9e", 3);
    expect(rows).toHaveLength(3);
    expect(visibleWidth(rows[0])).toBe(3);
    expect(rows[0]).toBe("\u65e5 ");
    expect(rows[1]).toBe("\u672c ");
    expect(rows[2]).toBe("\u8a9e ");
  });

  it("wraps text with ANSI SGR and carries colour across chunks", () => {
    const rows = wrapToWidth(`${RED}red text that is long${RESET}`, 8);
    expect(rows.length).toBeGreaterThanOrEqual(2);
    for (const row of rows) {
      expect(visibleWidth(row)).toBe(8);
    }

    expect(rows[0].startsWith(RED)).toBe(true);

    expect(rows[1].startsWith(RED)).toBe(true);

    expect(rows[rows.length - 1].trimEnd().endsWith(RESET)).toBe(true);
  });

  it("does not re-open colour after a reset mid-string", () => {
    const text = `${RED}red${RESET} normal text here that is long`;
    const rows = wrapToWidth(text, 8);
    expect(rows.length).toBeGreaterThanOrEqual(2);

    expect(rows[0].startsWith(RED)).toBe(true);

    for (const row of rows.slice(1)) {
      expect(row.startsWith(RED)).toBe(false);
    }
  });

  it("expands tabs to 3 columns when wrapping", () => {
    const rows = wrapToWidth("\tabcdef", 6);
    expect(rows.length).toBeGreaterThanOrEqual(2);
    for (const row of rows) {
      expect(visibleWidth(row)).toBe(6);
    }
  });

  it("handles a mix of ANSI, wide chars, and tabs", () => {
    const text = `${RED}\u65e5\u672c\ttext${RESET} more stuff here`;
    const rows = wrapToWidth(text, 6);
    expect(rows.length).toBeGreaterThanOrEqual(2);
    for (const row of rows) {
      expect(visibleWidth(row)).toBe(6);
    }

    for (const row of rows) {
      expect(row).not.toMatch(/[\uD800-\uDBFF]$/u);
    }
  });

  it("pads every row to the full width", () => {
    const rows = wrapToWidth("short", 10);
    expect(rows).toEqual(["short     "]);
  });

  it("narrows continuation rows when contIndent is set", () => {
    const rows = wrapToWidth("the quick brown fox jumps", 10, 2);
    expect(rows.length).toBeGreaterThanOrEqual(2);
    expect(visibleWidth(rows[0])).toBe(10);

    for (const row of rows.slice(1)) {
      expect(visibleWidth(row)).toBe(8);
    }
  });

  it("contIndent=0 wraps all rows to the same width", () => {
    const rows = wrapToWidth("the quick brown fox jumps", 10, 0);
    expect(rows.length).toBeGreaterThanOrEqual(2);
    for (const row of rows) {
      expect(visibleWidth(row)).toBe(10);
    }
  });
});
