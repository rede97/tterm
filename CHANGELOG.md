## v3.0.11

Changes

- **IME no longer pushes the terminal up** — when the window height fell
  between two row multiples, the sub-row gap above the bottom-snapped grid
  offset the hidden IME textarea's containing block, so the textarea poked
  past the terminal's bottom edge. Chromium's implicit scroll-into-view then
  scrolled the terminal up, clipping the top row, and nothing restored it
  after composition ended. The textarea is now resolved against its real
  containing block and bounded by the terminal box, so the grid never moves.
- **Scroll drift guarded on both axes in one place** — horizontal and vertical
  drift now share a single guarded element set and one coordinate clamp
  (`src/util/scrollguard.ts`) instead of three hand-written copies. Scrollback
  is unaffected.
- **Image TTY (debug builds only)** — a new-tab menu entry starts a real
  ConPTY child that emits SIXEL, iTerm IIP and Kitty TGP images, so inline
  image support can be checked end to end through OpenConsole.

Known limitations

- **ARM64 in-app updates are not yet verified** — ARM64 installers remain
  available on the Release page, but `latest.json` currently advertises only
  x64 updater packages. ARM64 testing and updater manifest work are tracked
  in issue #5.

## v3.0.10

Changes

- **IME survives switching between TTerm windows** — native window focus is
  now the single source of foreground ownership. A background window keeps
  detecting its local caret without publishing coordinates to WebView2/TSF.
  When a window regains foreground, TTerm rebuilds the native editor context
  through the active tab before republishing the current anchor, so a
  candidate window no longer keeps another TTerm window's position.
- **Real window-to-window input coverage** — the two-window regression starts
  OMP in both TTerm processes and alternates real OS clicks and Chinese input
  between them. It does not inject DOM focus or call
  `SetForegroundWindow`, and verifies every native candidate window belongs
  to the window currently receiving input.
- **Native focus source cleanup** — ownership is updated only from Tauri's
  native window-focus events. The unreliable `isFocused()` query was removed
  because automation can report a visibly foreground Tauri window as
  unfocused and block its first composition.

Known limitations

- **ARM64 in-app updates are not yet verified** — ARM64 installers remain
  available on the Release page, but `latest.json` currently advertises only
  x64 updater packages. ARM64 testing and updater manifest work are tracked
  in issue #5.

## v3.0.9

Changes

- **Fixed-width terminal tabs** — every terminal tab is a fixed 180px element
  while the tab strip still grows with the number of tabs and stays packed to
  the left. Long labels truncate; the tooltip carries the full title.
- **Larger drag area** — the elastic drag spacer now keeps a protected 140px
  minimum beside the window controls, including while the tab strip overflows.
- **Original IME caret positioning** — the hidden textarea again uses the
  original cursor / fake-caret anchor and Pinned bottom-left origin, with only
  the original right-edge guard. The composition mirror keeps its single
  original positioning path.
- **Multi-window IME ownership** — native textarea coordinates are published
  only while the window is foreground, its textarea owns focus, the tab is
  visible and no resize handoff is in flight. Background or desynchronized
  windows keep detecting their local caret without handing it to Windows;
  ownership recovery recalculates the current anchor before publishing.
- **Real two-window IME coverage** — a regression starts a second TTerm
  process, moves and resizes it in a separate screen area, then verifies the
  foreground WeType candidate window does not adopt the background window's
  coordinates.

Known limitations

- **ARM64 in-app updates are not yet verified** — ARM64 installers remain
  available on the Release page, but `latest.json` currently advertises only
  x64 updater packages. ARM64 testing and updater manifest work are tracked
  in issue #5.

## v3.0.8

Changes

- **Custom terminal profiles** — Settings → Profile can create, edit and delete
  user-defined local profiles with a name, command and optional working
  directory. Profiles are stored in their own `terminal-profiles.json`, appear
  in the new-tab menu, command palette and default-profile selector, and
  override an imported Windows Terminal profile with the same name.
- **Compact tab chrome** — tabs now size to their labels instead of sharing
  the full bar. The drag spacer absorbs the remaining width with a protected
  70px minimum and sits flush against the window controls.
- **Font changes and native resizing stay in sync** — applying a font change
  and returning through the current terminal tab now refits it immediately.
  During a native resize, focus moves from the terminal textarea to the
  active tab and returns only if that tab still owns focus when resizing
  settles; active compositions and user-moved focus are left untouched.
- **Terminal profile editor proportions** — the editor uses a wide,
  input-dominant layout for long commands and directories. Profile rows and
  the New Profile action use the same full-width item layout as existing
  profile entries.

Known limitations

- **ARM64 in-app updates are not yet verified** — ARM64 installers remain
  available on the Release page, but `latest.json` currently advertises only
  x64 updater packages. ARM64 testing and updater manifest work are tracked
  in issue #5.

## v3.0.7

Changes

- **IME survives continuous native window resizing** — completing Chinese
  input, dragging the window edge and typing again no longer sends WeType's
  candidate window or its shadow outside the app. After resizing settles,
  TTerm rebuilds WebView2's native editor focus without cancelling an active
  composition. The pinned fallback also leaves room for the candidate
  window's decoration.
- **Real mouse-resize IME coverage** — Debug and Release E2E now start OMP,
  enter Chinese text, drag the native window edge, enter it again, then
  switch tabs and repeat. Assertions cover the native candidate and shadow
  rectangles, not just the textarea or composition mirror.

## v3.0.6

Changes

- **Bundled ConPTY/OpenConsole** — Windows builds download a pinned,
  hash-verified Microsoft ConPTY package instead of depending on the inbox
  Console Host version. The Win10 DECTCEM probe, `conpty-ime.json`,
  visible-cursor caret scan and explicit-color caret heuristic are removed;
  generic output batching, exit watchdog and reconnect scroll preservation
  remain in place.
- **IME survives OMP resize redraws** — Auto-detect no longer periodically
  re-anchors a transient cursor-home frame to the desktop origin. The active
  tab refreshes once after a resized render; missing or untrusted geometry
  falls back to the Pinned window-corner anchor. Pinned mode still follows
  the window corner.
  A separate real Windows E2E activates the installed Chinese TSF profile,
  sends physical key codes and commits `你好` with native window resizes both
  before and during composition.
- **ARM64 Windows installer** — release builds now include a separate
  `aarch64-pc-windows-msvc` NSIS package with matching ARM64 ConPTY binaries.

## v3.0.5

Changes

- **IME behavior is one setting** — Settings → General replaces the two IME
  toggles with `IME behavior`: `Auto-detect` puts the IME at the drawn caret
  in agent TUIs (pi, Cursor, Claude), `Pinned` fixes the composition mirror
  and the candidate window at the window's bottom-left, `Off` leaves xterm's
  own IME behavior alone. Existing configs migrate on first launch
- **Modern UI Frosted Glass levels** — the glass toggle is named after VS
  Code's setting and gains two 3-step sliders: Glass opacity
  (Subtle / Standard / Solid) and Glass blur (Light / Standard / Heavy).
  The middle step is the previous look
- **Clearing the recent-folders history asks first** — Clear history in the
  "+" menu opens a confirmation instead of wiping the list on one click
- **Closed tabs no longer stay in memory** — the IME freeze proxy left its
  `style` getter on xterm's hidden textarea, which kept the terminal, its
  renderer, DOM and listeners alive after the tab was closed. Opening and
  closing four tabs used to leave ~500 extra event listeners and ~6 MB of
  heap behind; both now return to baseline
- **Failed backend calls no longer hide state** — a failed `share_revoke`
  keeps the shared badge (the remote session is still live), a failed
  `pty_kill` keeps the tab instead of orphaning its process, and a failed
  `pty_resize` on a real session is logged and re-synced
- **Config writes are serialized and honest** — overlapping writes can no
  longer drop each other's keys, a failed read or an unparsable
  `config.json` aborts the write instead of truncating it, and Settings
  clears its dirty mark only after the write reached disk
- **Serial flow control, RTS and DTR follow the backend** — the quick panel,
  the command palette and AI share control update local state only after the
  backend acknowledges, and a rejected switch rolls the control back
- **SSH config round-trips its global sections** — the pre-`Host` block and
  the `Host *` blocks travel with the parsed hosts instead of module
  globals, so saving one config can no longer write another's globals
- **Settings lifecycle fixes** — reopening Settings during the first load
  no longer appends a second page, dismissing it tears down the overlay
  scrollbar and any open keybinding capture, and pending keybinding / SSH
  edits are dropped with the page like every other panel's

## v3.0.4

Changes

- **Fixed the app failing to start on Windows** — 3.0.3 crashed instantly
  with `0xC0000005` in `vertdll.dll` on launch. The serial-port enumerator's
  `windows` 0.29 import library redirected std's `WaitOnAddress` to
  `vertdll.dll` under Rust 1.100 (rust-lang/rust#165915), so the first thread
  that parked took an access violation. The enumerator now builds on
  `windows` 0.52, whose import library binds the symbol to
  `api-ms-win-core-synch-l1-2-0`, and the app starts normally

## v3.0.3

Changes

- **Fixed input box** — Settings → General pins the composition mirror and
  the IME candidate window to the bottom-left of the terminal. Off follows
  the caret, same as before
- **Touch swipes scroll the buffer** — a vertical finger drag moves scrollback
  and a fast lift coasts. A second touch, or a cancelled gesture, stops the
  coast so the next swipe is not stuck to the interrupted one
- **SSH hosts can be duplicated** — the host row copies the host (as
  `<name>-copy`) into the working config; it lands in `~/.ssh/config` on
  Apply, same as Add/Edit
- **Martian Mono Variable is a built-in font** — bundled with the app
  (latin / latin-ext / cyrillic, weight axis 100–800), selectable in
  Appearance without a system install
- **xterm.js follows upstream master** — the terminal and its addons are pinned
  to master build `991857a` (`@xterm/xterm` 6.1.0-beta.315). Closing a tab
  while an IME composition is still open no longer crashes the renderer.
  JS and Rust dependencies are otherwise at their latest compatible releases
- **SSH stack, terminal relay, and local PTY moved to current majors** —
  russh 0.64 (host-key checks accept a raw key or a certificate), the
  WebSocket relay on tokio-tungstenite 0.30, and local shells on
  portable-pty 0.9. Session behavior is unchanged

## v3.0.2

Changes

- **IME state clears when the window loses focus** — Alt+Tab or clicking a
  second TTerm window mid-composition used to leave the frozen caret anchor
  and its re-anchor timer pinned in the background window, so the candidate
  window could end up at the screen corner. An OS-level window blur now drops
  the freeze and hides the composition mirror immediately (clicking IME
  candidates never triggers it — candidate windows are non-activating)

## v3.0.1

Changes

- **IME follows the drawn caret in agent TUIs on Windows 10** — pi / Cursor /
  Claude hide the real cursor and paint their own; on Windows 10 the IME still
  jumped to the end of the line. A background check on first launch (and after
  each TTerm update) turns on the extra scan only on those hosts. Settings →
  General → IME fake-cursor scan (on by default) turns it off

## v3.0.0

Changes

- **Share incremental line reads include the first screen** — a brand-new
  session no longer looks empty to Share with AI after the first AT/OK
  (progress bars and in-place rewrites still use the screen snapshot)
- **Frosted overlays cover the palette and IME mirror** — the same
  Appearance switch (`overlayGlass`) now frosts Ctrl+P / Ctrl+Shift+P and
  the composition chip
- **SSH Trust & Connect continues the handshake** — the 15 s timer covers
  DNS+TCP only. Waiting on the host-key dialog used to abort KEX after the
  key was already learned, so the next attempt skipped Trust and looked
  like the first click did nothing
- **Settings Apply follows the yellow dirty mark** — SSH host Add/Edit/
  Delete/drag light the tab and footer hint, and the Apply button leaves
  its grey `.applied` state with them (it used to stay muted after a
  previous Apply)
- **Port-forward add-row clears after Add** — listen port / target host /
  target port (and Dynamic's listen port) reset for the next entry; a
  half-typed row in another group is still kept
- **Cursor Dark terminal scheme** — second built-in card, matching the
  current Cursor Dark (Anysphere) terminal palette. TTerm Dark stays the
  default
- **Windows Terminal color schemes are not imported** — Appearance lists
  built-in + custom only. WT still supplies shell profiles (PowerShell,
  WSL, …)
- **Settings checkmarks use a Fluent-style stroke ✓** — masked SVG inset
  in the 14px box, not a rotated CSS L that sat on the top or bottom edge
- **Share / dirty tab dots overlay the chrome** — they no longer sit in
  the flex flow, so turning Share on cannot widen a Cursor pill tab
- **SSH Trust & Connect uses the kit CTA colors** — first-contact is the
  primary button (dark text on the white Cursor fill); a changed host key
  stays the filled destroy red. The old style used chrome text on the
  accent fill, so the label vanished on Cursor skin
- **Palette / menu row titles stay visible** — long trailing commands
  (VS 2022 Developer Prompt) ellipsize; the profile name is not squeezed
  off the row
- **Chrome CJK fallbacks** — tab / new-tab profile ▾ use `--tt-mono`; the
  stack now includes Noto Sans CJK and YaHei after JetBrains/Consolas so
  names like 命令提示符 do not fall through to SimSun
- **Palette and Go to Tab do not stack** — Ctrl+P then Ctrl+Shift+P (or the
  reverse) replaces the other overlay; both join the exclusive chrome
  popup set with menus and the quick panel
- **Frosted overlays** — one Settings switch (`overlayGlass`) frosts menus,
  dropdowns, and the quick panel. Glass colors/blur live in `--tt-glass-*`
  (legacy `quickPanelGlass` migrates on load)
- **Cursor tab selection is a rounded pill** — active tab uses the same
  light `--tt-selected` inset highlight as palette rows, not a full-height
  `#2d2d2d` tile. VS Code skin still uses the darker filled tab
- **Chrome popups are exclusive** — tab / terminal context menus, the
  profile ▾ and recent-folders dropdowns, and the quick panel dismiss
  each other on open (they used to stack because chrome clicks
  `stopPropagation` and `contextmenu` is not a `click`)
- **Palette hides mismatching session commands** — SSH / Serial / Share
  rows that do not apply to the active tab are omitted (embedded-only
  Port Forwarding; Share with AI vs Stop Sharing follow share state).
  Settings → Keyboard still lists them for binding
- **Palette secondary footer** — Cursor-style key row (`↑↓` Select · `↵`
  Open/Connect/Add · `⇥` Complete · `Del` Remove) under the list; command
  root and Ctrl+P stay placeholder-only. Del removes an existing forward
  when the input is empty
- **Palette SSH hub** — `SSH: Port Forwarding…` is the listed command
  (one-line spec `L 8080:host:port` in the same input as Temporary SSH).
  Add Local/Remote/Dynamic seed `L `/`R `/`D ` on that page; Remove All
  stays Keyboard only. Wrong-tab session commands toast instead of a
  silent return
- **Settings theme cards pass the wheel through** — a global
  `::-webkit-scrollbar { width }` had turned `overflow: hidden` cards into
  scrollports; scoped to real scrollers, cards use `overflow: clip`
- **No rubber-band on real scrollports** — Settings / QP / palette stop at
  the edge; not applied to every box (that trapped the wheel on cards)
- **SSH sessions match the window grid on connect** — a new window's
  embedded SSH tab no longer stays at 80×24 until you resize (htop and
  other TUIs were drawing against the default grid)
- **Terminal typing focus** — after a confirm (multi-line paste, close-window),
  the command palette, the tab switcher, or Alt-Tab back to the window, keystrokes
  return to xterm without a click. Clicking or dragging the title-bar drag
  region keeps xterm focused. Settings, Find, tab rename, and the close-tab
  strip keep their own input
- **UI kit shells** — `src/ui/kit/shell.ts` builds palette / confirm
  fixed chrome for both the app and design drafts (no duplicated overlay HTML)
- **Quick panel one-render path** — `src/ui/kit/qp/view.ts` is the shared lit
  view for app + `docs/quickpanel-preview.html`; modem DOM contracts live in
  `tests/ui-contracts/` so draft↔app cannot drift on hardware RTS again
- **Formal UI vocab (draft + kit)** — Settings layout `.section`/`.row`;
  controls `.tt-btn*` / `.tt-switch`; Confirm `.cf-overlay`; Palette `pal-*`;
  legacy button/switch/row class aliases removed
- **UI kit (app ↔ drafts)** — shared `src/ui/kit/controls.css` + `.tt-select`
  (renamed from `.qp-select`); docs previews link the same tokens/controls.
  Modal close clears portaled select menus
- **UI redesign: chrome tokens and skins** — Settings, menus, the quick
  panel, the tab bar, and tab menus are driven by one token sheet
  (`--tt-*`). New Appearance → Chrome Skin picker (Cursor Mono default /
  VS Code Dark) and a Frosted-glass quick panel option. Tab bar follows
  the Settings sidebar per skin (Cursor: lighter selected; VS Code:
  darker selected). Terminal color schemes are unaffected
- **Command palette (Ctrl+Shift+P)** — draft-aligned copy/order/groups
  (Window → Tab → View → Share → SSH → Serial → Terminal); New Tab…
  (Ctrl+T, Local / SSH / Serial → target; Temporary Connect… last under
  SSH), Serial Set Input Mode / Disconnect / Reconnect / Toggle
  Auto-reconnect; Go to Tab… (Ctrl+P) flips into commands with `>`; Esc
  steps back. Show Palette / MRU / default-profile New Tab stay in
  Keyboard settings only. Metrics match `docs/command-palette-preview.html`
- **Closing a tab via × asks first** — the × expands into a desaturated
  red X (no "Close" label; Esc / click away cancels; Shift+× closes
  immediately). Ctrl+W and the context menus still close directly.
  Close-window confirm uses the same `--tt-close-confirm` fill; the
  window-caption close hover stays Windows red
- **Tab strip overflow shows a fade and a +N count** of hidden tabs
  instead of shadows; the active tab is now lighter than the bar with a
  top highlight (was darker)
- **SSH host edits apply with everything else** — the separate "Save SSH
  Config" button is gone; footer Apply writes app config and
  `~/.ssh/config` together (backup kept as config.tt.bak). Footer shows a
  single dirty hint; success/failure feedback moved to bottom-left toasts
- **Context menus reshuffled** — tab menu leads with Duplicate Tab and
  drops New Tab / Port Forwarding (both live in the + / ▾ buttons, quick
  panel, and palette); Change Tab Color previews the current color; the
  terminal menu gains icons and a Duplicate Tab row
- **Quick panel status colors split** — CONNECTED is green (#22c55e),
  sharing is teal (#4ec9b0), shown as separate badges
- **Settings page header is content** — the panel title and description
  scroll away with the body instead of staying pinned above it
- **Tab and + right-click menus open under the control** — aligned to the
  tab / + button, not the pointer. Terminal right-click still opens at
  the cursor
- **Quick panel Port forwards is its own section** — no longer nested
  under Session; Auto-reconnect stays in Session
- **Forward group labels are mono 12ch** — Local / Remote / Dynamic
  left-align so the one-line hints start on the same column
- **Forward + button matches the draft** — 22px icon hit, accent fill,
  brightness hover; dropped the old text-Add padding and `.ft-ok` hover
- **Port-forward table is one kit surface** — Settings host editor and
  Quick panel share `src/ui/kit/forwardtable.css` + compact layout
  (`createForwardTable`); drafts link the same file instead of a local copy

Fixes

- **SSH host ⋯ menu uses Settings well/hover** — it was painted with tab
  chrome tokens (`--tt-chrome` / `--tt-tab-active`)
- **Tab menu Change Tab Color row matches the draft** — no › chevron (the
  color chip is the cue); item pad 14, min-width 200, 4×2 color grid
- **Settings chrome metrics vs design** — sidebar padding 14, muted nav
  weight 550, row desc 11.5 / center align, inputs·stepper·footer·modals
  on shared 28h / 12.5px / radius tokens (see parity-gap)
- **Command palette hint bar removed** — Go to Tab / commands / secondary
  pickers put guidance in the input placeholder only (design draft + app)
- **Settings Profile default-row description** — "Used when opening a new
  local tab." was missing under Default Profile
- **Settings Keyboard search width** — search + table were capped
  (`max-width: 420/860`) instead of full panel width like the design
- **SSH Settings: section notes and icon hit size** — Hosts/Keys intro
  copy was unstyled (missing `.section-note`); ✎/⋯/× hit targets were
  22px vs the design's 28px

- **Stale theme e2e assertions** — the Settings overlay keeps the 2px
  terminal gutter (v2.2.7), and the active-tab color assertion now matches
  the redesigned chrome

## v2.2.7

Changes

- **SSH passwords are typed in the terminal, like OpenSSH** — the embedded
  client opens the tab first and collects password and passphrase there (no
  echo). Host-key confirmation stays a dialog. Uploading a key from Settings
  still uses the password dialog

Fixes

- **Opening Settings no longer eats the 2px gap around the terminal** —
  switching to Settings (or away from it) used to drop that inset, so the
  grid grew flush with the window edge
- **Ctrl+Shift+P no longer opens the WebView print dialog** — that Chromium
  chrome shortcut is blocked; use the OS print path only if you ever need it
  outside the app

## v2.2.6

Fixes

- **IME composition mirror no longer sticks after focus leaves mid-pinyin** —
  clicking away from the terminal while composing used to leave the floating
  preedit box on screen until the next composition started. The mirror (and
  the textarea freeze) now clear on blur; a cancelled composition with an
  empty commit also hides immediately instead of lingering on stale preedit
- **Maximize works again after the min-size clamp** — re-applying
  `set_min_size` on every resize aborted Windows maximize on the undecorated
  frame (window grew but did not maximize). Clamp now runs once after
  window-state restore instead
- **First launch opens at ~61.8% of the screen** — with no saved
  `.window-state.json`, the window is sized to the monitor × (1/φ) and
  centered (then floored at 800×600); later launches still restore the
  last geometry
- **Changing baud or switching serial profile no longer silences DTR-gated
  devices** — a live baud or flow-control change on Windows was rewriting
  the port config and dropping DTR, so Pico/TinyUSB-class boards went
  quiet after a setting tweak even though the session still looked
  connected. Driven modem lines are now restored after those changes, and
  switching a profile only updates input/newline behavior — hardware flow
  control stays with the connection, like other serial terminals
- **ESP32 USB-Serial/JTAG reset is only RTS=1 with DTR falling** — the
  previous "don't drive RTS because it holds EN" reading was too broad.
  The chip resets solely on that pair (`rst:0x15`); open still raises DTR
  and leaves RTS off, and a baud/flow rewrite drops RTS before DTR can
  fall so the pair never appears unless the user toggles it
- **Hardware flow control disables software RTS, not DTR** — RTS/CTS
  holds RTS via the driver (`RTS_CONTROL_HANDSHAKE`); the quick-panel RTS
  toggle greys out and `serial_set_rts` is ignored so SETRTS cannot fight
  handshake or reset ESP32 USB-Serial/JTAG. DTR is independent of that
  handshake and stays software-controlled (Pico/TinyUSB still need it)
- **SSH config save creates ~/.ssh when missing** — a machine with no
  `.ssh` directory failed `ssh_save_config` (and first-connect known_hosts
  learn) because the write had nowhere to go
- **Restored window size cannot shrink below 800×600** — window-state
  writes physical pixels and `set_size` bypasses the configured min; a
  corrupt JSON or DPI mismatch used to leave a tiny window. Resize now
  re-asserts the logical floor
- **Hardware RTS/CTS matches PuTTY's handshake DCB** — `serialport` only
  pins RTS high (`RTS_CONTROL_ENABLE`); Windows now sets
  `RTS_CONTROL_HANDSHAKE` + `fOutxCtsFlow` and keeps DTR ENABLE, like
  PuTTY. The RTS toggle stays greyed out; DTR remains software-controlled

## v2.2.5-2 (beta 2)

Changes

- **Serial works out of the box on DTR-gated CDC devices** — open now
  asserts DTR like every mainstream terminal (PuTTY / Tabby / pyserial);
  Pico/TinyUSB-class devices gate all traffic on DTR and previously
  stayed silent until the quick-panel toggle. RTS remains untouched at
  open: it belongs to hardware flow control (driver-managed when
  enabled), and ESP32-C3/S3 devkits map RTS → EN (chip held in reset)
- **Serial sessions no longer die when typing to a device that never
  reads** — USB CDC firmware that ignores host data (and CTS-held hardware
  flow control) exerts backpressure that surfaced as a write timeout
  (`ERROR_SEM_TIMEOUT`) and killed the I/O pump on the second keystroke,
  presenting as an instant "Session ended". Timed-out bytes are now
  deferred and retried every pump cycle, so the session stays alive and
  buffered input reaches the device in order once it drains (deferred
  bytes are capped at 1 MiB, past which the session is treated as dead)
- **Quick-panel serial profile switch no longer leaks into the global
  default** — picking a profile in the quick panel used to silently
  overwrite the Settings default, so every later tab inherited it. The
  quick panel is now strictly session-only; defaults change in Settings →
  Serial only. (An in-band reconnect of the same tab still preserves the
  switched profile, as before)

## v2.2.5-1 (beta 1)

Changes

- **IME candidate window no longer jumps to the screen corner while
  composing in actively-refreshing TUIs** — the freeze proxy now skips
  ticks with transient invalid geometry (0-sized element, missing cell
  metrics) instead of clamping the hidden textarea to (0,0), and the
  composition display owner (mirror vs xterm's inline view) is locked for
  the lifetime of a composition instead of flipping when the TUI flickers
  its cursor. See `docs/ime-anchor-stability.md`. Beta build for
  real-world verification — please report any remaining jump with
  `__tterm.imeDebug({ reanchor: false })` diagnostics

## v2.2.4

Changes

- **AT profile also fixes lone LF in device output** — its default Output
  newlines is now `\n → \r\n` (implicit CR), so LF-only firmware stops
  staircasing out of the box; CRLF-well-behaved devices are unaffected
  since pairs pass through untouched

## v2.2.3

Changes

- **AI Share can read the full session history, not just the screen** —
  new `/share/<id>/lines` endpoint with absolute line addressing:
  `tail=N` for the latest N lines (no prior state needed), `before+count`
  to page backwards, `from+to` for exact ranges, and `since=<seq>` for
  append-only incremental reads paired with long-polling. Addresses stay
  stable while output flows; an `epoch` field invalidates them on
  clear/resize/fullscreen-TUI switches (stale epoch or aged-out seq →
  409 with the current one). Screen snapshots now also carry
  `epoch`/`total`/`viewport_first` for anchoring
- **AI Share gains a control plane** — `GET /share/<id>/state` reports
  what the session is (serial params, SSH forwards); `POST
  /share/<id>/control` lets a read-write share change serial parameters
  (baud, newline modes, input mode, flow control, RTS/DTR) and add/remove
  SSH port forwards — the agent that spots staircased log output can now
  switch `cr-in-lf` itself. Invalid values are rejected with a message,
  never silently ignored
- **AT profile defaults to line-by-line input** — local line editing with
  echo and backspace before the command goes out (Enter still sends CRLF);
  raw echo mode remains available per session in the quick panel

Fixes

- **Test environment hardening** — the IME freeze proxy no longer forwards
  a Proxy receiver into `Reflect.set`, which crashed happy-dom's
  CSSStyleDeclaration (production was unaffected); unhandled async errors
  in tab-constructing tests are gone

## v2.2.2

Fixes

- **ESP32-C3/S3 native-USB boards no longer stay silent when the port is
  opened** — opening a serial session no longer drives any modem line.
  USB-Serial/JTAG devkits wire RTS → EN and DTR → IO0 through the
  auto-reset circuit, so asserting them held the chip in reset (or dropped
  a mid-session reboot into download mode) and the terminal showed no
  output at all. Lines are now driven only on demand: hardware flow
  control lets the driver manage RTS, and the quick panel's RTS/DTR
  toggles stay visible regardless of flow-control setting so CDC-ACM
  devices that gate TX on DTR can still be raised by hand
- **Serial default profile fully applies when a port is opened** — picking
  Log (or any profile) as the default now takes effect immediately: output
  newline conversion is handed to the backend at spawn (previously stuck on
  "keep" until switched manually), and the profile's input mode and Enter
  terminator are actually wired into the input handler (previously the
  constructor-time defaults stayed live, so AT opened with echo off and
  Enter sending CR instead of CRLF)

Changes

- **MOCK-NL blocks label their own line ending** — each emitted block now
  leads with its escaped form and the mode that renders it cleanly, e.g.
  `[2] LF \n - cr-in-lf (Log) fixes staircase`, so Output-newlines choices
  are eyeballed against all four endings at a glance
- **Output-newline help lines show just the mapping** — e.g. `\n → \r\n`
  for Log's implicit-CR mode and `\r | \n | \r\n → \r\n` for Force CRLF,
  so the conversion is readable at a glance

## v2.2.1

Changes

- **Settings keeps your place across tab switches** — open Settings, switch
  to a terminal tab and back, and your unsaved edits, active panel, and
  expanded cards are still there; closing Settings resets it as before.

## v2.2.0

Fixes

- **Serial Reconnect responds reliably** — after disconnecting a serial
  device, the Reconnect button in the quick panel no longer intermittently
  ignores the click.

Internal

- Terminal internals split into focused modules; lint warnings cleared with
  the strictest type checks now enforced; terminal handshake parsing moved
  to a hardened parser.

## v2.1.0

Changes

- **Settings and the quick panel rebuilt on a diffing renderer** — panels
  no longer rebuild from scratch on every change, so expanding an SSH host
  card, toggling an option before hitting Apply, searching in Settings →
  Keyboard, or a half-typed port forward in the quick panel all survive
  re-renders instead of being silently reset

Fixes

- **Host keys recorded in hashed `known_hosts` files can be re-learned** —
  a changed key on a `|1|…` (ssh-keygen -H) entry could never be accepted,
  locking you out of the host
- **Serial Reconnect adapts to the session** instead of waiting a fixed
  300 ms — reconnects faster, and no longer sends a stray Enter when the
  device already came back on its own
- **Tray "Quit TTerm" can no longer kill an unrelated process** — a parked
  window is verified to still be a TTerm window before it is terminated
  (PID-reuse race)
- **Config files are written atomically** — a crash mid-save can no longer
  leave a truncated `config.json` / `keybindings.json` / `themes.json`
  (settings would silently fall back to defaults)
- **SSH key install no longer garbles non-ASCII output** — a multi-byte
  character split across packets showed up as U+FFFD when probing the
  remote shell
- **Closing a blocked SSH session is now immediate** — killing a tab whose
  connection was stuck on a full channel window waited for the idle poll
  instead of interrupting the send

Internal

- Backend hard rules are machine-enforced: Biome GritQL plugins reject
  empty catch blocks and native dialogs, and import cycles are a CI error
  (two cycle clusters in the terminal module were untangled)
- `sshclient.rs` split into focused modules (prompter / hostkey / session /
  forward / keys / install); WebSocket auth token compared in constant time;
  multi-window settings merges different keys at write time; test suite
  grew to 357 frontend + 112 backend tests with the full e2e suite green

## v2.0.0

Changes

- **Embedded Nerd Fonts removed** — the bundled patched fonts were
  outdated with incomplete glyph sets. Install Nerd Fonts at the OS
  level instead; the font picker lists user-installed fonts (including
  per-user installs) and links to nerdfonts.com
- **Keybindings moved to their own file** — `keybindings.json` in the
  config directory (VS Code parity), easy to hand-edit or share;
  existing bindings migrate out of `config.json` automatically

Fixes

- **Saving SSH config no longer deletes your global settings** — the
  `Host *` block and options before the first `Host` line (ProxyJump,
  ServerAliveInterval, …) were silently dropped on Save; they are now
  preserved
- **Reset All / Revert now apply immediately** — cleared or reverted
  settings (including keybindings) previously kept their old values
  until the app restarted
- **Multi-line paste warning works** — the setting existed but was never
  enforced; pasting multiple lines now asks first (single commands still
  paste straight through)
- **F11 full screen did nothing on a maximized window** (a platform
  quirk: fullscreen only engages from a normal window) — it now drops
  out of maximize first and restores it on exit
- **Settings page no longer blanked** — closing the last terminal tab
  while in Settings used to show the empty welcome screen over it
- **Duplicating a serial tab now opens a serial session** on the same
  device (it used to open a plain shell with the port's name)
- **Rebinding a key to its default or unbinding a default could be
  silently ignored** in Settings → Keyboard
- **Ctrl+= / Ctrl++ and numpad keys can now be bound** — the `+` key
  itself and numpad variants were rejected by the combo parser
- **Quick open / tab switcher no longer stalls** when a tab closes while
  the overlay is open
- **Dev builds no longer share config with the installed app** — debug
  builds (tauri dev / e2e) keep all app state in a separate `dev/`
  subdirectory of the config dir, so testing can't mutate your real
  settings, keybindings, or tray state

Internal

- Full repository hardening pass: CI now gates on lint (Biome), typecheck,
  frontend and backend tests, and rustfmt; resource cleanup for tab
  close paths; backend prompt timeout and lock-free session respawn

## v1.0.3

New Features

- **Keyboard shortcuts, rebindable** — Settings → Keyboard lists every
  command VS Code-style: click a keybinding, press the new combination,
  Enter to confirm (conflicts are refused), Backspace to unbind, ↺ to
  restore the default. Ships with:
  - **Ctrl+P** — quick-open panel over all tabs; type a tab number or
    name, Enter to jump
  - **Ctrl+Tab / Ctrl+Shift+Tab** — hold Ctrl to step through tabs in
    most-recently-used order (backward with Shift), release to switch
  - **Ctrl+W** — close the active tab
  - **F11** — full screen, browser-style: covers the taskbar, tab bar
    hidden; F11 again restores
  - **Shift+F11** — zen mode: maximized window with the tab bar hidden
    (stays above the taskbar)
  - **Terminal: Clear** — clears screen and scrollback; unbound by
    default, bind it (e.g. Ctrl+L) in Settings → Keyboard
- **Clean shell exit closes the tab** — Ctrl+D, `exit`, or an SSH logout
  (exit code 0) now closes the tab directly instead of showing the
  "Press Enter to reconnect" prompt. Abnormal exits (crash, SSH network
  drop) still offer in-place reconnect as before

Fixes

- **Switching the font family while maximized left the terminal
  clipped** — newly chosen fonts load lazily, so the first size
  calculation used fallback metrics and the oversized grid cut off the
  bottom of the screen once the real glyphs arrived

## v1.0.2

New Features

- **Drag to reorder SSH hosts** — host cards in Settings → SSH can be
  dragged into place; the new order is kept with Save SSH Config. An
  expanded host now shows each config option on its own line
- **Unsaved SSH config hint** — after adding, editing, deleting, or
  reordering hosts, the settings footer shows "SSH Config edited —
  unsaved" until you save
- **Scroll-edge shadows on the tab bar** — while more tabs are scrolled
  out of view on a side, a shadow appears at that edge (on the right it
  hugs the always-visible + button), so it's clear more tabs exist

Improvements

- **Font picker sees per-user font installs** — fonts installed for the
  current user only (Windows' default without admin), such as a
  user-installed Nerd Font set, now appear in the font list

Fixes

- **Revert wiped the settings page**, leaving only the SSH host list
  with no sidebar or buttons
- **Apply could silently reset the default profile** to the first entry
  when saving an unrelated change; Revert could leave the profile list
  stale after Windows Terminal profiles changed on disk
- **The Built-in SSH Client toggle could be silently discarded** when
  the SSH panel re-rendered (host edit, reload, key generation)
- **Quick panel and find bar stayed open over a closed tab**, and the
  tray menu could activate the wrong tab after drag-reordering
- **Escape closed every open dialog at once** — stacked SSH auth prompts
  were all cancelled together; double-clicking a tab toggled maximize
- **Pasting multi-line text in serial line mode merged it into one
  line**, and pasted newlines ignored the configured line ending
- **Saving ~/.ssh/config could lose or duplicate forwarding rules** when
  a keyword's casing differed between entries (LocalForward vs
  localforward)

## v1.0.1

Fixes

- **SSH key upload failed on Windows targets running PowerShell with Git
  installed** — shell auto-detection mistook the host for Linux (Git's
  sh.exe answered the detection probe) and then ran Linux shell commands
  the target can't parse. Detection now tries PowerShell → cmd → sh

## v1.0.0

New Features

- **SSH key management** — Settings → SSH gains a Keys section: generate
  Ed25519 or RSA-4096 key pairs (optional passphrase), list and copy local
  public keys, and upload a public key to any configured host straight
  from its detail view (ssh-copy-id equivalent — the private key never
  leaves the machine). Works against Linux, macOS and Windows targets:
  the remote shell is auto-detected by probing sh → cmd → PowerShell, or
  you can pin the target system in the upload dialog. Note: on Windows,
  administrator accounts may require administrators_authorized_keys

Improvements

- **Easier port-forward entry** — the target host is now optional and
  defaults to 127.0.0.1 (the most common target); input placeholders show
  the default so it's discoverable. The quick panel's forward list is a
  compact single line per forward — listen port and target aligned with
  the input row below, a divider between them, and icon buttons

Fixes

- **Deleting a forward added mid-session failed with an error** — freshly
  added rows were missing their server-side id, so removal was rejected
- **SSH key upload could fail with "could not detect the remote shell"** —
  a race in remote command replies (EOF arriving before the exit status)
  made shell detection flaky

## v0.13.0

New Features

- **SSH host editor** — Settings → SSH now has a real editor window (Add
  Host / per-card Edit) instead of hand-editing `~/.ssh/config`: alias,
  hostname, user, port, ForwardAgent/ForwardX11 checkboxes, and port
  forwards. Changes land in the working copy and persist via Save SSH
  Config as before; Edit preserves directives the editor doesn't manage
  (IdentityFile etc.)
- **Port forwards as a grouped, editable table** — forwards are grouped by
  direction: Local (-L) / Remote (-R) / Dynamic (-D), each group with a
  one-line explanation and its own add row (listen side pinned to
  127.0.0.1; target placeholders locate the side: "Host (Remote)" /
  "Host (Local)"). Rows can be edited inline or deleted. The same table
  drives the quick panel's runtime forwards (compact layout) — configured
  forwards on a host are applied automatically when the embedded client
  connects (LocalForward / RemoteForward / DynamicForward in ssh config;
  the system-ssh path keeps using OpenSSH's own handling)
- **Dynamic (-D) forwards in the embedded SSH client** — a minimal SOCKS5
  listener (no-auth, CONNECT) bridging each connection to a direct-tcpip
  channel, with reconnect re-apply like the other kinds

## v0.12.2

Improvements

- **Output newlines help text** — the serial profile editor (Settings →
  Serial) and the serial quick panel now explain each output-newline mode:
  every option carries a hover tooltip, and a live help line under the
  select describes the current choice and follows changes
- **Clearer title-bar icons** — the quick-actions button is now a solid
  blue bolt, and park-to-tray uses a mask icon to suggest the window
  hiding into the tray

## v0.12.1

Fixes

- **Frozen tabs with TUIs that query private modes (e.g. omp)** — the
  production bundle mis-minified xterm.js's DECRQM handler (`CSI ? Pm $ p`):
  esbuild 0.25's logical-assignment lowering dropped a variable declaration
  (esbuild #4508), so the first private-mode query threw an uncaught
  ReferenceError that permanently killed the terminal's write/parse loop.
  The tab froze with a stale frame while input, SSH and the remote process
  kept working; only dev builds were unaffected. Build target is now ES2022
  (no such lowering; WebView2/WKWebView have supported it for years).
  Regression covered at three levels: vitest parser replay of the captured
  byte stream, a Rust SSH-flood transport test, and an e2e spec that
  replays the stream through the live WebSocket path (debug and release
  variants)

## v0.12.0

New Features

- **Serial profiles** — session behavior is now a named profile: Normal
  (interactive shells and embedded TUIs like uboot/UEFI), Log (records
  device output, LF becomes CRLF), and AT (local echo, Enter sends CRLF).
  Duplicate any profile to create your own — stored in a separate
  `serial-profiles.json`, with Built-in and Custom sections in Settings →
  Serial. Per-device connection history is gone; settings keep only the
  default baud rate and default profile
- **Serial quick panel rework** — switch profile and baud on the fly, tweak
  the profile's parameters live for the current session, and keep the
  auto-reconnect toggle. Profiles with flow control expand a signal block:
  RTS/DTR toggles and live CTS/DSR status (greyed out when the port can't
  report modem lines)
- **Release the serial port without closing the tab** — Disconnect frees
  the device for other tools (Arduino uploads…), Reconnect brings the
  session back with one click
- **Title bar polish** — quick actions and park-to-tray form one equal-width
  button group set off by vertical dividers; the + and dropdown buttons
  stay pinned when the tab strip overflows; a minimum empty strip is always
  reserved for dragging the window; the quick-actions button is disabled
  while Settings is open or no tab exists

Fixes

- Notification toasts are much subtler (small translucent cards with a thin
  accent bar instead of solid blocks)
- The quick panel has a fixed width — sharing a session no longer makes it
  jump wider

## v0.11.0

New Features

- **Park windows in the system tray** — a new button next to minimize
  hides the window while its sessions keep running, so AI agents and
  long-running tasks keep working in the background. All parked windows
  share one tray icon: right-click it and every window appears as
  "<Name>#Tab M" (a memorable language name like Rust, unique and kept
  across re-parks) with its tabs listed under it —
  picking a tab restores the window and jumps straight to that tab;
  "Quit TTerm" exits everything parked there

Fixes

- Restoring a parked window and parking it again no longer leaves a
  duplicate tray icon — the icon is created once per process and only
  its visibility toggles

- Number fields in Settings (font size, scrollback) now have styled −/+
  stepper buttons instead of the unstyled native spinners

## v0.10.0

New Features

- **Quick-status button** — a new button at the right end of the tab bar
  shows the active session's state at a glance (red dot while disconnected,
  blue while shared with an AI agent) and opens a quick panel:
  - every tab: AI share on/off switch with a copyable link
  - SSH: auto-reconnect switch (retries quietly in the background while the
    session is down), current port forwards with inline add/remove
  - serial: auto-reconnect switch (reconnects by itself when an unplugged
    device comes back), baud rate / newline switches, RTS line toggle and
    live CTS status. The baud/newline submenus moved here from the
    terminal's right-click menu

Fixes

- Sharing a session that runs on the built-in SSH client no longer fails
  with "no such session" — the share check now sees embedded SSH sessions
- Starting an SSH session now shows a "Connecting to…" hint right away
  instead of going silent until success or timeout
- Cancelling the SSH password prompt closes the attempt quietly instead of
  raising an error
- The update-available prompt now uses the app's own dialog style instead of
  a native system window

Internal

- UI feedback unified: all yes/no questions go through one shared confirm
  dialog, and port-forward operations (list/add/remove, validation, error
  wording) live in a single module shared by the forwarding dialog and the
  quick panel

## v0.9.1

Fixes

- Closing a tab no longer leaks its IME event listeners — repeated
  open/close cycles used to keep the whole terminal alive in memory

Internal

- Frontend cleanup: shared modal scaffolding for all dialogs, single HTML
  escaping helper, deduplicated tab-creation flow, and typed accessors for
  xterm internals (no behavioral changes)

## v0.9.0

New Features

- **Built-in SSH client** — SSH tabs no longer depend on the system ssh
  command. Passwords and key passphrases are asked in a proper dialog,
  first-time host keys get a trust-on-first-use confirmation (a changed key
  raises a loud warning), and your `~/.ssh/known_hosts` stays shared with
  OpenSSH. Prefer the old behavior? Settings → SSH → "Built-in SSH Client"
  switches back to the system ssh
- **Dynamic port forwarding** — right-click an SSH tab → "Port Forwarding…"
  to add or remove local (-L) and remote (-R) tunnels while the session is
  running; forwards are restored automatically after a reconnect
- **Custom color themes** — Settings → Appearance: duplicate any built-in or
  Windows Terminal scheme and adjust every color with live preview. Your
  themes live in their own `themes.json` next to the config file, shown in
  a separate "Custom" section of the gallery
- **Drag to reorder font fallbacks** — the font picker's "used fonts" list
  now reorders by drag & drop instead of arrow buttons

Fixes

- The strips of background around the character grid (and the frame visible
  while resizing the window) now follow the terminal's color scheme instead
  of staying dark — no more color seam with light themes

## v0.8.1

New Features

- Clickable links — Ctrl+click any web address printed in the terminal to
  open it in your browser; hyperlink text emitted by apps (OSC 8) opens
  with a plain click

## v0.8.0

New Features

- AI session sharing: agents can now type Unicode text directly — Chinese
  works — plus named keys and shortcuts ("enter", "ctrl+c", "alt+f4",
  arrows, F1–F12) via a documented JSON input form; raw-byte input still
  works and the share link's built-in help page now states clearly that
  all text must be UTF-8
- AI session sharing: image screenshots — agents can pull a PNG render of
  the shared screen in addition to the character-level snapshot
- Tab context menu items now have icons; "Share with AI", "Copy Share
  Link" and "Stop Sharing" use distinct icons

Fixes

- Chinese sent through an AI share came out garbled when the agent's
  client didn't encode it as UTF-8 — the JSON input form (Unicode by
  definition) removes the ambiguity

## v0.7.3

New Features

- **Update settings** — Settings → General → Updates now has a "Check for
  Updates" button for a manual check, and a toggle to disable the
  automatic update check on startup

Fixes

- Opening a directory (Shift+click "+" or the recent-folders menu) now
  launches your configured default profile (e.g. PowerShell) instead of
  always falling back to cmd.exe
- The main window no longer goes "Not Responding" while the folder
  picker or the save-output dialog is open — both dialogs are now
  non-blocking

## v0.7.2

New Features

- **Automatic updates** — TTerm now checks for new versions on startup
  and offers to download and install them in place, restarting itself to
  finish. Update packages are cryptographically signed; the check is
  silent when you're already up to date

## v0.7.1

New Features

- The recent-folders menu (right-click the "+" button) now has a "Clear
  history" entry

Fixes

- Typing Chinese with the cursor on the bottom row: the IME candidate
  window no longer covers the floating pinyin mirror — it opens below the
  cursor and may extend past the window's bottom edge (candidate windows
  are top-level OS windows). The right-edge safe margin stays, so the
  frame-shift fix from v0.5.2 is unaffected

## v0.7.0

New Features

- **AI session sharing** — hand any live terminal session (shell / SSH /
  serial) to a local AI agent. Right-click a tab → "Share with AI" and
  paste the link to the agent: the link itself explains how to use it.
  The agent pulls character-level screen snapshots — full screen text,
  terminal size, cursor state, even the fake cursor position in agent TUIs
  (no screenshots, no OCR) — and can type keystrokes for you. Long-polling
  wakes on screen changes, plain polling is rate-limited. You watch every
  move live, a teal dot marks shared tabs (right-click → "Copy Share Link"
  / "Stop Sharing"), and revoking cuts access instantly. Everything stays
  on 127.0.0.1 — nothing is exposed to the network

## v0.6.0

New Features

- Windows Explorer context menu: after installing (NSIS), right-click a
  folder or a folder's background to "Open in TTerm" — launches a window
  with the terminal in that directory. Removed on uninstall. (WiX/MSI
  bundles do not register the entry; use the NSIS setup.)
- The "+" button: Shift+click opens a folder picker and starts the default
  shell in the chosen directory (hovering with Shift held swaps the plus
  for a folder icon with a blue hover tint); right-click shows a
  recent-folders menu (persisted in config, most-recent first) plus a
  Browse… entry
- A tab renamed by the user no longer follows terminal (OSC) title changes;
  internal display updates (e.g. serial baud changes) still refresh the
  label without locking the title. Renaming now edits inline in the tab
  label instead of the native prompt() dialog (which showed the page URL
  as its title); committing an empty name restores OSC title tracking

## v0.5.2

Fixes

- CJK input near the window's right or bottom edge (typical in htop/btop,
  which park the cursor in a corner) no longer shifts the whole terminal
  sideways and clips the leftmost column: no element in the app has a
  horizontal scrolling mechanism anymore, and the IME caret is kept inside
  a safe margin so the candidate window never overflows the window and
  never triggers the browser's frame-shift avoidance
- Shrinking the window below the grid's pixel height now refits the
  terminal — rows shrink along with the window (previously the layout was
  pinned by the flex container's minimum content height, and only growing
  worked)
- The window now enforces a minimum size of 800×600

## v0.5.0

New Features

- Chinese, Japanese and Korean IME input now works in agent TUIs that hide
  the hardware cursor (pi, Claude Code and friends): the composition string
  floats right at the input point with the IME candidate window alongside,
  wraps as it grows, and disappears the instant you commit — previously the
  composition vanished or landed in a far corner, making CJK input in these
  apps effectively unusable

Fixes

- Full-screen apps (vim, htop, less…) no longer flash a blank frame when
  redrawing the whole screen — most noticeable at large window sizes
- Closing the rightmost tab now moves focus to its neighbor, like a
  browser, instead of leaving a blank window

## v0.4.0

New Features

- Disconnect handling is now built into the terminal itself: when a session
  ends (shell exit, SSH drop, serial unplug), the terminal resets to a sane
  state, prints the time it happened, and offers Enter to reconnect — no
  overlay, all scrollback stays visible and copyable, and reconnecting never
  requires the mouse
- Sessions now survive sleep/wake and app switching: a dropped connection is
  re-established silently in the background, with anything printed in the
  meantime preserved — local shells no longer show a false disconnect
- Tabs are now always the same width: they share the tab bar evenly
  (capped at a reasonable size, shrinking together as more are opened,
  like Windows Terminal), and hovering a tab shows its full name

Fixes

- Reconnecting no longer loses the screen: the previous screen and
  the disconnect prompt are kept in the scrollback before the new shell
  starts
- Reconnecting after a TUI app (vim, htop…) died no longer leaves the
  terminal stuck on the alternate screen
- A reconnected session now opens at the current terminal size instead of
  80×24

## v0.3.0

New Features

- Serial settings panel: a dedicated home for serial — default baud rate and input mode,
  per-device settings for connected ports, and a history of remembered devices with Forget
- Serial input modes: Normal (send keys directly), Echo (local echo), and Line by Line
  (edit locally with backspace, send the whole line on Enter)
- Output newlines: seven modes (Keep, Implicit CR in every LF, Implicit LF in every CR,
  Force CR/LF/CRLF, Strip) for devices with unusual line endings — switchable live from
  the context menu without reconnecting
- Device memory now matches USB adapters by VID:PID, so per-device settings follow the
  device even when its COM number changes
- Theme gallery: every color scheme is shown as a live preview card, so you can pick
  at a glance instead of cycling a dropdown

Fixes

- Theme previews now render in the same font as the terminal (previously a generic
  monospace font, which did not match the real look)

Notes

- Debug builds enumerate two mock serial ports (loopback echo and newline patterns)
  for hardware-free testing

## v0.2.0

New Features

- Serial port terminal: device enumeration (USB VID/PID, two-line menu items), full-duplex
  sessions over the shared WebSocket relay, live baud switching from the context menu,
  per-port parameter memory, DTR/RTS assertion for CDC-ACM devices (debug probes),
  busy/unplugged error toasts
- Color schemes: 12 built-in themes (Solarized, Dracula, Nord, Gruvbox, One Half, Monokai,
  Tokyo Night...), automatic Windows Terminal scheme import, live preview in Settings
- Session reconnect for local/SSH/serial: disconnect overlay + strikethrough tab label,
  press Enter to respawn the session in place
- Tab drag reorder via SortableJS with 150ms animation
- OSC 9;4 progress bar on tabs (normal/error/warning/indeterminate)
- Toast notification system; all user-facing errors unified through it
- Terminal size hint overlay (centered, terminal font stack)
- Demo TTY (debug builds): animated TUI + OSC 9;4 demo for testing

Fixes

- Serial loopback latency: single-owner I/O pump thread replaces concurrent handle I/O
  (Windows serializes ReadFile/WriteFile on synchronous handles, stalling writes ~100ms)
- Dragged tab disappearing when the mouse was released outside the window
- Tab click dead zones: window-drag swallowing clicks after pointer jitter; horizontal
  scrollbar strip overlaying the bottom pixels of tabs
- SSH config Host * wildcard leaking as a regular host when not the last block
- Hysteresis could return 0 columns on tiny containers (degenerate grid)
- ConPTY never signals EOF on child exit: watchdog thread now detects session death,
  enabling disconnect detection and reconnect

Improvements

- Rust backend split from one 1300-line file into 12 focused modules with colocated tests
- Three-layer test framework: 37 Rust + 74 Vitest unit/DOM cases + 8 tauri-driver E2E
  cases driving the real app window (docs/testing.md)
- Dead code removal (pty_write command, orphaned modules, unused dependencies)
- E2E pitfalls documented as a reusable pi skill (.pi/skills/tauri-e2e-testing)

## v0.1.5

Fixes

- Fix horizontal scroll drift: overflow-y:scroll on xterm viewport implicitly forces overflow-x:auto,
  causing accessibility tree row elements to trigger unwanted horizontal scrollLeft that clips
  terminal content on the left side
- Fix IME candidate window position drift: align-content:center created a vertical offset between
  JavaScript-computed cursor coordinates and actual visual grid position, causing the IME composition
  window to appear above the real cursor. Switched to align-content:end (bottom-aligned grid) matching
  VS Code's approach

## v0.1.4

New Features

- Font management system with built-in & system font picker, live xterm preview, drag-free reorder
- Nerd Font built-in typefaces (DroidSansMono NF, UbuntuMono NF)
- Noto Sans SC/JP/KR as default CJK fallback fonts for pan-CJK coverage
- SSH config editor in Settings: host visibility toggles, expand details, edit, save, clear known hosts
- Settings lazy-loading via dynamic import for faster startup (~20KB smaller main bundle)
- Window title updates from terminal (onTitleChange)
- Korean and Japanese preview samples in font picker

Fixes

- Fix first-tab wide character spacing caused by web font loading race
- Fix Reset All / Revert not syncing in-memory font stack
- Fix terminal not auto-resizing after font changes in settings

Improvements

- Four-panel settings layout (General, Appearance, Profile, SSH)
- Preview terminal with scrollback buffer and custom scrollbar
- Profile visibility toggles for both WT profiles and SSH hosts
- README icon and CI badge

## v0.1.3

New Features

- Three-tab settings layout — General, Appearance, and Profile panels with sidebar navigation
- Renderer selector — Switch between WebGL and Canvas rendering backend
- Scrollback buffer size — Configurable scrollback lines (default 20,000)
- Paste options — Multi-line paste warning and whitespace trimming
- Tab width mode — Equal (uniform width) or Adaptive (fit title text)
- Copy as HTML — Copy terminal selection with terminal-themed HTML formatting
- Open in New Window — Launch a new app window from context menus and command palette
- Azure profile support — Azure Cloud Shell profiles resolved via wt.exe
- Pre-defined context menus — Menus built once with event delegation instead of rebuild per click

Fixes

- Hidden profiles now remain visible in settings panel (can be re-enabled)
- Terminal bell positioned correctly in Terminal section
- Config file properly deleted on reset instead of writing empty object
- Imported profiles show command text and visual separation

Improvements

- Hysteresis-based terminal fit algorithm (avoids resize oscillation)
- Custom scrollbar overlay (4px, expands on hover)
- Bottom-aligned xterm grid
- Tab bar height reduced to 32px
- Zero vite build warnings
