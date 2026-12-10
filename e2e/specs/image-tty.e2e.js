// Image TTY e2e: verifies inline images survive the REAL ConPTY path.
//
// The backend spawns `tterm.exe --image-tty` on a bundled ConPTY, so the
// image sequences travel conpty.dll -> OpenConsole.exe -> pipe -> relay ->
// xterm.js + addon-image. The child writes SIXEL, iTerm IIP and Kitty TGP.
//
// Assertions read the addon's own image layer canvas: a canvas with a
// non-transparent pixel means the image actually decoded and rendered,
// which no buffer-text check can establish.

const dumpBuffer = () =>
  browser.execute(() => {
    const visible = [...document.querySelectorAll(".terminal-instance")].find(
      (el) => el.style.display !== "none",
    );
    const tab = [...window.__tterm.tabs.values()].find((t) => t.element === visible);
    if (!tab) return "";
    const buf = tab.terminal.buffer.active;
    let out = "";
    for (let i = 0; i < buf.length; i++) out += buf.getLine(i)?.translateToString(true) ?? "";
    return out;
  });

// Painted (non-transparent) pixel count + extent of every image layer canvas.
const imageLayers = () =>
  browser.execute(() => {
    const visible = [...document.querySelectorAll(".terminal-instance")].find(
      (el) => el.style.display !== "none",
    );
    if (!visible) return [];
    return [...visible.querySelectorAll("canvas[class*='xterm-image-layer']")].map((c) => {
      const ctx = c.getContext("2d");
      const { width, height } = c;
      if (!ctx || width === 0 || height === 0) return { width, height, painted: 0 };
      const data = ctx.getImageData(0, 0, width, height).data;
      let painted = 0;
      for (let i = 3; i < data.length; i += 4) if (data[i] !== 0) painted++;
      return { width, height, painted };
    });
  });

async function openImageTab() {
  await $("#new-tab-menu-btn").click();
  const item = await browser.waitUntil(
    async () => {
      const items = await $$(".profile-menu .profile-item");
      for (const it of items) {
        const label = await it.$(".item-label").getText();
        if (label === "Image TTY") return it;
      }
      return false;
    },
    { timeout: 5000, timeoutMsg: "Image TTY menu item not found (debug build?)" },
  );
  await item.click();
}

describe("Image TTY (real ConPTY path)", () => {
  it("writes all three section headers through ConPTY", async () => {
    await openImageTab();
    await browser.waitUntil(async () => (await dumpBuffer()).includes("Kitty TGP"), {
      timeout: 20000,
      timeoutMsg: "child output never arrived through ConPTY",
    });
    const text = await dumpBuffer();
    expect(text).toContain("SIXEL");
    expect(text).toContain("iTerm IIP");
    expect(text).toContain("Kitty TGP");
  });

  it("renders decoded pixels on the addon image layer", async () => {
    await browser.waitUntil(
      async () => {
        const layers = await imageLayers();
        return layers.some((l) => l.painted > 0);
      },
      { timeout: 20000, timeoutMsg: "no image layer canvas has painted pixels" },
    );
    const layers = await imageLayers();
    const painted = layers.filter((l) => l.painted > 0);
    expect(painted.length).toBeGreaterThan(0);
    // 64x48 sixel / 192x96 PNGs — anything tiny means a decode or scale failure.
    expect(painted.some((l) => l.painted >= 64 * 48)).toBe(true);
  });

  it("renders all three images, not just one", async () => {
    // One canvas per layer holds all three images at different rows, so the
    // painted total separates "one decoded" from "all three decoded".
    // 64x48 SIXEL + two 192x96 PNGs = 39936 px; require at least 3 * 64x48.
    await browser.waitUntil(
      async () => {
        const layers = await imageLayers();
        return layers.reduce((n, l) => n + l.painted, 0) >= 3 * 64 * 48;
      },
      { timeout: 20000, timeoutMsg: "fewer than three images rendered" },
    );
    const total = (await imageLayers()).reduce((n, l) => n + l.painted, 0);
    expect(total).toBeGreaterThanOrEqual(3 * 64 * 48);
  });
});
