# DR: 按 Agent 预设隐藏会话工具与 `/session-msg`（`hideInPresets` 配置项）

Status: implemented

## Problem

DSH 的「聊天模式」是内置 Agent 预设 `chat`（`dsh-web-app/presets/chat.patch.yml`，只组合 persona / latest-reminder / tool-web / compaction），定位是纯对话。本插件的六个工具（`session_list` / `session_models` / `session_presets` / `session_send` / `session_create` / `session_read`）注册在 Host 层，因此**每一个** preset 组合出来的 Agent 都能看到它们——聊天模式下模型同样可以列会话、跨会话发消息、读别的会话内容，与该模式的用途相悖。

插件的浏览器半还注册了 client-owned 命令 `/session-msg`（`available: () => true`），聊天模式的输入框里同样会出现「会话消息」一行，用户选了之后模型却已经拿不到 `session_send`，形成一条走不通的路。

用户要求：聊天模式下不注入这六个工具，客户端命令同步隐藏，并且做成插件配置项——默认排除 `chat`，profile 里可以增删要排除的 preset id。

## Decision

1. **新增配置项 `hideInPresets`**：Host 半导出 schemastery `Config`（顶层 volatile 字符串数组，默认 `['chat']`，每个元素须含非空白字符）。默认值的唯一来源是 `src/types.ts` 的 `DEFAULT_HIDE_IN_PRESETS`，Host 与 Client 两半共用。六个工具仍照旧全局注册在 Host 上，其他 preset 不受任何影响。
2. **Host 门禁 `installPresetGate`**：对每个存活 Agent 读 `agentPresets.composedPreset(agent.ctx)`，命中 `hideInPresets` 时在 Agent 自己的 scope 上加一条 `agent.ctx.tools.restrict({ deny: 六个工具名 })`，未命中时解除。评估时机是插件激活（遍历 `ctx.agents.list()`）、`agent/created`、`agent-preset/selected`（按 sessionId 取回 Agent）与 `loader/volatile-update`。`Map<Agent, disposer>` 记录当前持有的限制；`agent/disposed` 时丢弃记录（限制随 Agent scope 一起失效），插件卸载时解除所有仍持有的限制。`restrict` 只作用于继承来的工具，正好覆盖本插件在 Host 层注册的这六个；`deny` 接受任意名字，不依赖注册顺序。门禁失败只经 `ctx.logger.warn` 报告，绝不打断 Agent 创建或预设切换。没有 `agentPresets` 服务的部署不组合预设，一律不隐藏。
3. **浏览器半同步隐藏**：`apply(ctx, config)` 接收同步过来的 Config（Client face 不导出自己的 schema），`/session-msg` 的 `available`（以及侧边栏右键菜单、划词转发入口）改为按会话判定。日志已记录预设的会话从 `sessions.list` 快照的 `projectionValues.agentPreset` 同步读；日志没有记录的会话（首轮之前的空白会话、导入器写入的会话）向 `remote.agentPresets.composed` 读一次并缓存，且在 `sessions.list` 订阅到对应行引用更新时自动失效该缓存，避免首轮前切换预设后命中陈旧结果。读取落定前的那次菜单仍显示这一行——未知预设从不隐藏，隐藏是配置出来的例外而非常态。配置列表为空时直接显示，不发起任何读取。
4. **与 DSH `0.3.0-rc.2+` 内置 `chat` 隔离的关系**：上游 `0.3.0-rc.2` 已在 `chat.patch.yml` 中为 `tool-registry-native` 配置 `allow: [web_search, web_fetch]`，Host 侧原生排除了第三方插件工具；本门禁仍然保留，因为自定义预设（未设 `allow` 白名单）、旧版宿主以及浏览器侧所有入口（`/session-msg`、侧边栏右键菜单、划词转发）仍需要统一的 `hideInPresets` 控制面。
5. **新增一个 peer 运行时依赖 `@deepseek-ai/schemastery`（`>=3.20.0 <4`）**：cordis 的 `resolveConfig` 只有在插件导出 `Config` 时才校验并把 volatile 字段解析成引用，插件设置页的表单也依赖同一份 schema，手写兼容对象不可行。该依赖是对 [零运行时依赖](../implemented/2026-11-20-zero-runtime-dependencies.md) 的部分取代：其余平台包仍然只以 `import type` 出现。

## Alternatives considered

- **改用 `AgentToolRegistry` 按 Agent 提供工具（0.2.3-alpha.2 起的官方做法）** —— 输在要为一组与 Agent 状态无关的工具引入一个注册表并在每个时机调用 `set(agent, names)`；`tools.restrict` 是更弱的机制，限制挂在调用 scope 的 layer 上、随 fiber 释放，语义恰好是「这个 Agent 看不到这组继承来的工具」。
- **把插件改成只在非 chat 预设内挂载** —— 输在插件是 profile 级安装的 bundle，preset 组合由 registry 决定，插件无法按 preset 决定自己挂不挂；而且用户要的是可配置的排除列表，不是绑定某个预设。
- **在工具 `execute` 里按 preset 拒绝** —— 输在模型仍然看得见这六个工具，会先浪费一轮去调用才被拒绝；客户端命令也仍然在，路径依旧走不通。
- **硬编码 `chat`** —— 输在用户明确要求可配置：自己的 preset id 也要能排除，也要把 `chat` 放回来。
- **把 `/session-msg` 改成 Host 命令，由 Host 判定 `available`** —— 输在要放弃 client-owned 命令自带的插件图标与随界面语言切换的本地化 label/description。
- **日志未记录预设的会话一律隐藏** —— 输在默认预设（standard 等）的空白会话第一次打开 `/` 菜单就丢掉命令，而那才是主路径；异步读取加缓存让不一致缩到一次菜单。
- **手写带 `~standard` 的 Config 对象以避开 schemastery** —— 输在 Loader 的 volatile 提交、浏览器侧同步投影与设置页表单都读 schemastery 的 schema 形状（`toJSON`、顶层 `meta.volatile`），自造对象只能骗过类型检查。

## Consequences

- 代价：新增一个 peer 运行时依赖（`link:` 安装下 pnpm 会给出既有的 peer 警告那一类噪声，npm 安装会自动补齐）；`engines.dsh` 未收紧，0.2 宿主上 Config 同步与 `agent.ctx` 的行为未验证；门禁依赖 `agentPresets.composedPreset` 这个可选方法，registry 形状变化时编译期不报警，只能靠测试兜住；日志未记录预设的会话在读取落定前仍会显示一次 `/session-msg`；`restrict` 失败时该 Agent 会保留工具（只记 warn），不做静默重试。
- 换来：聊天模式不再看到六个会话工具，输入框的 `/` 菜单里也没有「会话消息」；排除列表可在插件页面即时修改（volatile），会话换预设时自动重新评估；工具仍全局注册，其他 preset 的行为一字未改；单元测试覆盖默认列表、显式空列表、加载时已存在的 Agent、`agent/created`、预设来回切换、volatile 变更、Agent 释放、插件卸载、无 registry、`restrict` 失败，以及客户端的同步判定、异步读取、读取失败、无 Remote 与四种配置取值。
