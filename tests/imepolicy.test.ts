import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => Promise.resolve("{}")) }));

import { configStore } from "../src/core/store";
import { imeAnchorPolicy } from "../src/util/ime";

describe("imeAnchorPolicy", () => {
  beforeEach(() => {
    configStore.set({ imeBehavior: "auto" });
  });

  it("Auto-detect scans for the drawn caret", () => {
    expect(imeAnchorPolicy()).toEqual({ scanEnabled: true });
  });

  it("Pinned and Off never infer the caret", () => {
    configStore.set({ imeBehavior: "pinned" });
    expect(imeAnchorPolicy()).toEqual({ scanEnabled: false });
    configStore.set({ imeBehavior: "off" });
    expect(imeAnchorPolicy()).toEqual({ scanEnabled: false });
  });
});
