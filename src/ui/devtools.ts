// Dev-only layout tools: a top-bar switch with an outline mode and a hover
// box-model inspector.
//
// Loaded through a dynamic import inside `import.meta.env.DEV` (src/main.ts),
// so none of this — markup, styles or logic — reaches a production bundle.
// The panel is an ordinary interactive popup (kit rows, toggles and button);
// the highlight and inspector overlays are `position: fixed` with
// `pointer-events: none`, so nothing takes layout space, intercepts clicks or
// takes focus — the IME anchor chain and chrome popup hit-testing are untouched.

import { invoke } from "@tauri-apps/api/core";
import { logCatch, swallow } from "../core/errorlog";
import { html, render, toggle } from "./lit";
import { dismissChromePopups, registerChromePopup } from "./popups";

const STORE_KEY = "tterm.devtools";
const OVERLAY_ATTR = "data-dev-overlay";
const BTN_ID = "dev-tools-btn";

interface DevToolsState {
  outline: boolean;
  inspector: boolean;
}

const DEFAULT_STATE: DevToolsState = { outline: false, inspector: false };

function readState(): DevToolsState {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return { ...DEFAULT_STATE };
    const parsed = JSON.parse(raw) as Partial<DevToolsState>;
    return { outline: !!parsed.outline, inspector: !!parsed.inspector };
  } catch {
    return { ...DEFAULT_STATE };
  }
}

function writeState(state: DevToolsState): void {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(state));
  } catch {
    // Private mode / quota — the tools still work, they just don't persist.
    swallow();
  }
}

const CSS = `
#${BTN_ID} {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 100%;
  flex-shrink: 0;
  border: none;
  outline: none;
  background: transparent;
  color: var(--tt-chrome-text);
  font: 600 11px/1 var(--tt-mono);
  letter-spacing: 0.04em;
  cursor: pointer;
}
#${BTN_ID}:hover { background: var(--tt-chrome-hover); color: var(--tt-text); }
#${BTN_ID}[aria-expanded="true"] { color: var(--tt-accent); }

/* Only what the kit does not already provide: the panel surface (same tokens
   as the other chrome popups, glass included) and the fixed overlays. Rows,
   labels, titles, toggles and the button are the app's own kit classes. */
.tt-dev-panel {
  position: fixed;
  z-index: 2000;
  display: none;
  width: 264px;
  padding: 6px 0;
  background: var(--tt-tab-bar);
  border: 1px solid var(--tt-line);
  border-radius: var(--tt-radius-sm);
  box-shadow: var(--tt-shadow);
  color: var(--tt-text);
  font-family: var(--tt-mono);
  font-size: var(--tt-fs-label);
}
.tt-dev-panel.open { display: block; }
body.tt-glass .tt-dev-panel {
  -webkit-backdrop-filter: var(--tt-glass-filter);
  backdrop-filter: var(--tt-glass-filter);
  background: var(--tt-glass-bg);
}

/* Outline mode: the CSS outline property is drawn outside the border box and
   takes no space, so switching it on cannot shift a single pixel. */
html.tt-dev-outline * { outline: 1px solid color-mix(in srgb, var(--tt-accent) 55%, transparent); }
html.tt-dev-outline [${OVERLAY_ATTR}],
html.tt-dev-outline [${OVERLAY_ATTR}] * { outline: none; }

.tt-dev-highlight {
  position: fixed;
  z-index: 2000;
  pointer-events: none;
  border: 1px solid var(--tt-accent);
  background: color-mix(in srgb, var(--tt-accent) 12%, transparent);
  display: none;
}
.tt-dev-inspector {
  position: fixed;
  z-index: 2001;
  pointer-events: none;
  max-width: 460px;
  padding: 6px 8px;
  background: rgba(0, 0, 0, 0.88);
  border-radius: 4px;
  color: #fff;
  font: 11px/1.5 var(--tt-mono);
  white-space: pre;
  display: none;
}
`;

function selectorOf(el: Element): string {
  const id = el.id ? `#${el.id}` : "";
  const cls = el.classList.length ? `.${[...el.classList].join(".")}` : "";
  return `${el.tagName.toLowerCase()}${id}${cls}`;
}

function boxModel(el: Element): string {
  const cs = getComputedStyle(el);
  const px = (v: string) => (v === "0px" ? "0" : v);
  const r = el.getBoundingClientRect();
  const contentW =
    r.width -
    parseFloat(cs.paddingLeft) -
    parseFloat(cs.paddingRight) -
    parseFloat(cs.borderLeftWidth) -
    parseFloat(cs.borderRightWidth);
  const contentH =
    r.height -
    parseFloat(cs.paddingTop) -
    parseFloat(cs.paddingBottom) -
    parseFloat(cs.borderTopWidth) -
    parseFloat(cs.borderBottomWidth);
  const lines = [
    `${selectorOf(el)}`,
    `box      ${r.width.toFixed(1)} × ${r.height.toFixed(1)}  @ ${r.x.toFixed(1)}, ${r.y.toFixed(1)}`,
    `content  ${contentW.toFixed(1)} × ${contentH.toFixed(1)}`,
    `padding  ${px(cs.paddingTop)} ${px(cs.paddingRight)} ${px(cs.paddingBottom)} ${px(cs.paddingLeft)}`,
    `border   ${px(cs.borderTopWidth)} ${px(cs.borderRightWidth)} ${px(cs.borderBottomWidth)} ${px(cs.borderLeftWidth)}`,
    `margin   ${px(cs.marginTop)} ${px(cs.marginRight)} ${px(cs.marginBottom)} ${px(cs.marginLeft)}`,
    `display  ${cs.display}${cs.flexDirection !== "row" || cs.display.includes("flex") ? `  dir ${cs.flexDirection}` : ""}`,
  ];
  if (cs.display.includes("flex") || cs.display.includes("grid")) {
    lines.push(
      `gap      ${cs.rowGap} / ${cs.columnGap}   align ${cs.alignItems}   justify ${cs.justifyContent}`,
    );
  }
  if (cs.display.includes("grid")) {
    lines.push(`tracks   ${cs.gridTemplateColumns}  ×  ${cs.gridTemplateRows}`);
  }
  if (cs.position !== "static") lines.push(`position ${cs.position}  z ${cs.zIndex}`);
  return lines.join("\n");
}

export function initDevTools(): void {
  if (document.getElementById(BTN_ID)) return;

  const state = readState();

  const style = document.createElement("style");
  style.setAttribute(OVERLAY_ATTR, "");
  style.textContent = CSS;
  document.head.appendChild(style);

  // -- top-bar switch: sits after the drag spacer, outside #window-controls --
  const btn = document.createElement("button");
  btn.type = "button";
  btn.id = BTN_ID;
  btn.textContent = "DEV";
  btn.title = "Dev tools (debug build only)";
  btn.setAttribute("aria-label", "Dev tools");
  btn.setAttribute("aria-expanded", "false");
  btn.setAttribute(OVERLAY_ATTR, "");
  const spacer = document.getElementById("drag-spacer");
  spacer?.after(btn);

  // -- panel --
  const panel = document.createElement("div");
  panel.className = "tt-dev-panel";
  panel.setAttribute(OVERLAY_ATTR, "");

  const highlight = document.createElement("div");
  highlight.className = "tt-dev-highlight";
  highlight.setAttribute(OVERLAY_ATTR, "");
  document.body.appendChild(highlight);

  const inspector = document.createElement("div");
  inspector.className = "tt-dev-inspector";
  inspector.setAttribute(OVERLAY_ATTR, "");
  document.body.appendChild(inspector);

  const hideInspector = (): void => {
    highlight.style.display = "none";
    inspector.style.display = "none";
  };
  const applyOutline = (): void => {
    document.documentElement.classList.toggle("tt-dev-outline", state.outline);
  };
  const applyInspector = (): void => {
    if (!state.inspector) hideInspector();
  };
  const setOpt = (key: "outline" | "inspector", value: boolean): void => {
    state[key] = value;
    writeState(state);
    applyOutline();
    applyInspector();
  };

  // Kit rows + kit toggles, so the panel reads like every other chrome popup.
  render(
    html`
      <div class="qp-section-title">Layout</div>
      <div class="qp-row">
        <span class="qp-label">Outline every box</span>
        ${toggle(state.outline, (v) => setOpt("outline", v), { id: "dev-opt-outline" })}
      </div>
      <div class="qp-row">
        <span class="qp-label">Hover inspector</span>
        ${toggle(state.inspector, (v) => setOpt("inspector", v), { id: "dev-opt-inspector" })}
      </div>
      <p class="qp-hint">Outline is CSS outline, so it cannot move anything. The inspector follows the pointer and shows the box model.</p>
      <div class="qp-section-title">Inspect</div>
      <div class="qp-row">
        <button type="button" class="tt-btn tt-btn-ghost" data-dev-action="devtools">Open DevTools</button>
      </div>
      <p class="qp-hint">Opens the WebView2 inspector in a separate window (debug builds only).</p>
    `,
    panel,
  );
  document.body.appendChild(panel);

  // The backend command only exists in debug builds; a release bundle has no
  // DEV panel either, so the failure path is unreachable in practice.
  panel
    .querySelector<HTMLButtonElement>('[data-dev-action="devtools"]')
    ?.addEventListener("click", () => {
      invoke("window_open_devtools").catch(logCatch("devtools.open"));
    });

  // -- hover inspector --
  const onPointerMove = (e: PointerEvent): void => {
    if (!state.inspector) return;
    const el = document.elementFromPoint(e.clientX, e.clientY);
    if (!el || el.closest(`[${OVERLAY_ATTR}]`)) {
      hideInspector();
      return;
    }
    const r = el.getBoundingClientRect();
    highlight.style.display = "block";
    highlight.style.left = `${r.x}px`;
    highlight.style.top = `${r.y}px`;
    highlight.style.width = `${r.width}px`;
    highlight.style.height = `${r.height}px`;

    inspector.textContent = boxModel(el);
    inspector.style.display = "block";
    const w = inspector.offsetWidth;
    const h = inspector.offsetHeight;
    const x = Math.min(e.clientX + 16, window.innerWidth - w - 8);
    const y = e.clientY + 20 + h > window.innerHeight ? e.clientY - h - 12 : e.clientY + 20;
    inspector.style.left = `${Math.max(8, x)}px`;
    inspector.style.top = `${Math.max(8, y)}px`;
  };
  document.addEventListener("pointermove", onPointerMove, true);
  // Nothing to inspect once the pointer leaves the window.
  document.documentElement.addEventListener("pointerleave", hideInspector);

  // -- panel open / close (exclusive with the other chrome popups) --
  const closePanel = (): void => {
    panel.classList.remove("open");
    btn.setAttribute("aria-expanded", "false");
  };
  const placePanel = (): void => {
    const r = btn.getBoundingClientRect();
    panel.style.top = `${r.bottom + 6}px`;
    panel.style.left = `${Math.max(8, Math.min(r.right - panel.offsetWidth, window.innerWidth - panel.offsetWidth - 8))}px`;
  };
  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    if (panel.classList.contains("open")) {
      closePanel();
      return;
    }
    dismissChromePopups("dev");
    panel.classList.add("open");
    btn.setAttribute("aria-expanded", "true");
    placePanel();
  });
  registerChromePopup("dev", closePanel);
  document.addEventListener(
    "pointerdown",
    (e) => {
      if (!panel.classList.contains("open")) return;
      if (e.target instanceof Node && (panel.contains(e.target) || btn.contains(e.target))) return;
      closePanel();
    },
    true,
  );
  document.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape" && panel.classList.contains("open")) {
        e.stopPropagation();
        closePanel();
      }
    },
    true,
  );

  applyOutline();
  applyInspector();
}
