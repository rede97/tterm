import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(() => Promise.resolve(null)),
}));
vi.mock("@tauri-apps/api/app", () => ({
  getVersion: vi.fn(() => Promise.resolve("9.9.9")),
}));
vi.mock("@tauri-apps/api/plugin-opener", () => ({
  openUrl: vi.fn(),
}));

import { configStore } from "../src/core/store";
import { collectGeneralSettings, createGeneralPanel } from "../src/settings/general";

beforeEach(() => {
  document.body.innerHTML = "";
  configStore.set({ imeBehavior: "auto" });
});

describe("settings — IME behavior", () => {
  it("starts on Auto-detect and Apply collects the picked behavior", () => {
    const panel = createGeneralPanel();
    document.body.appendChild(panel);
    const select = panel.querySelector<HTMLElement>("#set-ime-behavior")!;
    expect(select.dataset.current).toBe("auto");
    expect(panel.textContent).toContain("IME behavior");
    expect(panel.textContent).toContain("Auto-detect");
    expect(panel.textContent).toContain("Pinned");
    expect(panel.textContent).toContain("Off");

    select.querySelector<HTMLElement>(".tt-select-trigger")!.click();
    document
      .querySelector<HTMLElement>('body > .tt-select-menu .tt-option[data-value="off"]')!
      .click();

    expect(select.dataset.current).toBe("off");
    expect(collectGeneralSettings(panel).imeBehavior).toBe("off");
  });
});
