import { beforeEach, describe, expect, it, vi } from "vitest";

const { invokeMock } = vi.hoisted(() => ({
  invokeMock: vi.fn(() => Promise.resolve(null)),
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

import type { TerminalTab } from "../src/terminal/tab";
import { tabManager } from "../src/terminal/tabmanager";

describe("TabManager.closeTab — pty_kill failure", () => {
  beforeEach(() => {
    invokeMock.mockReset();
    invokeMock.mockImplementation(() => Promise.resolve(null));
    tabManager.tabs.clear();
    document.body.innerHTML = "";
  });

  it("keeps the tab when the backend session could not be killed", async () => {
    const tab = { id: "tab-kill-fail", shared: false } as unknown as TerminalTab;
    tabManager.tabs.set(tab.id, tab);
    invokeMock.mockImplementation((cmd: string) =>
      cmd === "pty_kill" ? Promise.reject(new Error("state lock poisoned")) : Promise.resolve(null),
    );

    await tabManager.closeTab(tab.id);

    // The session may still be alive — tearing the tab down would leave a
    // process nothing in the UI can reach.
    expect(tabManager.tabs.has(tab.id)).toBe(true);
    expect(document.querySelector("#toast-container .toast-error")?.textContent).toContain(
      "Failed to close session",
    );

    // The re-entry guard was released, so the user can retry.
    await tabManager.closeTab(tab.id);
    expect(invokeMock.mock.calls.filter((c) => c[0] === "pty_kill")).toHaveLength(2);
  });
});
