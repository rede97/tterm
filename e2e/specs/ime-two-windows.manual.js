import { execFileSync, spawn } from "node:child_process";
import { resolve } from "node:path";

const application = process.env.TTERM_APP || resolve("src-tauri/target/debug/tterm.exe");

function run(action, processId, { shift = false, x = 0, y = 0 } = {}) {
  const args = [
    "-NoProfile",
    "-ExecutionPolicy",
    "Bypass",
    "-File",
    "e2e/real-ime.ps1",
    "-Action",
    action,
    "-Application",
    application,
    "-ProcessId",
    String(processId),
  ];
  if (shift) args.push("-Shift");
  if (action === "Move") args.push("-X", String(x), "-Y", String(y));
  return execFileSync("powershell.exe", args, { encoding: "utf8" }).trim();
}

function candidates(native) {
  return native.windows.filter((window) => window.class.startsWith("WeType.NativeCandidate"));
}

async function typeAndCommit(stage, processId) {
  await browser.execute(() => document.querySelector(".xterm-helper-textarea")?.focus());
  for (const shift of [false, true]) {
    const preparation = JSON.parse(run("Type", processId, { shift }));
    await browser.pause(700);
    const native = JSON.parse(run("State", processId));
    console.log(stage, { shift }, preparation, JSON.stringify(candidates(native)));
    if (candidates(native).length === 0) {
      await browser.keys(["Control", "c"]);
      continue;
    }
    run("Commit", processId);
    await browser.pause(500);
    run("Cancel", processId);
    return { native, found: candidates(native) };
  }
  throw new Error("Chinese candidate window did not open");
}

describe("two-window IME ownership", () => {
  let backgroundProcess = null;

  after(() => {
    if (backgroundProcess && !backgroundProcess.killed) backgroundProcess.kill();
  });

  it("keeps a background window from publishing its caret to Windows", async () => {
    await browser.waitUntil(async () => browser.execute(() => window.__tterm?.tabs?.size >= 1), {
      timeout: 15000,
    });
    await browser.execute(() => window.__tterm.config.set({ autoCheckUpdates: false }));
    const foregroundPid = Number(run("Pid", 0));
    expect(foregroundPid).toBeGreaterThan(0);

    backgroundProcess = spawn(application, [], { stdio: "ignore", detached: false });
    const backgroundPid = backgroundProcess.pid;
    await browser.waitUntil(
      () => {
        try {
          return Number(run("Pid", backgroundPid)) === backgroundPid;
        } catch {
          return false;
        }
      },
      { timeout: 20000, timeoutMsg: "second TTerm window did not open" },
    );

    run("Move", foregroundPid, { x: 40, y: 80 });
    run("Omp", foregroundPid);
    await browser.pause(4000);
    const initial = await typeAndCommit("foreground before background resize", foregroundPid);

    // Put the other process in a non-overlapping screen area, resize it while
    // the test window keeps foreground, then return focus to the test window.
    run("Move", backgroundPid, { x: 1900, y: 80 });
    await browser.pause(300);
    run("ResizeBurst", backgroundPid);
    await browser.pause(1200);
    run("Focus", foregroundPid);
    await browser.pause(300);
    const after = await typeAndCommit("foreground after background resize", foregroundPid);

    const foreground = after.native.window;
    const background = JSON.parse(run("State", backgroundPid)).window;
    const intersects = (a, b, margin = 0) =>
      a[0] < b[2] + margin && a[2] > b[0] - margin && a[1] < b[3] + margin && a[3] > b[1] - margin;
    for (const result of [initial, after]) {
      expect(result.found.length).toBeGreaterThan(0);
      for (const rect of result.found.map((window) => window.rect)) {
        // WeType decoration extends past its own candidate body; ownership is
        // decided by which window area the native candidate belongs to.
        expect(intersects(rect, foreground, 40)).toBe(true);
        expect(intersects(rect, background)).toBe(false);
      }
    }
  });
});
