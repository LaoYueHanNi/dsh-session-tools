# DR: 基于 DSH 0.3.0-rc.5 的跨会话能力增强与前端体验扩展

Status: implemented

## Problem

将本插件从 DSH `0.3.0-rc.1` 演进对齐到 `0.3.0-rc.5` 时，源码对比暴露出三类明显缺口与高价值机会：

1. **Host 侧兼容性与元数据缺口**：
   - `0.3.0-rc.5` 的 `ToolDefinition.host` 缺省代表「仅允许在本地执行环境运行」，在 SSH 等非本地执行环境会话下直接以 `HOST_UNSUPPORTED` 拒绝；本插件六个跨会话工具并不依赖特定执行机，却未标注 `host: 'independent'`。
   - 上游内置预设名册已包含第 5 个内置预设 `chat`（「聊天模式 / Chat mode」），而 `BUILT_IN_PRESET_COPY` 仅覆盖四预设，导致 `session_presets` 返回裸 id 且口语无法匹配「聊天模式」。
   - 冷会话投影缓存 `getProjectionsFromCache()` 默认不读取低格式版本记录，升级过渡期的旧会话易丢标题；且 `getProjections()` 对停止单元返回 `{ error }` 对象。
2. **工具流程效率瓶颈**：
   - `session_list` 仅按 `sessionQuery.listSessions()` 原序返回 `createdAt`，缺少最新活跃时间 `updatedAt` 排序、目标实时 `running` 状态、当前 `agentPreset` 与所属 `workspaceId`，模型难以判断「最近聊过哪个会话」以及「该 `queue` 还是 `steer`」。
   - 用户常希望带着当前上下文分叉一个新会话去并行探索，但 `session_create` 只能从空白上下文起步，迫使模型手动复述历史。
3. **前端交互与「已知限制」可彻底突破**：
   - 此前已发送用户气泡中的 `[目标会话：<id>]` 只能退化为纯文本；`0.3.0` 新增 `uiConversation.userText` 与 `conversation.user.text.node` 槽位，可在不替换整条用户消息渲染器的前提下将其渲染为可点击内联 Chip。
   - `/session-msg` 弹窗此前将所有会话平铺展示；`0.3.0` 的 `popupSelect` 原生支持 `group` 吸顶分组与 `badge` 角标。
   - 侧边栏会话右键菜单（`contextMenus` 的 `target: 'session'`）、消息划词浮动栏（`conversation.chat.selection-actions`）以及右侧 Session 面板活动追踪（`sessionPanelActivities`）均已稳定可用，可提供更自然的多入口交互与交接状态总览。

## Decision

> [!NOTE]
> 本决策第 1 条中“保留 `engines.dsh: ">=0.2.2-rc.5"` 及 `0.2.x` 回退”以及 `devDependencies` 锁定 `0.3.0-rc.5` 的部分，已于 2026-12-27 由 [DR: 升级至 DSH 0.4.0-rc.1 基线、废弃 0.2.x 并修复入站折叠卡片 DOM 样式](./2026-12-27-dsh-0-4-rc1-baseline-and-incoming-card-css.md) 取代。其余 Host 能力与客户端扩展继续生效。

1. **升级 `devDependencies` 至 DSH `0.3.0-rc.5`（历史阶段；当前基线为 `0.4.0-rc.1`，`engines.dsh: ">=0.3.0-rc.1"`）**：所有新增前端服务通过可选 `ctx.inject(...)` 与运行时能力探测挂载，精简 profile 或未提供对应扩展的宿主静默跳过，不阻塞插件激活。
2. **Host 侧四项修复与增强（[src/index.ts](../../../src/index.ts)）**：
   - 六个工具全部显式声明 `host: 'independent'`。
   - `BUILT_IN_PRESET_COPY` 补齐 `chat`（`聊天模式` / `Chat mode` 及官方中文描述）。
   - 投影元数据读取升级为 `projectedSessionInfo`：在线读 `getProjections` + `sessionQuery.getListMetadata`（并过滤 `{ error }`）；冷会话先读当前格式缓存（含 `sessionListMetadata`、`agentPreset`），未命中再以 `{ acceptLowerFormatVersion: true }` 回退读取标题，最后保留 0.2.x `sessionProjectionCache` 兜底。
   - `session_list` 新增可选 `workspace`（按 id/标题/路径/尾段筛选，支持 `workspace.getSessionHeaders()` 快速路径）与 `includeArchived`（默认 `true`），输出新增 `updatedAt`、`running`（`agent.status === 'running'`）、`agentPreset`、`workspaceId`；只要宿主提供任意活跃时间戳即按 `updatedAt` 倒序排列，否则保持原序兼容旧宿主。
   - `session_create` 新增可选 `forkFrom`（`"self"` 或目标会话 id/标题）与 `forkAtSeq`（默认交由 `sessionController.fork` 切在最新完整回合边界），与 `cwd`/`agentPreset` 互斥校验，拒绝分叉子代理与已归档会话，后续无缝复用模型选择、重命名、首条任务信封投递与回执机制，输出附带 `forkedFrom`。
3. **Client 侧五项体验扩展（[src/client/index.ts](../../../src/client/index.ts)、[src/client/extensions.tsx](../../../src/client/extensions.tsx)、[src/client/handoff-cards.tsx](../../../src/client/handoff-cards.tsx)）**：
   - **已发消息气泡内联 Chip**：注册 `targetSessionUserTextRule`（匹配中英文目标标记）与 `conversation.user.text.node` 渲染器 `TargetSessionChip`，实时显示最新会话标题并支持点击直达。
   - **`/session-msg` 分组与角标**：在存在 `workspaces.list.items` 时按工作区吸顶分组（当前工作区置顶，未归属归入「其他会话」），对 `running === true` 的会话添加「运行中 / Running」角标。
   - **侧边栏会话右键菜单**：注册 `contextMenus`（`target: 'session'`），通过 `sessions.list` 的 `retainedBy.mainView` 识别当前主会话，一键将目标会话 Chip 插入当前主会话输入框；对自身、归档、子代理、侧边对话、空白会话以及受 `hideInPresets` 隐藏的主会话不显示。
   - **划词浮动栏转发**：注册 `conversation.chat.selection-actions`，点击后先以 `input.insertQuote(text)`（不支持时回退 Markdown 引用文本）写入选区，再经 `commandUi.popupFor(scope).open('session-msg', ...)` 弹出原生会话选择器；被隐藏预设或侧边/子代理会话自动隐藏。
   - **右侧 Session 面板交接活动**：注册 `sessionPanelActivities`（`id: 'session-handoffs'`），从本会话已有聊天的 `tool-result` 聚合并去重发出的 `session_send` / `session_create` / `forkedFrom` 目标，结合本就已同步的 `sessions.list` 快照展示目标标题、实时 `running`/`done` 状态与一键跳转；**严守单向投递契约，绝不读取目标会话消息内容或发起额外 Host 轮询**。同时在回合末回执卡片中为分叉创建展示专属文案。

## Alternatives considered

- **新增第 7 个独立工具 `session_fork` 而非复用 `session_create.forkFrom`** —— 输在会膨胀模型工具表并重复声明模型路由、标题、首条任务信封、`reply`、`setup_failed` 恢复、预设门禁与前端回执协议；分叉本质上是「带历史起点创建新会话并派发首条任务」，作为 `session_create` 的互斥可选参数最紧凑且复用完整链路。
- **直接从 `@deepseek-ai/dsh-client-ui-primitives` 运行时导入 `ReferenceChip` / `UserTextRun` 渲染气泡 Chip** —— 输在 `0.2.x` 宿主的冻结平台模块表不含 `0.3.0` 新增组件，运行时导入会导致旧宿主加载失败；使用纯 React + 宿主 CSS 变量渲染内联 Chip 既视觉一致又零跨版本加载风险。
- **在顶层 `export const inject` 中强制声明 `contextMenus` 与 `sessionPanelActivities`** —— 输在精简 Web profile 或旧版宿主缺少这些服务时会直接阻止整个插件激活；通过可选 `ctx.inject([...])` 按需挂载可保持优雅降级。
- **让 `session_list` 无条件按 `createdAt` 降序重排** —— 输在 `0.2.x` 宿主与不提供 `lastPromptAt` 的环境已有稳定的默认顺序契约；仅当存在真实 `lastPromptAt` 活跃时间戳时按 `updatedAt` 倒序，既对齐 `0.3.0-rc.5` 侧边栏体验又保持旧环境行为不变。

## Consequences

- **所得**：修复 SSH 远程执行环境下工具被拒的兼容性问题，补齐 `chat` 内置预设与低格式冷缓存标题；模型获得最新活跃排序、运行态、工作区筛选与上下文分叉能力；Web 端消除气泡纯文本 Chip 的历史限制，新增工作区分组/运行角标、侧边栏右键菜单、划词转发与 Session 面板交接追踪；客户端所有可选服务访问均严格遵守 Cordis `inject` 边界（弹窗选项与划词转发经注入 `workspaces` 的 `scope` 驱动，右键菜单与面板活动通过 `scope.get(...)` 读取可选的 `workspaces`/`locale`），全套能力通过自动化测试验证（含真实 `0.3.0-rc.5` 宿主契约测试与基于真实 `@deepseek-ai/cordis` `Context` 的 `lib/client.js` VM 沙箱测试）。
- **代价**：客户端代码拆出 [src/client/extensions.tsx](../../../src/client/extensions.tsx)，`lib/client.js` gzip 体积由约 10.3 kB 增至约 15.4 kB；`session_create` 的参数组合校验与测试面有所增加；依赖 `0.3.0` 可选前端接口（`uiConversation.userText`、`commandUi.popupFor`、`retainedBy.mainView`、`sessionPanelActivities`）以结构化类型消费，上游若在 `0.4.0+` 更改签名需随升级同步更新。
