const profileName = `E2E Profile ${Date.now()}`;
const command = 'powershell.exe -NoExit -Command "Write-Output TTERM_PROFILE_OK; Get-Location"';
const cwd = process.env.TEMP;

async function openProfileSettings() {
  await browser.execute(() => document.querySelector("#settings-btn").click());
  await browser.waitUntil(async () => (await $(".settings-page")).isExisting());
  await $('.settings-nav-item[data-panel="profile"]').click();
}

async function activeTabId() {
  return browser.execute(() => window.__tterm.mgr.activeTabId);
}

async function bufferText(tabId) {
  return browser.execute((id) => {
    const buffer = window.__tterm.tabs.get(id).terminal.buffer.active;
    return Array.from({ length: buffer.length }, (_, y) =>
      buffer.getLine(y)?.translateToString(true),
    ).join("\n");
  }, tabId);
}

describe("custom terminal profiles", () => {
  before(async () => {
    await browser.waitUntil(async () => browser.execute(() => window.__tterm?.tabs?.size >= 1), {
      timeout: 15000,
    });
    await browser.execute(() => window.__tterm.config.set({ autoCheckUpdates: false }));
  });

  it("creates, launches with cwd and deletes a profile stored separately", async () => {
    expect(cwd).toBeTruthy();

    await openProfileSettings();
    await browser.execute(() => document.querySelector("#set-terminal-profile-new").click());
    const overlay = await $(".sp-overlay");
    await overlay.waitForDisplayed();
    const dialogLayout = await browser.execute(() => {
      const dialog = document.querySelector(".tp-dialog");
      const label = dialog.querySelector(".tp-label");
      const input = dialog.querySelector(".tp-command");
      const dialogRect = dialog.getBoundingClientRect();
      return {
        dialog: dialogRect.width,
        label: label.getBoundingClientRect().width,
        input: input.getBoundingClientRect().width,
      };
    });
    expect(dialogLayout.dialog).toBeGreaterThan(700);
    expect(dialogLayout.input).toBeGreaterThan(dialogLayout.dialog * 0.75);
    expect(dialogLayout.input).toBeGreaterThan(dialogLayout.label * 5);
    await overlay.$(".tp-name").setValue(profileName);
    await overlay.$(".tp-command").setValue(command);
    await overlay.$(".tp-cwd").setValue(cwd);
    await overlay.$(".tp-save").click();
    await browser.waitUntil(
      async () =>
        browser.execute(
          (name) => !!document.querySelector(`.tp-item[data-profile="${name}"]`),
          profileName,
        ),
      { timeout: 10000, timeoutMsg: "custom profile card did not appear" },
    );

    const rowLayout = await browser.execute(() => {
      const item = document.querySelector(".tp-item").getBoundingClientRect();
      const created = document.querySelector(".tp-new").getBoundingClientRect();
      return { item: item.width, created: created.width };
    });
    expect(Math.abs(rowLayout.item - rowLayout.created)).toBeLessThanOrEqual(1);
    expect(rowLayout.created).toBeGreaterThan(500);

    const settingsTabId = await activeTabId();
    await browser.execute(
      (id) => document.querySelector(`.tab[data-tab-id="${id}"]`).click(),
      settingsTabId,
    );
    await browser.execute(() => document.querySelector("#new-tab-menu-btn").click());
    await browser.waitUntil(
      async () =>
        browser.execute((name) => {
          const item = [...document.querySelectorAll(".profile-menu .profile-item")].find(
            (button) => button.textContent.includes(name),
          );
          if (!item) return false;
          item.click();
          return true;
        }, profileName),
      { timeout: 10000, timeoutMsg: "custom profile missing from the new-tab menu" },
    );
    await browser.waitUntil(async () => browser.execute(() => window.__tterm.tabs.size === 2), {
      timeout: 10000,
    });
    const profileTabId = await activeTabId();
    await browser.waitUntil(
      async () => (await bufferText(profileTabId)).includes("TTERM_PROFILE_OK"),
      { timeout: 15000, timeoutMsg: "custom profile command did not start" },
    );
    const tab = await browser.execute((id) => {
      const value = window.__tterm.tabs.get(id);
      return { command: value.command, label: value.label };
    }, profileTabId);
    expect(tab).toEqual({ command, label: profileName });
    expect((await bufferText(profileTabId)).toLowerCase()).toContain(cwd.toLowerCase());

    await openProfileSettings();
    await browser.execute(
      (name) => document.querySelector(`.tp-item[data-profile="${name}"] .tp-edit`).click(),
      profileName,
    );
    await $(".sp-overlay .tp-delete").click();
    await $(".cf-overlay .tt-btn-danger-fill").click();
    await browser.waitUntil(
      async () =>
        browser.execute(
          (name) => !document.querySelector(`.tp-item[data-profile="${name}"]`),
          profileName,
        ),
      { timeout: 10000, timeoutMsg: "custom profile was not deleted" },
    );
  });
});
