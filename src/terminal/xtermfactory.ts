// xterm instance construction — extracted from TerminalTab. Builds a Terminal
// with the current config, loads the standard addons (search/webgl), wires
// clickable links, and opens it into its container. The caller keeps the OSC
// handlers and lifecycle (they reference the tab's own state).
//
// Grid fitting is NOT an addon here: `computeGrid` (./fit) measures the
// terminal's own box and floors both axes.

import { ImageAddon } from "@xterm/addon-image";
import { SearchAddon } from "@xterm/addon-search";
import { WebglAddon } from "@xterm/addon-webgl";
import { Terminal } from "@xterm/xterm";
import { findTheme } from "../util/themes";
import { setupTerminalLinks } from "./links";
import { shareLineState } from "./sharelines";

export interface XtermInstance {
  terminal: Terminal;
  searchAddon: SearchAddon;
}

export interface XtermConfig {
  fontSize: number;
  fontFamily: string;
  scrollback: number;
  themeName: string;
  renderer: string;
}

export function createXterm(container: HTMLElement, cfg: XtermConfig): XtermInstance {
  const terminal = new Terminal({
    allowProposedApi: true,
    cursorBlink: true,
    fontSize: cfg.fontSize,
    fontFamily: cfg.fontFamily,
    scrollback: cfg.scrollback,
    theme: findTheme(cfg.themeName).theme,
  });
  const searchAddon = new SearchAddon();
  terminal.loadAddon(searchAddon);
  // Inline images (SIXEL / iTerm IIP / Kitty TGP). MUST load before open():
  // ImageRenderer wraps `_core.open` to hook the render service, and loading
  // after open() only works if screenElement already exists.
  terminal.loadAddon(new ImageAddon());
  // Clickable links: plain-click OSC 8 hyperlinks, Ctrl+click URLs.
  setupTerminalLinks(terminal);
  if (cfg.renderer === "webgl") terminal.loadAddon(new WebglAddon());
  // AI-share line addressing must see every trim from birth — attach before
  // any output can arrive.
  shareLineState(terminal);
  terminal.open(container);
  return { terminal, searchAddon };
}
