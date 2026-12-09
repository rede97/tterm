// Grid fit computation — extracted from TerminalTab. Pure: reads DOM metrics
// and the terminal's current grid, returns the target cols/rows without
// mutating anything. The caller applies the resize and its side effects
// (scroll clamp, size hint); the terminal's onResize handler ships the new
// size to the backend.
//
// Measures the terminal's own box (`container`, i.e. `terminal.element`'s
// parent — the same box @xterm/addon-fit used) and floors both axes: no
// hysteresis, so a 1px window change cannot leave the grid taller than the
// box and push the last line out of view.

import type { Terminal } from "@xterm/xterm";
import { cellDimensions } from "../util/xterm-internals";

/**
 * Target cols/rows that fit the current container, or null when the grid
 * cannot be measured yet (no cell metrics / detached element / unopened
 * terminal).
 */
export function computeGrid(
  terminal: Terminal,
  container: HTMLElement,
): { cols: number; rows: number } | null {
  const dims = cellDimensions(terminal);
  if (!dims) return null;
  const charWidth = dims.width;
  const charHeight = dims.height;
  if (
    !Number.isFinite(charWidth) ||
    !Number.isFinite(charHeight) ||
    charWidth <= 0 ||
    charHeight <= 0
  ) {
    return null;
  }

  // A hidden instance has no layout box (getComputedStyle reports the
  // specified `height: 100%`, not a used value) — fall back to its parent so a
  // background tab still gets a real grid for `request_pty`.
  const box = container.clientHeight > 0 ? container : container.parentElement;
  if (!box) return null;
  const bs = getComputedStyle(box);
  const boxH = parseFloat(bs.height);
  const boxW = parseFloat(bs.width);
  if (!Number.isFinite(boxW) || !Number.isFinite(boxH) || boxW <= 0 || boxH <= 0) {
    return null;
  }

  const termEl = terminal.element;
  if (!termEl) return null;
  const xs = getComputedStyle(termEl);
  const padH = parseFloat(xs.paddingLeft) + parseFloat(xs.paddingRight);
  const padV = parseFloat(xs.paddingTop) + parseFloat(xs.paddingBottom);

  const floatCols = (boxW - padH) / charWidth;
  const floatRows = (boxH - padV) / charHeight;
  if (!Number.isFinite(floatCols) || !Number.isFinite(floatRows)) return null;

  return {
    cols: Math.max(2, Math.floor(floatCols)),
    rows: Math.max(2, Math.floor(floatRows)),
  };
}
