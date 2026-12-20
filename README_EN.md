<p align="center">
  <img src="docs/images/tterm-cover.png" width="100%" alt="TTerm for Windows: the command palette over btop on a Raspberry Pi, with local, SSH and serial tab commands" />
</p>

<p align="center">
  <strong>TTerm is a lightweight Windows terminal for local shells, SSH and serial consoles.</strong><br>
  Work across tabs or let a local coding agent read and interact with the session you already have open.
</p>

<p align="center">
  <a href="https://github.com/rede97/tterm/releases/latest"><strong>Download for Windows · x64 / ARM64</strong></a><br>
  <a href="README.md">中文</a> · <a href="CHANGELOG.md">Changelog</a> · <a href="https://github.com/rede97/tterm/issues">Report an issue</a>
</p>

## Start in a project folder

Install the [latest release](https://github.com/rede97/tterm/releases/latest) on Windows 10 or 11 with the [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/). Choose `x64-setup.exe` for Intel or AMD, or `arm64-setup.exe` for Windows on Arm.

Right-click a project folder in File Explorer and choose **Open in TTerm**. Press <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>P</kbd> and type `new` to see your options:

| Command | How it works |
| --- | --- |
| **New Local Tab** | Pick an existing Windows Terminal profile or a custom shell. |
| **New SSH Tab** | Pick a host from `~/.ssh/config`. For a one-off connection, use **New SSH Temporary Tab** and enter `user@host`. |
| **New Serial Tab** | Choose a COM port. Use the Quick Panel to change the baud rate or switch between **Log** for output and **AT** for commands. |

Press <kbd>Ctrl</kbd> + <kbd>P</kbd> and type part of a tab name to jump to it. To switch back and forth between two sessions, use <kbd>Ctrl</kbd> + <kbd>Tab</kbd>.

## Type where the prompt is

Some full-screen terminal apps hide the system cursor and draw their own. When you type Chinese, Japanese or Korean, that can leave the IME candidate window several lines away from your prompt. TTerm looks for the caret the app draws and positions the composition text and candidates next to it.

Under **Settings → General → IME behavior**, choose **Auto-detect** to follow the caret, **Pinned** to keep the IME in the bottom-left corner, or **Off** to use xterm.js’s default behavior.

<details>
<summary>Watch: change font priority and type Chinese with Microsoft Pinyin while Pi is working (11s)</summary>

![Reordering fonts, switching back to Pi and composing Chinese text at the prompt](docs/images/agent.gif)

</details>

## More room for terminal apps

Press <kbd>Shift</kbd> + <kbd>F11</kbd> for Zen Mode to hide the tab bar but keep the Windows taskbar, or <kbd>F11</kbd> for full screen. Choose a bundled color scheme and monospace font, or put an installed Nerd Font first in the font list. Tools that support SIXEL, iTerm2 or Kitty graphics protocols can display images inline.

## Give a local agent access to the tab you’re looking at

A board just printed a boot error over serial. Instead of copying logs, let a local agent such as Codex or Claude Code read the history, check the response and send a diagnostic command. Nothing needs to be installed on the board or the remote SSH host.

Right-click the tab, choose **Share with AI**, and give the copied link to an agent that can reach your machine’s loopback address. It can read the terminal grid, cursor position and scrollback. You see its commands and the device’s responses in the same tab. Choose **Stop Sharing** to revoke access.

> **The link grants read and write access.** A process with the link and access to `127.0.0.1` can send keystrokes to that session, change serial settings or manage SSH forwards. Only share it with trusted tools. Keep it out of public chats and issues. See the [session sharing protocol](docs/ai-session-sharing.md).

<details>
<summary>Watch: switch to the AT profile and let an agent operate a serial device (23s)</summary>

![Selecting the AT profile, enabling sharing and reading replies from the device](docs/images/share.gif)

</details>

## Add an SSH tunnel without reconnecting

Already logged in when you realize you need the remote dev server? Open the **Quick Panel** in that SSH tab and add a local forward from `localhost:8080` to `127.0.0.1:3000` on the server. Remove the forward when you’re done. The shell keeps running.

The [built-in SSH client](docs/ssh-client.md) also supports remote forwarding, dynamic SOCKS5 proxies and public key installation. Switch to system OpenSSH under **Settings → SSH** if you need it.

<details>
<summary>Watch: switch from a Raspberry Pi to Ubuntu and add a remote forward (13s)</summary>

![Finding a running tab, opening an SSH session and adding a remote port forward](docs/images/hero.gif)

</details>

## Roadmap

**Today**, the UI can reconnect after a brief interruption while the TTerm backend and session are still alive. You can park a window in the system tray to keep it running. The following features are planned, not shipped:

- **Detach and reattach.** We plan to use [ReConsole](https://github.com/rede97/ReConsole) as the single backend for local sessions. Quit TTerm while the original agent process keeps working, then reconnect over a local named pipe to restore the screen and resume input without rerunning the command.
- **Mobile access.** Check progress away from your desk and reply when an agent needs a decision. Device authentication, scoped permissions and revocation come first. Today’s local sharing link is not a remote access endpoint.

## Development

TTerm uses Tauri 2, Rust and xterm.js. On Windows, install the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/), Node.js and Bun, then run these commands from the repository root:

```sh
bun install
bun run tauri dev
```

[Development and testing](docs/testing.md) · [Serial design](docs/serial-design.md) · [Pull requests](https://github.com/rede97/tterm/pulls) · [MIT license](LICENSE) · [Third-party notices](NOTICE.md)
