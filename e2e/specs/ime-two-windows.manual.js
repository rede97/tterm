import { execFileSync, spawn } from "node:child_process";
import { resolve } from "node:path";

const application = process.env.TTERM_APP || resolve("src-tauri/target/debug/tterm.exe");

function run(action, processId, { shift = false, x = 0, y = 0, preserveForeground = false } = {}) {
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
  if (preserveForeground) args.push("-PreserveForeground");
  if (action === "Move" || action === "Click") args.push("-X", String(x), "-Y", String(y));
  return execFileSync("powershell.exe", args, { encoding: "utf8" }).trim();
}

function candidates(native) {
  return native.windows.filter((window) => window.class.startsWith("WeType.NativeCandidate"));
}

function expectOwnedBy(result, foreground, background) {
  const intersects = (a, b, margin = 0) =>
    a[0] < b[2] + margin && a[2] > b[0] - margin && a[1] < b[3] + margin && a[3] > b[1] - margin;
  expect(result.found.length).toBeGreaterThan(0);
  for (const rect of result.found.map((window) => window.rect)) {
    // WeType decoration extends past its own candidate body; ownership is
    // decided by which window area the native candidate belongs to.
    expect(intersects(rect, foreground, 40)).toBe(true);
    expect(intersects(rect, background)).toBe(false);
  }
}

async function typeAndCommit(stage, processId, { preserveForeground = false } = {}) {
  if (!preserveForeground) {
    await browser.execute(() => document.querySelector(".xterm-helper-textarea")?.focus());
  }
  for (const shift of [false, true]) {
    const preparation = JSON.parse(run("Type", processId, { shift, preserveForeground }));
    await browser.pause(700);
    const native = JSON.parse(run("State", processId));
    console.log(stage, { shift }, preparation, JSON.stringify(candidates(native)));
    if (candidates(native).length === 0) {
      run("Interrupt", processId);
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
  const backgroundProcesses = [];

  afterEach(() => {
    for (const process of backgroundProcesses.splice(0)) {
      if (!process.killed) process.kill();
    }
  });

  const launchBackground = async () => {
    const process = spawn(application, [], { stdio: "ignore", detached: false });
    backgroundProcesses.push(process);
    await browser.waitUntil(
      () => {
        try {
          return Number(run("Pid", process.pid)) === process.pid;
        } catch {
          return false;
        }
      },
      { timeout: 20000, timeoutMsg: "second TTerm window did not open" },
    );
    return process.pid;
  };

  it("keeps IME ownership correct while alternating real input between two windows", async () => {
    await browser.waitUntil(async () => browser.execute(() => window.__tterm?.tabs?.size >= 1), {
      timeout: 15000,
    });
    await browser.execute(() => window.__tterm.config.set({ autoCheckUpdates: false }));
    const windowAPid = Number(run("Pid", 0));
    const windowBPid = await launchBackground();

    // Separate screen areas make candidate ownership unambiguous. Start OMP
    // in both windows; no resize is involved in this scenario.
    run("Move", windowAPid, { x: 40, y: 80 });
    run("Move", windowBPid, { x: 1900, y: 80 });
    run("Click", windowAPid, { x: 200, y: 200 });
    run("Omp", windowAPid);
    await browser.pause(4000);
    run("Click", windowBPid, { x: 200, y: 200 });
    run("Omp", windowBPid);
    await browser.pause(4000);

    const windowA = JSON.parse(run("State", windowAPid)).window;
    const windowB = JSON.parse(run("State", windowBPid)).window;
    const visit = async (stage, targetPid, target, other) => {
      // A real OS click is the only focus change; no SetForegroundWindow and
      // no DOM focus injection. Input must bind to the clicked window.
      run("Click", targetPid, { x: 200, y: 200 });
      await browser.pause(500);
      const result = await typeAndCommit(stage, targetPid, { preserveForeground: true });
      expectOwnedBy(result, target, other);
    };

    await visit("A first input", windowAPid, windowA, windowB);
    await visit("B after switching", windowBPid, windowB, windowA);
    await visit("A after switching back", windowAPid, windowA, windowB);
    await visit("B after switching back", windowBPid, windowB, windowA);
    await visit("A final input", windowAPid, windowA, windowB);
  });
});
