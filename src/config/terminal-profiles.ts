// User-defined local terminal profiles. Persisted in their OWN file
// (terminal-profiles.json in the app config dir), never in config.json.
// Windows Terminal imports remain runtime discovery only.
//
// File shape:
//   { "version": 1, "profiles": [{ "name": "Dev", "command": "pwsh.exe", "cwd": "D:\\src" }] }

import { invoke } from "@tauri-apps/api/core";
import { logError } from "../core/errorlog";
import type { LocalProfile } from "../core/types";

const FILE = "terminal-profiles";
const VERSION = 1;

export type TerminalProfile = LocalProfile & { source: "custom" };

function parseProfile(entry: unknown): TerminalProfile | null {
  if (typeof entry !== "object" || entry === null) return null;
  const value = entry as Record<string, unknown>;
  if (typeof value.name !== "string" || typeof value.command !== "string") return null;
  const name = value.name.trim();
  const command = value.command.trim();
  if (!name || !command) return null;
  const profile: TerminalProfile = { name, command, source: "custom" };
  if (value.cwd !== undefined && value.cwd !== null && value.cwd !== "") {
    if (typeof value.cwd !== "string") return null;
    profile.cwd = value.cwd.trim() || undefined;
    if (!profile.cwd) delete profile.cwd;
  }
  return profile;
}

/** Parse terminal-profiles.json; malformed entries and duplicate names are skipped. */
export function parseTerminalProfiles(raw: string): TerminalProfile[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return [];
    const entries = (parsed as Record<string, unknown>).profiles;
    if (!Array.isArray(entries)) return [];
    const profiles: TerminalProfile[] = [];
    const names = new Set<string>();
    for (const entry of entries) {
      const profile = parseProfile(entry);
      if (!profile) continue;
      const key = profile.name.toLowerCase();
      if (names.has(key)) continue;
      names.add(key);
      profiles.push(profile);
    }
    return profiles;
  } catch (e) {
    logError("terminalProfiles.parse", e);
    return [];
  }
}

export function serializeTerminalProfiles(profiles: TerminalProfile[]): string {
  return `${JSON.stringify(
    {
      version: VERSION,
      profiles: profiles.map(({ name, command, cwd }) => ({
        name,
        command,
        ...(cwd ? { cwd } : {}),
      })),
    },
    null,
    2,
  )}\n`;
}

// -- Registry -----------------------------------------------------------

let customProfiles: TerminalProfile[] = [];

export function customTerminalProfiles(): TerminalProfile[] {
  return customProfiles;
}

/** Custom entries win over same-named imports; imports keep their WT order. */
export function mergeTerminalProfiles(imported: LocalProfile[]): LocalProfile[] {
  const customNames = new Set(customProfiles.map((profile) => profile.name.toLowerCase()));
  return [
    ...customProfiles,
    ...imported
      .filter((profile) => !customNames.has(profile.name.toLowerCase()))
      .map((profile) => ({ ...profile, source: "wt" as const })),
  ];
}

/** Load terminal-profiles.json into the registry. Call once at startup. */
export async function loadTerminalProfiles(): Promise<TerminalProfile[]> {
  const profiles = parseTerminalProfiles(await invoke<string>("read_config_file", { name: FILE }));
  customProfiles = profiles;
  return profiles;
}

async function persist(profiles: TerminalProfile[]): Promise<TerminalProfile[]> {
  await invoke("write_config_file", {
    name: FILE,
    content: serializeTerminalProfiles(profiles),
  });
  customProfiles = profiles;
  return profiles;
}

/** Insert or replace (match by originalName when renaming) and persist. */
export async function saveTerminalProfile(
  profile: Omit<TerminalProfile, "source">,
  originalName?: string,
): Promise<TerminalProfile[]> {
  const current = parseTerminalProfiles(await invoke<string>("read_config_file", { name: FILE }));
  const next = { ...profile, source: "custom" as const };
  const index = current.findIndex((entry) => entry.name === (originalName ?? profile.name));
  if (index >= 0) current.splice(index, 1, next);
  else current.push(next);
  return persist(current);
}

export async function deleteTerminalProfile(name: string): Promise<TerminalProfile[]> {
  const current = parseTerminalProfiles(await invoke<string>("read_config_file", { name: FILE }));
  return persist(current.filter((profile) => profile.name !== name));
}
