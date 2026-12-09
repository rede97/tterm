// Settings shell — sidebar navigation, footer (Apply/Revert), panel routing.
// Delegates panel content to settings-*.ts modules.

import { mergeTerminalProfiles } from "../config/terminal-profiles";
import { loadAllWtData } from "../config/wt-profiles";
import { logCatch } from "../core/errorlog";
import { configStore } from "../core/store";
import { el } from "../ui/dom";
import { attachOverlayScrollbar } from "../ui/overlay-scroll";
import { showToast } from "../ui/toast";
import { parseFontFamily, updateFontStack } from "../util/fontconfig";
import {
  collectAppearanceSettings,
  createAppearancePanel,
  refreshAppearancePanel,
  renderThemeGallery,
} from "./appearance";
import { collectGeneralSettings, createGeneralPanel, refreshGeneralPanel } from "./general";
import { collectProfileSettings, createProfilePanel, refreshProfilePanel } from "./profile";
import { collectSerialSettings, createSerialPanel, refreshSerialPanel } from "./serial";
import {
  cancelShortcutsCapture,
  collectShortcutsSettings,
  createShortcutsPanel,
  discardShortcutsPending,
  hasShortcutsPending,
  refreshShortcutsPanel,
} from "./shortcuts";
import {
  collectSshSettings,
  createSshPanel,
  discardSshPending,
  isSshConfigDirty,
  refreshSshPanel,
  saveSshConfigToDisk,
} from "./ssh";

// Panel header copy (design: drafts/settings-preview.html META) — in-flow
// content at the top of the scrollport, follows the active nav item.
const PANEL_META: Record<string, [string, string]> = {
  general: ["General", "App version, updates, renderer, paste behavior."],
  appearance: ["Appearance", "Chrome skin, fonts, and terminal color schemes."],
  profile: ["Profile", "Local shell profiles and the default new-tab target."],
  ssh: ["SSH", "Hosts from ~/.ssh/config — Apply writes the file."],
  serial: ["Serial", "Default baud, named session profiles, and the profile editor."],
  keyboard: ["Keyboard", "Searchable keybindings — click a chip to rebind."],
};

export function createSettingsContent(): HTMLElement {
  const root = document.createElement("div");
  root.className = "settings-page";

  // -- Sidebar --
  const sidebar = document.createElement("div");
  sidebar.className = "settings-sidebar";

  const panels = [
    { id: "general", label: "General" },
    { id: "appearance", label: "Appearance" },
    { id: "profile", label: "Profile" },
    { id: "ssh", label: "SSH" },
    { id: "serial", label: "Serial" },
    { id: "keyboard", label: "Keyboard" },
  ];

  for (let i = 0; i < panels.length; i++) {
    const p = panels[i];
    const nav = document.createElement("button");
    nav.className = `settings-nav-item${i === 0 ? " active" : ""}`;
    nav.textContent = p.label;
    nav.dataset.panel = p.id;
    sidebar.appendChild(nav);
  }
  root.appendChild(sidebar);

  // -- Body --
  const body = document.createElement("div");
  body.className = "settings-main";

  // One scrollport: header is in-flow content (scrolls away), not pinned.
  const scroll = document.createElement("div");
  scroll.className = "settings-scroll";

  const header = document.createElement("div");
  header.className = "settings-header";
  const headerTitle = document.createElement("h2");
  const headerDesc = document.createElement("p");
  header.appendChild(headerTitle);
  header.appendChild(headerDesc);
  const syncHeader = (id: string): void => {
    const [title, desc] = PANEL_META[id] ?? ["Settings", ""];
    headerTitle.textContent = title;
    headerDesc.textContent = desc;
  };
  syncHeader("general");
  scroll.appendChild(header);

  // Create panels (General stays referenced for the dirty-state listener).
  const panelGeneral = createGeneralPanel();
  scroll.append(
    panelGeneral,
    createAppearancePanel(),
    createProfilePanel(),
    createSshPanel(),
    createSerialPanel(),
    createShortcutsPanel(),
  );

  body.appendChild(scroll);

  // -- Footer --
  // Design (drafts/settings-preview.html): the footer carries ONLY the dirty
  // hint + Revert + Apply; success/failure feedback goes to the bottom-left
  // toast. SSH edits join the same Apply — one click writes app config and
  // ~/.ssh/config together.
  const footer = document.createElement("div");
  footer.className = "settings-footer";

  // Pending edits can outlive a DOM rebuild (module state), so a fresh page
  // must start from the real pending state, not from "clean".
  let appDirty = hasShortcutsPending();
  let sshDirty = isSshConfigDirty();
  const dirtyHint = document.createElement("span");
  dirtyHint.id = "dirty-hint";
  footer.appendChild(dirtyHint);

  const applyBtn = document.createElement("button");
  applyBtn.className = "tt-btn tt-btn-primary";
  applyBtn.textContent = "Apply";

  const syncDirty = (): void => {
    const dirty = appDirty || sshDirty;
    dirtyHint.classList.toggle("on", dirty);
    dirtyHint.textContent = sshDirty
      ? appDirty
        ? "Unsaved changes · SSH config will be written"
        : "SSH config will be written on Apply"
      : "Unsaved changes";
    // Yellow strip dot on the Settings pseudo-tab (teal = Share on session tabs).
    document
      .querySelector<HTMLElement>('.tab[data-tab-id="#settings"]')
      ?.classList.toggle("dirty", dirty);
    // Same flag as the hint/dot: dirty → Apply is the live CTA; clean →
    // the muted `.applied` look. SSH Add/Edit/Delete/drag never fire
    // input/change, so this must not live only on those native events.
    applyBtn.classList.toggle("applied", !dirty);
  };

  const spacer = el("div", "editor-spacer");
  footer.appendChild(spacer);

  // Revert button
  const revertBtn = document.createElement("button");
  revertBtn.className = "tt-btn tt-btn-ghost";
  revertBtn.textContent = "Revert";
  revertBtn.addEventListener("click", async () => {
    await configStore.load();
    // Reload WT profiles in case they changed
    const wt = await loadAllWtData();
    configStore.set({
      localProfiles: mergeTerminalProfiles(wt.profiles),
      vsInstalls: wt.vsInstalls,
    });
    updateFontStack(parseFontFamily(configStore.get("fontFamily")));
    refreshAll(root);
    appDirty = false;
    syncDirty();
  });
  footer.appendChild(revertBtn);

  applyBtn.addEventListener("click", async () => {
    await applySettings(root);
    // SSH host edits write ~/.ssh/config in the same Apply. On failure the
    // app settings stay applied; the SSH dirty flag is kept and reported.
    if (isSshConfigDirty()) {
      try {
        await saveSshConfigToDisk(root);
      } catch (err) {
        showToast(`Failed to write SSH config: ${String(err)}`, "error");
      }
    }
    // Only a write that actually reached disk clears the dirty mark — memory
    // keeps the edits, so a failed save must stay retryable.
    if (!(await configStore.persist())) {
      showToast("Failed to save settings to disk", "error");
      appDirty = true;
      sshDirty = isSshConfigDirty();
      syncDirty();
      return;
    }
    appDirty = false;
    sshDirty = isSshConfigDirty();
    syncDirty();
  });
  footer.appendChild(applyBtn);
  syncDirty();

  body.appendChild(footer);
  root.appendChild(body);

  // Enable Apply on any input change. Delegated on root, not per-element:
  // panels re-render their controls (SSH panel on host save/delete/reload,
  // profile panel on refresh) and listeners bound to the old nodes would
  // be lost with them.
  for (const ev of ["input", "change"] as const) {
    root.addEventListener(ev, (e) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) {
        appDirty = true;
        syncDirty();
      }
    });
  }

  // Overlay scrollbar on the shared scrollport (Q8b): a classic bar would
  // squeeze the 148px control column when content overflows.
  const detachScrollbar = attachOverlayScrollbar(scroll);
  // SettingsShell dispatches this right before it removes the page on
  // dismiss — the ResizeObserver, the scroll listener and a suspended
  // keybinding capture would otherwise outlive the DOM they belong to.
  root.addEventListener("tterm-settings-dispose", () => {
    detachScrollbar();
    cancelShortcutsCapture(root);
    // Dismiss drops EVERY pending edit, module state included — the DOM-only
    // panels already lost theirs with the page. Suspend (tab switch) keeps
    // the page and its edits.
    discardShortcutsPending();
    void discardSshPending().catch(logCatch("ssh.discardPending"));
  });

  // Sidebar navigation — always set display:block/none (clearing to "" left
  // flex height ambiguous in WebView2 and could clip Profile to empty).
  const navItems = root.querySelectorAll(".settings-nav-item");
  const showPanel = (name: string): void => {
    root.querySelectorAll(".settings-panel-content").forEach((p) => {
      (p as HTMLElement).style.display = p.getAttribute("data-panel") === name ? "block" : "none";
    });
    scroll.scrollTop = 0;
    scroll.dispatchEvent(new Event("scroll"));
  };
  // General is the landing panel; pin it explicitly so every sibling starts hidden.
  showPanel("general");
  navItems.forEach((t) => {
    t.addEventListener("click", () => {
      navItems.forEach((x) => {
        x.classList.remove("active");
      });
      t.classList.add("active");
      const name = (t as HTMLElement).dataset.panel;
      if (!name) return;
      syncHeader(name);
      showPanel(name);
    });
  });

  // Settings can open before WT profiles land (or after a failed first load).
  // Self-heal so Profile isn't an empty Default / Imported section forever.
  if (configStore.get("localProfiles").length === 0) {
    void loadAllWtData()
      .then((wt) => {
        configStore.set({
          localProfiles: mergeTerminalProfiles(wt.profiles),
          vsInstalls: wt.vsInstalls,
        });
        refreshProfilePanel(root);
      })
      .catch((e) => {
        showToast(`Failed to load local profiles: ${String(e)}`, "error");
      });
  }

  // Theme gallery (needs applyBtn reference)
  renderThemeGallery(root);

  // Handle reset event from General panel
  panelGeneral.addEventListener("tterm-settings-reset", () => {
    refreshAll(root);
    appDirty = false;
    syncDirty();
    showToast("All settings cleared", "info");
  });

  // Panels with non-native edits (font picker, keybinding capture) signal
  // dirty state with this bubbling event — any panel, one listener.
  root.addEventListener("tterm-settings-changed", () => {
    appDirty = true;
    syncDirty();
  });

  // SSH config dirty state — pushed by the ssh panel (Add/Edit/Delete/
  // drag/Apply/Reload), folded into the single footer dirty hint.
  root.addEventListener("tterm-ssh-dirty", (e) => {
    sshDirty = (e as CustomEvent<boolean>).detail;
    syncDirty();
  });

  return root;
}

function refreshAll(root: HTMLElement) {
  refreshGeneralPanel(root);
  refreshAppearancePanel(root);
  refreshProfilePanel(root);
  refreshSshPanel(root);
  refreshSerialPanel(root);
  refreshShortcutsPanel(root);
  renderThemeGallery(root);
}

async function applySettings(root: HTMLElement) {
  const partial = {
    ...collectGeneralSettings(root),
    ...collectAppearanceSettings(root),
    ...collectProfileSettings(root),
    ...collectSshSettings(root),
    ...collectSerialSettings(root),
    ...collectShortcutsSettings(root),
  };
  configStore.set(partial);
  updateFontStack(parseFontFamily(configStore.get("fontFamily")));
  // The configStore.subscribe listener in main.ts will apply changes to terminals.
}
