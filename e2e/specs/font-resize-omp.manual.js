async function activeTabId() {
  return browser.execute(() => window.__tterm.mgr.activeTabId);
}

async function snapshot(tabId) {
  return browser.execute((id) => {
    const tab = window.__tterm.tabs.get(id);
    const cell = tab.terminal._core._renderService.dimensions.css.cell;
    const screen = tab.element.querySelector(".xterm-screen");
    const buffer = tab.terminal.buffer.active;
    return {
      fontSize: tab.terminal.options.fontSize,
      cols: tab.terminal.cols,
      rows: tab.terminal.rows,
      bufferType: buffer.type,
      cell: { width: cell.width, height: cell.height },
      screen: { width: screen.clientWidth, height: screen.clientHeight },
      container: { width: tab.element.clientWidth, height: tab.element.clientHeight },
      lines: Array.from({ length: buffer.length }, (_, y) => ({
        y,
        text: buffer.getLine(y)?.translateToString(true) ?? "",
      })).filter((line) => line.text),
    };
  }, tabId);
}

async function applyFontSize(size) {
  await browser.execute(() => document.querySelector("#settings-btn").click());
  await browser.waitUntil(async () => (await $("#set-font-size")).isExisting());
  await $('.settings-nav-item[data-panel="appearance"]').click();
  await (await $("#set-font-size")).setValue(String(size));
  await browser.execute(() => {
    [...document.querySelectorAll(".settings-footer button")]
      .find((button) => button.textContent === "Apply")
      ?.click();
  });
  await browser.pause(200);
  await browser.execute(() => {
    const id = window.__tterm.mgr.activeTabId;
    document.querySelector(`.tab[data-tab-id="${id}"]`).click();
  });
}

describe("OMP font resize reproduction", () => {
  let originalFontSize = 14;

  before(async () => {
    await browser.waitUntil(async () => browser.execute(() => window.__tterm?.tabs?.size >= 1), {
      timeout: 15000,
    });
    originalFontSize = await browser.execute(() => window.__tterm.config.get("fontSize"));
    await browser.execute(() => {
      window.__tterm.config.set({ autoCheckUpdates: false, fontSize: 14 });
    });
    await browser.pause(400);
  });

  after(async () => {
    await browser.execute(async (fontSize) => {
      window.__tterm.config.set({ fontSize });
      await window.__tterm.config.persist();
    }, originalFontSize);
  });

  it("adapts OMP after increasing font size without a manual resize", async () => {
    const id = await activeTabId();
    await browser.execute(() => window.__tterm.mgr.activeTab.terminal.input("omp\r"));
    await browser.pause(5000);
    const before = await snapshot(id);

    await applyFontSize(24);
    await browser.pause(2000);
    const after = await snapshot(id);
    console.log("OMP font resize", JSON.stringify({ before, after }));

    expect(after.fontSize).toBe(24);
    expect(after.cols).toBeLessThan(before.cols);
    expect(after.rows).toBeLessThan(before.rows);
    const beforeStatus = before.lines.find((line) => line.text.includes("thinking effort"));
    const afterStatus = after.lines.find((line) => line.text.includes("thinking effort"));
    expect(beforeStatus).toBeDefined();
    expect(afterStatus).toBeDefined();
    expect(afterStatus.text.length).toBeLessThan(beforeStatus.text.length);
    expect(after.screen.width).toBeLessThanOrEqual(after.container.width + 1);
    expect(after.screen.height).toBeLessThanOrEqual(after.container.height + 1);
  });
});
