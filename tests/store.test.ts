import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { invokeMock } = vi.hoisted(() => ({
  invokeMock: vi.fn((cmd: string) => {
    if (cmd === "read_config_file") return Promise.resolve("{}");
    return Promise.resolve(null);
  }),
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

import { configStore } from "../src/core/store";

describe("ConfigStore — set/get", () => {
  beforeEach(() => {
    invokeMock.mockClear();
    // Reset to defaults by setting each key
    configStore.set({
      fontSize: 14,
      fontFamily: "monospace",
      scrollback: 20000,
      themeName: "Default",
      renderer: "webgl",
      terminalBell: false,
      pasteWarning: true,
      pasteTrim: true,
      serialBaud: 115200,
      serialProfile: "Normal",
      defaultLocalProfile: null,
      hiddenProfiles: [],
      hiddenSshHosts: [],
    });
    configStore.flush();
    invokeMock.mockClear();
  });

  it("get returns default values", () => {
    expect(configStore.get("fontSize")).toBe(14);
    expect(configStore.get("serialBaud")).toBe(115200);
    expect(configStore.get("imeFakeCursorScan")).toBe(true);
    expect(configStore.get("imePinCorner")).toBe(false);
    expect(configStore.get("loaded")).toBe(false);
  });

  it("set updates state immediately", () => {
    configStore.set({ fontSize: 20 });
    expect(configStore.get("fontSize")).toBe(20);
  });

  it("set batch-updates multiple keys", () => {
    configStore.set({ fontSize: 18, scrollback: 5000, terminalBell: true });
    expect(configStore.get("fontSize")).toBe(18);
    expect(configStore.get("scrollback")).toBe(5000);
    expect(configStore.get("terminalBell")).toBe(true);
  });
});

describe("ConfigStore — subscribe", () => {
  beforeEach(() => {
    invokeMock.mockClear();
    configStore.set({ fontSize: 14 });
    configStore.flush();
    invokeMock.mockClear();
  });

  it("subscribe receives changed keys", () => {
    const fn = vi.fn();
    configStore.subscribe(fn);
    configStore.set({ fontSize: 16 });
    expect(fn).toHaveBeenCalledWith(["fontSize"]);
  });

  it("subscribe receives multiple changed keys", () => {
    const fn = vi.fn();
    configStore.subscribe(fn);
    configStore.set({ fontSize: 16, scrollback: 10000 });
    expect(fn).toHaveBeenCalledWith(expect.arrayContaining(["fontSize", "scrollback"]));
  });

  it("unsubscribe stops notifications", () => {
    const fn = vi.fn();
    const unsub = configStore.subscribe(fn);
    configStore.set({ fontSize: 16 });
    expect(fn).toHaveBeenCalledTimes(1);
    unsub();
    configStore.set({ fontSize: 18 });
    expect(fn).toHaveBeenCalledTimes(1);
  });
});

describe("ConfigStore — load", () => {
  beforeEach(() => {
    invokeMock.mockClear();
  });

  it("load reads config and applies values", async () => {
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "read_config_file")
        return Promise.resolve(JSON.stringify({ fontSize: 20, themeName: "Nord" }));
      return Promise.resolve(null);
    });
    await configStore.load();
    expect(configStore.get("fontSize")).toBe(20);
    expect(configStore.get("themeName")).toBe("Nord");
    expect(configStore.get("loaded")).toBe(true);
  });

  it("load with empty config writes defaults to disk", async () => {
    // Reset state to defaults so snapshot reflects clean values
    configStore.set({ fontSize: 14, themeName: "Default", scrollback: 20000, serialBaud: 115200 });
    configStore.flush();
    invokeMock.mockClear();

    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "read_config_file") return Promise.resolve("{}");
      return Promise.resolve(null);
    });
    await configStore.load();
    expect(configStore.get("loaded")).toBe(true);
    // Should have written defaults
    const write = invokeMock.mock.calls.find((c) => c[0] === "write_config_file");
    expect(write).toBeTruthy();
    const written = JSON.parse((write![1] as any).content);
    expect(written.fontSize).toBe(14);
    expect(written.serialBaud).toBe(115200);
  });

  it("load rejects invalid values", async () => {
    // Reset state to defaults
    configStore.set({ fontSize: 14, scrollback: 20000 });
    configStore.flush();
    invokeMock.mockClear();

    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "read_config_file")
        return Promise.resolve(JSON.stringify({ fontSize: 5, scrollback: 10 }));
      return Promise.resolve(null);
    });
    await configStore.load();
    // fontSize 5 is below minimum 10, should keep default
    expect(configStore.get("fontSize")).toBe(14);
    expect(configStore.get("scrollback")).toBe(20000);
  });

  it("load notifies ALL schema keys, not just the ones in the file", async () => {
    const fn = vi.fn();
    const unsub = configStore.subscribe(fn);
    try {
      invokeMock.mockImplementation((cmd: string) => {
        if (cmd === "read_config_file") return Promise.resolve(JSON.stringify({ fontSize: 20 }));
        return Promise.resolve(null);
      });
      await configStore.load();
      const notified: string[] = fn.mock.calls.at(-1)?.[0] ?? [];
      // Subscribers (keymap lookup, terminal options) must re-apply
      // defaults too — Reset All / Revert must not silently keep old
      // values until restart.
      expect(notified).toEqual(
        expect.arrayContaining(["fontSize", "keybindings", "scrollback", "themeName"]),
      );
    } finally {
      unsub();
    }
  });

  it("load resets persisted keys absent from the file to defaults (runtime keys untouched)", async () => {
    configStore.set({ fontSize: 22, keybindings: { "workbench.action.closeTab": "ctrl+q" } });
    configStore.set({ sshHosts: [{ name: "KeepMe" }] });
    configStore.flush();
    invokeMock.mockClear();
    // File from an older version: no fontSize, and keybindings.json empty.
    invokeMock.mockImplementation((cmd: string, args?: { name?: string }) => {
      if (cmd === "read_config_file") {
        return Promise.resolve(
          args?.name === "keybindings" ? "{}" : JSON.stringify({ themeName: "Nord" }),
        );
      }
      return Promise.resolve(null);
    });
    await configStore.load();
    expect(configStore.get("fontSize")).toBe(14);
    expect(configStore.get("keybindings")).toEqual({});
    expect(configStore.get("themeName")).toBe("Nord");
    // Runtime data is not part of the persisted round-trip.
    expect(configStore.get("sshHosts")).toEqual([{ name: "KeepMe" }]);
  });

  it("load migrates keybindings out of config.json into keybindings.json", async () => {
    // Legacy layout: keybindings inside config.json, no keybindings.json.
    invokeMock.mockImplementation((cmd: string, args?: { name?: string }) => {
      if (cmd === "read_config_file") {
        return Promise.resolve(
          args?.name === "keybindings"
            ? "{}"
            : JSON.stringify({
                fontSize: 18,
                keybindings: { "workbench.action.terminal.clear": "ctrl+l" },
              }),
        );
      }
      return Promise.resolve(null);
    });
    await configStore.load();
    expect(configStore.get("keybindings")).toEqual({ "workbench.action.terminal.clear": "ctrl+l" });
    expect(configStore.get("fontSize")).toBe(18);

    const writes = invokeMock.mock.calls.filter((c) => c[0] === "write_config_file");
    const kbWrite = writes.find((c) => (c[1] as { name?: string }).name === "keybindings");
    const cfgWrite = writes.find((c) => (c[1] as { name?: string }).name === "config");
    expect(JSON.parse((kbWrite![1] as { content: string }).content)).toEqual({
      "workbench.action.terminal.clear": "ctrl+l",
    });
    // The stripped config keeps every other key but loses keybindings.
    const stripped = JSON.parse((cfgWrite![1] as { content: string }).content);
    expect(stripped.fontSize).toBe(18);
    expect("keybindings" in stripped).toBe(false);
  });

  it("load migrates quickPanelGlass into overlayGlass", async () => {
    invokeMock.mockImplementation((cmd: string, args?: { name?: string }) => {
      if (cmd === "read_config_file") {
        return Promise.resolve(
          args?.name === "keybindings" ? "{}" : JSON.stringify({ quickPanelGlass: true }),
        );
      }
      return Promise.resolve(null);
    });
    await configStore.load();
    expect(configStore.get("overlayGlass")).toBe(true);
  });

  it("load cancels a pending debounced write (Revert race)", async () => {
    vi.useFakeTimers();
    try {
      configStore.set({ fontSize: 22 }); // pending, deliberately not flushed
      invokeMock.mockClear();
      invokeMock.mockImplementation((cmd: string) => {
        if (cmd === "read_config_file") return Promise.resolve(JSON.stringify({ fontSize: 16 }));
        return Promise.resolve(null);
      });
      await configStore.load();
      configStore.flush();
      // Advance well past the 300ms debounce: the stale pending write (22)
      // must never reach disk after the load.
      await vi.advanceTimersByTimeAsync(1000);
      expect(invokeMock.mock.calls.filter((c) => c[0] === "write_config_file")).toHaveLength(0);
      expect(configStore.get("fontSize")).toBe(16);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("ConfigStore — flush & debounce", () => {
  beforeEach(() => {
    invokeMock.mockClear();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("set schedules a debounced save after 300ms", async () => {
    configStore.set({ fontSize: 20 });
    // No write yet
    expect(invokeMock.mock.calls.find((c) => c[0] === "write_config_file")).toBeUndefined();
    await vi.advanceTimersByTimeAsync(300);
    const write = invokeMock.mock.calls.find((c) => c[0] === "write_config_file");
    expect(write).toBeTruthy();
    expect(JSON.parse((write![1] as any).content).fontSize).toBe(20);
  });

  it("flush writes pending changes immediately", async () => {
    configStore.set({ fontSize: 22 });
    configStore.flush();
    // flush() calls _writeDisk which is async — flush microtasks
    await vi.advanceTimersByTimeAsync(0);
    const write = invokeMock.mock.calls.find((c) => c[0] === "write_config_file");
    expect(write).toBeTruthy();
    expect(JSON.parse((write![1] as any).content).fontSize).toBe(22);
  });

  it("multiple sets merge into one debounced write", async () => {
    configStore.set({ fontSize: 20 });
    configStore.set({ scrollback: 5000 });
    await vi.advanceTimersByTimeAsync(300);
    const writes = invokeMock.mock.calls.filter((c) => c[0] === "write_config_file");
    expect(writes).toHaveLength(1);
    const written = JSON.parse((writes[0][1] as any).content);
    expect(written.fontSize).toBe(20);
    expect(written.scrollback).toBe(5000);
  });

  it("keybindings persist to keybindings.json, never config.json", async () => {
    configStore.set({ keybindings: { "workbench.action.closeTab": "ctrl+q" } });
    await vi.advanceTimersByTimeAsync(300);
    const kbWrite = invokeMock.mock.calls.find(
      (c) => c[0] === "write_config_file" && (c[1] as { name?: string }).name === "keybindings",
    );
    expect(kbWrite).toBeTruthy();
    expect(JSON.parse((kbWrite![1] as { content: string }).content)).toEqual({
      "workbench.action.closeTab": "ctrl+q",
    });
    // Only keybindings changed — config.json is not written at all.
    const cfgWrite = invokeMock.mock.calls.find(
      (c) => c[0] === "write_config_file" && (c[1] as { name?: string }).name === "config",
    );
    expect(cfgWrite).toBeUndefined();
  });

  it("runtime keys are not persisted", async () => {
    configStore.set({ sshHosts: [{ name: "test" }], serialPorts: [{ name: "COM1" }] });
    await vi.advanceTimersByTimeAsync(300);
    // Runtime-only keys don't trigger a disk save
    const write = invokeMock.mock.calls.find((c) => c[0] === "write_config_file");
    expect(write).toBeUndefined();
  });
});

describe("ConfigStore — persist & write safety", () => {
  beforeEach(async () => {
    vi.useRealTimers();
    invokeMock.mockReset();
    invokeMock.mockImplementation((cmd: string) =>
      cmd === "read_config_file" ? Promise.resolve("{}") : Promise.resolve(null),
    );
    // Drain anything a previous describe left pending, and clear the
    // failure flag so each case starts clean.
    configStore.flush();
    await configStore.persist();
    invokeMock.mockClear();
  });

  it("persist() resolves true once the pending write reached disk", async () => {
    const writes: { name?: string; content?: string }[] = [];
    invokeMock.mockImplementation((cmd: string, args?: { name?: string; content?: string }) => {
      if (cmd === "read_config_file") return Promise.resolve("{}");
      if (cmd === "write_config_file") {
        writes.push(args ?? {});
        return Promise.resolve(null);
      }
      return Promise.resolve(null);
    });
    configStore.set({ fontSize: 21 });
    expect(await configStore.persist()).toBe(true);
    expect(writes.some((w) => JSON.parse(w.content ?? "{}").fontSize === 21)).toBe(true);
  });

  it("a failed config read aborts the write instead of clobbering the file", async () => {
    invokeMock.mockImplementation((cmd: string) =>
      cmd === "read_config_file" ? Promise.reject(new Error("disk gone")) : Promise.resolve(null),
    );
    configStore.set({ fontSize: 23 });
    expect(await configStore.persist()).toBe(false);
    expect(invokeMock.mock.calls.filter((c) => c[0] === "write_config_file")).toHaveLength(0);
  });

  it("unparsable config.json aborts the write", async () => {
    invokeMock.mockImplementation((cmd: string) =>
      cmd === "read_config_file" ? Promise.resolve("{ not json") : Promise.resolve(null),
    );
    configStore.set({ fontSize: 24 });
    expect(await configStore.persist()).toBe(false);
    expect(invokeMock.mock.calls.filter((c) => c[0] === "write_config_file")).toHaveLength(0);
  });

  it("overlapping writes are serialized — the second merges with the first", async () => {
    vi.useFakeTimers();
    try {
      let disk: Record<string, unknown> = {};
      invokeMock.mockImplementation(
        async (cmd: string, args?: { name?: string; content?: string }) => {
          if (cmd === "read_config_file") {
            // Slow read: without serialization both writes read the same empty
            // snapshot and the second one drops the first's keys. Fake
            // timers keep the delay deterministic.
            const { promise, resolve } = Promise.withResolvers<void>();
            setTimeout(resolve, 5);
            await promise;
            return JSON.stringify(args?.name === "keybindings" ? {} : disk);
          }
          if (cmd === "write_config_file") {
            if (args?.name === "config") disk = JSON.parse(args.content ?? "{}");
            return null;
          }
          return null;
        },
      );
      configStore.set({ fontSize: 25 });
      configStore.flush();
      configStore.set({ scrollback: 12345 });
      configStore.flush();
      const job = configStore.persist();
      await vi.advanceTimersByTimeAsync(50);
      expect(await job).toBe(true);
      expect(disk).toMatchObject({ fontSize: 25, scrollback: 12345 });
    } finally {
      vi.useRealTimers();
    }
  });
});
