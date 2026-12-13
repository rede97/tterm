// IME control plane — one module, one component.
//
// Everything TTerm does around the OS IME lives here:
//   1. Stable-run cursor filter  — settled cursor estimate during redraws
//   2. Anchor computation        — fake-caret scan for cursor-hiding agent TUIs
//   3. Corner pinning            — "Pinned" behaviour origin
//   4. Behaviour policy          — Settings → IME behavior
//   5. Composition mirror        — the one component (pure display)
//   6. Freeze proxy              — pins xterm's hidden textarea mid-composition
//   7. `IME`                     — the interface group callers use
//
// These used to be six modules under src/util. They are one behaviour and
// call each other constantly, so they are one file now; callers (tab.ts,
// devhooks, main) go through the `IME` group at the bottom.

import type { IBufferCell, Terminal } from "@xterm/xterm";
import { swallow } from "../core/errorlog";
import { configStore } from "../core/store";
import type { ImeBehavior } from "../core/types";
import { nativeWindowFocused, subscribeNativeWindowFocus } from "../core/windowfocus";
import { cellDimensions, cursorIsHidden, terminalTextarea } from "./xterm-internals";

// ---- 1. Stable-run cursor filter ----

// Stable-run cursor filter for IME anchoring.
// During animated terminal output the instantaneous cursor position is
// unreliable: redraws bounce the cursor through transient cells for a few
// frames at a time. But a plain mode/vote over a time window is too sluggish —
// it keeps anchoring at the OLD position for hundreds of ms after the cursor
// genuinely moves (e.g. Enter redraws the prompt on a new line).
//
// This filter instead tracks "stable runs": a cursor position only counts
// once it has been held continuously for minStableMs. Transient animation
// cells never survive that threshold, while genuine cursor moves are accepted
// after a bounded delay. The estimate is:
//   1. the current run, once it has proven stable
//   2. otherwise the most recent stable run (if it ended recently)
//   3. otherwise the instantaneous position

export interface CellPos {
  x: number; // column, 0-based
  y: number; // row, 0-based, relative to viewport
}

interface Run {
  x: number;
  y: number;
  start: number; // run start timestamp (performance.now)
}

interface CompletedRun extends Run {
  end: number; // when the run was broken by a position change
}

export class CursorPositionFilter {
  private current: Run | null = null;
  private lastStable: CompletedRun | null = null;

  constructor(
    private minStableMs = 120, // a run held this long counts as settled
    private maxStableAgeMs = 3000, // ignore stable runs that ended longer ago
  ) {}

  sample(x: number, y: number): void {
    const now = performance.now();
    if (this.current && this.current.x === x && this.current.y === y) return;
    // Run broken: record it as a stable anchor candidate if it lasted.
    if (this.current && now - this.current.start >= this.minStableMs) {
      this.lastStable = { ...this.current, end: now };
    }
    this.current = { x, y, start: now };
  }

  // Best estimate of the settled cursor position (see header).
  position(): CellPos | null {
    if (!this.current) return null;
    const now = performance.now();
    if (now - this.current.start >= this.minStableMs) {
      return { x: this.current.x, y: this.current.y };
    }
    if (this.lastStable && now - this.lastStable.end <= this.maxStableAgeMs) {
      return { x: this.lastStable.x, y: this.lastStable.y };
    }
    return { x: this.current.x, y: this.current.y };
  }

  reset(): void {
    this.current = null;
    this.lastStable = null;
  }
}

// ---- 2. Anchor computation ----

// IME anchor computation — extracted from TerminalTab so the fake-cursor
// scan (cursor-hiding TUIs: pi, Cursor agent, Claude Code, …) is
// unit-testable in isolation. Pure: reads the xterm buffer + cell metrics,
// mutates nothing.
//
// Agent TUIs hide the hardware cursor (`\x1b[?25l`) and draw their own as a
// 1–2 cell inverse-video caret (`\x1b[7m` / Ink `chalk.inverse`). They park
// the real cursor at line-end after painting, so buffer.cursorX/Y is the
// wrong IME spot. The bundled ConPTY preserves DECTCEM and SGR 7, allowing
// the scan to run only for a genuinely hidden hardware cursor.

const SHORT_RUN = 2; // 1 cell, or a CJK wide-caret pair

interface CellSnap {
  inverse: boolean;
  width: number;
}

export type ImeAnchorWhy = "unique-short-run" | "hidden-nearest-fake" | "fallback";

/** Fake-carets are considered only when the application hid the hardware cursor. */
export interface ImeAnchorPolicy {
  scanEnabled: boolean;
}

export const DEFAULT_IME_POLICY: ImeAnchorPolicy = {
  scanEnabled: true,
};

export interface ImeAnchorDump {
  cursorHidden: boolean;
  hardware: CellPos;
  fallback: CellPos;
  fakeCells: CellPos[];
  shortRuns: Array<CellPos & { len: number }>;
  anchor: CellPos;
  why: ImeAnchorWhy;
  policy: ImeAnchorPolicy;
}

function snapLine(line: { length: number; getCell: IBufferLineGetCell }): CellSnap[] {
  const out: CellSnap[] = [];
  let cell: IBufferCell | undefined;
  for (let x = 0; x < line.length; x++) {
    cell = line.getCell(x, cell);
    if (!cell) break;
    out.push({ inverse: !!cell.isInverse(), width: cell.getWidth() });
  }
  return out;
}

type IBufferLineGetCell = (x: number, cell?: IBufferCell) => IBufferCell | undefined;

function collectFakeCells(rows: CellSnap[][]): CellPos[] {
  const found: CellPos[] = [];
  for (let y = 0; y < rows.length; y++) {
    const row = rows[y];
    for (let x = 0; x < row.length; x++) {
      if (row[x].width > 0 && row[x].inverse) found.push({ x, y });
    }
  }
  return found;
}

function clusterRuns(cells: CellPos[]): Array<CellPos & { len: number }> {
  const runs: Array<CellPos & { len: number }> = [];
  for (const c of cells) {
    const prev = runs[runs.length - 1];
    if (prev && prev.y === c.y && c.x <= prev.x + prev.len) {
      prev.len = c.x - prev.x + 1;
      continue;
    }
    runs.push({ x: c.x, y: c.y, len: 1 });
  }
  return runs;
}

function nearest(candidates: CellPos[], ref: CellPos): CellPos {
  let best = candidates[0];
  let bestD = Number.POSITIVE_INFINITY;
  const refKey = ref.y * 10000 + ref.x;
  for (const c of candidates) {
    const d = Math.abs(c.y * 10000 + c.x - refKey);
    if (d < bestD) {
      best = c;
      bestD = d;
    }
  }
  return best;
}

function snapViewport(terminal: Terminal): CellSnap[][] {
  const buf = terminal.buffer.active;
  const rows: CellSnap[][] = [];
  for (let y = 0; y < terminal.rows; y++) {
    const line = buf.getLine(buf.viewportY + y);
    rows.push(line ? snapLine(line) : []);
  }
  return rows;
}

function pickAnchor(
  terminal: Terminal,
  filter: CursorPositionFilter,
  hidden: boolean,
  policy: ImeAnchorPolicy,
): {
  anchor: CellPos;
  why: ImeAnchorWhy;
  fakeCells: CellPos[];
  shortRuns: Array<CellPos & { len: number }>;
} {
  const buf = terminal.buffer.active;
  const hardware = { x: buf.cursorX, y: buf.cursorY };
  const fallback = filter.position() ?? hardware;
  if (!policy.scanEnabled || !hidden) {
    return { anchor: fallback, why: "fallback", fakeCells: [], shortRuns: [] };
  }
  const fakeCells = collectFakeCells(snapViewport(terminal));
  const runs = clusterRuns(fakeCells);
  const shortRuns = runs.filter((r) => r.len <= SHORT_RUN);

  if (shortRuns.length === 1) {
    const r = shortRuns[0];
    return { anchor: { x: r.x, y: r.y }, why: "unique-short-run", fakeCells, shortRuns };
  }
  if (hidden && fakeCells.length > 0) {
    return {
      anchor: nearest(fakeCells, hardware),
      why: "hidden-nearest-fake",
      fakeCells,
      shortRuns,
    };
  }
  return { anchor: fallback, why: "fallback", fakeCells, shortRuns };
}

/**
 * Anchor cell for the IME candidate window, viewport-relative.
 * `cursorHidden` is overridable so unit tests do not need xterm internals.
 */
export function imeAnchorCell(
  terminal: Terminal,
  filter: CursorPositionFilter,
  cursorHidden = cursorIsHidden(terminal),
  policy = DEFAULT_IME_POLICY,
): CellPos {
  try {
    return pickAnchor(terminal, filter, cursorHidden, policy).anchor;
  } catch {
    const buf = terminal.buffer.active;
    return filter.position() ?? { x: buf.cursorX, y: buf.cursorY };
  }
}

/** Dev/e2e dump of the fake-cursor scan (why the IME landed where it did). */
export function describeImeAnchor(
  terminal: Terminal,
  filter: CursorPositionFilter,
  cursorHidden = cursorIsHidden(terminal),
  policy = DEFAULT_IME_POLICY,
): ImeAnchorDump {
  const buf = terminal.buffer.active;
  const hardware = { x: buf.cursorX, y: buf.cursorY };
  const fallback = filter.position() ?? hardware;
  try {
    const picked = pickAnchor(terminal, filter, cursorHidden, policy);
    return {
      cursorHidden,
      hardware,
      fallback,
      fakeCells: picked.fakeCells,
      shortRuns: picked.shortRuns,
      anchor: picked.anchor,
      why: picked.why,
      policy,
    };
  } catch {
    return {
      cursorHidden,
      hardware,
      fallback,
      fakeCells: [],
      shortRuns: [],
      anchor: fallback,
      why: "fallback",
      policy,
    };
  }
}

/**
 * Filtered cursor position in pixels, relative to the terminal element.
 * Returns a safe fallback when cell metrics are not yet available.
 */
export function cursorPixelPos(
  terminal: Terminal,
  filter: CursorPositionFilter,
  cursorHidden = cursorIsHidden(terminal),
  policy = DEFAULT_IME_POLICY,
): { x: number; y: number; cellH: number } {
  try {
    const dims = cellDimensions(terminal);
    if (!dims) throw new Error("no cell metrics");
    const cell = imeAnchorCell(terminal, filter, cursorHidden, policy);
    return { x: cell.x * dims.width, y: cell.y * dims.height, cellH: dims.height };
  } catch {
    return { x: 8, y: 8, cellH: 16 };
  }
}

// ---- 3. Corner pinning ----

// Fixed IME corner. When Settings → Fixed input box is on, the composition
// mirror and the hidden textarea (which places the OS candidate window) sit
// at the bottom-left of the terminal. Cursor / fake-caret inference is not
// consulted.

/** Gap between the pinned caret and the window edges, in CSS pixels. */
export const IME_PIN_PAD = 8;

/** The user's IME behavior (Settings → General). */
export function imeBehavior(): ImeBehavior {
  return configStore.get("imeBehavior");
}

export function isImePinned(): boolean {
  return imeBehavior() === "pinned";
}

/**
 * Bottom-left of the terminal element. Null only when the element itself
 * has no size (hidden tab, layout churn) — callers skip the write instead
 * of pinning to (0,0). Missing cell metrics fall back to a nominal cell so
 * the corner is still used.
 */
export function imePinnedOrigin(
  clientWidth: number,
  clientHeight: number,
  cellWidth: number,
  cellHeight: number,
): { x: number; y: number; cellH: number } | null {
  if (clientWidth <= 0 || clientHeight <= 0) return null;
  const cellW = cellWidth > 0 ? cellWidth : 8;
  const cellH = cellHeight > 0 ? cellHeight : 16;
  const x = Math.min(IME_PIN_PAD, Math.max(0, clientWidth - cellW));
  const y = Math.max(0, clientHeight - cellH - IME_PIN_PAD);
  return { x, y, cellH };
}

// ---- 4. Behaviour policy ----

// Only "Auto-detect" infers the caret: "Pinned" uses the window corner and
// "Off" leaves xterm alone.
export function imeAnchorPolicy(): ImeAnchorPolicy {
  return { scanEnabled: imeBehavior() === "auto" };
}

// ---- 5. Composition mirror (the component) ----

// Floating IME composition mirror — see docs/ime-composition.md.
// Shows the in-progress IME composition near the (possibly fake) cursor,
// anchored ONCE at compositionstart and frozen until compositionend — so the
// box never drifts while the terminal content scrolls or the cursor moves
// underneath. After commit the mirror lingers briefly, then fades out.
//
// Hard boundary: this component is PURE DISPLAY. It never takes focus and
// never injects text into the terminal — the committed string travels
// xterm's own textarea → onData → PTY path, untouched.

export interface CursorPos {
  x: number; // px, relative to the terminal element
  y: number;
  cellH: number;
}

// ---- Enable mode --------------------------------------------------------
// "auto"   — mirror only when the TUI hides the hardware cursor (pi/claude)
// "always" — mirror everywhere, incl. normal shells (testing override)
// "off"    — never mirror
// Default is "always" FOR THE TESTING PHASE so the mirror can be evaluated
// without launching a cursor-hiding TUI; revisit to "auto" at M3 (settings
// toggle) once real-IME experience confirms the behavior. Persisted in
// localStorage so a tester flips it once and it sticks across restarts.
export type ImeMirrorMode = "auto" | "always" | "off";

const MODE_STORAGE_KEY = "tterm.imeMirrorMode";
const DEFAULT_MODE: ImeMirrorMode = "always";

function loadMode(): ImeMirrorMode {
  try {
    const v = localStorage.getItem(MODE_STORAGE_KEY);
    if (v === "auto" || v === "always" || v === "off") return v;
  } catch {
    swallow(); // localStorage unavailable (tests)
  }
  return DEFAULT_MODE;
}

let mode: ImeMirrorMode = loadMode();
const modeListeners = new Set<(m: ImeMirrorMode) => void>();

export function getImeMirrorMode(): ImeMirrorMode {
  return mode;
}

export function setImeMirrorMode(m: ImeMirrorMode): void {
  mode = m;
  try {
    localStorage.setItem(MODE_STORAGE_KEY, m);
  } catch {
    swallow(); // localStorage unavailable (tests)
  }
  for (const fn of modeListeners) fn(m);
}

export function onImeMirrorModeChange(fn: (m: ImeMirrorMode) => void): void {
  modeListeners.add(fn);
}

// Should the mirror intercept compositions for a tab whose hardware cursor
// hidden-state is `cursorHidden`?
export function imeMirrorActiveFor(cursorHidden: boolean): boolean {
  return mode === "always" || (mode === "auto" && cursorHidden);
}

// ---- Debug flags & tracer (M2 diagnostics) --------------------------------
// Bisection switches for real-IME issues: flip from the dev console via
// __tterm.imeDebug({ suppress: false }) etc., then retry the composition.
export interface ImeDebugFlags {
  suppress: boolean; // CSS suppression of xterm's composition-view
}
const debugFlags: ImeDebugFlags = { suppress: true };
export function getImeDebugFlags(): ImeDebugFlags {
  return { ...debugFlags };
}
export function setImeDebugFlags(f: Partial<ImeDebugFlags>): void {
  Object.assign(debugFlags, f);
}

// Composition lifecycle tracer: logs start/update/end + textarea focus/blur
// with timestamps, so a real-IME repro shows exactly who ends the composition
// (IME cancel vs blur vs xterm finalize).
let traceOn = false;
export function setImeTrace(on: boolean): void {
  traceOn = on;
}
function trace(msg: string): void {
  if (traceOn) console.log(`[ime ${performance.now().toFixed(0)}ms] ${msg}`);
}

// ---- Mirror component ----------------------------------------------------

const LINGER_MS = 0; // stay visible after commit (bridges the echo gap)
const FADE_MS = 0; // opacity transition, must match .ime-box CSS

export class ImeBox {
  private el: HTMLElement;
  private active = false;
  private anchor: CursorPos | null = null;
  private getPos: (() => CursorPos) | null = null;
  private lingerTimer: number | null = null;
  private fadeTimer: number | null = null;
  private placeRaf: number | null = null;
  private blurHideTimer: number | null = null;
  private windowBlurHandler: (() => void) | null = null;

  constructor(
    private parent: HTMLElement,
    fontFamily = "",
  ) {
    this.el = document.createElement("div");
    this.el.className = "ime-box";
    if (fontFamily) this.el.style.fontFamily = fontFamily;
    this.el.style.display = "none";
    parent.appendChild(this.el);
  }

  // getPos is called at compositionstart and for explicit resize refreshes.
  // shouldMirror gates activation (cursor-hidden / force mode); when it
  // returns false the whole composition is ignored and xterm's native
  // inline composition-view stays in charge.
  attach(
    textarea: HTMLElement,
    getPos: () => CursorPos,
    shouldMirror: () => boolean = () => true,
  ): void {
    this.getPos = getPos;
    // OS-level window defocus (Alt+Tab, another TTerm window): with a live
    // TSF composition WebView2 may never deliver the textarea's blur, which
    // would strand the mirror in a background window. Window blur never
    // fires for IME candidate clicks (non-activating top-level), so hide
    // immediately — no defer tick. Removed in destroy(): a window listener
    // would otherwise leak the whole tab past its lifetime.
    this.windowBlurHandler = () => {
      if (!this.active) return;
      trace("window blur — hiding mirror");
      this._cancelTimers();
      this._hide();
    };
    window.addEventListener("blur", this.windowBlurHandler);
    textarea.addEventListener("focus", () => {
      trace("textarea focus");
      // Focus returned before a deferred blur-hide ran (e.g. IME candidate
      // click briefly stole focus) — keep the in-flight mirror.
      this._cancelBlurHide();
    });
    // Focus left mid-composition: WebView2/TSF often cancels without a
    // reliable compositionend, leaving the mirror stuck until the next
    // compositionstart. Defer a tick so a same-turn compositionend / focus
    // return (candidate-window click) can cancel the hide.
    textarea.addEventListener("blur", () => {
      trace("textarea BLUR");
      if (!this.active) return;
      this._cancelBlurHide();
      this.blurHideTimer = window.setTimeout(() => {
        this.blurHideTimer = null;
        if (!this.active) return;
        trace("blur-hide (composition cancelled without end)");
        this._cancelTimers();
        this._hide();
      }, 0);
    });
    textarea.addEventListener("compositionstart", () => {
      trace("compositionstart");
      this._cancelBlurHide();
      if (!shouldMirror()) return;
      this._cancelTimers();
      this.anchor = getPos();
      this.el.textContent = "";
      this.el.classList.remove("fading");
      this.active = true;
      this._place();
      this.el.style.display = "block";
    });
    textarea.addEventListener("compositionupdate", (e: CompositionEvent) => {
      trace(`compositionupdate "${e.data ?? ""}"`);
      this._cancelBlurHide();
      if (!this.active) return;
      this.el.textContent = e.data ?? "";
      // Empty composition (all pinyin deleted / IME cleared the string):
      // an empty shell of a box looks broken — hide it, stay active.
      this.el.style.display = this.el.textContent ? "block" : "none";
      // Defer the re-clamp layout read out of the event dispatch — forced
      // synchronous layout mid-composition is a composition-stability risk
      // with real TSF IMEs.
      if (this.placeRaf === null) {
        const raf =
          window.requestAnimationFrame ?? ((f: FrameRequestCallback) => window.setTimeout(f, 0));
        this.placeRaf = raf(() => {
          this.placeRaf = null;
          if (this.active) this._place();
        });
      }
    });
    textarea.addEventListener("compositionend", (e: CompositionEvent) => {
      trace(`compositionend "${(e as CompositionEvent).data ?? ""}"`);
      this._cancelBlurHide();
      if (!this.active) return;
      this.active = false;
      const committed = (e as CompositionEvent).data ?? "";
      // Cancelled (Esc / focus loss with empty commit): drop the preedit
      // immediately — linger is only for bridging the echo gap after a
      // successful commit.
      if (!committed) {
        this._hide();
        return;
      }
      // linger → fade → remove
      this.lingerTimer = window.setTimeout(() => {
        this.lingerTimer = null;
        this.el.classList.add("fading");
        this.fadeTimer = window.setTimeout(() => {
          this.fadeTimer = null;
          this._hide();
        }, FADE_MS);
      }, LINGER_MS);
    });
  }

  refreshAnchor(): void {
    if (!this.active || !this.getPos) return;
    this.anchor = this.getPos();
    this._place();
  }

  // Position the box around the stored anchor, clamped inside the parent.
  // Bottom-aligned with the anchor row: the box hugs the cursor line like
  // true inline composition, grows UPWARD as the composition wraps (bottom
  // edge stays flush), and its top stays clear of the OS candidate window
  // that pops just below the frozen textarea.
  private _place(): void {
    if (!this.anchor) return;
    const parentW = this.parent.clientWidth;
    const parentH = this.parent.clientHeight;
    const boxW = this.el.offsetWidth || 120;
    const boxH = this.el.offsetHeight || 28;
    const x = Math.max(4, Math.min(this.anchor.x, parentW - boxW - 4));
    const y = this.anchor.y + this.anchor.cellH - boxH;
    this.el.style.left = `${x}px`;
    this.el.style.top = `${Math.max(4, Math.min(y, parentH - boxH - 4))}px`;
  }

  private _hide(): void {
    this.active = false;
    this.anchor = null;
    this.el.classList.remove("fading");
    this.el.style.display = "none";
    this.el.textContent = "";
  }

  private _cancelBlurHide(): void {
    if (this.blurHideTimer !== null) {
      clearTimeout(this.blurHideTimer);
      this.blurHideTimer = null;
    }
  }

  private _cancelTimers(): void {
    this._cancelBlurHide();
    if (this.lingerTimer !== null) {
      clearTimeout(this.lingerTimer);
      this.lingerTimer = null;
    }
    if (this.fadeTimer !== null) {
      clearTimeout(this.fadeTimer);
      this.fadeTimer = null;
    }
    if (this.placeRaf !== null) {
      const caf = window.cancelAnimationFrame ?? clearTimeout;
      caf(this.placeRaf);
      this.placeRaf = null;
    }
  }

  destroy(): void {
    this._cancelTimers();
    this._hide(); // a destroyed box is inert: no composing/visible state
    this.getPos = null;
    if (this.windowBlurHandler) {
      window.removeEventListener("blur", this.windowBlurHandler);
      this.windowBlurHandler = null;
    }
    this.el.remove();
  }

  get isVisible(): boolean {
    return this.el.style.display !== "none";
  }

  // A composition is in flight (even while the box is hidden for an empty
  // string). Used to lock display ownership mid-composition.
  get isComposing(): boolean {
    return this.active;
  }

  get isFading(): boolean {
    return this.el.classList.contains("fading");
  }

  get text(): string {
    return this.el.textContent ?? "";
  }

  get position(): { left: string; top: string } {
    return { left: this.el.style.left, top: this.el.style.top };
  }
}

// ---- 6. Freeze proxy ----

// IME freeze proxy — extracted from TerminalTab._patchImeFreeze. During IME
// composition xterm.js repositions its hidden textarea to the hardware cursor;
// cursor-hiding TUIs park that cursor at line-end, so the OS candidate window
// would land wrong. This wraps `textarea.style` in a Proxy that pins left/top
// to the filtered anchor and clamps width/height/lineHeight to a full cell —
// a 1px textarea kills real TSF compositions (see docs/ime-composition.md).

export interface FreezeHandle {
  dispose(): void;
  refresh(): void;
  /** Stop handing detected coordinates to WebView2/TSF during a desync. */
  suspend(): void;
  /** Recalculate, then resume native coordinate publishing. */
  resume(): void;
}

export function patchImeFreeze(
  terminal: Terminal,
  element: HTMLElement,
  filter: CursorPositionFilter,
): FreezeHandle {
  let left: number | null = null;
  let top: number | null = null;
  let refreshTimer: number | null = null;

  // xterm.open() runs synchronously before this is called, so the textarea
  // already exists; if not, there is nothing to freeze.
  const ta = terminalTextarea(terminal);
  if (!ta) return { dispose() {}, refresh() {}, suspend() {}, resume() {} };

  // Filtered cursor position in pixels, resolved against the textarea's real
  // containing block. Right edge clamped into a safe area: if the frozen
  // textarea sits at the window's right edge (where cursor-hiding TUIs like
  // btop park the fake cursor), the OS candidate window overflows sideways —
  // and Chromium's IME avoidance mechanism shifts the whole frame to make
  // room for it (compositor-level, not a DOM scroll, so clip can't block it).
  // Keeping the caret clear of the right edge removes the trigger.
  //
  // The bottom edge is bounded by the terminal box, NOT by the candidate
  // window: the candidate window is a top-level OS window and may still draw
  // below the app window. Bounding the textarea itself is what keeps it from
  // extending `.xterm`'s scrollable overflow — an out-of-box textarea lets
  // Chromium's implicit scroll-into-view shift the whole bottom-snapped grid
  // up, clipping the top row with nothing to restore it. For a real grid row
  // the bound equals that row, so no caret is pushed off its row.
  const SAFE_RIGHT = 220; // typical single-row candidate window width

  // `left`/`top` resolve against the textarea's containing block
  // (`.xterm-helpers`), NOT against `element`. With the grid bottom-snapped
  // (`align-content: end`, styles.css) that block sits a sub-row gap BELOW the
  // terminal's top edge, so an element-relative coordinate written as-is lands
  // `gap` px too low. Convert through the real geometry instead.
  const boxMetrics = (): {
    gridX: number;
    gridY: number;
    instX: number;
    instY: number;
    maxX: number;
    maxY: number;
  } => {
    const cb = ta.offsetParent;
    // No containing block (detached textarea, non-positioned ancestor): fall
    // back to the element box, which is what the clamp assumed before.
    if (!(cb instanceof HTMLElement)) {
      return {
        gridX: 0,
        gridY: 0,
        instX: 0,
        instY: 0,
        maxX: element.clientWidth,
        maxY: element.clientHeight,
      };
    }
    const er = element.getBoundingClientRect();
    const cr = cb.getBoundingClientRect();
    const screen = element.querySelector(".xterm-screen");
    const sr = screen instanceof HTMLElement ? screen.getBoundingClientRect() : cr;
    return {
      gridX: sr.left - cr.left,
      gridY: sr.top - cr.top,
      instX: er.left - cr.left,
      instY: er.top - cr.top,
      maxX: er.right - cr.left,
      maxY: er.bottom - cr.top,
    };
  };

  const pinnedPos = (): { x: number; y: number } | null => {
    if (element.clientWidth <= 0 || element.clientHeight <= 0) return null;
    const dims = cellDimensions(terminal);
    const origin = IME.pin.origin(
      element.clientWidth,
      element.clientHeight,
      dims?.width ?? 0,
      dims?.height ?? 0,
    );
    if (!origin) return null;
    const m = boxMetrics();
    const cellW = dims && dims.width > 0 ? dims.width : 8;
    const cellH = dims && dims.height > 0 ? dims.height : 16;
    return {
      x: Math.max(0, Math.min(origin.x + m.instX, Math.max(0, m.maxX - cellW))),
      y: Math.max(0, Math.min(origin.y + m.instY, Math.max(0, m.maxY - cellH))),
    };
  };
  // Native textarea coordinates are an OUTPUT to WebView2/TSF, not internal
  // state. A background or desynced TTerm process keeps detecting its caret,
  // but must not hand that position to Windows: the OS has one foreground
  // TSF context shared by every TTerm window. WebView DOM focus can stay
  // stale in a background process, so ownership comes from the native Tauri
  // window state and the textarea's own DOM focus.
  let suspended = false;
  const ownsNativeInput = (): boolean =>
    nativeWindowFocused() &&
    document.activeElement === ta &&
    !suspended &&
    element.style.display !== "none";
  const publishFrozen = (): void => {
    if (left === null || top === null || !ownsNativeInput()) return;
    origStyle.left = `${left}px`;
    origStyle.top = `${top}px`;
  };
  const pxPos = (): { x: number; y: number } | null => {
    // Hidden tab / layout churn: skip the tick. A 0 measurement must not
    // write (0,0) — that parks the OS candidate window in the corner.
    if (element.clientWidth <= 0 || element.clientHeight <= 0) return null;
    const cellDims = cellDimensions(terminal);
    if (IME.pin.isPinned()) return pinnedPos();
    // Transient invalid geometry (renderer rebuild): use the safe pinned
    // fallback rather than letting xterm or TSF choose an unmanaged origin.
    if (!cellDims || cellDims.width <= 0 || cellDims.height <= 0) return pinnedPos();
    const hidden = cursorIsHidden(terminal);
    const anchor = IME.anchor.describe(terminal, filter, hidden, IME.policy.current());
    // A hidden-cursor TUI with no trustworthy fake caret must not fall back
    // to a transient hardware (0,0) during an OMP resize redraw.
    if (hidden && anchor.why === "fallback") return pinnedPos();
    const m = boxMetrics();
    const maxX = Math.max(0, m.maxX - cellDims.width - SAFE_RIGHT);
    const maxY = Math.max(0, m.maxY - cellDims.height);
    return {
      x: Math.max(0, Math.min(m.gridX + anchor.anchor.x * cellDims.width, maxX)),
      y: Math.max(0, Math.min(m.gridY + anchor.anchor.y * cellDims.height, maxY)),
    };
  };

  // Replace `ta.style` with a Proxy whose setters for left/top/width are
  // clamped during IME composition.
  const origStyle = ta.style;
  const proxyHandler: ProxyHandler<CSSStyleDeclaration> = {
    set(target, prop, value) {
      // No `receiver` forwarding: the get() below mints a FRESH Proxy per
      // access, and forwarding it as receiver breaks CSSStyleDeclaration
      // implementations that rely on private fields (happy-dom throws
      // "Cannot read private member"; real WebView2 tolerates it). Setting
      // straight on the target is the same operation without the hazard.
      // Background window / desynced resize: detect the request but do not
      // hand the coordinate to WebView2/TSF. The next owned tick republishes
      // from the current anchor, so stale values are never replayed.
      if (!ownsNativeInput() && (prop === "left" || prop === "top")) return true;
      if (left !== null && top !== null) {
        if (prop === "left") {
          return Reflect.set(target, prop, `${left}px`);
        }
        if (prop === "top") {
          return Reflect.set(target, prop, `${top}px`);
        }
        // Prevent xterm.js from setting width to a huge value (screen width).
        // Clamp to one cell width so IME candidate window stays at correct position.
        if (prop === "width") {
          const cellW = cellDimensions(terminal)?.width ?? 8;
          return Reflect.set(target, prop, `${Math.max(cellW, 1)}px`);
        }
        // With the composition-view suppressed (display:none), xterm measures
        // its bounds as 0 and would shrink the textarea to 1px x 1px —
        // xterm's own comment warns "certain IMEs may break" below 1x1.
        // Keep the textarea a full cell so the TSF composition stays alive.
        if (prop === "height" || prop === "lineHeight") {
          const cellH = cellDimensions(terminal)?.height ?? 16;
          return Reflect.set(target, prop, `${Math.max(cellH, 1)}px`);
        }
      }
      return Reflect.set(target, prop, value);
    },
  };

  // Override the textarea's style property descriptor so that every
  // `this._textarea.style.left = ...` call in xterm.js goes through our proxy.
  Object.defineProperty(ta, "style", {
    get() {
      return new Proxy(origStyle, proxyHandler);
    },
    set(_v: CSSStyleDeclaration) {
      /* ignore */
    },
    configurable: true,
  });

  const stopRefresh = () => {
    if (refreshTimer !== null) {
      clearInterval(refreshTimer);
      refreshTimer = null;
    }
  };

  const refresh = () => {
    if (left === null || top === null) return;
    const p = pxPos();
    if (!p) return;
    left = p.x;
    top = p.y;
    publishFrozen();
  };

  // Windows owns one TSF foreground context. A background TTerm process keeps
  // detecting its own caret without publishing it; resume recalculates from
  // the current anchor instead of replaying stale coordinates.
  const suspend = () => {
    suspended = true;
  };
  const resume = () => {
    if (!suspended) return;
    suspended = false;
    refresh();
  };

  let blurClearTimer: number | null = null;
  const clearFreeze = () => {
    if (blurClearTimer !== null) {
      clearTimeout(blurClearTimer);
      blurClearTimer = null;
    }
    left = null;
    top = null;
    stopRefresh();
    // Reset horizontal scroll drift: in cursor-hidden TUI apps (htop/btop)
    // the cursor is parked at a fixed position, often the end of a line. IME
    // composition positions the textarea there, which can trigger xterm.js to
    // scroll the viewport right. On compositionend the scroll should reset,
    // but cursor-hidden mode + the frozen-textarea Proxy can prevent xterm.js's
    // own reset from firing — leaving scrollLeft > 0 and clipping the leftmost
    // column.
    const vp = element.querySelector(".xterm-viewport") as HTMLElement | null;
    if (vp && vp.scrollLeft !== 0) vp.scrollLeft = 0;
    // Vertical drift, same class on the other axis: the grid is bottom-snapped,
    // so a scrolled `.xterm` / instance clips the TOP row, and xterm never
    // restores the offset (it survives composition end). `.xterm-viewport`
    // stays untouched vertically — scrollback is xterm's own scroller.
    const xtermEl = element.querySelector(".xterm") as HTMLElement | null;
    for (const el of [element, xtermEl]) {
      if (!el) continue;
      if (el.scrollTop !== 0) el.scrollTop = 0;
      if (el.scrollLeft !== 0) el.scrollLeft = 0;
    }
  };

  // compositionstart/end: capture the frozen anchor position. These fire on
  // the hidden textarea and bubble through document. dispose() removes them —
  // an anonymous listener would leak the whole tab via its closure.
  const onCompStart = (e: CompositionEvent) => {
    if (e.target !== ta) return; // only this tab's textarea
    // "Off": follow xterm — never pin its textarea.
    if (IME.behavior() === "off") return;
    if (blurClearTimer !== null) {
      clearTimeout(blurClearTimer);
      blurClearTimer = null;
    }
    const p = pxPos();
    if (p) {
      left = p.x;
      top = p.y;
      publishFrozen();
    }
    // Auto has no periodic re-anchor. Active-tab resize may explicitly call
    // refresh() once after a render; OMP can transiently clear the fake caret
    // and home the hardware cursor, so untrusted geometry uses pinnedPos.
    stopRefresh();
    if (IME.pin.isPinned()) {
      refreshTimer = window.setInterval(refresh, 200);
    }
  };

  const onCompEnd = (e: CompositionEvent) => {
    if (e.target !== ta) return;
    clearFreeze();
  };

  // Focus left mid-composition: compositionend is not always delivered
  // (same gap as the floating mirror). Drop the freeze so a later style
  // write is not pinned to a stale anchor.
  const onBlur = () => {
    if (left === null && top === null) return;
    if (blurClearTimer !== null) clearTimeout(blurClearTimer);
    // Defer one tick so a same-turn compositionend can clear first.
    blurClearTimer = window.setTimeout(() => {
      blurClearTimer = null;
      if (left !== null || top !== null) clearFreeze();
    }, 0);
  };

  document.addEventListener("compositionstart", onCompStart, true);
  document.addEventListener("compositionend", onCompEnd, true);
  ta.addEventListener("blur", onBlur);
  // Native focus events are authoritative; DOM focus only confirms that this
  // textarea is the candidate-window owner.
  const unsubscribeNativeFocus = subscribeNativeWindowFocus((focused) => {
    if (focused && document.activeElement === ta) refresh();
  });

  return {
    dispose() {
      if (blurClearTimer !== null) {
        clearTimeout(blurClearTimer);
        blurClearTimer = null;
      }
      stopRefresh();
      document.removeEventListener("compositionstart", onCompStart, true);
      document.removeEventListener("compositionend", onCompEnd, true);
      ta.removeEventListener("blur", onBlur);
      unsubscribeNativeFocus();
      // Hand the textarea's `style` back. The getter's closures reach the
      // terminal, its renderer and the whole tab, and Blink keeps a focused
      // textarea alive — without this a closed tab (and its xterm DOM,
      // listeners and buffers) survives until something else takes focus.
      Reflect.deleteProperty(ta, "style");
    },
    refresh,
    suspend,
    resume,
  };
}

// ---- 7. The IME interface group -----------------------------------------

/** Everything TTerm does around the OS IME, in one surface. Callers use this
 *  group instead of the individual pieces above. */
export interface IME {
  /** The user's IME behavior (Settings → General). */
  behavior(): ImeBehavior;
  /** Composition mirror — the one component. */
  box: {
    create(parent: HTMLElement, fontFamily?: string): ImeBox;
    mode(): ImeMirrorMode;
    setMode(m: ImeMirrorMode): void;
    onModeChange(fn: (m: ImeMirrorMode) => void): void;
    activeFor(cursorHidden: boolean): boolean;
    debugFlags(): ImeDebugFlags;
    setDebugFlags(f: Partial<ImeDebugFlags>): void;
    setTrace(on: boolean): void;
  };
  /** Caret anchor: fake-caret scan for cursor-hiding agent TUIs. */
  anchor: {
    cell(
      terminal: Terminal,
      filter: CursorPositionFilter,
      cursorHidden?: boolean,
      policy?: ImeAnchorPolicy,
    ): CellPos;
    describe(
      terminal: Terminal,
      filter: CursorPositionFilter,
      cursorHidden?: boolean,
      policy?: ImeAnchorPolicy,
    ): ImeAnchorDump;
    pixelPos(
      terminal: Terminal,
      filter: CursorPositionFilter,
      cursorHidden?: boolean,
      policy?: ImeAnchorPolicy,
    ): { x: number; y: number; cellH: number };
  };
  /** Settled cursor estimate (stable runs). */
  filter: {
    create(minStableMs?: number, maxStableAgeMs?: number): CursorPositionFilter;
  };
  /** Pins xterm's hidden textarea while a composition is in flight. */
  freeze: {
    patch(terminal: Terminal, element: HTMLElement, filter: CursorPositionFilter): FreezeHandle;
  };
  /** Corner pinning ("Pinned" behaviour). */
  pin: {
    readonly pad: number;
    isPinned(): boolean;
    origin(
      clientWidth: number,
      clientHeight: number,
      cellWidth: number,
      cellHeight: number,
    ): { x: number; y: number; cellH: number } | null;
  };
  /** Anchor policy from Settings. */
  policy: {
    current(): ImeAnchorPolicy;
  };
}

export const IME: IME = {
  behavior: imeBehavior,
  box: {
    create: (parent, fontFamily) => new ImeBox(parent, fontFamily),
    mode: getImeMirrorMode,
    setMode: setImeMirrorMode,
    onModeChange: onImeMirrorModeChange,
    activeFor: imeMirrorActiveFor,
    debugFlags: getImeDebugFlags,
    setDebugFlags: setImeDebugFlags,
    setTrace: setImeTrace,
  },
  anchor: { cell: imeAnchorCell, describe: describeImeAnchor, pixelPos: cursorPixelPos },
  filter: {
    create: (minStableMs, maxStableAgeMs) => new CursorPositionFilter(minStableMs, maxStableAgeMs),
  },
  freeze: { patch: patchImeFreeze },
  pin: { pad: IME_PIN_PAD, isPinned: isImePinned, origin: imePinnedOrigin },
  policy: { current: imeAnchorPolicy },
};
