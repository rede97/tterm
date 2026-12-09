// SettingsShell lifecycle: switching to a terminal tab must SUSPEND the
// settings page (hide, keep DOM so unsaved edits / active panel / expansion
// survive), while the X close must DISMISS it (remove, rebuild on reopen).
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/terminal/quickpanel", () => ({
  closeQuickPanel: vi.fn(),
  updateQuickButton: vi.fn(),
}));

import { SettingsShell } from "../src/terminal/settingsshell";

function makeShell() {
  const tabsContainer = document.createElement("div");
  const terminalContainer = document.createElement("div");
  document.body.appendChild(tabsContainer);
  document.body.appendChild(terminalContainer);
  const hooks = {
    hideActiveView: vi.fn(),
    restoreActiveView: vi.fn(),
    syncStrip: vi.fn(),
  };
  let factoryCalls = 0;
  const shell = new SettingsShell(tabsContainer, terminalContainer, hooks);
  shell.setFactory(async () => {
    factoryCalls++;
    const page = document.createElement("div");
    page.className = "settings-page";
    return page;
  });
  return { shell, terminalContainer, getFactoryCalls: () => factoryCalls };
}

async function open(shell: SettingsShell, container: HTMLElement): Promise<void> {
  shell.toggle();
  await vi.waitFor(() => {
    expect(container.querySelector(".settings-page")).not.toBeNull();
  });
}

describe("SettingsShell suspend vs dismiss", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  it("suspend hides the page and reopens it without rebuilding", async () => {
    const { shell, terminalContainer, getFactoryCalls } = makeShell();
    await open(shell, terminalContainer);
    const page = terminalContainer.querySelector(".settings-page") as HTMLElement;

    shell.close(false); // tab switch → suspend
    expect(page.style.display).toBe("none");
    expect(terminalContainer.contains(page)).toBe(true);

    shell.toggle(); // reopen → re-show the kept page (synchronous path)
    expect(getFactoryCalls()).toBe(1);
    expect(page.style.display).toBe("");
  });

  it("dismiss removes the page and reopen rebuilds it", async () => {
    const { shell, terminalContainer, getFactoryCalls } = makeShell();
    await open(shell, terminalContainer);
    const page = terminalContainer.querySelector(".settings-page") as HTMLElement;

    shell.close(true); // X close → dismiss
    expect(terminalContainer.contains(page)).toBe(false);

    await open(shell, terminalContainer); // reopen → rebuild fresh
    expect(getFactoryCalls()).toBe(2);
    expect(terminalContainer.querySelector(".settings-page")).not.toBeNull();
  });

  it("settings pseudo-tab close button carries a readable name", async () => {
    const { shell, terminalContainer } = makeShell();
    await open(shell, terminalContainer);
    const closeBtn = document.querySelector<HTMLButtonElement>(".tab-close");
    expect(closeBtn?.getAttribute("aria-label")).toBe("Close settings");
    expect(closeBtn?.title).toBe("Close settings");
  });
});

describe("SettingsShell load race + teardown", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  it("a reopen while the first factory is in flight appends exactly one page", async () => {
    const tabsContainer = document.createElement("div");
    const terminalContainer = document.createElement("div");
    document.body.append(tabsContainer, terminalContainer);
    const hooks = { hideActiveView: vi.fn(), restoreActiveView: vi.fn(), syncStrip: vi.fn() };
    const shell = new SettingsShell(tabsContainer, terminalContainer, hooks);
    const gates = [Promise.withResolvers<HTMLElement>(), Promise.withResolvers<HTMLElement>()];
    let calls = 0;
    shell.setFactory(() => gates[calls++].promise);

    shell.toggle(); // load #1 in flight
    shell.close(true); // dismissed before it landed
    shell.toggle(); // reopen → load #2 in flight

    const stale = document.createElement("div");
    stale.className = "settings-page stale";
    gates[0].resolve(stale);
    await gates[0].promise;
    expect(terminalContainer.querySelectorAll(".settings-page")).toHaveLength(0);

    const live = document.createElement("div");
    live.className = "settings-page live";
    gates[1].resolve(live);
    await vi.waitFor(() => {
      expect(terminalContainer.querySelectorAll(".settings-page")).toHaveLength(1);
    });
    expect(terminalContainer.querySelector(".settings-page")?.classList.contains("live")).toBe(
      true,
    );
  });

  it("dismiss dispatches tterm-settings-dispose before removing the page", async () => {
    const { shell, terminalContainer } = makeShell();
    await open(shell, terminalContainer);
    const page = terminalContainer.querySelector(".settings-page") as HTMLElement;
    const disposed = vi.fn();
    page.addEventListener("tterm-settings-dispose", disposed);

    shell.close(true);

    expect(disposed).toHaveBeenCalledTimes(1);
    expect(terminalContainer.contains(page)).toBe(false);
  });
});
