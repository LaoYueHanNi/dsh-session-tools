# DR: 适配 DSH 0.3.0-rc.1：模型目录迁移至 modelController、投影读面升级与兼容层验证

Status: implemented

## Problem

在将 `devDependencies` 从 `0.2.2-rc.5` 升级至 DSH `0.3.0-rc.1`（Cordis 4.2.0、React 19.3）进行类型与宿主契约实测时，暴露出三处会被旧版类型掩盖的破坏性变更：

1. **`ctx.sessionController.modelCatalog()` 已被移除**：上游在 `v0.2.3-alpha.3` 将模型目录迁入 `@deepseek-ai/dsh-api-settings-controller` 的 `ctx.modelController.catalog()`（Remote 命名空间 `models`）。此前 [src/index.ts](../../../src/index.ts) 直接调用 `ctx.sessionController.modelCatalog()`，在 0.3.0-rc.1 宿主上调用 `session_models` 或带 `provider`/`model` 参数的 `session_create` 会直接触发运行时 `TypeError`。
2. **投影缓存与快照读面变更**：上游在 `v0.2.3-alpha.4` 将 `SessionProjectionCache.cachedSnapshot()` 移除并整合到 `ctx.sessionProjections.getProjectionsFromCache(header, keys)`，同时将 `ctx.sessionProjections.snapshot()` 标记为弃用并由 `getProjections()` 取代。此前 `projectedTitles` 调用 `cache?.cachedSnapshot(...)` 在 0.3.0-rc.1 上静默返回 `undefined`，导致所有冷会话在 `session_list` / `session_send` / `session_read` 中丢失标题与子代理标签。
3. **`@deepseek-ai/dsh-session` 拆出运行时实现及 `origin` 扩展**：`SessionStore` 迁至 `@deepseek-ai/dsh-session-store` 且会话创建改为经由 `ctx.sessionData.create()` + `ctx.sessions.prepare()`；`SessionHeader.origin` 新增 `'side'`（侧边分支对话），原 `SessionHeaderLike.origin?: 'subagent'` 过窄。

## Decision

> [!NOTE]
> 本决策中保留 `engines.dsh: ">=0.2.2-rc.5"` 下限与 `0.2.x` 运行时回退分支（`sessionController.modelCatalog()`、`sessionProjections.snapshot()`、`sessionProjectionCache.cachedSnapshot()`）的部分已于 2026-12-27 由 [DR: 升级至 DSH 0.4.0-rc.1 基线、废弃 0.2.x 并修复入站折叠卡片 DOM 样式](./2026-12-27-dsh-0-4-rc1-baseline-and-incoming-card-css.md) 取代。`origin === 'side'` 默认过滤与面向 `modelController.catalog()` / `getProjections` / `getProjectionsFromCache` 的适配继续生效。

1. **升级 `devDependencies` 至 DSH `0.3.0-rc.1`（历史阶段；当前已升至 `0.4.0-rc.1`）**：新增 `pnpm-workspace.yaml` 将 `@deepseek-ai/*` 加入 `minimumReleaseAgeExclude`，并在 `devDependencies` 中补齐 `@deepseek-ai/dsh-api-settings-controller`、`@deepseek-ai/dsh-session-data`、`@deepseek-ai/dsh-session-data-persisted`、`@deepseek-ai/dsh-session-store` 供编译与真实宿主契约测试使用。
2. **双代兼容的模型目录读取（`readModelCatalog`）**：在 [src/index.ts](../../../src/index.ts) 中优先读取 `ctx.get('modelController')?.catalog()`（0.3.0-rc.1+），缺失时回退至旧版 `ctx.sessionController.modelCatalog()`（0.2.2-rc.5），两者均不可用时给出明确诊断错误。
3. **双代兼容的投影标题读取（`projectedTitles`）与默认过滤侧边对话（`origin: 'side'`）**：在线会话优先调用 `sessionProjections.getProjections(session, keys)`（回退至 `snapshot`），冷会话优先调用 `sessionProjections.getProjectionsFromCache(header, keys)`（回退至 `sessionProjectionCache.cachedSnapshot`）；同时将 `SessionHeaderLike.origin` 放宽为 `string`，并在 `session_list`（`collectSessions`）与前端候选会话选择器中默认过滤 `origin === 'side'`（对齐宿主左侧边栏，避免 `sidechat` 临时侧边追问会话混入跨会话发现与投递列表）。
4. **更新真实宿主契约测试（[tests/host-contracts.mjs](../../../tests/host-contracts.mjs) 与 [tests/candidate-picker.mjs](../../../tests/candidate-picker.mjs)）**：切换至真实的 0.3.0-rc.1 宿主组合（`PersistedSessionDataService` + `SessionStore` + `SessionProjectionRegistry` + `SessionQueryEngine`），并补齐 `modelController.catalog()`、旧版 `modelCatalog()` 回退、`getProjections` / `getProjectionsFromCache` 与 `origin: 'side'` 默认过滤的回归断言。

## Alternatives considered

- **直接将 `engines.dsh` 抬高到 `0.3.0-rc.1` 并删除 0.2.2-rc.5 回退**：`modelController` 与 `getProjections` 的双路径兼容总共不足 25 行结构化代码，保留回退即可让同一版本无缝运行于 0.2.2-rc.5 与 0.3.0-rc.1+ 两代宿主。
- **直接废弃本插件的列表与发消息工具，改用上游 `tool-session-list` + `tool-session-control`**：上游两款工具在 `0.3.0-rc.1` 默认配置中均未启用（`tool-session-list` 未挂载，`tool-session-control` 默认 `disabled: true`），且缺少 `session_create`（按目录/预设/模型创建并投递首条任务）、`session_read`、客户端 `/session-msg` 选择器与交接回执卡片；保留完整能力并先修通 0.3 兼容性，再按后续演进规划逐步叠加编排护栏（如 `tool_filter`、`max_depth`）或精简重叠入口更稳妥。

## Consequences

- **所得**：彻底消除 `session_models` / `session_create` 在 0.3.0-rc.1 上的运行时崩溃，恢复冷会话标题与子代理标签投影，所有 0.3.0-rc.1 宿主契约、类型检查与构建全绿通过，同时保持零运行时依赖与 0.2.2-rc.5 兼容。
- **代价**：`readModelCatalog` 与 `projectedTitles` 保留 0.2.x 结构化回退分支，待未来抬高 `engines.dsh` 至 `0.3.0+` 后可一并移除。
