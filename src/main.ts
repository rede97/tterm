import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Cog, createElement } from "lucide";
import { DOM_ID } from "./core/dom-ids";
import "@xterm/xterm/css/xterm.css";
import "@fontsource/jetbrains-mono";
import "@fontsource/fira-mono";
import "@fontsource/cascadia-mono";
import "@fontsource/source-code-pro";
import "@fontsource/ibm-plex-mono";
import "@fontsource/roboto-mono";
import "@fontsource/ubuntu-mono";
import "@fontsource-variable/martian-mono";
import { refreshConptyImeCaps } from "./config/conpty-ime";
import { loadCustomThemes } from "./config/custom-themes";
import { loadSerialProfiles } from "./config/serial-profiles";
import { loadSshConfig } from "./config/ssh-config";
import { loadSshHistory } from "./config/ssh-history";
import { loadAllWtData } from "./config/wt-profiles";
import { logCatch, logError, swallow } from "./core/errorlog";
import "./core/devhooks";
import { configStore } from "./core/store";
import { scheduleAutoUpdateCheck } from "./core/updater";
import { initProfileMenu } from "./terminal/profilemenu";
import { initSearchBar } from "./terminal/search";
import { applyShareControl, buildShareState } from "./terminal/sharecontrol";
import { readShareLines, type ShareLinesQuery } from "./terminal/sharelines";
import { initSshAuthDialogs } from "./terminal/sshauth";
import { initTabManager, tabManager } from "./terminal/tabmanager";
import { mustGetById } from "./ui/dom";
import { showToast } from "./ui/toast";
import { initWindowControls } from "./ui/window";
import { parseFontFamily, setSystemFonts, updateFontStack } from "./util/fontconfig";
import { applyTerminalBackground, findTheme } from "./util/themes";
import {
  initContextMenuWiring,
  initDirMenuWiring,
  initQuickPanelWiring,
  initSearchWiring,
  initShortcutsWiring,
  initSshAuthWiring,
  initTerminalFocusRestore,
  initWindowCloseConfirm,
} from "./wiring";

// -- DOM refs ---

const terminalContainer = mustGetById(DOM_ID.terminalContainer);
const tabsContainer = mustGetById(DOM_ID.tabs);

// scroll wheel on tab bar ->horizontal scroll
tabsContainer.addEventListener(
  "wheel",
  (e) => {
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      tabsContainer.scrollLeft += e.deltaY;
    }
  },
  { passive: true },
);

// block all browser native context menus
document.addEventListener("contextmenu", (e) => e.preventDefault());

// -- welcome backdrop --
// Permanent background layer: terminal instances and the settings page
// cover it with opaque backgrounds (z-index, see styles.css). No show/hide
// state exists anywhere — "no tabs" simply uncovers it.

const welcomeEl = document.createElement("div");
welcomeEl.id = "welcome";
terminalContainer.appendChild(welcomeEl);

const welcomeTitle = document.createElement("div");
welcomeTitle.className = "welcome-title";
welcomeTitle.textContent = "TTerm";
welcomeEl.appendChild(welcomeTitle);

const welcomeVersion = document.createElement("div");
welcomeVersion.className = "welcome-version";
welcomeEl.appendChild(welcomeVersion);

// -- init TabManager ---

initTabManager(tabsContainer, terminalContainer);

// -- settings --

tabManager.setSettingsFactory(async () => {
  const m = await import("./settings/index");
  return m.createSettingsContent();
});

/** Apply chrome skin + frosted overlays to <body>. Skin drives Settings,
 *  menus, quick panel, and the tab bar via --tt-* tokens; terminal schemes
 *  stay independent (see src/ui/tokens.css). */
function applyChromeSkin(): void {
  document.body.dataset.skin = configStore.get("chromeSkin");
  document.body.classList.toggle("tt-glass", configStore.get("overlayGlass"));
  // Stepped glass levels (1–3) select the token values in tokens.css.
  document.body.dataset.glassOpacity = String(configStore.get("glassOpacity"));
  document.body.dataset.glassBlur = String(configStore.get("glassBlur"));
}

// Skin defaults to Cursor Mono before config resolves; load() re-applies.
applyChromeSkin();

const settingsBtn = mustGetById(DOM_ID.settingsBtn);
settingsBtn.appendChild(createElement(Cog, { stroke: "currentColor", width: 16, height: 16 }));
settingsBtn.addEventListener("click", () => {
  tabManager.toggleSettings();
});

// Subscribe to config changes — update all open terminals when relevant keys change
configStore.subscribe((keys) => {
  if (
    keys.includes("chromeSkin") ||
    keys.includes("overlayGlass") ||
    keys.includes("glassOpacity") ||
    keys.includes("glassBlur")
  ) {
    applyChromeSkin();
  }
  if (keys.includes("imeBehavior")) {
    for (const tab of tabManager.tabs.values()) tab.refreshImeClasses();
  }
  if (keys.some((k) => ["fontFamily", "fontSize", "scrollback", "themeName"].includes(k))) {
    const theme = findTheme(configStore.get("themeName")).theme;
    // The whole terminal chrome (active tab, container frame, xterm edge
    // strips) follows the theme background via one CSS variable.
    applyTerminalBackground(theme);
    for (const tab of tabManager.tabs.values()) {
      tab.terminal.options.fontFamily = configStore.get("fontFamily");
      tab.terminal.options.fontSize = configStore.get("fontSize");
      tab.terminal.options.scrollback = configStore.get("scrollback");
      tab.terminal.options.theme = theme;
    }
    tabManager.triggerResize();
    // A newly chosen webfont family loads lazily: the fit above can measure
    // fallback metrics and leave the grid oversized (bottom clipped) once
    // the real glyphs arrive. Load the primary family explicitly, then refit.
    const primary = configStore
      .get("fontFamily")
      .split(",")[0]
      ?.trim()
      .replace(/^["']|["']$/g, "");
    if (primary) {
      document.fonts
        .load(`${configStore.get("fontSize")}px "${primary}"`)
        .then(() => tabManager.triggerResize())
        .catch(swallow);
    }
  }
});

// -- init feature modules --

// Debug/E2E introspection hook (dev builds only). Typed in core/devhooks.ts.
if (import.meta.env.DEV) {
  window.__tterm = {
    get tabs() {
      return tabManager.tabs;
    },
    mgr: tabManager,
    config: configStore,
    imeDump: () => tabManager.activeTab?.imeDump() ?? null,
  };
  import("./util/ime").then((m) => {
    if (!window.__tterm) return;
    window.__tterm.setImeMirrorMode = (mode: "auto" | "always" | "off") => {
      m.setImeMirrorMode(mode);
      for (const t of tabManager.tabs.values()) t.refreshImeClasses();
    };
    window.__tterm.getImeMirrorMode = m.getImeMirrorMode;
    // M2 diagnostics: composition lifecycle tracer + bisection flags
    window.__tterm.imeTrace = (on: boolean) => m.setImeTrace(on);
    window.__tterm.imeDebug = (f: { suppress?: boolean; reanchor?: boolean }) => {
      m.setImeDebugFlags(f);
      for (const t of tabManager.tabs.values()) t.refreshImeClasses();
    };
    window.__tterm.imeSetPolicy = (policy) => {
      m.setImeAnchorPolicyOverride(policy);
      for (const t of tabManager.tabs.values()) t.refreshImeClasses();
    };
  });
  // Layout tools (outline + hover box-model inspector). Dynamic import inside
  // the DEV branch, so the module never lands in a production bundle.
  void import("./ui/devtools").then((m) => m.initDevTools());
}

tabManager.initNewTabButton();
initSearchBar();
initProfileMenu();
initSshAuthDialogs();
initSshAuthWiring();

// Feature wiring lives in ./wiring (composition root for handler injection).
initShortcutsWiring();
initQuickPanelWiring();
initContextMenuWiring();
initSearchWiring();
initDirMenuWiring();
initWindowCloseConfirm();
initTerminalFocusRestore();

// AI session sharing: the hub asks the frontend for a screen snapshot —
// the xterm buffer is the ground-truth character grid.
listen<{
  id: string;
  req: number;
  format?: string;
  scale?: number;
  lines?: ShareLinesQuery;
  state?: boolean;
  control?: unknown;
}>("share-screen-request", (e) => {
  const respond = (snapshot: unknown) =>
    invoke("share_screen_response", { req: e.payload.req, snapshot }).catch(
      logCatch("share.screenResponse"),
    );
  // The backend blocks on every request: a rejected job must answer too, or
  // the hub waits forever for a snapshot that never arrives.
  const fail = (err: unknown) => respond({ error: String(err) });
  const tab = tabManager.get(e.payload.id);
  if (!tab) {
    respond({ error: "session has no terminal" });
    return;
  }
  try {
    if (e.payload.lines) {
      respond(readShareLines(tab.terminal, e.payload.lines));
    } else if (e.payload.state) {
      buildShareState(tab).then(respond, fail);
    } else if (e.payload.control !== undefined) {
      applyShareControl(tab, e.payload.control as never).then(respond, fail);
    } else if (e.payload.format === "png") {
      tab.buildShareScreenshot(e.payload.scale ?? 2).then(respond, fail);
    } else {
      respond(tab.buildShareSnapshot());
    }
  } catch (err) {
    fail(err);
  }
});
initWindowControls();

// Flush pending debounced config writes before the window closes.
window.addEventListener("beforeunload", () => configStore.flush());

// -- initial tab --

getVersion()
  .then((v) => {
    welcomeVersion.textContent = `v${v}`;
  })
  .catch(logCatch("app.version"));

// Load SSH hosts and store in config
// Load system fonts in background (non-blocking)
invoke<string[]>("list_system_fonts")
  .then((fonts) => {
    setSystemFonts(fonts);
  })
  .catch(logCatch("font.listSystem"));

// Load config, then profiles, then open initial tab
configStore
  .load()
  .then(async () => {
    // Load WT profiles + VS installs, plus user custom themes
    // (themes.json — separate from config.json by design). The theme
    // registry must be in place BEFORE the configured theme is applied, or a
    // custom theme silently falls back to the first built-in until restart.
    const wt = await loadAllWtData();
    await loadCustomThemes();

    updateFontStack(parseFontFamily(configStore.get("fontFamily")));
    applyChromeSkin();
    // Terminal chrome background tracks the active theme from the start.
    applyTerminalBackground(findTheme(configStore.get("themeName")).theme);

    await loadSerialProfiles();
    await loadSshHistory();
    configStore.set({
      localProfiles: wt.profiles,
      vsInstalls: wt.vsInstalls,
    });

    // SSH hosts join the ordered startup: a failed read must not wipe the
    // working copy, and pending panel edits must never be clobbered.
    try {
      const doc = await loadSshConfig();
      const { isSshConfigDirty } = await import("./settings/ssh");
      if (!isSshConfigDirty()) {
        configStore.set({
          sshHosts: doc.hosts,
          sshConfigGlobals: {
            globalPreSection: doc.globalPreSection,
            wildcardSections: doc.wildcardSections,
          },
        });
      }
    } catch (e) {
      logCatch("ssh.loadHosts")(e);
    }

    const p = tabManager.defaultLocalProfile();
    if (p) await tabManager.createLocalTab(p.command, p.name);
    else await tabManager.createLocalTab();

    // Win10 ConPTY adapter: separate conpty-ime.json, re-probed on version change.
    getVersion()
      .then(async (v) => {
        await refreshConptyImeCaps(v);
        for (const t of tabManager.tabs.values()) t.refreshImeClasses();
      })
      .catch(logCatch("ime.conptyProbe"));
  })
  .catch((e) => {
    // load() never rejects — this is a downstream failure (WT data, themes,
    // first tab). Surface it instead of a bare welcome screen.
    logError("app.init", e);
    showToast(`Startup failed: ${e}`, "error");
    welcomeEl.style.display = "flex";
  });

// Check for updates in the background (no-op in dev builds without a signed release;
// skipped when disabled in Settings → General → Updates)
scheduleAutoUpdateCheck();
