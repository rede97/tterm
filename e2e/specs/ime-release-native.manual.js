import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

const driver = resolve("e2e/real-ime.ps1");
const application = process.env.TTERM_APP || resolve("src-tauri/target/release/tterm.exe");
const run = (action, { originalHKL = "", toggleBack = false, shift = false } = {}) => {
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
};

function nativeCandidates(native) {
  return native.windows.filter((w) => w.class.startsWith("WeType.NativeCandidate"));
}

function expectCandidatesContained(native) {
  const candidates = nativeCandidates(native);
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

async function typeAndSelectCandidate(stage) {
  await browser.execute(() => {
    const instance = [...document.querySelectorAll(".terminal-instance")].find(
      (el) => el.style.display !== "none",
    );
    instance?.querySelector(".xterm-helper-textarea")?.focus();
  });
  let selected = false;
  let originalHKL = "";
  let toggleBack = false;
  for (const shift of [false, true]) {
    const preparation = JSON.parse(run("Type", { shift }));
    originalHKL ||= preparation.originalHKL;
    toggleBack = preparation.toggled;
    await browser.pause(700);
    const before = JSON.parse(run("State"));
    const styles = await browser.execute(() => {
      const ta = document.querySelector(".xterm-helper-textarea");
      const box = document.querySelector(".ime-box");
      return {
        textarea: { left: ta?.style.left, top: ta?.style.top },
        mirror: { left: box?.style.left, top: box?.style.top },
      };
    });
    console.log(stage, { shift }, preparation, styles, JSON.stringify(before));
    if (nativeCandidates(before).length === 0) {
      await browser.keys(["Control", "c"]);
      continue;
    }
    expectCandidatesContained(before);
    run("Commit");
    await browser.pause(500);
    const after = JSON.parse(run("State"));
    expect(nativeCandidates(after).length).toBe(0);
    selected = true;
    break;
  }
  expect(selected).toBe(true);
  run("Cancel", { originalHKL, toggleBack });
}

describe("release-native IME resize sequence", () => {
  it("commits, resizes, commits again, then restores input after tab switching", async () => {
    await browser.waitUntil(
      async () => {
        const count = await browser.execute(
          () => document.querySelectorAll(".xterm-helper-textarea").length,
        );
        return count > 0;
      },
      { timeout: 15000 },
    );

    run("Omp");
    await browser.pause(4000);
    await typeAndSelectCandidate("initial OMP commit");
    run("DragResize");
    await browser.pause(500);
    await typeAndSelectCandidate("commit after continuous resize");

    const firstTab = await browser.execute(
      () => document.querySelector(".tab[data-tab-id]").dataset.tabId,
    );
    await browser.execute(() => document.querySelector("#new-tab").click());
    await browser.waitUntil(async () => {
      const count = await browser.execute(
        () => document.querySelectorAll(".tab[data-tab-id]").length,
      );
      return count > 1;
    });
    await browser.execute(
      (id) => document.querySelector(`.tab[data-tab-id="${id}"]`).click(),
      firstTab,
    );
    await typeAndSelectCandidate("commit after switching back");
  });
});
