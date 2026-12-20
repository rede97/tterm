<p align="center">
  <img src="docs/images/tterm-cover.png" width="100%" alt="TTerm：在 Windows 上用命令面板打开本地、SSH 和串口标签，后台是树莓派上运行的 btop" />
</p>

<p align="center">
  <strong>TTerm 是一款轻量的 Windows 终端，把本地 Shell、SSH 和串口放在同一个窗口。</strong><br>
  你可以用中文和 Claude Code 对话，也可以让它直接读写你打开的服务器或设备会话。
</p>

<p align="center">
  <a href="https://github.com/rede97/tterm/releases/latest"><strong>下载 Windows 版 · x64 / ARM64</strong></a><br>
  <a href="README_EN.md">English</a> · <a href="CHANGELOG.md">更新日志</a> · <a href="https://github.com/rede97/tterm/issues">反馈问题</a>
</p>

## 从一个项目目录开始

支持 Windows 10 / 11，需要 [WebView2 运行时](https://developer.microsoft.com/microsoft-edge/webview2/)。在[下载页](https://github.com/rede97/tterm/releases/latest)选择以 `x64-setup.exe`（Intel / AMD）或 `arm64-setup.exe`（Windows on Arm）结尾的安装包。

在资源管理器里右键项目文件夹，选 **Open in TTerm**。按 <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>P</kbd>，输入 `new`，就能看到三种常用入口：

| 命令 | 用法 |
| --- | --- |
| **New Local Tab** | 选择 Windows Terminal 中已有的配置或自定义 Shell。 |
| **New SSH Tab** | 从 `~/.ssh/config` 选主机。临时连接用 **New SSH Temporary Tab**，输入 `user@host` 即可。 |
| **New Serial Tab** | 选择 COM 口，在 Quick Panel 里调波特率，或切换到 **Log** 看日志、**AT** 发指令。 |

按 <kbd>Ctrl</kbd> + <kbd>P</kbd> 输入几个字母，跳到已打开的标签。只在最近两个会话间来回切，按 <kbd>Ctrl</kbd> + <kbd>Tab</kbd>。

## 在全屏 TUI 里输入中文

有些命令行程序会隐藏系统光标，自己画一个输入框。你在底部打拼音，候选词却可能出现在上一条输出旁边。TTerm 会尝试找到程序画出的光标，把正在拼写的文字和候选窗口放回输入位置。

在 **Settings → General → IME behavior** 里，选 **Auto-detect** 跟随光标，或选 **Pinned** 固定在窗口左下角。选 **Off** 则使用 xterm.js 原有的输入法行为。日文和韩文输入也可以用这三种模式。

<details>
<summary>看演示：调整字体顺序，在 Pi 工作时用微软拼音输入中文（11 秒）</summary>

![在字体选择器中调整字体顺序，切回 Pi，在底部输入框中使用拼音](docs/images/agent.gif)

</details>

## 给终端里的工具多一点空间

按 <kbd>Shift</kbd> + <kbd>F11</kbd> 进入禅模式，隐藏标签栏但保留 Windows 任务栏；按 <kbd>F11</kbd> 切到全屏。除了内置配色和等宽字体，你还可以优先使用系统里的 Nerd Font。支持 SIXEL、iTerm2 或 Kitty 图像协议的命令行工具可以直接在终端里显示图片。

## 把正在看的会话交给本机 Agent

假设板子刚从串口吐出一段启动日志。你可以直接把这个标签分享给本机的 Codex 或 Claude Code，让它读历史、检查回显，再发一条诊断命令。板子上不用安装 Agent，SSH 主机也一样。

右键标签 → **Share with AI**，把复制的链接交给能访问本机地址的 Agent。它能读取字符、光标位置和滚动历史，输入的命令和设备回显也会出现在你的窗口里。结束时右键选择 **Stop Sharing**。

> **分享链接有读写权限。** 持有链接且能访问本机 `127.0.0.1` 的进程可以向该会话发送按键，也可以更改串口参数或管理 SSH 转发。只交给可信的工具，不要贴到公开聊天或 Issue。详见[会话分享协议](docs/ai-session-sharing.md)。

<details>
<summary>看演示：切换到 AT 模式，让 Agent 操作真实串口（23 秒）</summary>

![在 Quick Panel 中选择 AT 配置，开启分享并查看设备回复](docs/images/share.gif)

</details>

## 不断开 SSH，也能加端口转发

已经登录服务器，才发现要看远端的开发页面？在当前 SSH 标签打开 **Quick Panel**，添加本地转发，把 `localhost:8080` 接到远端 `127.0.0.1:3000`。用完删掉这条转发，Shell 继续运行。

[内置 SSH 客户端](docs/ssh-client.md)也支持远程转发、动态 SOCKS5 代理和公钥安装。需要系统 OpenSSH 时，可以在 **Settings → SSH** 切换。

<details>
<summary>看演示：从树莓派切到 Ubuntu，添加远程端口转发（13 秒）</summary>

![使用标签搜索和命令面板切换主机，再为当前 SSH 会话添加远程转发](docs/images/hero.gif)

</details>

## 路线图

今天可以把 TTerm 收到托盘，让会话继续运行。只要后端和会话还在，界面短暂断线后也可以重新接入。**下列功能尚未发布。**

- **分离与重连。** 计划用 [ReConsole](https://github.com/rede97/ReConsole) 作为本地会话的统一宿主。关闭 TTerm 后，Agent 留在原进程里继续工作；再次打开时，通过本机命名管道接回当前屏幕和输入，不重新执行启动命令。
- **手机接管。** 希望离开电脑后也能查看任务进度，在 Agent 等待确认时回复。先解决设备认证、授权范围和撤销，再提供远程控制。当前的本机分享链接不是远程入口。

## 开发与贡献

TTerm 使用 Tauri 2、Rust 和 xterm.js。在 Windows 上准备好 [Tauri 构建环境](https://v2.tauri.app/start/prerequisites/)、Node.js 和 Bun，然后在仓库根目录运行：

```sh
bun install
bun run tauri dev
```

[开发与测试](docs/testing.md) · [串口设计](docs/serial-design.md) · [贡献代码](https://github.com/rede97/tterm/pulls) · [MIT 许可](LICENSE) · [第三方声明](NOTICE.md)
