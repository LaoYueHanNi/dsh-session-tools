# DR: 发射跨插件 Cordis 生命周期事件并在省略 `cwd` 时复用调用方所属工作区

Status: implemented

## Problem

在 DSH 0.4+ 多目录工作区与插件生态协同场景（例如工作台类插件自动收编由本插件派生的子会话、构建父子派发拓扑）下，本插件存在两处行为与协作缺口：

1. **省略 `cwd` 时的工作区坍缩**：当调用方会话位于 DSH 0.4+ 的多目录工作区（或共享主目录的多个工作区之一）时，`session_create` 省略 `cwd` 此前只读取 `facts.agent?.session?.header?.cwd` 再调用 `workspaceRegistry.create(cwd)`。在共享主目录场景会错误落入注册表首个工作区，在会话 `cwd` 位于附加目录时则会脱离原多目录工作区新建单目录工作区。
2. **缺乏无耦合的跨插件通知通道**：外部插件若需感知本插件新派生的会话及其父子来源（`fromSessionId -> toSessionId`）或跨会话投递事件，此前只能被动解析用户消息正文中的来源信封字符串，既滞后于会话创建时机，也缺少规范化的 `workspaceId` / `cwd` / `reply` 结构化元数据。

两项补齐都必须继续严守单向投递契约（不引入任何发起方读取或轮询目标会话的路径，见 [DR: 插件只做会话交互，不做代理管理与团队协作](./2026-12-26-scope-pure-session-interaction.md)）和 `0.3.x + 0.4.x` 双版本兼容（见 [DR: DSH 0.4.0-alpha.2 双版本核心兼容适配与草稿引用图标](./2026-12-26-dsh-0-4-alpha2-dual-version-compat.md)）。

## Decision

1. **省略 `cwd` 时复用调用方所属的 0.4 环境型工作区（[src/index.ts](../../../src/index.ts)）**：
   - 扩展 `WorkspaceRegistryLike` 可选 `resolveBySession?(sessionId)`，并新增 `resolveSessionWorkspace(registry, sessionId)`（优先 `resolveBySession`，缺失时遍历 `registry.list()` 匹配 `workspace.sessionIds`）。
   - `session_create` 省略 `cwd` 且 `registry.environments` 可用时，若调用方会话属于一个带 `defaultEnvironmentId` 的工作区，直接透传该 `workspaceId` 给 `sessionController.create({ workspaceId })`（遵循 DSH 0.4 不同时传 `workspaceId` 与 `cwd` 的约束），并同步将返回的 `cwd` 对齐为 `workspaceMainDirectory(registry, callingWorkspace)`，跳过 `registry.create(cwd)`。
   - 显式传入 `cwd` 时完全保留原有路径与口语解析行为；DSH 0.3 或非环境型工作区继续沿用 `header.cwd` + `registry.create(cwd)`。
   - `forkFrom` 分支建完后通过 `resolveSessionWorkspace` 反查新建/来源会话的 `workspaceId` 供事件携带。
2. **发射只读、单向的 Cordis 生命周期事件（[src/index.ts](../../../src/index.ts)）**：
   - 声明并导出 `SessionToolsCreatedEvent` 与 `SessionToolsMessageSentEvent`，通过模块合并向 `@deepseek-ai/cordis` 的 `Events` 注册：
     - `'session-tools/session-created'`：`session_create` 完成建会话与首条消息投递后（存在调用方 `senderId` 时）触发，携带 `{ fromSessionId, toSessionId, title?, workspaceId, cwd, createdAt }`；
     - `'session-tools/message-sent'`：`session_send` 获得 `status === 'accepted'` 回执后（存在调用方 `senderId` 时）触发，携带 `{ fromSessionId, toSessionId, reply, sentAt }`。
   - 统一经 `emitSessionToolsEvent()` 触发：校验 `typeof ctx.emit === 'function'` 兼容极简测试 double，并以 `try/catch` + `ctx.logger.warn` 隔离订阅方同步抛错，确保任意外部监听器的异常绝不破坏本插件的工具返回。
3. **契约回归测试（[tests/host-contracts.mjs](../../../tests/host-contracts.mjs)）**：
   - 补充覆盖 0.4 多目录/共享目录工作区下省略 `cwd` 继承 `workspaceId`、显式 `cwd` 保持独立落点、`forkFrom` 反查 `workspaceId`、以及 `'session-tools/session-created'` / `'session-tools/message-sent'` 事件发射与异常订阅方隔离。

## Alternatives considered

- **直接向 `dsh-workspace-hub` 等具体下游插件暴露强耦合回调或依赖其服务** —— 输在破坏插件独立性与零运行时依赖契约；通过 Cordis 标准事件广播，本插件对下游零感知，任何关注派生关系的插件均可按需订阅。
- **不发射事件，让下游完全依赖解析 `[来自会话「…」(id)]` 文本信封** —— 输在文本信封本质是面向接收方模型的回邮格式，既无法在创建瞬间获得准确的 `workspaceId` 与 `reply` 标记，也把外部插件绑定到了本地化文案格式上。事件通道作为一等契约，信封解析仅保留作旧版本降级兜底。
- **在 `session_create` 省略 `cwd` 时对 DSH 0.3 也直接跳过 `registry.create(cwd)`** —— 输在 DSH 0.3 不存在 `environments` 多目录与共享目录概念，原有测试与路径行为均以 `registry.create(cwd)` 为基准；仅在 `registry.environments !== undefined` 且命中环境型工作区时直传 `workspaceId` 可保持 0.3.x 行为 100% 不变。

## Consequences

- 代价：本插件新增两个公开 Cordis 事件名称与载荷结构，后续演进须保持向后兼容（仅追加可选字段，不破坏已有字段含义）。
- 换来：在 DSH 0.4 多目录工作区下省略 `cwd` 创建子会话不再意外拆散工作区作用域，同时为外部插件提供了零依赖、异常隔离的实时派生会话与消息投递事件流。
