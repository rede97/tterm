// Settings page shell — the settings pseudo-tab's lifecycle.
//
// Settings is NOT a real tab: it has no session and lives outside the
// manager's `tabs` Map (tracked as `#settings` in the strip). Opening hides
// every terminal tab and appends the lazily-built page; there are two close
// flavors:
//   close(false)  suspend — page removed, strip tab kept (switching to a
//                 terminal tab does this; clicking the strip tab reopens)
//   close(true)   dismiss — strip tab removed, active terminal tab (or the
//                 welcome screen) restored
// Extracted from TabManager; the manager feeds it hooks for the tab/view
// side effects and keeps a `settingsOpen` getter for the rest of the app.

import { createTabChrome, el } from "../ui/dom";
import { closeQuickPanel, updateQuickButton } from "./quickpanel";

export interface SettingsShellHooks {
  // Hide every terminal tab (the #welcome backdrop needs no handling — it
  // stays behind everything via z-index and reappears on its own).
  hideActiveView(): void;
  // Re-show the active terminal tab (fit if dirty); with no tabs left there
  // is nothing to restore — the welcome backdrop is already visible.
  restoreActiveView(): void;
  // Strip layout changed (settings tab added/removed) — re-sync overflow.
  syncStrip(): void;
}

export class SettingsShell {
  open = false;

  private pageEl: HTMLElement | null = null;
  private tabEl: HTMLElement | null = null;
  private factory: (() => Promise<HTMLElement>) | null = null;
  /** Bumped on every open/close: a factory result that started before the
   *  last transition is stale and must not be appended. */
  private loadGen = 0;

  constructor(
    private readonly tabsContainer: HTMLElement,
    private readonly terminalContainer: HTMLElement,
    private readonly hooks: SettingsShellHooks,
  ) {}

  setFactory(fn: () => Promise<HTMLElement>): void {
    this.factory = fn;
  }

  toggle(): void {
    if (this.open) return;
    void this.openSettings();
  }

  private async openSettings(): Promise<void> {
    if (this.open || !this.factory) return;

    this.open = true;
    closeQuickPanel();
    updateQuickButton();

    this.hooks.hideActiveView();

    if (!this.tabEl) {
      this.tabEl = el("div", "tab");
      this.tabEl.dataset.tabId = "#settings";
      const { label, closeBtn } = createTabChrome("Settings", "Close settings", "Close settings");
      this.tabEl.appendChild(label);
      closeBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.close(true);
      });
      this.tabEl.appendChild(closeBtn);
      this.tabEl.addEventListener("click", () => this.toggle());
      this.tabsContainer.insertBefore(this.tabEl, this.tabsContainer.firstChild);
      this.hooks.syncStrip();
    }
    this.tabEl.classList.add("active");
    const sCloseBtn = this.tabEl.querySelector(".tab-close") as HTMLElement;
    if (sCloseBtn) sCloseBtn.style.opacity = "1";

    // A suspended page (closed via a tab switch) keeps its DOM — re-show it
    // instead of rebuilding, preserving unsaved edits / panel state.
    if (this.pageEl) {
      this.pageEl.style.display = "";
      return;
    }

    const gen = ++this.loadGen;
    const page = await this.factory();
    // The factory is a dynamic import — genuinely async. If the user closed
    // settings (or switched to a tab) while it was in flight — or reopened it,
    // which starts a SECOND factory — discard this page: appending it now
    // would stick a stale page on screen next to the live one.
    if (!this.open || gen !== this.loadGen) return;
    this.pageEl = page;
    this.terminalContainer.appendChild(this.pageEl);
  }

  close(restore = true): void {
    // Any factory result still in flight belongs to a page that is going away.
    this.loadGen++;
    if (this.pageEl) {
      if (restore) {
        // Panels own listeners / observers (overlay scrollbar, keybinding
        // capture): give them one chance to tear down before the DOM goes.
        this.pageEl.dispatchEvent(new CustomEvent("tterm-settings-dispose"));
        this.pageEl.remove();
        this.pageEl = null;
      } else {
        // Suspend (switch to a terminal tab): hide, keep the DOM so panel
        // state (unsaved edits, active panel, expansion) survives.
        this.pageEl.style.display = "none";
      }
    }
    if (this.tabEl) {
      if (restore) {
        this.tabEl.remove();
        this.tabEl = null;
        this.hooks.syncStrip();
      } else {
        this.tabEl.classList.remove("active");
        const sCloseBtn = this.tabEl.querySelector(".tab-close") as HTMLElement;
        if (sCloseBtn) sCloseBtn.style.opacity = "";
      }
    }

    this.open = false;
    updateQuickButton();

    if (restore) this.hooks.restoreActiveView();
  }
}
