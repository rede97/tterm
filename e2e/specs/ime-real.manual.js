import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

const hiddenFixture = "\x1b[?1049h\x1b[?25l\x1b[2J\x1b[H\x1b[10;40H\x1b[7m \x1b[0m\x1b[20;1H";
const driver = resolve("e2e/real-ime.ps1");
const application = process.env.TTERM_APP || resolve("src-tauri/target/debug/tterm.exe");

function imeDriver(action, originalHKL = "", toggleBack = false, shift = false) {
  const args = [
    "-NoProfile",
    "-ExecutionPolicy",
    "Bypass",
    "-File",
    driver,
    "-Action",
    action,
    "-Application",
    application,
  ];
  if (originalHKL) args.push("-OriginalHKL", originalHKL);
  if (toggleBack) args.push("-ToggleBack");
  if (shift) args.push("-Shift");
  return execFileSync("powershell.exe", args, { encoding: "utf8" }).trim();
}

async function terminalHasChinese() {
  return browser.execute(() => {
    const tab = [...window.__tterm.tabs.values()][0];
    const buffer = tab.terminal.buffer.active;
    for (let y = 0; y < buffer.length; y++) {
      if (buffer.getLine(y)?.translateToString(true).includes("你好")) return true;
    }
    return false;
  });
}

async function resetFixture() {
  await browser.execute((bytes) => {
    const tab = [...window.__tterm.tabs.values()][0];
    tab.terminal.reset();
    tab.terminal.write(bytes);
    tab.element.querySelector(".xterm-helper-textarea")?.focus();
  }, hiddenFixture);
  await browser.waitUntil(
    async () => browser.execute(() => window.__tterm.imeDump()?.cursorHidden === true),
    { timeout: 10000 },
  );
}

async function resizeAndRedraw() {
  const before = await browser.execute(() => {
    const tab = [...window.__tterm.tabs.values()][0];
    return { cols: tab.terminal.cols, rows: tab.terminal.rows };
  });
  imeDriver("ResizeBurst");
  await browser.waitUntil(
    async () =>
      browser.execute((previous) => {
        const tab = [...window.__tterm.tabs.values()][0];
        return tab.terminal.cols !== previous.cols || tab.terminal.rows !== previous.rows;
      }, before),
    {
      timeout: 10000,
      timeoutMsg: `native window resize did not reach xterm from ${JSON.stringify(before)}`,
    },
  );
  await browser.execute(() => {
    const tab = [...window.__tterm.tabs.values()][0];
    tab.terminal.write("\x1b[2J\x1b[H");
  });
  await browser.pause(300);
}

async function readImePosition() {
  return browser.execute(() => {
    const tab = [...window.__tterm.tabs.values()][0];
    const ta = tab.element.querySelector(".xterm-helper-textarea");
    const box = tab.element.querySelector(".ime-box");
    return {
      textarea: { left: ta.style.left, top: ta.style.top },
      mirror: {
        display: getComputedStyle(box).display,
        text: box.textContent,
        left: box.style.left,
        top: box.style.top,
      },
      anchor: window.__tterm.imeDump().anchor,
    };
  });
}

function expectNativeCandidatesContained(native) {
  const candidates = native.windows.filter((w) => w.class.startsWith("WeType.NativeCandidate"));
  expect(candidates.length).toBeGreaterThan(0);
  const [left, top, right, bottom] = native.window;
  for (const candidate of candidates) {
    const [x1, y1, x2, y2] = candidate.rect;
    expect(x1).toBeGreaterThanOrEqual(left);
    expect(y1).toBeGreaterThanOrEqual(top);
    expect(x2).toBeLessThanOrEqual(right);
    expect(y2).toBeLessThanOrEqual(bottom);
  }
}

async function verifyRealInput(resizeDuringComposition) {
  await browser.waitUntil(async () => browser.execute(() => window.__tterm?.tabs?.size >= 1), {
    timeout: 15000,
  });
  await browser.execute(() => {
    window.__tterm.config.set({ imeBehavior: "auto", autoCheckUpdates: false });
    window.__tterm.setImeMirrorMode("auto");
    document.querySelector(".terminal-instance .xterm-helper-textarea")?.focus();
  });
  await resetFixture();
  if (!resizeDuringComposition) await resizeAndRedraw();

  let originalHKL = "";
  let toggleBack = false;
  let committed = false;
  try {
    for (const shift of [false, true]) {
      const preparation = JSON.parse(imeDriver("Type", "", false, shift));
      originalHKL ||= preparation.originalHKL;
      toggleBack = preparation.toggled;
      await browser.pause(700);

      let position = await readImePosition();
      if (resizeDuringComposition) {
        await resizeAndRedraw();
        position = await readImePosition();
        expect(position.textarea.left).not.toBe("0px");
      }
      let native = null;
      try {
        native = JSON.parse(imeDriver("State"));
      } catch (error) {
        console.warn("Native IME diagnostics unavailable", String(error));
      }
      console.log(
        shift ? "After Shift" : "Before Shift",
        preparation,
        position,
        JSON.stringify(native),
      );
      if (native) expectNativeCandidatesContained(native);

      // Main keyboard "1" (VK_1, not VK_NUMPAD1) selects candidate 1.
      imeDriver("Commit");
      await browser.pause(700);
      committed = await terminalHasChinese();
      if (committed) {
        expect(position.textarea.left).not.toBe("0px");
        expect(position.textarea.top).not.toBe("0px");
        for (const item of native ? [native.composition, native.candidate] : []) {
          if (item.available && item.style !== 0) expect(item.point).not.toEqual([0, 0]);
        }
        break;
      }
      await resetFixture();
      if (!resizeDuringComposition) await resizeAndRedraw();
    }
    expect(committed).toBe(true);
  } finally {
    if (originalHKL) imeDriver("Cancel", originalHKL, toggleBack);
  }
}

describe("real Windows TSF IME", () => {
  it("commits 你好 when Chinese input starts after an OMP resize", async () => {
    await verifyRealInput(false);
  });

  it("commits 你好 when an OMP resize happens during composition", async () => {
    await verifyRealInput(true);
  });
});
