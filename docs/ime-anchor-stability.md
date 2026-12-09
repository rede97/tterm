# IME 候选窗锚定稳定性：高频重绘下的跳变问题

> 状态：问题确认 + beta 修复（v2.2.5-beta.1）。**真人输入法专项验收与后续计划见 `docs/backlog.md`（IME 节）**——本项未关。
> 关联：`docs/ime-composition.md`（Plan C 总体设计）、`src/util/imefreeze.ts`、`src/util/imebox.ts`。

## 1. 现象

- IME 候选窗在 composition 开始时位置正确，**约一拍后被移动到屏幕左上角（0,0）**；
- 浮动组合镜像（ImeBox）同步消失；
- 间歇出现，**稳定复现条件：在持续高频重绘的 Agent TUI（如 Codex/Claude）中输入中文**；
- 偶发出现 Windows 原生输入框（IME/TSF 回退自绘），但汉字始终能正常进入终端。

普通 shell 不复发：光标可见、buffer 安静、几何稳定。

## 2. 根因（代码级）

OS 候选窗通常跟随 xterm 隐藏 textarea 的 `left/top`，但 Windows 原生拖拽 resize 后，WebView2/TSF 可能继续保留独立的失效 composition 坐标；此时 textarea 与镜像位置正确，候选窗仍会越出应用。当前实现有三条时序脆弱路径：

1. **锚定依赖瞬态几何**（`imefreeze.ts pxPos()`）：
   - `element.clientWidth/clientHeight` 在布局瞬变（resize、面板开合、隐藏 tab）时短暂为 0；
   - `cellDimensions()` 在渲染器重建瞬态可能返回 0 宽高；
   - `imeAnchorCell()` 在重绘中途帧找不到反色假光标（或误选同为反色的 spinner/进度条）。
   三者任一发生，`Math.max(0, …)` 钳制都会把结果算成 `(0,0)`。
2. **200ms re-anchor 把错误位置写实**（`imefreeze.ts` refreshTimer）：
   冻结设计的本意是 compositionstart 锚一次、全程不动（ImeBox 头注 *anti-drift core*）。re-anchor 间隔在安静 tab 无害，在高频重绘 tab 是把瞬态/错误位置定期写进 textarea 的泵——"开始正确、立刻跳走"正是 start 锚对、第一拍 re-anchor 写错。
3. **显示所有权随帧翻转**（`tab.ts refreshImeClasses()`）：
   `ime-mirror-on`（抑制 xterm composition-view 的 CSS class）每次 render 按当时的 `cursorHidden` 重算。Agent TUI 在输入区经常显隐光标 → composition 中途 mirror 与 xterm composition-view 的显示权翻转 → 时而镜像、时而原生框、时而消失。

Windows TSF/IMM32 双栈与 IME 厂商差异是触发面的放大器；**输入链路（textarea → xterm → PTY）始终完好**，所以汉字总能进终端——这是表现层问题，不是系统 bug，也不是输入链路 bug。

## 3. 修复（beta 范围，刻意保守）

1. **几何无效即跳过**：`pxPos()` 在 `clientWidth/clientHeight` 为 0（隐藏 tab、布局瞬变）或 cell 尺寸缺失/为 0 时返回 `null`——compositionstart 冻结与 200ms re-anchor 都跳过该拍，任何路径不再写 `(0,0)`。
2. **显示所有权在 composition 期间锁定**：`refreshImeClasses()` 在本 tab 有进行中的 composition（`imeBox.isComposing`）时不再翻转 `ime-mirror-on`，所有权以 compositionstart 时的判定为准，compositionend 后恢复随帧计算。

明确不做（留给后续版本）——清单与勾选用例见 `docs/backlog.md`：

- 反色扫描置信度（多反色格/扫描失败的锚点保持）；
- `auto` 取消周期 re-anchor；选中 Tab 仅在 resize 后的下一次 render 主动刷新一次，不可信几何使用 Pinned 安全点。
- 远端/多窗口场景的额外回归矩阵。

## 4. 验证

- 单元测试：0 尺寸/缺度量的瞬态拍断言 textarea 不被写 `(0,0)`；composition 期间 `ime-mirror-on` 不翻转；
- 当前基线：相关 Vitest、`bun run test:e2e:ime`（真实 Windows 中文输入，含两种 resize 顺序）。
- **真人 IME 专项测试**（关闭 backlog 项之前必做）：见 `docs/backlog.md` 勾选清单。自动化不能代替 TSF。

## 5. 原生拖拽 resize：TSF 编辑上下文失步

真实 OMP + WeType 复现中，拖拽缩小窗口后，textarea 和 ImeBox 都位于应用内，但候选窗主体到了桌面 `(9,77)`，阴影到了 `(0,57)`。因此这不是 DOM 安全边距可以单独解决的问题。直接从测试进程调用 `SetWindowPos` 移动 WeType 候选窗返回错误 5（Access Denied），不能采用外部强制夹取。

切换 tab 有效的原因不是单纯隐藏或 blur，而是焦点经过了另一个 tab 的 textarea，促使 WebView2/TSF 重建编辑上下文。仅对原 textarea 做 blur/focus、仅隐藏 textarea、仅隐藏整个 terminal-instance 均不能复现该恢复效果。

修复位于 `TerminalTab` 的 resize 去抖回调：

1. resize 停止 300ms 后执行，避免连续拖拽反复重建；
2. 仅在 `imeBox.isComposing === false` 时执行，不打断正在组词的输入；
3. 结束空 composition 并让原 textarea 失焦；
4. 临时插入一个 1px textarea，转移焦点后立即移除；
5. 恢复原终端焦点并刷新 IME 锚点。

真实输入法回归使用 `e2e/specs/ime-release-native.manual.js`，覆盖“OMP 输入 → 鼠标拖拽 resize → 再次输入 → 新建 tab 并切回 → 再次输入”，同时断言 WeType 候选窗主体和阴影均位于应用窗口内。该用例可在 Debug 和 Release 两种配置运行。
