import { beforeEach, describe, expect, it, vi } from "vitest";

// Fake terminal-profiles.json backing store.
const { file } = vi.hoisted(() => ({ file: { content: "{}" } }));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn((cmd: string, args?: { name?: string; content?: string }) => {
    if (cmd === "read_config_file" && args?.name === "terminal-profiles") {
      return Promise.resolve(file.content);
    }
    if (cmd === "write_config_file" && args?.name === "terminal-profiles") {
      file.content = args.content ?? "{}";
      return Promise.resolve(null);
    }
    return Promise.resolve(null);
  }),
}));

import {
  customTerminalProfiles,
  deleteTerminalProfile,
  loadTerminalProfiles,
  mergeTerminalProfiles,
  parseTerminalProfiles,
  saveTerminalProfile,
  serializeTerminalProfiles,
} from "../src/config/terminal-profiles";

beforeEach(async () => {
  file.content = "{}";
  await loadTerminalProfiles();
});

describe("terminal-profiles.json", () => {
  it("keeps valid entries and skips malformed or duplicate ones", () => {
    const profiles = parseTerminalProfiles(
      JSON.stringify({
        version: 1,
        profiles: [
          { name: "Dev", command: "pwsh.exe", cwd: "D:\\src" },
          { name: "dev", command: "cmd.exe" },
          { name: "", command: "cmd.exe" },
          { name: "No command" },
          { name: "Bad cwd", command: "cmd.exe", cwd: 42 },
        ],
      }),
    );
    expect(profiles).toEqual([
      { name: "Dev", command: "pwsh.exe", cwd: "D:\\src", source: "custom" },
    ]);
  });

  it("treats a missing file and malformed JSON as an empty profile list", () => {
    expect(parseTerminalProfiles("{}")).toEqual([]);
    expect(parseTerminalProfiles("{oops")).toEqual([]);
  });

  it("round-trips only the public file fields", () => {
    const serialized = serializeTerminalProfiles([
      { name: "Dev", command: "pwsh.exe", cwd: "D:\\src", source: "custom" },
      { name: "Plain", command: "cmd.exe", source: "custom" },
    ]);
    expect(JSON.parse(serialized)).toEqual({
      version: 1,
      profiles: [
        { name: "Dev", command: "pwsh.exe", cwd: "D:\\src" },
        { name: "Plain", command: "cmd.exe" },
      ],
    });
  });
});

describe("profile registry", () => {
  it("saves, renames and deletes custom profiles", async () => {
    await saveTerminalProfile({ name: "Dev", command: "pwsh.exe", cwd: "D:\\src" });
    expect(customTerminalProfiles()).toEqual([
      { name: "Dev", command: "pwsh.exe", cwd: "D:\\src", source: "custom" },
    ]);

    await saveTerminalProfile({ name: "Shell", command: "cmd.exe" }, "Dev");
    expect(customTerminalProfiles()).toEqual([
      { name: "Shell", command: "cmd.exe", source: "custom" },
    ]);

    await deleteTerminalProfile("Shell");
    expect(customTerminalProfiles()).toEqual([]);
    expect(JSON.parse(file.content)).toEqual({ version: 1, profiles: [] });
  });

  it("custom profiles override same-named imports and keep imported order", async () => {
    await saveTerminalProfile({ name: "PowerShell", command: "pwsh.exe", cwd: "D:\\src" });
    const merged = mergeTerminalProfiles([
      { name: "PowerShell", command: "powershell.exe" },
      { name: "Ubuntu", command: "wsl.exe -d Ubuntu" },
    ]);
    expect(merged).toEqual([
      { name: "PowerShell", command: "pwsh.exe", cwd: "D:\\src", source: "custom" },
      { name: "Ubuntu", command: "wsl.exe -d Ubuntu", source: "wt" },
    ]);
  });
});
