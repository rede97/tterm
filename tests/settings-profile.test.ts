import { beforeEach, describe, expect, it, vi } from "vitest";

const { invokeMock } = vi.hoisted(() => ({
  invokeMock: vi.fn((cmd: string) => {
    if (cmd === "read_config_file") return Promise.resolve("{}");
    if (cmd === "serial_list_ports") return Promise.resolve([]);
    if (cmd === "ssh_list_keys") return Promise.resolve([]);
    return Promise.resolve(null);
  }),
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));
vi.mock("@tauri-apps/api/app", () => ({ getVersion: () => Promise.resolve("1.0.1") }));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn() }));

import { loadTerminalProfiles } from "../src/config/terminal-profiles";
import { configStore } from "../src/core/store";
import { createSettingsContent } from "../src/settings/index";
import { refreshProfilePanel } from "../src/settings/profile";

const PROFILES = [
  { name: "PowerShell", command: "powershell.exe" },
  { name: "Ubuntu", command: "wsl.exe -d Ubuntu" },
];

beforeEach(async () => {
  document.body.innerHTML = "";
  invokeMock.mockClear();
  await loadTerminalProfiles();
  configStore.set({
    localProfiles: PROFILES.map((p) => ({ ...p })),
    hiddenProfiles: [],
    defaultLocalProfile: "Ubuntu",
  });
});

function profileSelect(root: HTMLElement): HTMLElement {
  const el = root.querySelector<HTMLElement>("#set-default-profile");
  expect(el, "default-profile select").toBeTruthy();
  return el!;
}

describe("settings — profile panel", () => {
  it("default-profile select initializes to the configured profile, not the first", () => {
    const root = createSettingsContent();
    expect(profileSelect(root).dataset.current).toBe("Ubuntu");
  });

  it("Apply preserves the configured default profile", async () => {
    const root = createSettingsContent();
    document.body.appendChild(root);
    const applyBtn = root.querySelector<HTMLButtonElement>(".settings-footer .tt-btn-primary")!;
    applyBtn.click();
    await vi.waitFor(() => {
      expect(applyBtn.classList.contains("applied")).toBe(true);
    });
    // Regression: an unrelated Apply used to rewrite defaultLocalProfile
    // to the first profile because the select was never initialized.
    expect(configStore.get("defaultLocalProfile")).toBe("Ubuntu");
  });

  it("refreshProfilePanel rebuilds the lists from the store (WT set changed)", () => {
    const root = createSettingsContent();
    expect(profileSelect(root).querySelectorAll(".tt-option")).toHaveLength(2);

    configStore.set({
      localProfiles: [...PROFILES.map((p) => ({ ...p })), { name: "CMD", command: "cmd.exe" }],
      defaultLocalProfile: "CMD",
      hiddenProfiles: ["PowerShell"],
    });
    refreshProfilePanel(root);

    const sel = profileSelect(root);
    expect(sel.querySelectorAll(".tt-option")).toHaveLength(3);
    expect(sel.dataset.current).toBe("CMD");
    const checks = root.querySelectorAll<HTMLInputElement>(".wt-profile-check");
    expect(checks).toHaveLength(3);
    const ps = [...checks].find((c) => c.getAttribute("value") === "PowerShell")!;
    expect(ps.checked).toBe(false);
    // Panel-scoped: the settings page chrome survives the re-render.
    expect(root.querySelectorAll(".settings-nav-item")).toHaveLength(6);
  });

  it("creates a custom profile in its own file and keeps imports separate", async () => {
    const root = createSettingsContent();
    document.body.appendChild(root);
    root.querySelector<HTMLButtonElement>("#set-terminal-profile-new")!.click();
    const overlay = document.body.querySelector<HTMLElement>(".sp-overlay")!;
    overlay.querySelector<HTMLInputElement>(".tp-name")!.value = "Dev";
    overlay.querySelector<HTMLInputElement>(".tp-command")!.value = "pwsh.exe";
    overlay.querySelector<HTMLInputElement>(".tp-cwd")!.value = "D:\\src";
    overlay.querySelector<HTMLButtonElement>(".tp-save")!.click();

    await vi.waitFor(() => {
      expect(root.querySelector('.tp-item[data-profile="Dev"]')).toBeTruthy();
    });
    expect(document.body.querySelector(".sp-overlay")).toBeNull();
    const write = invokeMock.mock.calls.find(
      ([command, args]) => command === "write_config_file" && args?.name === "terminal-profiles",
    );
    expect(JSON.parse(write![1].content)).toEqual({
      version: 1,
      profiles: [{ name: "Dev", command: "pwsh.exe", cwd: "D:\\src" }],
    });
    expect(profileSelect(root).querySelectorAll(".tt-option")).toHaveLength(3);
    expect(root.querySelectorAll(".wt-profile-check")).toHaveLength(2);
    expect(configStore.get("localProfiles")[0]).toEqual({
      name: "Dev",
      command: "pwsh.exe",
      cwd: "D:\\src",
      source: "custom",
    });
  });
});
