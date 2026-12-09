import { resolve } from "node:path";

const probePath = resolve("scripts/resize-tui.ts").replaceAll("\\", "/");

async function activeTabId() {
  return browser.execute(() => window.__tterm.mgr.activeTabId);
}

async function snapshot(tabId) {
  return browser.execute((id) => {
    const tab = window.__tterm.tabs.get(id);
    const cell = tab.terminal._core._renderService.dimensions.css.cell;
    const screen = tab.element.querySelector(".xterm-screen");
    return {
      fontSize: tab.terminal.options.fontSize,
      cols: tab.terminal.cols,
      rows: tab.terminal.rows,
      cell: { width: cell.width, height: cell.height },
      screen: { width: screen.clientWidth, height: screen.clientHeight },
      container: { width: tab.element.clientWidth, height: tab.element.clientHeight },
    };
  }, tabId);
}

async function readProbe(tabId) {
  return browser.execute((id) => {
    const tab = window.__tterm.tabs.get(id);
    const buffer = tab.terminal.buffer.active;
    for (let y = 0; y < buffer.length; y += 1) {
      const line = buffer.getLine(y)?.translateToString(true) ?? "";
      const start = line.indexOf("TTERM_RESIZE ");
      if (start >= 0) {
        try {
          const jsonStart = line.indexOf("{", start);
          const jsonEnd = line.indexOf("}", jsonStart);
          return JSON.parse(line.slice(jsonStart, jsonEnd + 1));
        } catch {
          return null;
        }
      }
    }
    return null;
  }, tabId);
}

async function probeFrame(tabId) {
  return browser.execute((id) => {
    const tab = window.__tterm.tabs.get(id);
    const buffer = tab.terminal.buffer.active;
    const top = buffer.getLine(0)?.translateToString(false) ?? "";
    const bottom = buffer.getLine(tab.terminal.rows - 1)?.translateToString(false) ?? "";
    const size = buffer.getLine(2)?.translateToString(true) ?? "";
    return {
      topLeft: top.charAt(0),
      bottomRight: bottom.charAt(tab.terminal.cols - 1),
      size,
    };
  }, tabId);
}

async function applyFontSize(size, tabId) {
  await browser.execute(() => document.querySelector("#settings-btn").click());
  await browser.waitUntil(async () => (await $("#set-font-size")).isExisting());
  await $('.settings-nav-item[data-panel="appearance"]').click();
  await (await $("#set-font-size")).setValue(String(size));
  const time = await browser.execute(() => Date.now());
  await browser.execute(() => {
    [...document.querySelectorAll(".settings-footer button")]
      .find((button) => button.textContent === "Apply")
      ?.click();
  });
  await browser.pause(200);
  await browser.execute((id) => document.querySelector(`.tab[data-tab-id="${id}"]`).click(), tabId);
  return time;
}

describe("two-sided font resize probe", () => {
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
      window.__tterm.mgr.activeTab?.terminal.input("q");
      window.__tterm.config.set({ fontSize });
      await window.__tterm.config.persist();
    }, originalFontSize);
  });

  it("matches frontend events, TUI events and visible content after switching back", async () => {
    const first = await activeTabId();
    await browser.execute((path) => {
      window.__tterm.mgr.activeTab.terminal.input(`bun "${path}"\r`);
    }, probePath);
    await browser.waitUntil(async () => (await readProbe(first))?.seq === 0, {
      timeout: 15000,
      timeoutMsg: "TUI resize probe did not start",
    });
    const firstBefore = await snapshot(first);

    await browser.execute((id) => {
      window.__fontResizeEvents = [];
      window.__tterm.tabs.get(id).terminal.onResize(({ cols, rows }) => {
        window.__fontResizeEvents.push({ time: Date.now(), cols, rows });
      });
    }, first);
    await browser.execute(() => document.querySelector("#new-tab").click());
    await browser.waitUntil(async () => (await activeTabId()) !== first, { timeout: 10000 });
    const second = await activeTabId();
    const secondBefore = await snapshot(second);

    const applyTime = await applyFontSize(24, second);
    await browser.waitUntil(
      async () => {
        const current = await snapshot(second);
        return current.fontSize === 24 && current.cols < secondBefore.cols;
      },
      { timeout: 10000, timeoutMsg: "active tab did not refit after font change" },
    );

    await browser.execute(
      (id) => document.querySelector(`.tab[data-tab-id="${id}"]`).click(),
      first,
    );
    let frontend = null;
    let backend = null;
    await browser.waitUntil(
      async () => {
        const current = await snapshot(first);
        const events = await browser.execute(() => window.__fontResizeEvents);
        frontend = events.findLast(
          (event) => event.cols === current.cols && event.rows === current.rows,
        );
        backend = await readProbe(first);
        return (
          current.fontSize === 24 &&
          current.cols < firstBefore.cols &&
          current.rows < firstBefore.rows &&
          frontend &&
          backend?.seq > 0 &&
          backend.cols === current.cols &&
          backend.rows === current.rows
        );
      },
      {
        timeout: 10000,
        timeoutMsg: `two-sided resize mismatch: ${JSON.stringify({ frontend, backend, current: await snapshot(first) })}`,
      },
    );

    expect(frontend.time).toBeGreaterThanOrEqual(applyTime - 100);
    expect(backend.time).toBeGreaterThanOrEqual(frontend.time - 100);
    expect(backend.time - frontend.time).toBeLessThan(5000);
    expect(backend.intervalMs).toBeGreaterThan(0);

    const frame = await probeFrame(first);
    expect(frame.topLeft).toBe("+");
    expect(frame.bottomRight).toBe("+");
    expect(frame.size).toContain(`Size: ${backend.cols}x${backend.rows}`);

    const after = await snapshot(first);
    expect(after.screen.width).toBeLessThanOrEqual(after.container.width + 1);
    expect(after.screen.height).toBeLessThanOrEqual(after.container.height + 1);
    console.log("two-sided resize", {
      applyTime,
      frontend,
      backend,
      frame,
      before: firstBefore,
      after,
    });
  });
});
