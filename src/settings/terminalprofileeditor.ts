// Custom terminal profile editor. Profiles persist in terminal-profiles.json
// via config/terminal-profiles.ts, never in config.json.

import {
  deleteTerminalProfile,
  saveTerminalProfile,
  type TerminalProfile,
} from "../config/terminal-profiles";
import { logCatch } from "../core/errorlog";
import { configStore } from "../core/store";
import { confirmDialog } from "../ui/confirm";
import { mustQuery } from "../ui/dom";
import { createModal } from "../ui/modal";
import { showToast } from "../ui/toast";

export interface TerminalProfileEditorOptions {
  /** Existing custom profile; omitted when creating a new one. */
  profile?: TerminalProfile;
  onSaved: (name: string) => void;
  onDeleted?: (name: string) => void;
}

export function showTerminalProfileEditor(opts: TerminalProfileEditorOptions): void {
  const modal = createModal({ className: "sp-overlay tp-overlay" });
  const { overlay, close } = modal;
  const editing = opts.profile;

  overlay.innerHTML = `
    <div class="sp-dialog tp-dialog tt-scroll">
      <div class="sp-header tp-header">${editing ? "Edit Profile" : "New Profile"}</div>
      <div class="tp-row">
        <span class="tp-label">Name</span>
        <input type="text" class="tp-input tp-name" value="" spellcheck="false" />
      </div>
      <div class="tp-row">
        <span class="tp-label">Command</span>
        <input type="text" class="tp-input tp-monospace tp-command" value="" spellcheck="false" />
      </div>
      <div class="tp-row">
        <span class="tp-label">Directory</span>
        <input type="text" class="tp-input tp-monospace tp-cwd" value="" spellcheck="false" />
      </div>
      <div class="tp-hint">Command and directory are passed to the local PTY. Directory is optional.</div>
      <div class="editor-footer sp-footer">
        ${editing ? '<button type="button" class="tt-btn tt-btn-danger tp-delete">Delete</button>' : ""}
        <span class="editor-spacer"></span>
        <button type="button" class="tt-btn tt-btn-ghost tp-cancel">Cancel</button>
        <button type="button" class="tt-btn tt-btn-primary tp-save">Save</button>
      </div>
    </div>`;
  document.body.appendChild(overlay);

  const nameInput = mustQuery<HTMLInputElement>(overlay, ".tp-name");
  const commandInput = mustQuery<HTMLInputElement>(overlay, ".tp-command");
  const cwdInput = mustQuery<HTMLInputElement>(overlay, ".tp-cwd");
  nameInput.value = editing?.name ?? "";
  commandInput.value = editing?.command ?? "";
  cwdInput.value = editing?.cwd ?? "";

  overlay.querySelector(".tp-cancel")?.addEventListener("click", close);
  overlay.querySelector(".tp-save")?.addEventListener("click", () => {
    const name = nameInput.value.trim();
    const command = commandInput.value.trim();
    const cwd = cwdInput.value.trim();
    if (!name || !command) {
      showToast("Profile name and command cannot be empty", "error");
      return;
    }
    const collision = configStore
      .get("localProfiles")
      .some(
        (profile) =>
          profile.name.toLowerCase() === name.toLowerCase() &&
          profile.name.toLowerCase() !== editing?.name.toLowerCase(),
      );
    if (collision) {
      showToast(`A profile named "${name}" already exists`, "error");
      return;
    }
    saveTerminalProfile({ name, command, ...(cwd ? { cwd } : {}) }, editing?.name)
      .then(() => {
        opts.onSaved(name);
        close();
      })
      .catch((e) => showToast(`Failed to save profile: ${e}`, "error"));
  });
  overlay.querySelector(".tp-delete")?.addEventListener("click", async () => {
    if (!editing) return;
    const confirmed = await confirmDialog({
      title: "Delete profile?",
      message: `Delete profile "${editing.name}"? This cannot be undone.`,
      okLabel: "Delete",
      danger: true,
    });
    if (!confirmed) return;
    deleteTerminalProfile(editing.name)
      .then(() => {
        opts.onDeleted?.(editing.name);
        close();
      })
      .catch(logCatch("terminalProfileEditor.delete"));
  });

  nameInput.focus();
  nameInput.select();
}
