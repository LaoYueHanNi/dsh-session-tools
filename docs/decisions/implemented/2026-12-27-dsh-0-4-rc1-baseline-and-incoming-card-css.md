# DR: 升级至 DSH 0.4.0-rc.1 基线、废弃 0.2.x 并修复入站折叠卡片 DOM 样式

Status: implemented

## Problem

在将本插件挂载至真实 DSH `0.4.0-rc.1` Web 实例进行真机回归，并复盘 `0.4.0` 周期前置适配清单（见 [DR: DSH 0.4.0-alpha.2 兼容性冲突排查、适配清单与可跟进特性规划](../proposed/2026-12-26-dsh-0-4-alpha2-compat-and-followup.md)）后，确认以下两类必须立即收口的问题：

1. **入站折叠卡片 CSS 在 `0.4.0-rc.1` 下失效**：`0.4.0` 将用户消息内容区拆入 Factory 槽位 `conversation.chat.user.content`。在真实 `.userRow` DOM 中，`<div data-slot="conversation.chat.user.before" style="display: contents;">` 的相邻兄弟不再是直接包含 `[data-message-bubble]` 的 `.userStack`，而是 `<div data-plugin="@deepseek-ai/dsh-client-ui-chat" data-slot-factory="conversation.chat.user.content" style="display: contents;">`，`[data-message-bubble]` 嵌套在内部的 `.userStack` 中。[src/client/handoff-cards.tsx](../../../src/client/handoff-cards.tsx) 原有 `~ :has(> [data-message-bubble])` 与 `~ * > [data-message-bubble]` 均无法匹配，导致折叠态时蓝色原始用户气泡未隐藏、展开态时包裹容器无法铺满且气泡背景未透明化；且 `[data-slot-factory]` 带有内联 `style="display: contents;"`，普通规则直接命中 `[data-slot-factory]` 也会被内联样式覆盖。
2. **开发与契约验证基线滞后于 `0.4.0-rc.1` 且仍保留 `0.2.x` 死代码**：`devDependencies` 仍锁定 `0.3.0-rc.5`（缺少拆包后的 `@deepseek-ai/dsh-client-commands`、`@deepseek-ai/dsh-client-input-trigger` 等），同时 [src/index.ts](../../../src/index.ts) 仍维护已停止使用的 `0.2.x` 运行时回退（`sessionController.modelCatalog()`、`sessionProjections.snapshot()`、`sessionProjectionCache.cachedSnapshot()`），增加维护负担。

## Decision

1. **修复入站折叠卡片跨版本选择器（[src/client/handoff-cards.tsx](../../../src/client/handoff-cards.tsx)）**：
   - 在 `incomingStyle` 中保留 `0.3.x` 直接兄弟选择器，并新增针对 `0.4.0-rc.1` `data-slot-factory` 嵌套结构的选择器：
     - 折叠态同时匹配 `~ :has(> [data-message-bubble])`、`~ [data-slot-factory] > :has(> [data-message-bubble])` 与 `~ [data-slot-factory] > [data-message-bubble]`（作用于内部 `.userStack` 而非自带内联 `display: contents` 的 `[data-slot-factory]` 外壳），与 `~ [data-clock]` 一同设为 `display: none`；
     - 展开态同时匹配 `~ :has(> [data-message-bubble])` 与 `~ [data-slot-factory] > :has(> [data-message-bubble])`，统一解除 `max-width` 并将 `width: 100%; align-items: stretch;` 施加在真正的堆栈容器上；
     - 气泡扁平化放宽为 `~ * [data-message-bubble]`，统一覆盖 `0.3.x` 与 `0.4.0-rc.1` 层级；
   - 在 [tests/handoff-cards.mjs](../../../tests/handoff-cards.mjs) 中通过真实挂载 `mountIncomingHandoffStyle()` 并解析评估 CSS 规则，同时回归校验 `0.3.x` 与 `0.4.0-rc.1`（含内联 `display: contents` 覆盖规则）在折叠态、展开态与普通消息下的匹配结果。
2. **废弃 DSH `0.2.x` 运行时支持并收口为 `0.3.x + 0.4.x` 双兼容（[package.json](../../../package.json)、[src/index.ts](../../../src/index.ts)、[tests/smoke.mjs](../../../tests/smoke.mjs)、[tests/host-contracts.mjs](../../../tests/host-contracts.mjs)）**：
   - 将 `engines.dsh` 从 `>=0.2.2-rc.5` 抬升至 `>=0.3.0-rc.1`（`0.3.x` 起点即提供 `modelController.catalog()` 与 `sessionProjections.getProjections` / `getProjectionsFromCache`，与 `0.4.0` 共用同一批核心契约），并同步更新 [README.md](../../../README.md) 与 [README.zh.md](../../../README.zh.md)；
   - 删除 `src/index.ts` 中 `LegacyModelCatalogHost` / `sessionController.modelCatalog()`、`ProjectionsLike.snapshot` 与 `ProjectionCacheLike` / `sessionProjectionCache` 的 `0.2.x` 回退路径；
   - 保留 `0.3.x + 0.4.x` 双兼容逻辑：工作区目录读取保留 `environments` 优先 + `workspace.path` 回退，`dsh.client.inject` 同时列出新旧命令与触发器包名；历史会话日志 `source.kind === 'session-handoff'` 属持久化数据格式，继续保留解析兼容。
3. **升级 `devDependencies` 至 `0.4.0-rc.1` 并对齐类型探测（[package.json](../../../package.json)、[src/client/extensions.tsx](../../../src/client/extensions.tsx)、[tests/client-extensions.mjs](../../../tests/client-extensions.mjs)）**：
   - 将全部 `@deepseek-ai/dsh-*` 开发依赖升至 `0.4.0-rc.1`（补充 `@deepseek-ai/dsh-client-commands`、`@deepseek-ai/dsh-client-input-trigger`、`@deepseek-ai/dsh-client-locale`，移除不再使用的 `@deepseek-ai/dsh-session-projection-cache`），并同步 `@deepseek-ai/cordis` (`^4.3.0`) 与 `@deepseek-ai/schemastery` (`3.21.0`)；
   - 将 `src/client/extensions.tsx` 的 `ClientPopupController` 对齐 `0.4.0-rc.1` `CommandPopup` 契约（声明可选 `dismiss?()` 与 `open?()`，保持 `typeof popup?.open === 'function'` 安全探测），并在 `tests/client-extensions.mjs` 补齐仅含 `dismiss()` 时的降级回归测试。

## Alternatives considered

- **直接对 `[data-slot-factory]` 使用 `!important` 覆盖 `display: none`** —— 输在展开态仍必须将 `width: 100%; max-width: none; align-items: stretch;` 施加在内层有盒模型的 `.userStack` 上（`display: contents` 本身不参与盒布局），且对宿主生成的 slot 外壳强加 `!important` 不够克制；精准选择 `[data-slot-factory] > :has(> [data-message-bubble])` 既绕开内联 `display: contents`，又统一解决折叠隐藏与展开铺满。
- **继续保留 `0.2.x` 运行时兼容** —— 输在 `0.2.x` 与 `0.3.x`/`0.4.x` 在模型目录和投影读面上存在两套不兼容接口，继续背负死代码和旧测试夹具收益极低；抬升下限至 `>=0.3.0-rc.1` 后所有核心接口统一。
- **本轮一并将 `engines.dsh` 抬高到 `0.4.0-rc.1` 并删去 `0.3.x` 回退** —— 输在当前正式用户仍运行在 `0.3.x`，而保留 `workspace.path` 回退与 `dsh.client.inject` 双列包名的维护成本接近于零。

## Consequences

- 代价：不再支持 DSH `0.2.x` 旧版本宿主；`incomingStyle` 仍依赖 `ui-chat` 的 `[data-slot]`、`[data-slot-factory]`、`[data-message-bubble]` 与 `[data-clock]` 属性结构，上游若在未来彻底重构用户消息 DOM 需同步跟进测试；`popupFor.open` 仍在运行时依赖 `CommandUiRuntime` 内部实现（公开 `CommandPopup` 仅保证 `dismiss()`）。
- 换来：修复 `0.4.0-rc.1` 真机下入站交接折叠卡片无法隐藏蓝色气泡与无法铺满扁平化展开的缺陷，并以无外部浏览器依赖的确定性 CSS 选择器回归测试固化 `0.3.x` 与 `0.4.0-rc.1` 两套 DOM 结构；编译与契约测试基线与 DSH `0.4.0-rc.1` 对齐，且清除了所有 `0.2.x` 运行时遗留代码。
