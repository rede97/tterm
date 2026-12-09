import type { Terminal } from "@xterm/xterm";
import { describe, expect, it } from "vitest";
import { type CursorPositionFilter, describeImeAnchor, imeAnchorCell } from "../src/util/ime";

interface CellInit {
  inverse?: boolean;
  width?: number;
}

function cell(init: CellInit = {}) {
  return {
    isInverse: () => !!init.inverse,
    getWidth: () => init.width ?? 1,
  };
}

function makeTerm(opts: {
  rows: number;
  cols: number;
  cursorX: number;
  cursorY: number;
  overlay?: Array<{ x: number; y: number } & CellInit>;
}): Terminal {
  const grid: CellInit[][] = Array.from({ length: opts.rows }, () =>
    Array.from({ length: opts.cols }, () => ({})),
  );
  for (const o of opts.overlay ?? []) {
    if (o.y >= 0 && o.y < opts.rows && o.x >= 0 && o.x < opts.cols) {
      grid[o.y][o.x] = o;
    }
  }
  return {
    rows: opts.rows,
    buffer: {
      active: {
        cursorX: opts.cursorX,
        cursorY: opts.cursorY,
        viewportY: 0,
        getLine(y: number) {
          const row = grid[y];
          if (!row) return undefined;
          return {
            length: row.length,
            getCell(x: number) {
              return cell(row[x] ?? {});
            },
          };
        },
      },
    },
  } as unknown as Terminal;
}

function filterAt(x: number, y: number): CursorPositionFilter {
  return { position: () => ({ x, y }) } as CursorPositionFilter;
}

describe("imeAnchorCell", () => {
  it("ignores an inverse cell while the hardware cursor is visible", () => {
    const term = makeTerm({
      rows: 8,
      cols: 40,
      cursorX: 39,
      cursorY: 4,
      overlay: [{ x: 8, y: 4, inverse: true }],
    });
    expect(imeAnchorCell(term, filterAt(39, 4), false)).toEqual({ x: 39, y: 4 });
  });

  it("keeps a normal shell on the hardware cursor when nothing is inverse", () => {
    const term = makeTerm({ rows: 8, cols: 40, cursorX: 10, cursorY: 5 });
    expect(imeAnchorCell(term, filterAt(10, 5), false)).toEqual({ x: 10, y: 5 });
  });

  it("finds the inverse fake caret when the hardware cursor is hidden and parked far away", () => {
    const term = makeTerm({
      rows: 20,
      cols: 80,
      cursorX: 0,
      cursorY: 19,
      overlay: [{ x: 39, y: 9, inverse: true }],
    });
    expect(imeAnchorCell(term, filterAt(0, 19), true)).toEqual({ x: 39, y: 9 });
  });

  it("does not steal a visible cursor from a long inverse selection", () => {
    const overlay = Array.from({ length: 20 }, (_, x) => ({ x, y: 3, inverse: true }));
    const term = makeTerm({
      rows: 8,
      cols: 40,
      cursorX: 5,
      cursorY: 6,
      overlay,
    });
    expect(imeAnchorCell(term, filterAt(5, 6), false)).toEqual({ x: 5, y: 6 });
  });

  it("follows the hardware cursor when the settings toggle is off", () => {
    const term = makeTerm({
      rows: 8,
      cols: 40,
      cursorX: 10,
      cursorY: 5,
      overlay: [{ x: 8, y: 4, inverse: true }],
    });
    expect(imeAnchorCell(term, filterAt(10, 5), true, { scanEnabled: false })).toEqual({
      x: 10,
      y: 5,
    });
  });
});

describe("describeImeAnchor", () => {
  it("reports unique-short-run for a hidden cursor's inverse caret", () => {
    const term = makeTerm({
      rows: 4,
      cols: 20,
      cursorX: 19,
      cursorY: 3,
      overlay: [{ x: 2, y: 3, inverse: true }],
    });
    const dump = describeImeAnchor(term, filterAt(19, 3), true);
    expect(dump.why).toBe("unique-short-run");
    expect(dump.cursorHidden).toBe(true);
    expect(dump.anchor).toEqual({ x: 2, y: 3 });
    expect(dump.hardware).toEqual({ x: 19, y: 3 });
    expect(dump.policy).toEqual({ scanEnabled: true });
  });
});
