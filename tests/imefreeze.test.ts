// imefreeze geometry guards: transient invalid geometry (0-sized element,
// missing cell metrics) must NEVER pin the textarea to (0,0) — that placed
// the OS IME candidate window at the screen corner in actively-refreshing
// TUIs. See docs/ime-anchor-stability.md.
//
// happy-dom's CSSStyleDeclaration has a private-brand check that breaks the
// style Proxy, so the fake textarea carries a PLAIN style object (the freeze
// only does property writes, which are identical on plain objects).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { cellDimensionsMock, anchorCellMock, anchorWhyMock } = vi.hoisted(() => ({
  cellDimensionsMock: vi.fn(),
  anchorCellMock: vi.fn(),
  anchorWhyMock: vi.fn(),
}));

vi.mock("../src/util/xterm-internals", () => ({
  cellDimensions: cellDimensionsMock,
  terminalTextarea: () => fakeTa.el,
  cursorIsHidden: () => true,
}));

import { configStore } from "../src/core/store";
import { setNativeWindowFocus } from "../src/core/windowfocus";
import { IME, patchImeFreeze } from "../src/util/ime";

// Fake textarea: real EventTarget (composition events) + plain style bag.
const fakeTa = (() => {
  const el = document.createElement("div");
  el.tabIndex = -1;
  const style: Record<string, string> = {};
  Object.defineProperty(el, "style", { get: () => style, configurable: true });
  return { el, style };
})();

const terminal = {} as never;

function sizedElement(width: number, height: number): HTMLElement {
  const el = document.createElement("div");
  Object.defineProperty(el, "clientWidth", { value: width, configurable: true });
  Object.defineProperty(el, "clientHeight", { value: height, configurable: true });
  return el;
}

// happy-dom computes no layout: stub the rects the containing-block maths needs.
function rectOf(
  el: HTMLElement,
  r: { top: number; left: number; right: number; bottom: number },
): void {
  Object.defineProperty(el, "getBoundingClientRect", {
    value: () => ({
      top: r.top,
      left: r.left,
      right: r.right,
      bottom: r.bottom,
      width: r.right - r.left,
      height: r.bottom - r.top,
      x: r.left,
      y: r.top,
      toJSON: () => r,
    }),
    configurable: true,
  });
}

function compositionStart() {
  fakeTa.el.dispatchEvent(new Event("compositionstart", { bubbles: true }));
}

function compositionEnd() {
  fakeTa.el.dispatchEvent(new Event("compositionend", { bubbles: true }));
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  for (const k of Object.keys(fakeTa.style)) delete fakeTa.style[k];
  document.body.appendChild(fakeTa.el);
  // Native publishing requires a focused textarea in the foreground window.
  setNativeWindowFocus(true);
  fakeTa.el.focus();
  cellDimensionsMock.mockReturnValue({ width: 8, height: 16 });
  // The freeze consumes both the anchor and its confidence, so fallback
  // cases can be tested without a real xterm buffer.
  vi.spyOn(IME.anchor, "describe").mockImplementation(() => {
    const anchor = anchorCellMock();
    return {
      cursorHidden: true,
      hardware: anchor,
      fallback: anchor,
      fakeCells: [],
      shortRuns: [],
      anchor,
      why: anchorWhyMock(),
      policy: { scanEnabled: true },
    };
  });
  anchorCellMock.mockReturnValue({ x: 10, y: 5 });
  anchorWhyMock.mockReturnValue("unique-short-run");
  configStore.set({ imeBehavior: "auto" });
});

afterEach(() => {
  compositionEnd();
  vi.useRealTimers();
  fakeTa.el.remove();
  Reflect.deleteProperty(fakeTa.el, "offsetParent");
  // Unwrap the stacked style proxy: each patch wraps the previous one, and
  // a composition that never ended leaves stale frozen anchors in the old
  // closure. Restore the plain descriptor for the next test.
  Object.defineProperty(fakeTa.el, "style", {
    get: () => fakeTa.style,
    configurable: true,
  });
});

describe("imefreeze geometry guards", () => {
  it("freezes left/top at the anchor during composition", () => {
    const element = sizedElement(800, 600);
    const handle = patchImeFreeze(terminal, element, { position: () => null });
    compositionStart();
    // xterm's own writes during composition are clamped to the frozen anchor.
    fakeTa.el.style.left = "999px";
    fakeTa.el.style.top = "999px";
    expect(fakeTa.style.left).toBe("80px"); // 10 cells * 8px
    expect(fakeTa.style.top).toBe("80px"); // 5 rows * 16px
    handle.dispose();
  });

  it("uses the pinned safe point when a hidden TUI has no trustworthy caret", () => {
    const element = sizedElement(800, 600);
    anchorWhyMock.mockReturnValue("fallback");
    const handle = patchImeFreeze(terminal, element, { position: () => null });
    compositionStart();
    fakeTa.el.style.left = "999px";
    fakeTa.el.style.top = "999px";
    expect(fakeTa.style.left).toBe("8px");
    expect(fakeTa.style.top).toBe("576px");
    handle.dispose();
  });

  it("refreshes once to the safe point when resize invalidates the caret", () => {
    const element = sizedElement(800, 600);
    const handle = patchImeFreeze(terminal, element, { position: () => null });
    compositionStart();
    fakeTa.el.style.left = "999px";
    expect(fakeTa.style.left).toBe("80px");

    anchorWhyMock.mockReturnValue("fallback");
    handle.refresh();
    fakeTa.el.style.left = "999px";
    fakeTa.el.style.top = "999px";
    expect(fakeTa.style.left).toBe("8px");
    expect(fakeTa.style.top).toBe("576px");
    handle.dispose();
  });

  it("keeps the auto anchor through a resize redraw that temporarily homes the cursor", () => {
    const element = sizedElement(800, 600);
    const handle = patchImeFreeze(terminal, element, { position: () => null });
    compositionStart();
    fakeTa.el.style.left = "999px";
    fakeTa.el.style.top = "999px";
    expect(fakeTa.style.left).toBe("80px");
    expect(fakeTa.style.top).toBe("80px");

    Object.defineProperty(element, "clientWidth", { value: 640 });
    Object.defineProperty(element, "clientHeight", { value: 400 });
    anchorCellMock.mockReturnValue({ x: 0, y: 0 });
    vi.advanceTimersByTime(500);
    fakeTa.el.style.left = "999px";
    fakeTa.el.style.top = "999px";
    expect(fakeTa.style.left).toBe("80px");
    expect(fakeTa.style.top).toBe("80px");
    handle.dispose();
  });

  it("skips re-anchor ticks with 0-sized element instead of writing (0,0)", () => {
    const element = sizedElement(800, 600);
    const handle = patchImeFreeze(terminal, element, { position: () => null });
    compositionStart();
    fakeTa.el.style.left = "999px"; // clamps to 80px (frozen)
    expect(fakeTa.style.left).toBe("80px");

    // Transient: layout churn reports a 0-sized element.
    Object.defineProperty(element, "clientWidth", { value: 0 });
    Object.defineProperty(element, "clientHeight", { value: 0 });
    vi.advanceTimersByTime(250); // a re-anchor tick fires
    expect(fakeTa.style.left).not.toBe("0px");
    expect(fakeTa.style.left).toBe("80px");
    handle.dispose();
  });

  it("skips re-anchor ticks when cell metrics vanish", () => {
    const element = sizedElement(800, 600);
    const handle = patchImeFreeze(terminal, element, { position: () => null });
    compositionStart();
    fakeTa.el.style.left = "999px";
    expect(fakeTa.style.left).toBe("80px");

    cellDimensionsMock.mockReturnValue(null); // renderer rebuild transient
    vi.advanceTimersByTime(250);
    expect(fakeTa.style.left).toBe("80px");
    handle.dispose();
  });

  it("compositionstart with invalid geometry does not clamp (no intervention beats wrong pin)", () => {
    const element = sizedElement(0, 0); // e.g. hidden tab
    const handle = patchImeFreeze(terminal, element, { position: () => null });
    compositionStart();
    fakeTa.el.style.left = "42px";
    fakeTa.el.style.top = "24px";
    // No frozen anchor: xterm's values pass through untouched — crucially
    // NOT clamped to 0px.
    expect(fakeTa.style.left).toBe("42px");
    expect(fakeTa.style.top).toBe("24px");
    handle.dispose();
  });

  it("blur mid-composition clears the freeze when compositionend never arrives", () => {
    const element = sizedElement(800, 600);
    const handle = patchImeFreeze(terminal, element, { position: () => null });
    compositionStart();
    fakeTa.el.style.left = "999px";
    expect(fakeTa.style.left).toBe("80px");
    fakeTa.el.dispatchEvent(new FocusEvent("blur"));
    vi.advanceTimersByTime(0);
    // Freeze dropped: subsequent xterm writes pass through.
    fakeTa.el.style.left = "42px";
    expect(fakeTa.style.left).toBe("42px");
    handle.dispose();
  });
  it("background window does not publish detected coordinates", () => {
    const element = sizedElement(800, 600);
    const handle = patchImeFreeze(terminal, element, { position: () => null });
    compositionStart();
    fakeTa.el.style.left = "999px";
    expect(fakeTa.style.left).toBe("80px");
    // Another window owns the single Windows/TSF foreground context.
    setNativeWindowFocus(false);
    fakeTa.el.style.left = "42px";
    expect(fakeTa.style.left).toBe("80px");
    handle.dispose();
  });

  it("reppublishes the current anchor after foreground returns", () => {
    const element = sizedElement(800, 600);
    const handle = patchImeFreeze(terminal, element, { position: () => null });
    compositionStart();
    setNativeWindowFocus(false);
    anchorCellMock.mockReturnValue({ x: 3, y: 2 });
    setNativeWindowFocus(true);
    window.dispatchEvent(new FocusEvent("focus"));
    fakeTa.el.style.left = "999px";
    expect(fakeTa.style.left).toBe("24px");
    expect(fakeTa.style.top).toBe("32px");
    handle.dispose();
  });

  it("publishes again when focus returns without a window focus event", () => {
    const element = sizedElement(800, 600);
    const handle = patchImeFreeze(terminal, element, { position: () => null });
    setNativeWindowFocus(false);
    compositionStart();
    compositionEnd();
    // Clicking another TTerm window and back can leave WebView2 without a
    // focus event. Live ownership must recover on the next composition.
    setNativeWindowFocus(true);
    fakeTa.el.focus();
    compositionStart();
    fakeTa.el.style.left = "999px";
    expect(fakeTa.style.left).toBe("80px");
    expect(fakeTa.style.top).toBe("80px");
    handle.dispose();
  });

  it("suspends native publishing during resize and resumes from the current anchor", () => {
    const element = sizedElement(800, 600);
    const handle = patchImeFreeze(terminal, element, { position: () => null });
    compositionStart();
    handle.suspend();
    anchorCellMock.mockReturnValue({ x: 20, y: 30 });
    handle.refresh();
    fakeTa.el.style.left = "999px";
    expect(fakeTa.style.left).toBe("80px");

    handle.resume();
    fakeTa.el.style.left = "999px";
    expect(fakeTa.style.left).toBe("160px");
    expect(fakeTa.style.top).toBe("480px");
    handle.dispose();
  });

  it("fixed input box pins the textarea to the bottom-left and does not scan", () => {
    configStore.set({ imeBehavior: "pinned" });
    const element = sizedElement(800, 600);
    const handle = patchImeFreeze(terminal, element, { position: () => null });
    compositionStart();
    fakeTa.el.style.left = "999px";
    fakeTa.el.style.top = "999px";
    expect(anchorCellMock).not.toHaveBeenCalled();
    expect(fakeTa.style.left).toBe("8px");
    expect(fakeTa.style.top).toBe("576px"); // 600 - 16 - 8

    Object.defineProperty(element, "clientHeight", { value: 400 });
    vi.advanceTimersByTime(250);
    expect(anchorCellMock).not.toHaveBeenCalled();
    expect(fakeTa.style.top).toBe("376px"); // 400 - 16 - 8
    handle.dispose();
  });

  it("Off leaves xterm's textarea writes untouched", () => {
    configStore.set({ imeBehavior: "off" });
    const element = sizedElement(800, 600);
    const handle = patchImeFreeze(terminal, element, { position: () => null });
    compositionStart();
    fakeTa.el.style.left = "999px";
    fakeTa.el.style.top = "999px";
    expect(anchorCellMock).not.toHaveBeenCalled();
    expect(fakeTa.style.left).toBe("999px");
    expect(fakeTa.style.top).toBe("999px");
    handle.dispose();
  });

  it("dispose hands the textarea style back (no proxy left behind)", () => {
    const element = sizedElement(800, 600);
    const handle = patchImeFreeze(terminal, element, { position: () => null });
    // The freeze installs an own `style` accessor that mints a Proxy per read.
    expect(Object.getOwnPropertyDescriptor(fakeTa.el, "style")?.get).toBeTypeOf("function");
    handle.dispose();
    // Left in place, that getter keeps the terminal, its renderer and the
    // whole tab alive through a still-focused textarea.
    expect(Object.getOwnPropertyDescriptor(fakeTa.el, "style")).toBeUndefined();
  });

  it("keeps the frozen textarea inside the terminal box under a bottom-snapped grid", () => {
    // `.xterm-helpers` — the textarea's containing block — sits `gap` px below
    // the terminal's top edge because the grid is bottom-snapped
    // (`align-content: end`, styles.css). Element-relative coordinates written
    // as-is put the textarea `gap` px past the bottom edge, which grows
    // `.xterm`'s scrollable overflow; Chromium's implicit scroll-into-view
    // then shifted the whole grid up and clipped the top row.
    const element = sizedElement(800, 600);
    const helpers = document.createElement("div");
    const screen = document.createElement("div");
    screen.className = "xterm-screen";
    element.appendChild(screen);
    rectOf(element, { top: 0, left: 0, right: 800, bottom: 600 });
    rectOf(helpers, { top: 13, left: 0, right: 800, bottom: 13 });
    rectOf(screen, { top: 13, left: 0, right: 800, bottom: 600 });
    Object.defineProperty(fakeTa.el, "offsetParent", {
      get: () => helpers,
      configurable: true,
    });

    anchorCellMock.mockReturnValue({ x: 10, y: 36 }); // bottom row of a 37-row grid
    const handle = patchImeFreeze(terminal, element, { position: () => null });
    compositionStart();
    fakeTa.el.style.top = "999px";
    // Box bottom in containing-block coords: 600 - 13 = 587; one cell is 16.
    // The pre-fix clamp wrote 584 (600 - 16) — 13px past the box.
    expect(fakeTa.style.top).toBe("571px");
    handle.dispose();
  });

  it("keeps the pinned corner inside the box under a bottom-snapped grid", () => {
    configStore.set({ imeBehavior: "pinned" });
    const element = sizedElement(800, 600);
    const helpers = document.createElement("div");
    const screen = document.createElement("div");
    screen.className = "xterm-screen";
    element.appendChild(screen);
    rectOf(element, { top: 0, left: 0, right: 800, bottom: 600 });
    rectOf(helpers, { top: 13, left: 0, right: 800, bottom: 13 });
    rectOf(screen, { top: 13, left: 0, right: 800, bottom: 600 });
    Object.defineProperty(fakeTa.el, "offsetParent", {
      get: () => helpers,
      configurable: true,
    });

    const handle = patchImeFreeze(terminal, element, { position: () => null });
    compositionStart();
    fakeTa.el.style.top = "999px";
    // 600 - 16 - 8 = 576 element-relative, minus the 13px containing-block gap.
    expect(fakeTa.style.top).toBe("563px");
    handle.dispose();
  });

  it("background before composition keeps native publishing stopped", () => {
    const element = sizedElement(800, 600);
    const handle = patchImeFreeze(terminal, element, { position: () => null });
    setNativeWindowFocus(false);
    compositionStart();
    fakeTa.el.style.left = "999px";
    // Internal anchor detection still runs; Windows receives nothing.
    expect(fakeTa.style.left).toBeUndefined();
    handle.dispose();
  });
});
