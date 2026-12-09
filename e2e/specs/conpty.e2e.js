import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";

const fixture = resolve("e2e/fixtures/conpty-bundle-hide.txt");
writeFileSync(
  fixture,
  "\x1b[?1049h\x1b[?25l\x1b[2J\x1b[H\x1b[10;40H\x1b[7m \x1b[0m\x1b[20;1H",
  "latin1",
);

describe("bundled ConPTY", () => {
  it("loads the side-by-side host and preserves DECTCEM and inverse video", async () => {
    await browser.waitUntil(async () => browser.execute(() => window.__tterm?.tabs?.size >= 1), {
      timeout: 15000,
      timeoutMsg: "terminal did not start",
    });

    const exe = resolve("src-tauri/target/debug/tterm.exe");
    const modulePath = execFileSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-Command",
        `$p = Get-Process tterm | Where-Object { $_.Path -eq '${exe}' }; $p.Modules | Where-Object { $_.ModuleName -ieq 'conpty.dll' } | Select-Object -ExpandProperty FileName`,
      ],
      { encoding: "utf8" },
    ).trim();
    expect(modulePath).toBe(resolve("src-tauri/target/debug/conpty.dll"));

    await browser.execute(() => {
      document.querySelector(".terminal-instance .xterm-helper-textarea")?.focus();
    });
    await browser.keys([...`type ${fixture}`, "Enter"]);
    await browser.waitUntil(
      async () =>
        browser.execute(() => {
          const tab = [...window.__tterm.tabs.values()][0];
          return tab?.terminal._core.coreService?.isCursorHidden === true;
        }),
      { timeout: 10000, timeoutMsg: "bundled ConPTY did not forward ESC[?25l" },
    );
    const inverse = await browser.execute(() => {
      const tab = [...window.__tterm.tabs.values()][0];
      return tab.terminal.buffer.active.getLine(9)?.getCell(39)?.isInverse();
    });
    expect(inverse).toBeTruthy();
  });
});
