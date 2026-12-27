# DR: DSH 0.4.0-alpha.2 双版本核心兼容适配与草稿引用图标

Status: implemented

## Problem

DSH `0.4.0-alpha.2`（含 `0.4.0-alpha.1` 变更）引入了三处直接影响本插件的破坏性/边界变化，以及一项零兼容代价的高价值客户端扩展点（完整排查背景见 [DR: DSH 0.4.0-alpha.2 兼容性冲突排查、适配清单与可跟进特性规划](../proposed/2026-12-26-dsh-0-4-alpha2-compat-and-followup.md)）：

1. **Host 工作区环境模型移除 `Workspace.path`**：`@deepseek-ai/dsh-workspace` 改为每个工作区通过 `defaultEnvironmentId` 指向有序目录环境（`ctx.workspaceRegistry.environments.mainDirectory(id)` 与 `resources`），且允许多个工作区共享同一主目录。原有代码直接读取 `workspace.path`，在 `0.4.0` 下会丢失全部已注册工作区的口语目录解析与工作区路径筛选，且共享目录多工作区时 `registry.create(cwd)` 只会返回注册表首个工作区。
2. **Client `commandUi` / `inputTriggers` 拆包**：`@deepseek-ai/dsh-client-commands` 与 `@deepseek-ai/dsh-client-input-trigger` 从各自 `ui-*` 包中拆出；[package.json](../../../package.json) 的 `dsh.client.inject` 此前仅声明旧包名。
3. **永久删除与已归档会话的 Session 面板残链**：[src/client/extensions.tsx](../../../src/client/extensions.tsx) 的 `buildPanelActivityItems()` 未过滤已永久删除（`sessions.list` 就绪后缺失）或已归档目标，仍为其生成可点击的 `goto` 动作。
4. **草稿引用图标区分度**：`0.4.0-alpha.2` 新增 `conversation.input.reference.icon` 槽位，允许输入框内的 `[目标会话]` Chip 展示插件专属图标，与普通只读 `@会话引用` 区分开来。

与此同时，本插件仍面向 `0.3.x` / `0.2.2-rc.5+` 正式用户发布，不宜在 alpha 阶段直接将 `devDependencies` 升至 `0.4.0-alpha.2` 或放弃旧版本兼容。

## Decision

> [!NOTE]
> 本决策中保持 `devDependencies` 锁定 `0.3.0-rc.5`、`engines.dsh: ">=0.2.2-rc.5"` 以及“等待 `0.4.0` 稳定期再升级基线”的部分，已于 2026-12-27 由 [DR: 升级至 DSH 0.4.0-rc.1 基线、废弃 0.2.x 并修复入站折叠卡片 DOM 样式](./2026-12-27-dsh-0-4-rc1-baseline-and-incoming-card-css.md) 取代。工作区环境双版本兼容、`dsh.client.inject` 双列包名、删除/归档守卫及草稿引用自定义图标继续生效。

在落地一轮无破坏性的 `0.3.x + 0.4.x` 双版本兼容适配时，保留核心兼容与客户端扩展：

1. **Host 工作区环境双版本适配（[src/index.ts](../../../src/index.ts)）**：
   - 新增 `workspaceMainDirectory(registry, workspace)` 与 `workspaceDirectories(registry, workspace)`：优先读取 `registry.environments.mainDirectory(workspace.defaultEnvironmentId)` 与 `environments.get(id).resources` 中的全部 `{ kind: 'dir', path }`，缺失时回退到 `0.2.x`/`0.3.x` 的 `workspace.path`。
   - `knownDirectories()`、`matchWorkspaces()` 与 `collectSessions()` 统一改经上述辅助函数读取，覆盖主目录与附加目录资源。
   - `sessionWorkspaceIndex()` 保持 `workspace.sessionIds` 为第一权威；路径反查仅在该目录唯一归属一个工作区时建立映射，避免 `0.4.0` 共享目录多工作区场景下误归属无主会话。
   - `resolveCreateDirectory()` 返回 `{ cwd, workspaceId? }`：当口语参数唯一命中 `0.4.0+` 环境型工作区（按标题或附加目录）时，直接透传该工作区的 `workspaceId`（并将 `cwd` 设为工作区主目录，与 `sessionController.create({ workspaceId })` 语义一致），跳过 `registry.create(cwd)`，避免共享目录多工作区坍缩到首个工作区；旧版无 `environments` 的工作区注册表仍沿用 `registry.create(cwd)` 路径。
2. **Client `dsh.client.inject` 双列新旧包名（[package.json](../../../package.json)）**：
   - 在 `dsh.client.inject` 中补充 `@deepseek-ai/dsh-client-commands` 与 `@deepseek-ai/dsh-client-input-trigger`，并保留原有的 `@deepseek-ai/dsh-client-ui-commands` 与 `@deepseek-ai/dsh-client-ui-input-trigger`（`dsh-client-modules` 会安全跳过不在当前启动图中的包名，因此 `0.2.x`/`0.3.x`/`0.4.0` 均可正常解析）。
3. **Session 面板活动追踪补齐删除/归档守卫（[src/client/extensions.tsx](../../../src/client/extensions.tsx)）**：
   - `buildPanelActivityItems()` 接收可选 `workspacesList`，当 `sessions.list` 为 `ready` 且目标会话缺失（永久删除）或位于 `archivedSessionIds` 时，省略 `action: { kind: 'goto' }` 并将运行态归一为 `'done'`；`sameActivityItems()` 同步比对 `action` 有无，并在 `observe().subscribe()` 中经 `typed.get('workspaces')` 可选订阅 `workspaces.list` 以即时响应归档变更。
4. **注册草稿引用自定义图标（[src/client/extensions.tsx](../../../src/client/extensions.tsx)）**：
   - 通过 `slots.inject('conversation.input.reference.icon', ...)` 为 `key: 'session-tool-target'` 注册 `DraftTargetReferenceIcon`（复用 `host.icon` 并遵循传入的 `size` / `className`）。在 `0.4.0-alpha.2+` 输入框中生效，在未声明该槽位的旧宿主上自动回退到 `appearance: 'session'`。
5. **契约回归测试（[tests/host-contracts.mjs](../../../tests/host-contracts.mjs)、[tests/client-extensions.mjs](../../../tests/client-extensions.mjs)）**：
   - 补齐无 `workspace.path` 的 `0.4.0` 环境型工作区（多目录资源、共享目录多工作区区分、`origin: 'rewind'`）Host 契约测试，以及草稿引用图标、归档/永久删除后 `goto` 剥离与 `dsh.client.inject` 清单校验的客户端测试。

## Alternatives considered

- **直接将 `devDependencies` 升级到 `0.4.0-alpha.2` 并移除 `workspace.path` 回退** —— 输在 `0.4.0` 仍处 alpha 期、稳定用户仍在 `0.3.x`，且单包双版本结构化适配的代码成本极低。
- **本轮同时自建选择浮层替代 `commandUi.popupFor(scope).open()`** —— 输在 `0.4.0-alpha.2` 运行时仍保留 `open()`，且上游在 RC 前仍可能公开标准拉起接口；暂留到 [提案记录](../proposed/2026-12-26-dsh-0-4-alpha2-compat-and-followup.md) 观察，避免提前返工。
- **草稿引用图标改用彩色双气泡 SVG（`PluginSessionMessagesIcon`）而非 `host.icon`** —— 输在 DSH 输入框 `ReferenceChip` 的官方图标（文件、目录、会话）均为 14px `currentColor` 单色线稿，复用 `host.icon` 可同时与 `/session-msg`、已发气泡内联 Chip 和明暗主题保持视觉一致。

## Consequences

- 代价：[src/index.ts](../../../src/index.ts) 需在 `0.3.x` 退场前同时维护 `environments` 与 `workspace.path` 两套读取路径。
- 换来：在零破坏性、零新增运行时依赖的前提下提前消除 `0.4.0` 下工作区目录解析断裂、客户端拆包顺序与永久删除死链问题，并同步带来输入框目标 Chip 自定义图标与 `0.3.x` 下已归档目标的面板体验修复。
