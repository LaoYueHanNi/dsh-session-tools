# 更新日志

本文件记录 `@laoyuehanni/dsh-session-tools` 各版本的用户可见变更，格式遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 与语义化版本规范。发版推送 tag 时，发布流水线会自动提取对应版本段落同步为 GitHub Release 说明。

## [Unreleased]

## [0.1.4] - 2026-12-27

### 新增功能

- **草稿引用自定义图标**：注册 `conversation.input.reference.icon` 扩展，为输入框中的目标会话引用提供专属图标以区分普通只读引用。
- **发布与双版本矩阵基础设施**：补齐根目录 `CHANGELOG.md`、零依赖 `release-notes` 提取脚本、自动同步 GitHub Release 流水线与 DSH `0.3.0-rc.1 + 0.4.0-rc.1` 双版本 CI 矩阵。

### 宿主兼容与问题修复

- **全面适配 DSH `0.4.0-rc.1`（兼容 `0.3.x` 与 `0.4.x` 双版本）**：
  - 优先读取 `defaultEnvironmentId` 环境主目录与附加目录并回退 `workspace.path`，共享目录多工作区场景下直传 `workspaceId` 并以 `sessionIds` 为权威归属；支持 `origin: 'rewind'` 会话正常投递。
  - `dsh.client.inject` 双列新旧命令与输入触发服务包（`@deepseek-ai/dsh-client-commands` / `@deepseek-ai/dsh-client-input-trigger` 及其旧包名）；Session 面板交接追踪补齐已归档与永久删除目标的跳转守卫。
- **修复 `0.4.0-rc.1` 下入站交接折叠卡片 CSS 失效**：适配 `conversation.chat.user.content` 拆入 `data-slot-factory` 嵌套结构，修复折叠态未隐藏原始蓝色用户气泡与展开态未铺满扁平化的问题，并补充双版本 CSS 选择器回归测试。
- **废弃 DSH `0.2.x` 运行时支持（最低宿主提升至 `>= 0.3.0-rc.1`）**：清理 `0.2.x` 旧模型目录与投影缓存回退路径，保留历史会话 `source.kind === 'session-handoff'` 解析兼容；仍在使用 DSH `0.2.x` 的用户请停留在 `0.1.3`。

## [0.1.3] - 2026-12-26

面向 DSH `0.3.0-rc.5` 的能力增强与交互体验升级版本。所有 0.3+ 前端扩展均通过可选注入挂载，在旧版宿主上保持平滑降级。

### 新增功能

- **右侧 Sidebar「会话消息 / Session messages」标签页**：在当前会话的右侧 Sidebar 提供独立标签页（支持从 `+` 引导页或命令面板 `session-tools.messages` 打开，页面刷新后自动恢复）。仅读取当前会话聊天快照与已同步的会话/工作区列表，按时间倒序混排本会话发出与收到的跨会话消息，提供「全部 / 发出 / 收到」计数过滤、对方实时标题与运行/归档状态点、新建 / 分叉 / 回报 / 创建方徽标、多字节安全首句预览、相对时间、长列表分页、缺失/已归档会话不可点降级、DSH `--dsw-alias-*` 深浅色主题适配、窄宽度布局及插件自身图标。
- **上下文分叉（`session_create.forkFrom`）**：支持从当前会话（`"self"`）或指定已有会话分叉上下文（可选 `forkAtSeq` 指定截止序号），自动继承源会话工作区与预设并投递首条任务。
- **多入口快捷派活与气泡内联 Chip**：
  - `/` 菜单「会话消息」按工作区吸顶分组（当前工作区置顶）并标注「运行中」角标。
  - 已发送用户气泡中的 `[目标会话：<id>]` / `[Target session: <id>]` 直接渲染为可点击跳转到目标会话的内联 Chip。
  - 新增侧边栏会话右键「向此会话发消息」与聊天记录划选文字「发给其他会话」入口。
  - 右侧 Session 面板新增「跨会话交接」活动追踪，实时显示发出目标与运行状态。
- **按 Agent 预设隐藏（`hideInPresets`）**：新增可热更新配置项 `hideInPresets`（默认 `['chat']`），在匹配预设下同时屏蔽六个跨会话工具及前端快捷入口。

### 宿主兼容与问题修复

- **Host 侧适配 DSH `0.3.0-rc.5`**：六个工具统一声明 `host: 'independent'`，修复在 SSH 等远程执行环境会话中被拒的问题；`session_presets` 补齐内置 `chat` 预设双语名称；`session_list` 新增 `workspace` / `includeArchived` 筛选并输出 `updatedAt`（按最新活跃时间倒序）、`running`、`agentPreset`、`workspaceId`；冷会话投影缓存支持低格式版本回退读取。
- **客户端稳定性与严格注入边界**：严格遵守 Cordis `inject` 边界访问可选服务，修复弹窗与可选扩展未声明服务时的运行时报错，并确保 `useSyncExternalStore` 绑定宿主 store 方法上下文。
- **文档与插件规范同步**：更新中英文 `README`、`docs/DETAIL` 与高清截图，明确「插件只做会话交互、不做代理管理与团队协作」的范围边界。

## [0.1.2] - 2026-12-13

DSH `0.3.0-rc.1` 兼容版本，同时保持对 `0.2.2-rc.5` 的向下兼容。

### 宿主兼容与问题修复

- **放宽宿主版本声明**：`engines.dsh` 由 `"0.2.2-rc.5"` 放宽为 `">=0.2.2-rc.5"`，开发依赖升级至 DSH `0.3.0-rc.1`、Cordis `4.2.0` 与 React `19.3`。
- **双代兼容的模型目录读取**：`session_models` 与 `session_create` 优先调用 `ctx.modelController.catalog()`（0.3.0-rc.1+），旧宿主自动回退 `ctx.sessionController.modelCatalog()`。
- **双代兼容的投影标题读取**：在线会话优先调用 `sessionProjections.getProjections()`（回退 `snapshot()`），冷会话优先调用 `sessionProjections.getProjectionsFromCache()`（回退 `sessionProjectionCache.cachedSnapshot()`）。
- **默认过滤侧边对话（`origin: 'side'`）**：在 `session_list` 与前端候选会话选择器中默认过滤 `sidechat` 侧边追问会话，与宿主左侧边栏保持一致。

## [0.1.1] - 2026-11-21

审阅修复与 Web 交接卡片版本。

### 新增功能

- **交接卡片（Web 端）**：发送或创建成功后在回答下方渲染可点击回执卡片直达目标；入站交接消息渲染为可展开的收件卡片（「接收自 …」/「由 … 创建」），收起显示首句预览、展开显示完整正文。
- **PR CI 与宿主版本声明**：新增 `.github/workflows/verify.yml` 并声明 `engines.dsh`。

### 问题修复

- 修复 `session_read` 读取用户正文时按助手消息字段路径取文导致漏读的问题。
- 修复选择器 chip 序列化仅带标题导致同名或重命名后目标丢失的问题，改为序列化 `[目标会话：<sessionId>]`。
- 统一冷热会话走 `sessionController.prompt` 准入并按 `requestId` 去重，区分 `accepted` / `persisted` / `unknown` 状态；修复 `session_create` 失败路径、`cwd` 校验与推理档位预检。
- 候选会话改读宿主目录快照，排除归档、委派与空白草稿并突破原生 50 条上限。

## [0.1.0] - 2026-11-21

首个公开发布版本。

### 新增功能

- **五个跨会话工具**：提供 `session_list`、`session_send`、`session_read`、`session_create` 与 `session_models`，支持单向投递、`reply: true` 回报地址信封与新建会话指定模型路由。
- **`/` 菜单「会话消息」**：支持在输入框光标处插入会话 chip 并在提交时序列化为目标标记，全界面文案支持中英文切换。
- **工程化与发布基础设施**：完成 TypeScript 迁移与 `tsdown` 客户端打包、建立 `docs/decisions/` 决策记录与校验脚本，并配置 GitHub Actions + npm Trusted Publishing（OIDC）自动发布流程。

[Unreleased]: https://github.com/LaoYueHanNi/dsh-session-tools/compare/v0.1.4...HEAD
[0.1.4]: https://github.com/LaoYueHanNi/dsh-session-tools/compare/v0.1.3...v0.1.4
[0.1.3]: https://github.com/LaoYueHanNi/dsh-session-tools/compare/v0.1.2...v0.1.3
[0.1.2]: https://github.com/LaoYueHanNi/dsh-session-tools/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/LaoYueHanNi/dsh-session-tools/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/LaoYueHanNi/dsh-session-tools/releases/tag/v0.1.0
