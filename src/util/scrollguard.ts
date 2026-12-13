// Scroll-drift guards for one terminal instance — the single source of truth
// for WHICH elements may never scroll and on WHICH axis.
//
// Chromium's implicit scroll-into-view (focused IME textarea) scrolls ANY
// scrollable ancestor, and xterm.js writes scrollLeft on the viewport when a
// line briefly exceeds the visible width. The grid is bottom-snapped
// (`align-content: end`, styles.css), so a vertical offset clips the TOP row
// and a horizontal offset the LEFTMOST column — and nothing restores either.
// CSS `overflow: clip` removes the mechanism (styles.css); these helpers are
// the second line of defense, called from tab.ts (constructor + fit) and
// util/ime.ts (composition end).
//
// Redundancy: while that CSS `clip` holds, the guarded offsets are
// unreachable — these guards can only fire if it is weakened (e.g. back to
// `hidden`). Kept because this bug has bitten twice (horizontal, then
// vertical); a candidate for deletion once the CSS invariant is trusted.

export type ScrollAxis = "x" | "y";

const BOTH: readonly ScrollAxis[] = ["x", "y"];

export interface ScrollGuard {
  el: Element | null;
  axes: readonly ScrollAxis[];
}

/** Zero `axes` on `el`; a no-op when already 0 or `el` is absent. */
export function resetScroll(el: Element | null | undefined, axes: readonly ScrollAxis[]): void {
  if (!el) return;
  if (axes.includes("x") && el.scrollLeft !== 0) el.scrollLeft = 0;
  if (axes.includes("y") && el.scrollTop !== 0) el.scrollTop = 0;
}

/**
 * Guarded set for one terminal instance. `.xterm-viewport` is x-only:
 * scrollback is xterm's own vertical scroller and must keep working.
 */
export function terminalScrollGuards(instance: HTMLElement): ScrollGuard[] {
  return [
    { el: instance, axes: BOTH },
    { el: instance.querySelector(".xterm"), axes: BOTH },
    { el: instance.querySelector(".xterm-viewport"), axes: ["x"] },
  ];
}

/** Reset every guarded axis — after a resize, or when composition ends. */
export function resetTerminalScroll(instance: HTMLElement): void {
  for (const { el, axes } of terminalScrollGuards(instance)) resetScroll(el, axes);
}

/** Reset now and on every scroll event. */
export function guardTerminalScroll(instance: HTMLElement): void {
  for (const { el, axes } of terminalScrollGuards(instance)) {
    if (!el) continue;
    resetScroll(el, axes);
    el.addEventListener("scroll", () => resetScroll(el, axes), { passive: true });
  }
}
