# DR: DSH 0.4.0-alpha.2 兼容性冲突排查、适配清单与可跟进特性规划

Status: proposed

## Problem

本插件当前以 DSH `0.3.0-rc.5` 为开发与契约验证基线（见 [DR: 基于 DSH 0.3.0-rc.5 的跨会话能力增强与前端体验扩展](../implemented/2026-12-25-dsh-0-3-rc5-capabilities-and-ux.md)），并通过 `engines.dsh: ">=0.2.2-rc.5"` 保持跨版本兼容。上游 DSH 已进入 `0.4.0` 周期（目前有 `0.4.0-alpha.1` 与 `0.4.0-alpha.2` 两个 alpha 版本；本文以 `0.4.0-alpha.2` 当前主干 `22f5e5ba5f` 为准，包含 `alpha.1` 及 `alpha.2` 全部已合入变更）。

逐项核对 `v0.4.0-alpha.1`（12 篇升级指南）、`v0.4.0-alpha.2`（14 篇升级指南）以及两版期间的主要功能提交后，确认 `0.4.0-alpha.2` 对本插件带来三类实质影响：

1. **Host 运行时功能断裂（P0）**：`workspace` 存储域升至 v3，`Workspace.path` 与 `Workspace.status()` 已彻底移除，工作区改为通过 `defaultEnvironmentId` 持有有序目录环境（`ctx.workspaceRegistry.environments.mainDirectory(id)`），且允许多个工作区共享同一主目录或同名。本插件 [src/index.ts](../../../src/index.ts) 中 `knownDirectories()`、`collectSessions()`、`matchWorkspaces()`、`sessionWorkspaceIndex()` 仍直接读取 `workspace.path`，在 `0.4.0` 下会导致已注册工作区在 `session_create` 口语目录解析和 `session_list(workspace)` 路径筛选中全部丢失；同时同目录多工作区场景下 `registry.create(cwd)` 只会返回注册表首个工作区。
2. **Client 包拆分与公开契约收窄（P0）**：
   - `ctx.inputTriggers` 从 `@deepseek-ai/dsh-client-ui-input-trigger` 拆出到新包 `@deepseek-ai/dsh-client-input-trigger`（旧包仅剩菜单视图，不再提供服务）。
   - `ctx.commandUi` 服务定义拆出到新包 `@deepseek-ai/dsh-client-commands`；更关键的是，公开类型 `CommandPopup`（`ctx.commandUi.popupFor(scope)` 返回值）收窄为仅声明 `dismiss()`，明确将弹窗打开与选项选择收归提供方内部。本插件 [package.json](../../../package.json) 的 `dsh.client.inject` 仍只列旧包名，且 [src/client/extensions.tsx](../../../src/client/extensions.tsx) 的划词转发按钮直接调用了 `popup.open('session-msg', ...)`（当前运行时实现尚未删去该方法，但已失去公开契约保障）。
3. **永久删除会话带来的客户端残链（P1）**：`0.4.0-alpha.2` 正式上线永久删除会话（`workspaceRegistry.deleteSession` 与 `workspace/session-stop({ sessionIds })`）。本插件不持有独立 Agent handle，不会阻塞删除流程，且 [src/client/sidebar-messages.tsx](../../../src/client/sidebar-messages.tsx) 已将已删除会话处理为不可点击的 `missing` 行；但 [src/client/extensions.tsx](../../../src/client/extensions.tsx) 的 Session 面板活动追踪 `buildPanelActivityItems` 仍会为已不在 `sessions.list` 或已归档的目标生成带 `goto` 的可点击条目。

与此同时，`0.4.0-alpha.2` 引入了一批新扩展点（如草稿引用自定义图标 `conversation.input.reference.icon`、默认启用的 `ctx.sessionSearch`、多目录工作区环境、`settingsNavigation.open`、划词 Markdown 还原、右侧栏后台标签页等）。由于 `0.4.0` 仍处 alpha 阶段，接口仍在演进，当前无需急于立刻改代码，但需要把必须适配的冲突点、已排雷的无冲突项、以及按范围边界筛选后的跟进优先级先沉淀为书面决策，待 `0.4.0` 进入 RC/稳定期或启动适配分支时直接按表执行。

## Proposal

将 `0.4.0-alpha.2` 的适配与演进拆分为**已通过双版本兼容先期落地的核心适配**、**留待 `0.4.0` RC/正式版推进的后续适配与可选特性**、以及**已核查无冲突清单**三部分。

> [!NOTE]
> 核心双版本兼容适配已于 2026-12-26 落地（[DR: DSH 0.4.0-alpha.2 双版本核心兼容适配与草稿引用图标](../implemented/2026-12-26-dsh-0-4-alpha2-dual-version-compat.md)），`devDependencies` 与真实宿主契约基线升级、入站折叠卡片 `0.4.0-rc.1` DOM 样式修复、以及 `0.2.x` 废弃收口（`0.3.x + 0.4.x`）已于 2026-12-27 落地（[DR: 升级至 DSH 0.4.0-rc.1 基线、废弃 0.2.x 并修复入站折叠卡片 DOM 样式](../implemented/2026-12-27-dsh-0-4-rc1-baseline-and-incoming-card-css.md)）。本提案仅保留仍待 `0.4.0` 正式版前决策的后续项。

### 一、剩余待推进适配项（`0.4.0-rc.1` 进展与剩余项）

1. **已完成（2026-12-27）· `devDependencies` 与真实宿主契约基线升级（[package.json](../../../package.json)、[tests/host-contracts.mjs](../../../tests/host-contracts.mjs)）**
   - 已升级至 `0.4.0-rc.1`（补充 `@deepseek-ai/dsh-client-commands` 与 `@deepseek-ai/dsh-client-input-trigger`），废弃 `0.2.x`（`engines.dsh` 升至 `>=0.3.0-rc.1`）并用真实 `0.4.0-rc.1` 宿主包与模拟注册表验证通过。
2. **P0 · 划词转发 `popupFor.open` 去耦（[src/client/extensions.tsx](../../../src/client/extensions.tsx)）**
   - 在 `0.4.0-rc.1` 中，`CommandUi` 公开 `CommandPopup` 仍只声明 `dismiss()`（`CommandUiRuntime` 运行时仍保留 `open()`）；已将 `ClientPopupController` 收窄为 `open?` + `dismiss?` 并补充仅含 `dismiss()` 的降级测试；
   - 若上游正式版前确认保持弹窗打开私有（或运行时移除 `open`），再为不支持的环境补充轻量受控目标会话选择浮层。
3. **部分完成（2026-12-27）· 真实 `0.4.0` Web 端到端回归验证**
   - 已在 `0.4.0-rc.1` 真机回归中定位并修复入站折叠卡片 CSS 对 `[data-slot-factory="conversation.chat.user.content"]` 的嵌套匹配缺陷（[src/client/handoff-cards.tsx](../../../src/client/handoff-cards.tsx)、[tests/handoff-cards.mjs](../../../tests/handoff-cards.mjs)）；其余新特性（带代码块的多行划词 Markdown 转发、草稿引用图标、永久删除降级等）待进入正式发版验收前统一复核。

### 二、可跟进的新特性清单（按范围边界分级）

所有候选特性均对照 [DR: 插件只做会话交互，不做代理管理与团队协作](../implemented/2026-12-26-scope-pure-session-interaction.md) 与单向投递契约筛选：

| 优先级 | `0.4.0-alpha.2` 新特性 | 对本插件的价值与方案构想 | 状态与边界说明 |
| --- | --- | --- | --- |
| **高（已落地）** | 草稿引用自定义图标槽位 `conversation.input.reference.icon`（`#10873`） | 为 `key: 'session-tool-target'` 注册本插件专属图标，使输入框中的 `[目标会话]` Chip 与普通只读 `@会话引用` 清晰区分 | 已于 [2026-12-26 实施记录](../implemented/2026-12-26-dsh-0-4-alpha2-dual-version-compat.md) 落地，旧宿主自动回退 `appearance: 'session'` |
| **中（待评估）** | `session_create` 显式 `workspaceId` 参数（`workspace-identity-by-id`） | 评估为 `session_create` 增加可选 `workspaceId` 参数（与 `cwd`、`forkFrom` 互斥），让模型在同目录存在多个同名工作区时可直接精确指定目标工作区 | Host 已先完成按工作区标题与附加目录的隐式 `workspaceId` 直传；是否新增工具参数待真实场景需求明确后再定 |
| **中（需先审单向契约再决定）** | 默认启用的 `ctx.sessionSearch`（`session-search-sqlite` 在 `base` 与 `web-app` 默认开启，支持任意子串与 CJK 匹配） | 评估在 `session_list(query)` 中优先/可选借助 `ctx.sessionSearch` 的 `fields: ['title']` 做更快或更稳的标题子串定位；不用于替代 `session_read` 偷窥未授权目标消息正文 | 必须严守单向投递契约，绝不借全文检索在 `session_list` 中泄漏其它会话正文内容 |
| **中低（按需跟进）** | 跨插件跳转设置分区 `ctx.get('settingsNavigation')?.open({ section })`（`#10874`） | 评估在受 `hideInPresets` 门禁拦住的交互提示或侧栏空状态中提供克制的设置入口（若 `plugins` 分区支持定位到本插件设置则更有价值；否则避免增加冗余入口） | 可选服务探测，当前 Peer 无权限或旧宿主自动隐藏 |
| **自动受益 / 仅需回归验证** | 划词自动还原 Markdown（`#10914`）与右侧栏后台标签页 `openMode`（`#10872`） | `conversation.chat.selection-actions` 的 `readText()` 已自动返回 Markdown 结构，划词转发零改动受益；`SessionMessagesBody` 已基于 `useTabInfo()?.tab?.visible` 控制定时器，天然适配后台标签页 | 真实 `0.4.0` 回归期补测带代码块的多行划词转发与后台标签页切回即可；暂不需要 `keepMounted: true` |

**明确不跟进的新特性**：
- **智能体团队协作（`agent-team` / `tool-agent-team` / `team-menu-default`）**：属于多代理编排与团队协作，超出本插件范围（其成员会话使用 `origin: 'subagent'`，继续由本插件按子代理过滤，互不干扰）。
- **`auxiliary-models`、`cua`、`forge`、`ptc`、`workspace-files`**：与跨会话消息交互无关。

### 三、已核查确认无冲突的 `0.4.0-alpha.1` / `alpha.2` 变更（排雷记录）

经源码比对，以下变更在当前插件代码中均无冲突，避免后续适配重复排查：

- **Cordis 关联服务键名 `:`（`cordis-associate-colon`）**：本插件未在 `inject` / `ctx.get` / `cordis.patch.yml` 中引用 `remote.<ns>`、`connection.authentication` 或 `uiSession.<name>`。
- **Cordis 事件选项对象（`cordis-event-options`）与 `std:timer`（`cordis-std-timer`）**：本插件所有 `ctx.on` 均为双参数，且未注入 `timer` 服务。
- **Host 核心服务签名**：`sessionController.create` / `fork` / `prompt`、`sessions.flush`、`modelController.catalog`、`sessionQuery.listSessions` / `getListMetadata` / `readSurface`、`sessionProjections.getProjections` / `getProjectionsFromCache`、`tools.restrict` 均保持向后兼容；内置预设名册仍为 `standard`、`chat`、`ptc`、`minimal`、`cordis` 五项。
- **原生会话工具现状（联动 [与 DSH 0.3.0-rc.1 原生会话工具的差异对照与演进路线](./2026-12-13-native-session-tools-diff-and-evolution.md)）**：在 `0.4.0-alpha.2` 的 `web-app` bundle 中，`tool-session-control` 仍为 `disabled: true`，`tool-session-list` 仍未默认挂载，暂不与本插件工具表产生默认冲突；但 `session-search-sqlite` 已默认挂载。
- **Client 聊天槽位与样式**：`#11162` 与 `#11198` 未改变 `conversation.chat.user.before`、`conversation.chat.turnTail`、`conversation.user.text.node` 与 `conversation.chat.selection-actions` 的槽位契约；但 `0.4.0` 将用户消息正文移入 `conversation.chat.user.content` Factory 容器（`[data-slot-factory]` 内联 `display: contents`），使 [src/client/handoff-cards.tsx](../../../src/client/handoff-cards.tsx) 原有 `~ :has(> [data-message-bubble])` 失效——该问题已于 2026-12-27 修复并同步覆盖 `0.3.x` 与 `0.4.0-rc.1` DOM 结构。

## Alternatives considered

- **立即在 `0.4.0-alpha.2` 阶段把 `devDependencies` 升级到 alpha 版本并改动生产代码** —— 输在 `0.4.0` 仍处早期 alpha，像 `commandUi.popupFor` 替代入口、工作区环境细节与聊天 DOM 性能优化仍可能继续变动；此时直接切主干依赖容易返工，且会给尚未发布稳定版的上游增加维护噪音。先沉淀冲突清单与双版本兼容方案、等 RC 或确需运行在 `0.4.0` 时一次落地更稳妥。
- **在 `0.4.0` 适配时直接放弃 `0.2.x` / `0.3.x` 兼容，只写 `0.4.0` 新 API** —— 输在当前正式用户仍运行在 `0.3.0` 系列上；而 `workspaceMainDirectory` 回退与 `dsh.client.inject` 双列新旧包名的实现成本极低，可以低成本实现单包同时兼容 `0.3.x` 与 `0.4.0+`。
- **顺手借 `0.4.0` 的 `agent-team` 和 `sessionSearch` 把插件扩展为团队协调或跨会话全文检索工具** —— 输在违背本插件的核心定位与单向投递契约（见 [DR: 插件只做会话交互，不做代理管理与团队协作](../implemented/2026-12-26-scope-pure-session-interaction.md)），会与上游自带的 Team 与 Session Search 功能重叠。

## Acceptance criteria

待 `0.4.0` 进入 RC/正式版并完成本提案剩余项时，满足以下可观察状态即视为完成并可将本提案推进为 `implemented`：

- `devDependencies` 升级至 `0.4.0` 稳定基线，客户端类型依赖迁至 `@deepseek-ai/dsh-client-commands` / `@deepseek-ai/dsh-client-input-trigger`，真实 `0.4.0` `WorkspaceRegistry` 契约测试通过。
- 划词转发按钮不再依赖未公开的 `popupFor(scope).open()` 内部方法（迁移至上游公开接口或提供受控选择浮层保底）。
- 对 `session_create.workspaceId`、`ctx.sessionSearch` 与 `settingsNavigation` 做出明确采纳或否决结论。
- 在真实 DSH `0.4.0` Web 服务中端到端验证入站折叠卡片 CSS（`[data-session-incoming]`）、草稿引用图标、划词转发、`/session-msg`、右侧栏「会话消息」标签页与永久删除会话后的降级表现，且完整验证链 `pnpm run typecheck && pnpm run check:decisions && pnpm run build:all && pnpm test` 全部通过。

## Risks

- **`0.4.0` 仍在 alpha 演进中**：在 `alpha.2` 到 `rc` / 正式版之间，上游可能继续调整 `Workspace`、`CommandUi`、`InputTrigger` 或 `ui-chat` 内部 DOM 结构（尤其是 `:has()` 样式优化可能触及 `[data-slot]` / `[data-message-bubble]` / `[data-clock]`），正式验收前需对照目标 RC/正式版的增量升级指南再复核一次。
- **未经过 `0.4.0` 真机浏览器实测的窗口期风险**：当前已落地的双版本兼容层已通过单测与当前 `0.3.0-rc.5` 契约校验，但尚未挂到真实 `0.4.0-alpha.2` Web 实例做端到端回归，样式与真实模块加载仍需在后续真机验收时兜底确认。
- **`popupFor.open` 的不确定性**：当前 `0.4.0-alpha.2` 运行时虽保留该方法，但随时可能在后续 alpha 移除；若启动最终适配时上游仍不提供公开拉起命令弹窗的 API，需要承担少量自建受控选择浮层的 UI 维护成本。
