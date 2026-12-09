<p align="center">
  <img src="src/assets/tterm.svg" width="128" alt="TTerm" />
</p>

<h1 align="center">TTerm</h1>

<p align="center">
  <strong>A lightweight Windows terminal redesigned for development in the AI agent era.</strong><br/>
  Local, SSH, and serial sessions switch instantly in one window; Chinese input and agent TUIs work together; cold start under a second.
</p>

<p align="center">
  <a href="https://github.com/rede97/tterm/releases/latest"><strong>Download for Windows</strong></a>
  ·
  <a href="README.md">中文</a>
</p>

<p align="center">
  <a href="https://github.com/rede97/tterm/actions/workflows/ci.yml"><img src="https://github.com/rede97/tterm/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="https://github.com/rede97/tterm/releases/latest"><img src="https://img.shields.io/github/v/release/rede97/tterm" alt="Release" /></a>
  <a href="https://github.com/rede97/tterm/blob/main/LICENSE"><img src="https://img.shields.io/github/license/rede97/tterm" alt="License" /></a>
</p>

<p align="center">
  <img src="docs/images/hero.gif" width="880" alt="Command palette switching SSH, Quick Panel adding a remote forward" />
</p>
<p align="center">
  <b>Multi-session + remote port</b><br/>
  Scene: local and several SSH sessions in one window.<br/>
  Flow: <code>Ctrl+P</code> jump to a live session → <code>Ctrl+Shift+P</code> open another SSH → Quick Panel adds a Remote forward on that session.
</p>

<p align="center">
  <img src="docs/images/agent.gif" width="880" alt="Pin a system Nerd Font, then type Chinese in an agent TUI" />
</p>
<p align="center">
  <b>Agent TUI + Chinese input</b><br/>
  Scene: a local agent fullscreen TUI — Chinese typing plus glyphs that must stay sharp.<br/>
  Flow: font picker pins a system Nerd Font and Apply → <code>Ctrl+P</code> to the agent tab → Pinyin, then Space to commit.
</p>

<p align="center">
  <img src="docs/images/share.gif" width="880" alt="Serial profile set to AT, then Share with AI" />
</p>
<p align="center">
  <b>Live serial + Share with AI</b><br/>
  Scene: a device on serial; a local agent should see and type, with nothing installed on the device.<br/>
  Flow: open the port → Quick Panel Profile = AT → turn on Share → device replies land in the session.
</p>

## Why TTerm

### About 6 MB: light, and fast

Cold start under 1 second, installer about 6 MB.

### Ready out of the box

Bundled themes and monospace fonts; the built-in SSH client connects the hosts already in `~/.ssh/config` right after install, with no extra toolchain. The goal is one terminal for you and your agents, not another traditional terminal with a longer feature list.

### Keyboard-first, VS Code-compatible

Defaults follow VS Code habits (`Ctrl+Shift+P` / `Ctrl+P` / `Ctrl+Tab`), so daily work does not need the mouse; every binding can be changed in Settings → Keyboard.

### Local, SSH, and serial as one workflow

Local shells, SSH, and serial are first-class tabs, each tuned for its scene.

* SSH: config editing, public-key upload, local / remote / dynamic port forwarding
* Serial: live baud changes; profiles switch input and newlines per scene (Linux/Console, AT commands, Log)

### Let AI see the live session

**Share with AI** hands a running session to a local agent as character-level screen state (scroll regions, color, cursor, TUIs)—not a screenshot or OCR. With permission, the agent can type back. The agent runs on your machine; the remote host and device need nothing installed. The share server listens only on `127.0.0.1`. Protocol: [session sharing](docs/ai-session-sharing.md).

### Chinese input (IME)

TTerm rebuilds composition next to the input cell so Chinese (and Japanese / Korean) typing stays stable inside hidden-cursor TUIs. Windows IMEs and TUIs do not fit together natively, and composition text jumping around has been a long-standing pain for Chinese Windows users.

**IME behavior** in Settings → General has three modes: `Auto-detect` puts the IME at the caret the agent draws, `Pinned` fixes it at the window's bottom-left, `Off` follows xterm's own behavior.

## Features

- **Local** — Windows Terminal profiles; shells from a chosen directory; Explorer **Open in TTerm**
- **SSH** — passwords and passphrases typed in the tab; host-key dialog; local / remote / dynamic port forwarding
- **Serial** — auto-discovery (USB VID/PID); direct / echo / line input; flow control and RTS/CTS/DTR/DSR
- **AI session sharing** — character-level screen, keystrokes back with permission; the server listens only on `127.0.0.1`
- **Session recovery** — silent reattach after sleep or a short transport drop
- **Appearance** — bundled themes and fonts; **Modern UI Frosted Glass** (three opacity × three blur steps)
- **Low overhead** — Tauri + xterm.js; terminal bytes stay on a local WebSocket, not IPC

## Who it is for

### People with Unix habits

Not only for Chinese users. Windows has long lacked a solid terminal deeply adapted to Unix CLI/TUI and SSH workflows, and the gap is sharper in the AI agent era.

### Ops and embedded engineers

**Share with AI** on a live SSH or serial session helps remote debug and on-device diagnosis. No AI agent needs to be installed on the remote host.

- Developers who live in `Claude Code`, `Codex`, `Pi`, `Kimi Code`, or `Hermes`
- VS Code keyboard habits, and a terminal that does not need the mouse
- Anyone who talks to agents in Chinese (or Japanese / Korean) and has hit Windows IME / TUI bugs
- Anyone who cares about startup time, memory, and keeping data on-box

## Download

Get the Windows installer (NSIS / MSI) from [Releases](https://github.com/rede97/tterm/releases/latest); it needs Windows 10 / 11 and the WebView2 runtime. An installed copy can check for updates in Settings → General, or check automatically on startup.

## Build from source

```sh
bun install
bun run tauri build
```

Stack: Tauri v2 (Rust) + xterm.js. Development and tests: [docs/testing.md](docs/testing.md).

## License

[MIT](LICENSE)
