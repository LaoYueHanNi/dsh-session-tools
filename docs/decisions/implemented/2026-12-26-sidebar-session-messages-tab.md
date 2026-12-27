# DR: 在右侧 Sidebar 新增单会话「会话消息」标签页

Status: implemented

## Problem

跨会话消息发出与收到散落在当前会话的对话流里：用户要回看「我给谁发过什么、谁给我回报了什么」，只能不断向上翻聊天记录。既有的「Session 面板交接追踪」（`sessionPanelActivities`）只按目标聚合发出状态，不展示收到的消息、正文首句预览与完整时间线。

同时必须守住两道底线：范围仅限当前会话（见 [DR: 插件只做会话交互，不做代理管理与团队协作](./2026-12-26-scope-pure-session-interaction.md)），以及单向投递契约——绝不读取或轮询其它会话，且在缺少 `sidebarRightTabs` 的旧版宿主上必须无感降级。

## Decision

在独立客户端模块 [src/client/sidebar-messages.tsx](../../../src/client/sidebar-messages.tsx) 实现右侧 Sidebar 标签页（`id: '@laoyuehanni/dsh-session-tools'`、`kind: 'session-messages'`、`priority: 'extension'`），并在 [src/client/index.ts](../../../src/client/index.ts) 中最小接入词典与注册调用：

1. **纯本地只读数据来源（严守单向投递契约）**：
   - **发出**：从当前会话 `ChatSnapshot` 的已受理 `session_send` / `session_create` 工具结果（含 PTC 递归 `subCalls`）提取目标会话 ID、标题兜底、创建/分叉标记与时间戳，并从成对调用的 `args`（`PartialArguments.textPrefix` / `text`）或 `call.argsRaw` 读取发出正文首句预览；失败或 `status !== 'accepted'` 的调用不计入。
   - **收到**：从同一份 `ChatSnapshot` 识别 `user` 与 `steering` 节点中 `source.rpcId` 匹配 `isHandoffRequest`（以及历史 `source.kind === 'session-handoff'`）的入站消息，解析 `[来自会话「标题」(id)]` 信封取得完整 `senderId` 与发送方标题，剥离尾部 `[回报方式：…]` 脚标后提取首句预览。
   - **混排与关系标记**：按本会话统一事件序号 `seq` 倒序混排。发出侧区分「新建 / New」与「分叉 / Forked」（tooltip 补充区分从当前会话还是第三方会话分叉）；收到侧区分 `session-create:`（「创建方 / Creator」）与「回报 / Reply」（当本会话此前存在更小 `seq` 发往同一对方会话的记录时自动判定为回报）。
   - **实时状态与边界**：对方实时标题、运行态与归档态全部来自浏览器已同步的 `sessions.list` 与可选 `workspaces.list`。对方已不在会话列表时直接显示其 `sessionId`（等宽弱化样式）且渲染为不可点击项、不抛错；已归档会话保留实时标题、灰点与已归档状态且同样保持不可点击（DSH Web 不允许在主视图直接打开已归档会话，需先取消归档），避免误点跳回空白页。
2. **入口与重载恢复**：
   - 在 `sidebarRightTabs.register` 中声明 `guide` 入口胶囊（`order: 40`），用户可通过右侧 Sidebar 标签栏 `+` 直接打开。
   - 当宿主提供 `shortcuts` 与 `sidebarRight` 时，可选注册命令 `session-tools.messages`（`defaults: {}`，零热键冲突，受 `hideInPresets` 门禁约束），支持从命令面板打开或由用户自定义快捷键。
   - 作为标准 `page` 类型（`sidebar://session-messages`），打开后由 DSH 右侧栏持久化机制自动随会话保存，页面重载后直接恢复并基于当前会话快照重建，无需插件自建存储。
   - 保留既有 `sessionPanelActivities`（Session 面板跨会话交接），两者职责互补、互不替代。
3. **图标、主题与性能**：
   - 标签标题（`sidebar.right.pane.tab.title`）、Guide 胶囊与空状态统一使用本插件自身图标（源自根目录 [icon.svg](../../../icon.svg)），并通过 `React.useId()` 隔离 `<linearGradient>` ID 避免同页多实例冲突。
   - 样式全部基于 DSH `--dsw-alias-*` 主题变量与 `@container (max-width: 240px)` 窄宽度适配，支持 `:focus-visible`、列表上下方向键导航与 `prefers-reduced-motion`。
   - 预览截断基于 `Intl.Segmenter`（`sentence` + `grapheme`，无则回退 `Array.from`），保证 CJK、Emoji 代理对与 ZWJ 组合字符不被截断撕裂。
   - 原始节点解析结果按 `snapshot.nodes.values()` 数组引用做 `WeakMap` 缓存，使 `sessions.list` 高频心跳不重复扫描聊天节点；超过 100 条记录时默认首屏渲染 100 条并提供增量「加载更多」。
4. **互斥双宿主适配与严格降级（`betterSidebar` 优先，原生 `sidebarRightTabs` 兜底）**：
   - 参考同系列插件 `dsh-token-usage` 的双宿主适配模式，对可选第三方 `ctx.betterSidebar` 采用纯结构化类型探针（零运行时依赖 `dsh-better-sidebar`）与 `queueMicrotask` 初始化兜底，并在检测到 `betterSidebar` 时严格卸载原生 `sidebarRightTabs` + `slots` 注册，改以 `betterSidebar.registerTab` 注册单实例标签页（`id: 'dsh-session-tools:messages'`、`nativeKind: 'session-messages'`、`order: 40`、`single: true`）。
   - `nativeKind: 'session-messages'` 保证与原生 `sidebar://session-messages` 持久化地址无缝兼容，同时纳入 `dsh-better-sidebar` 的设置页开关、排序与底部工作台管理；当 `betterSidebar` 未安装或卸载时自动回退激活原生 `sidebarRightTabs` + `slots`，快捷键 `session-tools.messages` 同步按当前活跃宿主路由至 `betterSidebar.openTab` 或 `sidebarRight.openTabFromTarget`。
   - 监听客户端 `locale` 首次就绪通知：若桌面端异步 `locale` 晚于 `betterSidebar.registerTab` 到达，自动刷新一次描述符注册以驱动 `NativeGuide` 立刻重绘本地化标题。
   - 所有右侧栏注册均经可选 `ctx.inject(...)` 挂载，未声明在数组中的可选服务（`uiWorkspace`、`workspaces`、`locale`、`uiSession`）统一经 `scope.get(...)` 读取；旧版宿主无 `sidebarRightTabs` 与 `betterSidebar` 时插件其余能力正常激活。

## Alternatives considered

- **用右侧 Sidebar「会话消息」标签页替换既有 `sessionPanelActivities`** —— 输在两者心智不同：Session 面板在紧凑空间里只展示“我派出去的活有没有跑完”，而右侧 Sidebar 标签页展示“本会话发出与收到的完整双向消息流与预览”，保留两者互不打扰。
- **在 Host 侧新增 RPC 接口聚合全量跨会话消息** —— 输在违背单向投递契约与范围边界，且会引入额外服务端维护面与冷会话扫描开销；纯从当前会话已加载快照投影零网络成本且天然满足范围约束。
- **为 `session-tools.messages` 绑定默认快捷键或劫持回执卡片点击打开标签页** —— 输在默认热键极易与宿主或其他插件冲突（DSH `shortcuts.register` 会直接抛错），而回执卡片与气泡 Chip 已有「直达对方会话」的稳定心智；采用 Guide 胶囊 + 零默认键命令面板入口最克制无冲突。
- **直接使用 `icon.svg` 写死的渐变 ID 或通过 `<img>` 外链加载** —— 输在写死 ID 在标签栏与空状态同时挂载时会发生 DOM `<defs>` 冲突导致变色，而相对资源 URL 在打包后的单文件 `lib/client.js` 中不可靠；内联几何路径配合 `useId()` 既与 `icon.svg` 一致又零外部请求。

## Consequences

- 代价：`lib/client.js` 未压缩体积由约 52.8 kB 增至约 97.4 kB（gzip 由约 15.4 kB 增至约 27.4 kB）；由于数据完全源自当前会话的已加载 `ChatSnapshot`，早于加载窗口或被截断未携带 `args` 的极老发出记录可能没有正文预览，仅展示对方会话与时间。
- 换来：用户无需翻找聊天记录即可在右侧 Sidebar 集中查看当前会话的全部发出与收到消息、实时状态、方向过滤与一键跳转；完全遵守单向投递与范围约束，旧版 DSH 宿主零风险降级，并配有覆盖真实 Cordis 注入边界、混排/回报判定、多字节截断、缺失/归档会话与长列表分页的自动化测试（[tests/sidebar-messages.mjs](../../../tests/sidebar-messages.mjs)）。
