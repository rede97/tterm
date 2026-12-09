import { beforeEach, describe, expect, it, vi } from "vitest";

const { invokeMock } = vi.hoisted(() => ({ invokeMock: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));
vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({
  writeText: vi.fn(() => Promise.resolve()),
}));
vi.mock("../src/terminal/quickpanel", () => ({ updateQuickButton: vi.fn() }));
vi.mock("../src/ui/toast", () => ({ showToast: vi.fn() }));

import { shareTab } from "../src/terminal/tabactions";
import type { TabManager } from "../src/terminal/tabmanager";
import { showToast } from "../src/ui/toast";

function sharedTab() {
  const el = document.createElement("div");
  el.classList.add("shared");
  return {
    id: "tab-1",
    shared: true,
    shareUrl: "http://share.example/abc",
    tabElement: el,
    label: "shell",
    type: "local",
  };
}

const mgrOf = (tab: ReturnType<typeof sharedTab>) =>
  ({ tabs: new Map([[tab.id, tab]]) }) as unknown as TabManager;

describe("shareTab — stop sharing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("keeps the shared state when share_revoke fails", async () => {
    invokeMock.mockRejectedValueOnce(new Error("hub down"));
    const tab = sharedTab();

    await shareTab(mgrOf(tab), tab.id);

    expect(tab.shared).toBe(true);
    expect(tab.shareUrl).toBe("http://share.example/abc");
    expect(tab.tabElement.classList.contains("shared")).toBe(true);
    expect(showToast).toHaveBeenCalled();
  });

  it("clears the shared state when share_revoke succeeds", async () => {
    invokeMock.mockResolvedValueOnce(null);
    const tab = sharedTab();

    await shareTab(mgrOf(tab), tab.id);

    expect(tab.shared).toBe(false);
    expect(tab.shareUrl).toBeUndefined();
    expect(tab.tabElement.classList.contains("shared")).toBe(false);
    expect(showToast).not.toHaveBeenCalled();
  });
});
