// SSH config file parsing and generation.
// Frontend owns all parsing — the backend only reads/writes the raw file.

import { invoke } from "@tauri-apps/api/core";
import type { SshConfigGlobals, SshHost } from "../core/types";

// Config-wide sections travel WITH the parsed hosts (SshConfigDocument) and
// are written back verbatim on generate — without this, Save SSH Config
// silently DELETED them:
//   - the global block before the first Host line (kept at the top)
//   - pure `Host *` blocks (moved to the END, the canonical position:
//     OpenSSH first-match semantics would otherwise let them shadow the
//     host-specific settings that follow them)
// Inheritance still merges these values into every parsed host for
// display; the raw text round-trips alongside. They used to be module
// globals, so parsing config B and then generating config A wrote B's
// globals into A.

/** Hosts plus the config-wide sections captured from the SAME text. */
export interface SshConfigDocument extends SshConfigGlobals {
  hosts: SshHost[];
}

// Scan the raw text for the pre-first-Host block and pure `Host *` blocks.
function captureGlobalSections(raw: string): SshConfigGlobals {
  const pre: string[] = [];
  const wildcards: string[] = [];
  let block: string[] | null = null;
  let seenHost = false;
  const hostNames = (line: string): string[] =>
    line
      .trim()
      .slice(line.trim().search(/\s/) + 1)
      .trim()
      .split(/\s+/);
  const isPureWildcard = (line: string): boolean => {
    const names = hostNames(line);
    return names.length === 1 && names[0] === "*";
  };

  for (const line of raw.split("\n")) {
    const t = line.trim();
    const isHostLine = /^host\s+/i.test(t) && !t.startsWith("#");
    if (block) {
      if (isHostLine) {
        wildcards.push(block.join("\n").trim());
        block = isPureWildcard(line) ? [line] : null;
      } else {
        block.push(line);
      }
    } else if (!seenHost && !isHostLine) {
      pre.push(line);
    } else if (isHostLine) {
      seenHost = true;
      if (isPureWildcard(line)) block = [line];
    }
  }
  if (block) wildcards.push(block.join("\n").trim());
  return {
    globalPreSection: pre.join("\n").trim(),
    wildcardSections: wildcards.filter(Boolean),
  };
}

/** Parse hosts + config-wide sections. Pass the whole document to
 *  generateSshConfig so globals can never leak between two configs. */
export function parseSshConfigDocument(raw: string): SshConfigDocument {
  return { hosts: parseHosts(raw), ...captureGlobalSections(raw) };
}

/** Hosts only — callers that write the file back must keep the document from
 *  parseSshConfigDocument instead. */
export function parseSshConfig(raw: string): SshHost[] {
  return parseSshConfigDocument(raw).hosts;
}

function parseHosts(raw: string): SshHost[] {
  const hosts: SshHost[] = [];
  // A Host block can name multiple aliases; `props` holds the block's
  // options. Keeping the aliases separate from the options removes the old
  // `__names` sentinel that had to be smuggled through `as any`.
  let current: { names: string[]; props: Record<string, string> } | null = null;
  const preProps: Record<string, string> = {};
  let wildcardProps: Record<string, string> = {};

  const flush = () => {
    if (!current) return;
    for (const n of current.names) {
      const h: SshHost = { name: n, ...wildcardProps, ...preProps, ...current.props };
      if (n === "*") {
        wildcardProps = { ...h };
        delete wildcardProps.name;
      } else {
        hosts.push(h);
      }
    }
  };

  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const spaceIdx = trimmed.search(/\s/);
    if (spaceIdx === -1) continue;
    const rawKey = trimmed.slice(0, spaceIdx);
    const key = rawKey.toLowerCase();
    const value = trimmed.slice(spaceIdx + 1).trim();

    if (key === "host") {
      flush();
      current = { names: value.split(/\s+/), props: {} };
    } else if (current) {
      // ssh keywords are case-insensitive: find an existing property by
      // lowercase name, so "LocalForward" then "localforward" doesn't split
      // into two props and "HostName" then "hostname" keeps last-wins
      // instead of emitting both on save.
      const existing = Object.keys(current.props).find((k) => k.toLowerCase() === key);
      // Forward directives may repeat (one per rule); merge into a
      // newline-separated value so nothing is lost. Other keywords keep
      // last-wins behavior.
      if (key === "localforward" || key === "remoteforward" || key === "dynamicforward") {
        if (existing) current.props[existing] += `\n${value}`;
        else current.props[rawKey] = value;
      } else {
        current.props[existing ?? rawKey] = value;
      }
    } else {
      preProps[rawKey] = value;
    }
  }
  // flush last host
  flush();
  return hosts;
}

export function generateSshConfig(doc: SshConfigDocument): string {
  const { hosts, globalPreSection, wildcardSections } = doc;
  const lines: string[] = [];
  lines.push("# Generated by TTerm. Original backed up to config.tt.bak");
  lines.push("");
  // Round-trip the config-wide sections captured on parse: pre-Host
  // globals at the top, `Host *` blocks at the end.
  if (globalPreSection) {
    lines.push(globalPreSection);
    lines.push("");
  }
  const emit = (key: string, value: string) => {
    // Multi-line values (merged forward directives) expand back to one
    // directive per line.
    for (const part of value.split("\n")) lines.push(`    ${key} ${part}`);
  };
  for (const h of hosts) {
    lines.push(`Host ${h.name}`);
    const ordered = ["hostname", "user", "port"];
    const written = new Set<string>();
    for (const lk of ordered) {
      const origKey = Object.keys(h).find((k) => k !== "name" && k.toLowerCase() === lk);
      if (origKey) {
        emit(origKey, h[origKey]);
        written.add(origKey);
      }
    }
    for (const [k, v] of Object.entries(h)) {
      if (k === "name" || written.has(k)) continue;
      emit(k, v);
    }
    lines.push("");
  }
  for (const section of wildcardSections) {
    lines.push(section);
    lines.push("");
  }
  return `${lines.join("\n")}\n`;
}

/** Read the raw SSH config file and parse it into a document (hosts + the
 *  config-wide sections that must be written back verbatim). Rejects when the
 *  file cannot be read — an unreadable config must never look like an empty
 *  one, or the next Apply writes an empty host list. */
export async function loadSshConfig(): Promise<SshConfigDocument> {
  const raw = await invoke<string>("ssh_read_config_raw");
  return raw
    ? parseSshConfigDocument(raw)
    : { hosts: [], globalPreSection: "", wildcardSections: [] };
}
