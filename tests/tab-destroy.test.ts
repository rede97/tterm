// TerminalTab.destroy() cleanup chain: every resource the tab owns must be
// released — socket closed, attach addon disposed, IME document listeners
// removed, re-anchor interval stopped, re-attach timer cancelled, DOM
// removed, terminal disposed. Gaps here leak relay slots and intervals that
// keep poking a disposed xterm (audit R8).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { invokeMock } = vi.hoisted(() => ({ invokeMock: vi.fn(() => Promise.resolve(null)) }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(() => Promise.resolve(() => {})) }));

const sockets: FakeSocket[] = [];
class FakeSocket {
  static OPEN = 1;
  readyState = 0;
  closed = false;
  listeners = new Map<string, ((e?: unknown) => void)[]>();
  constructor(public url: string) {
    sockets.push(this);
  }
  send() {}
  close() {
    this.closed = true;
    this.readyState = 3;
  }
  addEventListener(type: string, fn: (e?: unknown) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  fire(type: string, e?: unknown) {
    for (const fn of this.listeners.get(type) ?? []) fn(e);
  }
}
vi.stubGlobal("WebSocket", FakeSocket);

import { configStore } from "../src/core/store";
import { TerminalTab } from "../src/terminal/tab";
import { setImeDebugFlags } from "../src/util/ime";

function makeTab(id = "tab-1"): { tab: TerminalTab; container: HTMLElement } {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const tab = new TerminalTab(id, "local", "probe", container);
  // TabManager assigns this after construction (_createTabElement).
  const tabEl = document.createElement("div");
  tabEl.tabIndex = -1;
  document.body.appendChild(tabEl);
  tab.tabElement = tabEl;
  // TabManager calls this once the backend session exists.
  tab.attachSocket(1234, "tok");
  return { tab, container };
}

beforeEach(() => {
  sockets.length = 0;
  configStore.set({ renderer: "dom" });
  document.body.innerHTML = "";
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("TerminalTab.destroy cleanup chain", () => {
  it("closes the attach socket so the relay slot is released", () => {
    const { tab } = makeTab();
    expect(sockets).toHaveLength(1);
    tab.destroy();
    expect(sockets[0].closed).toBe(true);
  });

  it("removes the terminal element and tab element from the DOM", () => {
    const { tab, container } = makeTab();
    tab.destroy();
    expect(container.querySelector(".terminal-instance")).toBeNull();
    expect(document.body.contains(tab.tabElement)).toBe(false);
  });

  it("stops the pinned IME re-anchor interval when destroyed mid-composition", () => {
    const { tab } = makeTab();
    configStore.set({ imeBehavior: "pinned" });
    setImeDebugFlags({ suppress: true });
    const ta = tab.element.querySelector("textarea")!;
    ta.dispatchEvent(new CompositionEvent("compositionstart", { data: "" }));

    const clearSpy = vi.spyOn(window, "clearInterval");
    tab.destroy();
    setImeDebugFlags({ suppress: false });
    configStore.set({ imeBehavior: "auto" });
    expect(clearSpy).toHaveBeenCalled();
    clearSpy.mockRestore();
  });

  it("cancels a pending re-attach retry timer", () => {
    const { tab } = makeTab();
    // Drive the tab into the retry path: socket closes abnormally.
    sockets[0].fire("close", { code: 1006, wasClean: false });

    const clearSpy = vi.spyOn(window, "clearTimeout");
    tab.destroy();
    // destroy() must cancel the scheduled retry — otherwise it fires into
    // a disposed tab (and opens a socket nobody owns).
    expect(clearSpy).toHaveBeenCalled();
    clearSpy.mockRestore();
  });

  it("ignores socket events arriving after destroy (stale gen)", () => {
    const { tab } = makeTab();
    tab.destroy();
    const before = sockets.length;
    // A late close event from the pre-destroy socket must not schedule a
    // re-attach (socketGen bumped by destroy).
    sockets[0].fire("close", { code: 1006, wasClean: false });
    expect(sockets.length).toBe(before);
  });
});

describe("TerminalTab native IME resize reset", () => {
  it("moves focus to the active tab while resizing, then restores the textarea", () => {
    vi.useFakeTimers();
    const { tab } = makeTab();
    tab.show();
    const textarea = tab.terminal.textarea!;
    const focusSpy = vi.spyOn(HTMLTextAreaElement.prototype, "focus");

    tab.terminal.resize(tab.terminal.cols + 1, tab.terminal.rows);
    expect(document.activeElement).toBe(tab.tabElement);
    expect(focusSpy).not.toHaveBeenCalled();

    vi.advanceTimersByTime(300);
    expect(document.activeElement).toBe(textarea);
    expect(focusSpy).toHaveBeenCalledTimes(1);
    tab.destroy();
  });

  it("keeps focus where the user moved it during the resize", () => {
    vi.useFakeTimers();
    const { tab } = makeTab();
    tab.show();
    const other = document.createElement("input");
    document.body.appendChild(other);

    tab.terminal.resize(tab.terminal.cols + 1, tab.terminal.rows);
    other.focus();
    vi.advanceTimersByTime(300);

    expect(document.activeElement).toBe(other);
    tab.destroy();
  });

  it("does not tear down an active composition", () => {
    vi.useFakeTimers();
    const { tab } = makeTab();
    tab.show();
    const textarea = tab.terminal.textarea!;
    textarea.dispatchEvent(new CompositionEvent("compositionstart", { data: "" }));
    const focusSpy = vi.spyOn(HTMLTextAreaElement.prototype, "focus");

    tab.terminal.resize(tab.terminal.cols + 1, tab.terminal.rows);
    vi.advanceTimersByTime(300);

    expect(focusSpy).not.toHaveBeenCalled();
    tab.destroy();
  });
});

describe("TerminalTab.syncBackendSize", () => {
  const rejecting = (cmd: string) =>
    cmd === "pty_resize" ? Promise.reject(new Error("no session")) : Promise.resolve(null);

  it("marks a real session for re-sync when pty_resize fails", async () => {
    const { tab } = makeTab("tab-1");
    invokeMock.mockImplementation(rejecting);

    tab.syncBackendSize();

    await vi.waitFor(() => expect(tab.needsResize).toBe(true));
  });

  it("stays silent for a pending SSH tab", async () => {
    const { tab } = makeTab("pending-ssh-1");
    invokeMock.mockImplementation(rejecting);

    tab.syncBackendSize();

    // The rejection handler runs in a microtask; nothing must be flagged.
    await Promise.resolve();
    await Promise.resolve();
    expect(tab.needsResize).toBe(false);
  });
});
