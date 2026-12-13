import { invoke } from "@tauri-apps/api/core";
import {
  readText as clipboardReadText,
  writeText as clipboardWriteText,
} from "@tauri-apps/plugin-clipboard-manager";
import type { SearchAddon } from "@xterm/addon-search";
import type { IDisposable, Terminal } from "@xterm/xterm";
import { logCatch, swallow } from "../core/errorlog";
import { configStore } from "../core/store";
import { notifyTrayTabs } from "../core/traytabs";
import type {
  SerialEnterNewline,
  SerialInputMode,
  SerialPort,
  SshHost,
  TabType,
} from "../core/types";
import { nativeWindowFocused, subscribeNativeWindowFocus } from "../core/windowfocus";
import { reattachDelayForAttempt, shouldAutoReattach } from "../util/disconnect";
import { type FreezeHandle, IME, type ImeAnchorDump, type ImeBox } from "../util/ime";
import { applyProgressToTabElement, parseOsc9Progress } from "../util/osc";
import { createSerialInputHandler } from "../util/serialinput";
import { SizeHint } from "../util/sizehint";
import { cellDimensions, cursorIsHidden } from "../util/xterm-internals";
import { BatchAttachAddon } from "./batchattach";
import { computeGrid } from "./fit";
import { pasteIntoTerminal } from "./paste";
import { recordShareSeq } from "./sharelines";
import { buildShareScreenshot, buildShareSnapshot } from "./sharescreen";
import { TitleModel } from "./title";
import { attachTouchScroll } from "./touchscroll";
import { createXterm } from "./xtermfactory";

export class TerminalTab {
  id: string;
  terminal: Terminal;
  searchAddon: SearchAddon;
  element: HTMLElement;
  tabElement!: HTMLElement;
  xtermEl: HTMLElement;
  type: TabType;
  command?: string;
  sshHost?: SshHost;
  // True when this SSH tab runs on the built-in client (port forwarding
  // available); false/undefined for the spawned-ssh-binary path.
  sshEmbedded = false;
  serialPortName?: string;
  // Full port descriptor for "Duplicate Tab" (name alone can't respawn).
  serialPort?: SerialPort;
  // Active serial profile name + its live-adjustable fields.
  serialProfile?: string;
  flowControl?: string;
  serialBaud?: number;
  /** Link frame at open (8N1 / 8E1 / 8O1) — for QP meta, not live-editable yet. */
  serialFrame?: string;
  outputNewline?: string;
  inputMode: SerialInputMode = "normal";
  enterNewline: SerialEnterNewline = "cr";
  // Title state lives in TitleModel; label/titleLocked are accessors so the
  // public read surface (tab.label, tab.titleLocked) is unchanged.
  private _title: TitleModel;
  get label(): string {
    return this._title.label;
  }
  get titleLocked(): boolean {
    return this._title.locked;
  }
  color?: string;
  needsResize = false;
  index = 0;
  searchQuery = "";
  progressState = 0;
  progress = 0;
  sizeHint!: SizeHint;
  disconnected = false;
  // AI session sharing: set by TabManager.shareTab. While shared, renders
  // bump shareSeq (throttled) to the backend so long-poll clients wake.
  shared = false;
  shareUrl?: string;
  shareSeq = 0;
  private lastShareSeqSent = 0;
  // set by TabManager: called when the session socket closes for good
  onSocketClosed?: () => void;
  // Floating IME composition mirror (Plan C). Shows the composition string
  // near the anchor when xterm's native composition-view is unreliable
  // (cursor-hiding TUIs) — or everywhere in "always" test mode.
  private imeBox!: ImeBox;
  // Stable-run filter feeding the IME anchor position (anti animation jitter).
  private cursorFilter = IME.filter.create();
  private onRenderDisposable?: IDisposable;
  private attachAddon?: BatchAttachAddon;
  // When true, BatchAttachAddon ignores keystrokes (SSH secret collect).
  private inputMuted = false;
  // IME freeze proxy handle (see util/imefreeze.ts) — disposed on destroy.
  private _imeFreeze?: FreezeHandle;
  private _imeResizeTimer?: number;
  private _resizeFocusPending = false;
  private _unsubscribeNativeFocus?: () => void;
  private _detachTouchScroll?: () => void;

  constructor(id: string, type: TabType, label: string, container: HTMLElement) {
    this.id = id;
    this.type = type;
    this._title = new TitleModel(label);

    this.element = document.createElement("div");
    this.element.className = "terminal-instance";
    this.element.style.display = "none";
    container.appendChild(this.element);
    this.sizeHint = new SizeHint(this.element, 1200, configStore.get("fontFamily"));
    this.imeBox = IME.box.create(this.element, configStore.get("fontFamily"));

    const instance = createXterm(this.element, {
      fontSize: configStore.get("fontSize"),
      fontFamily: configStore.get("fontFamily"),
      scrollback: configStore.get("scrollback"),
      themeName: configStore.get("themeName"),
      renderer: configStore.get("renderer"),
    });
    this.terminal = instance.terminal;
    this.searchAddon = instance.searchAddon;

    // OSC 9;4 progress reporting (build tasks etc.)
    this.terminal.parser.registerOscHandler(9, (data: string) => {
      const p = parseOsc9Progress(data);
      if (!p) return false;
      this.setProgress(p.state, p.progress);
      return true;
    });

    // Single source of truth for backend size tracking: ANY grid change
    // (fit, font-metric re-measure refits, window resize) fires onResize.
    // fitDeferred's explicit invoke alone misses font-race refits, which left
    // size-dependent sessions (Anime TTY) rendering for a stale grid.
    this.terminal.onResize(() => {
      const textarea = this.terminal.textarea;
      if (
        textarea &&
        !this._resizeFocusPending &&
        !this.imeBox.isComposing &&
        document.activeElement === textarea &&
        this.tabElement?.classList.contains("active")
      ) {
        // The first grid change moves TSF focus off the hidden editor onto
        // the active tab, like switching tabs does. Later events only
        // extend the settle window; the restore below owns the handoff.
        this._resizeFocusPending = true;
        this._imeFreeze?.suspend();
        textarea.dispatchEvent(new CompositionEvent("compositionend", { data: "" }));
        textarea.blur();
        this.tabElement.focus();
      }
      clearTimeout(this._imeResizeTimer);
      this._imeResizeTimer = window.setTimeout(() => {
        this._imeResizeTimer = undefined;
        const owned = this._resizeFocusPending;
        this._resizeFocusPending = false;
        if (this._destroyed) return;
        const textarea = this.terminal.textarea;
        if (owned && textarea && !this.imeBox.isComposing) {
          // Restore only while focus still belongs to this tab: clicking an
          // input, switching tabs or starting a composition during the
          // resize must not have its focus stolen back.
          if (document.activeElement === this.tabElement) this.terminal.focus();
        }
        // Republish only after the grid settled and this tab may own the
        // native input again; a hidden/background tab keeps detecting its
        // caret without handing coordinates to Windows.
        if (this.element.style.display !== "none") {
          this._imeFreeze?.resume();
          this._imeFreeze?.refresh();
        }
        this.imeBox.refreshAnchor();
      }, 300);
      this.syncBackendSize();
    });

    this.terminal.onTitleChange((title: string) => {
      if (this._title.onOscTitle(title)) this._syncTitleDom();
    });

    this.xtermEl = this.element.querySelector(".xterm") as HTMLElement;

    // Prevent scroll drift on containers that must never scroll. Horizontal:
    // xterm.js sets scrollLeft on the viewport when a line briefly exceeds the
    // visible width (common during TUI redraws), and CSS overflow-x:hidden
    // hides the scrollbar but does NOT block programmatic scrollLeft in
    // Chromium, so a race can leave scrollLeft > 0 — clipping the leftmost
    // column. Vertical: Chromium's implicit scroll-into-view on the focused
    // IME textarea scrolls ANY scrollable ancestor, and the grid is
    // bottom-snapped (`align-content: end`), so a scrolled `.xterm` / instance
    // clips the TOP row with nothing to restore it. CSS `clip` removes the
    // mechanism; these listeners are the second line of defense.
    // `.xterm-viewport` is clamped horizontally only — scrollback is xterm's
    // own vertical scroller.
    const viewport = this.element.querySelector(".xterm-viewport") as HTMLElement | null;
    viewport?.addEventListener(
      "scroll",
      () => {
        if (viewport.scrollLeft !== 0) viewport.scrollLeft = 0;
      },
      { passive: true },
    );
    for (const el of [this.element, this.xtermEl]) {
      el.addEventListener(
        "scroll",
        () => {
          if (el.scrollLeft !== 0) el.scrollLeft = 0;
          if (el.scrollTop !== 0) el.scrollTop = 0;
        },
        { passive: true },
      );
    }

    // right-click: copy/paste normally, shift+right-click for context menu
    // use capture phase so this fires before xterm.js internal handler
    this.element.addEventListener(
      "contextmenu",
      (e: MouseEvent) => {
        if (e.shiftKey) {
          e.preventDefault();
          e.stopImmediatePropagation();
          this._showContextMenu(e.clientX, e.clientY);
          return;
        }
        e.preventDefault();
        const sel = this.terminal.getSelection();
        if (sel.length > 0) {
          clipboardWriteText(sel).catch(logCatch("clipboard.write"));
          this.terminal.clearSelection();
        } else {
          clipboardReadText()
            .then((t) => {
              if (t) pasteIntoTerminal(this.terminal, t);
            })
            .catch(logCatch("clipboard.read"));
        }
      },
      true,
    );

    // Sample cursor position on every render — the dwell filter uses these
    // samples to pick a stable IME anchor even during animated redraws.
    this.onRenderDisposable = this.terminal.onRender(() => {
      const buf = this.terminal.buffer.active;
      this.cursorFilter.sample(buf.cursorX, buf.cursorY);
      this.refreshImeClasses();
      this.shareSeq++;
      recordShareSeq(this.terminal, this.shareSeq);
      if (this.shared) {
        const now = Date.now();
        if (now - this.lastShareSeqSent > 200) {
          this.lastShareSeqSent = now;
          invoke("share_screen_changed", { id: this.id, seq: this.shareSeq }).catch(swallow);
        }
      }
    });
    this.refreshImeClasses();

    // Drive the native IME candidate window with the filtered cursor position.
    this._imeFreeze = IME.freeze.patch(this.terminal, this.element, this.cursorFilter);
    // Regaining native foreground can leave WebView2's TSF editor context
    // attached to the other TTerm window even though this textarea still has
    // DOM focus. Rebuild that context through the active tab, like resize.
    this._unsubscribeNativeFocus = subscribeNativeWindowFocus((focused) => {
      if (!focused) return;
      // initWindowControls restores terminal focus on its own frame first;
      // rebuild only after that has run.
      requestAnimationFrame(() => this._rebuildNativeInputContext());
    });

    // Finger swipes scroll the buffer. A cancelled or second touch drops the
    // gesture so the next swipe is not stuck to the interrupted one.
    this._detachTouchScroll = attachTouchScroll(this.element, this.terminal, () => {
      const h = cellDimensions(this.terminal)?.height ?? 0;
      return h > 0 ? h : 16;
    });

    // Floating IME composition mirror (Plan C): pure display, never touches
    // the input path. shouldMirror gates activation per composition so a
    // cursor-state change mid-session takes effect immediately. Fixed input
    // box forces the mirror on and pins it — no caret inference.
    const textarea = this.element.querySelector(".xterm-helper-textarea") as HTMLElement | null;
    if (textarea) {
      this.imeBox.attach(
        textarea,
        () => this._imeOrigin(),
        () =>
          IME.behavior() !== "off" &&
          (IME.pin.isPinned() || IME.box.activeFor(this._isCursorHidden())),
      );
    }

    // Serial input handler: registered once; it resolves `this.serialSocket`
    // at send time, so socket re-attaches need no re-hooking.
    if (this.type === "serial") this._hookSerialInput();
  }

  private _isCursorHidden(): boolean {
    return cursorIsHidden(this.terminal);
  }

  // Reflect IME-mirror state on the instance element:
  //  - `cursor-hidden`: the TUI hid the hardware cursor (diagnostics/tests)
  //  - `ime-mirror-on`: the mirror owns composition display → CSS suppresses
  //    xterm's native composition-view to avoid double rendering
  //    (the suppress debug flag can lift suppression while the mirror stays
  //    on — double display, used for real-IME bisection)
  // Called on every render and on mirror-mode changes.
  refreshImeClasses(): void {
    // Off: xterm owns composition display — no mirror, no suppression.
    if (IME.behavior() === "off") {
      if (this.imeBox.isComposing) return;
      this.element.classList.remove("ime-mirror-on");
      return;
    }
    // Pinned: the mirror always owns composition display. Skip the caret
    // scan — position comes from the window corner, not the buffer.
    if (IME.pin.isPinned()) {
      if (this.imeBox.isComposing) return;
      this.element.classList.toggle("ime-mirror-on", IME.box.debugFlags().suppress);
      return;
    }
    const dump = this.imeDump();
    this.element.classList.toggle("cursor-hidden", dump.cursorHidden);
    // Display ownership is locked while a composition is in flight: Agent
    // TUIs flicker the hardware cursor around input fields, and flipping
    // the suppression class mid-composition makes the visible path
    // (mirror vs xterm composition-view) change under the user — the
    // intermittent "native IME box / mirror vanished" symptom. Ownership
    // decided at compositionstart stands until compositionend.
    if (this.imeBox.isComposing) return;
    const tui = dump.cursorHidden;
    const active = IME.box.activeFor(tui) && IME.box.debugFlags().suppress;
    this.element.classList.toggle("ime-mirror-on", active);
  }

  private _imeOrigin(): { x: number; y: number; cellH: number } {
    const pinned = () => {
      const dims = cellDimensions(this.terminal);
      const origin = IME.pin.origin(
        this.element.clientWidth,
        this.element.clientHeight,
        dims?.width ?? 0,
        dims?.height ?? 0,
      );
      if (origin) return origin;
      return { x: IME.pin.pad, y: IME.pin.pad, cellH: 16 };
    };
    if (IME.pin.isPinned()) return pinned();
    const hidden = this._isCursorHidden();
    const anchor = IME.anchor.describe(
      this.terminal,
      this.cursorFilter,
      hidden,
      IME.policy.current(),
    );
    if ((hidden && anchor.why === "fallback") || !cellDimensions(this.terminal)) return pinned();
    return IME.anchor.pixelPos(this.terminal, this.cursorFilter, hidden, IME.policy.current());
  }

  // Attach (or re-attach) the session WebSocket. Disposes any previous addon.
  // The hub multiplexes all sessions on one port; routing is by path and the
  // per-process token authenticates the handshake.
  //
  // Two close paths, handled differently:
  //  - CLEAN close (server sent a Close frame): the relay slot was torn
  //    down for good (tab kill) → onSocketClosed. Session death alone never
  //    closes the socket — the backend prints an in-band prompt and
  //    respawns on Enter (deadmode.rs).
  //  - ABNORMAL close (1006, e.g. OS sleep/wake resetting loopback TCP):
  //    transport-level only, the backend session is likely alive → silently
  //    re-attach with backoff; the relay buffers session output while
  //    detached, so the terminal resumes with no visible interruption.
  attachSocket(port: number, token: string): void {
    this.socketPort = port;
    this.socketToken = token;
    this.reattachAttempt = 0;
    this._clearReattachTimer();
    this._openSocket();
  }

  private socketPort?: number;
  private socketToken?: string;
  private reattachAttempt = 0;
  private reattachTimer: number | null = null;
  // Monotonic token: stale async continuations (dynamic import, retry
  // timers, events from superseded sockets) check it and bail out.
  private socketGen = 0;

  private _clearReattachTimer(): void {
    if (this.reattachTimer !== null) {
      clearTimeout(this.reattachTimer);
      this.reattachTimer = null;
    }
  }

  private async _openSocket(): Promise<void> {
    const gen = ++this.socketGen;
    const socket = new WebSocket(
      `ws://127.0.0.1:${this.socketPort}/pty/${encodeURIComponent(this.id)}?token=${this.socketToken}`,
    );
    this.socket = socket;

    socket.addEventListener("open", () => {
      if (gen !== this.socketGen) {
        socket.close();
        return;
      }
      this.reattachAttempt = 0;
      this.attachAddon?.dispose();
      this.attachAddon = undefined;
      if (this.type === "serial") {
        // Serial tabs forward input themselves (input modes: normal/echo/line)
        this.serialSocket = socket;
        this.attachAddon = new BatchAttachAddon(socket, this.terminal, { bidirectional: false });
      } else {
        this.attachAddon = new BatchAttachAddon(socket, this.terminal, {
          shouldSend: () => !this.inputMuted,
        });
      }
    });

    socket.addEventListener("close", (e) => {
      if (gen !== this.socketGen) return; // stale socket, already replaced
      if (!shouldAutoReattach(e.wasClean)) {
        this.onSocketClosed?.();
        return;
      }
      const delay = reattachDelayForAttempt(this.reattachAttempt++);
      if (delay === null) {
        // Re-attach kept failing (session really gone): fall back to the
        // disconnected banner + manual reconnect.
        this.onSocketClosed?.();
        return;
      }
      this.reattachTimer = window.setTimeout(() => {
        this.reattachTimer = null;
        if (gen === this.socketGen) this._openSocket();
      }, delay);
    });
  }

  private serialSocket?: WebSocket;
  private serialInputDisposable?: { dispose(): void };
  // The currently attached session socket (serialSocket mirrors it for
  // serial input). Tracked so destroy() can close it — an unclosed socket
  // keeps the relay slot and its event listeners alive.
  private socket?: WebSocket;

  private _hookSerialInput(): void {
    this.serialInputDisposable?.dispose();
    const handler = createSerialInputHandler(
      this.inputMode,
      this.enterNewline,
      (d) => {
        const s = this.serialSocket;
        if (s && s.readyState === WebSocket.OPEN) s.send(d);
      },
      (d) => this.terminal.write(d),
    );
    this.serialInputDisposable = this.terminal.onData((d) => handler(d));
  }

  setSerialInputMode(mode: SerialInputMode): void {
    this.inputMode = mode;
    if (this.type === "serial") this._hookSerialInput();
  }

  setSerialEnterNewline(mode: SerialEnterNewline): void {
    this.enterNewline = mode;
    if (this.type === "serial") this._hookSerialInput();
  }

  muteInput(muted: boolean): void {
    this.inputMuted = muted;
  }

  // Mark the session dead/alive (driven by the backend "session-state"
  // event): the tab label gets a strikethrough while dead.
  setDisconnected(v: boolean): void {
    this.disconnected = v;
    this.tabElement?.classList.toggle("disconnected", v);
  }

  // OSC 9;4 progress: update stored state and the tab progress bar.
  setProgress(state: number, progress: number): void {
    this.progressState = state;
    this.progress = progress;
    if (this.tabElement) applyProgressToTabElement(this.tabElement, state, progress);
  }

  private _rebuildNativeInputContext(): void {
    const textarea = this.terminal.textarea;
    if (
      !textarea ||
      this._destroyed ||
      this._resizeFocusPending ||
      this.imeBox.isComposing ||
      this.element.style.display === "none" ||
      !nativeWindowFocused() ||
      document.activeElement !== textarea ||
      !this.tabElement?.classList.contains("active")
    ) {
      return;
    }
    // The textarea can keep DOM focus while Windows/TSF still holds the
    // other TTerm window's editor context. Pass focus through the active tab
    // so the next composition binds to this window again.
    this._resizeFocusPending = true;
    this._imeFreeze?.suspend();
    textarea.dispatchEvent(new CompositionEvent("compositionend", { data: "" }));
    textarea.blur();
    this.tabElement.focus();
    requestAnimationFrame(() => {
      if (this._destroyed) return;
      const restored = document.activeElement === this.tabElement;
      this._resizeFocusPending = false;
      if (restored && !this.imeBox.isComposing) this.terminal.focus();
      if (this.element.style.display !== "none") {
        this._imeFreeze?.resume();
        this._imeFreeze?.refresh();
      }
      this.imeBox.refreshAnchor();
    });
  }

  show(): void {
    this.element.style.display = "";
    this.tabElement.classList.add("active");
    this.terminal.focus();
  }

  hide(): void {
    this.element.style.display = "none";
    this.tabElement.classList.remove("active");
    this.needsResize = true;
  }

  /**
   * Pure calculation: how many rows/cols fit in the current container.
   * No dead zone, no oscillation just available space / char size.
   */
  fit(): { cols: number; rows: number } {
    // Publish the measured cell height so CSS can size the tab-bar overlap
    // (#tab-bar covers 5% of a cell of the terminal — see styles.css).
    const cellH = cellDimensions(this.terminal)?.height;
    if (cellH) document.documentElement.style.setProperty("--tt-cell-h", `${cellH}px`);
    const grid = computeGrid(this.terminal, this.element);
    if (!grid) return { cols: this.terminal.cols, rows: this.terminal.rows };
    const { cols, rows } = grid;
    if (this.terminal.cols !== cols || this.terminal.rows !== rows) {
      this.terminal.resize(cols, rows);
      // Reset scroll drift that accumulated before the resize — the new grid
      // dimensions invalidate the old offsets. `.xterm` and the instance must
      // never scroll (see the scroll guards above): a stale vertical offset
      // clips the top row of the bottom-snapped grid.
      for (const el of [this.element, this.xtermEl]) {
        if (el.scrollTop !== 0) el.scrollTop = 0;
        if (el.scrollLeft !== 0) el.scrollLeft = 0;
      }
      const vp = this.xtermEl.querySelector(".xterm-viewport") as HTMLElement | null;
      if (vp && vp.scrollLeft !== 0) vp.scrollLeft = 0;
      this.sizeHint.show(cols, rows);
    }
    return { cols, rows };
  }

  /**
   * Push the current xterm grid to the backend even when cols/rows did not
   * change. Needed after pending-SSH rebind: `fit()` already sized the
   * xterm against `pending-ssh-N`, so `onResize` would never fire for the
   * real session id.
   */
  syncBackendSize(): void {
    // A pending SSH tab has no backend session yet — its failure is expected.
    const pending = this.id.startsWith("pending-");
    invoke("pty_resize", {
      id: this.id,
      cols: this.terminal.cols,
      rows: this.terminal.rows,
    }).catch((e) => {
      if (pending) return;
      // A real session refused the resize: the backend grid now disagrees
      // with xterm. Record it and re-assert on the next fit instead of
      // hiding it behind the pending-tab fallback.
      logCatch("pty.resize")(e);
      this.needsResize = true;
    });
  }

  fitDeferred(): void {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        // The tab may have been closed within these two frames — fit()
        // on a disposed terminal throws (render service is gone).
        if (this._destroyed) return;
        if (this.element.style.display === "none") return;
        // fit() resizes the grid; the onResize handler above ships the new
        // size to the backend (manual invokes here would double-fire).
        this.fit();
        this.needsResize = false;
      });
    });
  }

  setColor(color?: string): void {
    this.color = color;
    const badge = this.tabElement.querySelector(".tab-badge") as HTMLElement;
    if (color) {
      this.tabElement.style.borderLeft = `3px solid ${color}`;
      this.tabElement.style.paddingLeft = "9px";
      if (badge) badge.style.color = color;
    } else {
      this.tabElement.style.borderLeft = "";
      this.tabElement.style.paddingLeft = "";
      if (badge) badge.style.color = "";
    }
  }

  rename(newName: string, lockTitle = true): void {
    this._title.rename(newName, lockTitle);
    this.command = undefined;
    this._syncTitleDom();
  }

  // Undo a user rename (rename dialog committed empty): follow OSC title
  // changes again, restoring the last title the terminal reported.
  resetTitle(): void {
    this._title.reset();
    this._syncTitleDom(false);
  }

  // Reflect the current label into the tab element + tray. resetTitle passes
  // notifyTray=false to preserve the original (rename-only) tray notification.
  private _syncTitleDom(notifyTray = true): void {
    const labelEl = this.tabElement.querySelector(".tab-label") as HTMLElement;
    if (labelEl) labelEl.textContent = this.label;
    this.tabElement.title = this.label;
    // The close button's accessible name carries the same dynamic label.
    this.tabElement.querySelector(".tab-close")?.setAttribute("aria-label", `Close ${this.label}`);
    if (notifyTray) notifyTrayTabs();
  }

  // ShareScreenSource adapters (sharescreen.ts never sees TerminalTab).
  cursorHidden(): boolean {
    return this._isCursorHidden();
  }

  fakeCursorCell(): { x: number; y: number } {
    return IME.anchor.cell(
      this.terminal,
      this.cursorFilter,
      this._isCursorHidden(),
      IME.policy.current(),
    );
  }

  imeDump(): ImeAnchorDump {
    return IME.anchor.describe(
      this.terminal,
      this.cursorFilter,
      this._isCursorHidden(),
      IME.policy.current(),
    );
  }

  // Character-level screen snapshot for AI session sharing (the xterm
  // buffer is the ground-truth grid — no OCR, no ANSI parsing needed).
  buildShareSnapshot(): Record<string, unknown> {
    return buildShareSnapshot(this);
  }

  // PNG screenshot of the visible screen for AI session sharing.
  // Returns { png: base64, cols, rows, seq } or { error }.
  buildShareScreenshot(scale = 2): Promise<Record<string, unknown>> {
    return buildShareScreenshot(this, scale);
  }

  // Set by destroy(); pending async work (fitDeferred's double-rAF)
  // checks it before touching the disposed terminal.
  private _destroyed = false;

  /** True once destroy() ran — callers must not touch the terminal after. */
  get destroyed(): boolean {
    return this._destroyed;
  }

  destroy(): void {
    this._destroyed = true;
    // imeBox.destroy() clears this — capture before any teardown.
    const wasComposing = this.imeBox.isComposing;
    // Stop pending re-attach retries and stale socket callbacks.
    this.socketGen++;
    this._clearReattachTimer();
    // Tear down the transport: dispose the attach addon (detaches its
    // socket listeners) and close the socket itself — otherwise the relay
    // slot and a live WebSocket outlive the tab. The close event handler
    // sees the bumped socketGen and bails, so no onSocketClosed fires.
    this.attachAddon?.dispose();
    this.attachAddon = undefined;
    this.serialInputDisposable?.dispose();
    this.serialSocket = undefined;
    this.socket?.close();
    this.socket = undefined;
    this._detachTouchScroll?.();
    this._detachTouchScroll = undefined;
    clearTimeout(this._imeResizeTimer);
    this._imeResizeTimer = undefined;
    this._resizeFocusPending = false;
    this._unsubscribeNativeFocus?.();
    this._unsubscribeNativeFocus = undefined;
    this._imeFreeze?.dispose();
    this.sizeHint.destroy();
    this.imeBox.destroy();
    this.onRenderDisposable?.dispose();
    this.element.remove();
    this.tabElement.remove();
    // xterm master (6.1.0-beta) crashes if dispose() lands mid-composition:
    // a queued render callback fires CompositionHelper.updateCompositionElements
    // after the renderer is torn down (_renderer.value undefined). Ending the
    // composition first flips _isComposing off so the callback no-ops.
    if (wasComposing) {
      this.terminal.textarea?.dispatchEvent(new CompositionEvent("compositionend", { data: "" }));
    }
    this.terminal.dispose();
  }

  private _showContextMenu(x: number, y: number): void {
    import("./contextmenu").then((m) => m.showTerminalContextMenu(this.id, x, y));
  }
}
