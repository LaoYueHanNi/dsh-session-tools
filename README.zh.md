# dsh-session-tools

简体中文 | [English](./README.md)

DeepSeek Harness 的本地插件：给模型**六个跨会话消息**，并在 `/` 菜单里给你一个「**会话消息**」入口（英文界面显示 Session message）。

- `session_list` — 按标题 / id / 工作目录 / 工作区查找可发消息的会话，返回最新活跃时间、实时运行态、预设与归档状态
- `session_models` — 列出新会话可用的模型路由（provider、model、显示名、思考档位、默认选择），指定前先查
- `session_presets` — 列出新会话可用的 Agent 预设（id、显示名、描述、默认标记），指定前先查
- `session_send` — 向指定会话投递一条消息；单向投递，**发出即结束**，`reply: true` 时让对方把结果发回来
- `session_read` — 仅在用户明确要求时，读取某个会话最近的用户 / 助手消息
- `session_create` — 新建会话（可指定目录 / 标题 / Agent 预设 / 模型路由，或通过 `forkFrom` 从已有会话分叉上下文），并附一条首消息
- **交接卡片与内联 Chip** — 发送、创建或分叉会话成功后，点击回答下方的回执即可进入目标；Web 端收件卡片显示发送会话和简短预览，点击展开正文；DSH 0.3+ 已发送的用户消息气泡里，`[目标会话：<id>]` 会直接渲染成可点击跳转到目标的会话 Chip。
- **多入口派活与状态面板** — 输入框敲 `/` 选「**会话消息**」（按工作区分组、标注运行中会话），或在侧边栏右键任意会话点「**向此会话发消息**」，或在聊天记录中划选文字点「**发给其他会话**」一键引用并选目标；右侧「Session 面板」同步聚合本会话发出过的跨会话交接及其运行状态（点击直达）。

没有"原样直发"的命令行通道：要一字不改地发，直接去那个会话里说就行。

## 安装

```sh
dsh plugin --profile <name> add @laoyuehanni/dsh-session-tools
```

包内声明了 `dsh.bundle`，安装时会自动加入 profile 的 bundle 栈，无需手改 profile。装完重启 profile（或重载插件）。

验证：让模型"列一下可以发消息的会话"（`session_list`），再"给某某会话发：……"（`session_send`）。你自己在输入框敲 `/` 就能看到「会话消息」这一行。

## 工具

| 工具 | 作用 | 模型什么时候该用 |
|---|---|---|
| `session_list` | 列出可见会话：id、标题、cwd、所属工作区、创建与最近活跃时间、运行态、预设、归档 / 子代理标记；支持按 `workspace` 和 `includeArchived` 筛选 | 用户用自然语言提到某个会话时先定位它，或发消息前确认对方是否正在运行 |
| `session_models` | 列出本 Host 可在新会话运行的全部模型路由，含显示名、思考档位与默认选择 | `session_create` 要指定模型 / 档位之前，或用户问有哪些模型时 |
| `session_presets` | 列出本 Host 可在新会话运行的全部 Agent 预设，含显示名、描述与默认标记 | `session_create` 要指定预设之前，或用户随口提到某个预设时 |
| `session_send` | 把一条消息投递进另一个会话的收件箱 | 把活分给另一个会话，或回复一个把活分过来的会话 |
| `session_read` | 投影某个会话最近的 `user` / `assistant` 文本行 | 仅当用户要看那个会话说了什么——**绝不**用于跟进自己发出的消息 |
| `session_create` | 按目录建新会话（自动注册 Workspace），或通过 `forkFrom` 从当前/指定会话分叉上下文；可选设标题、预设与模型路由，并投递必填首消息 | 把独立工作挪进新会话，或带着当前上下文分叉并行探索 |

目标解析顺序：精确 id → 精确标题 → 忽略大小写的子串。标题有歧义时返回候选而不是猜。向自己、向子代理会话、向已归档会话发送都会被拒绝并说明原因。

`session_create` 的目录有三种给法：绝对路径、相对发起会话的路径，或者用户嘴里那个名字——Workspace 标题、目录末级段（如 `alpha`），或某个会话的标题。名字按本 Host 已登记的 Workspace 与可见会话目录匹配；命中多个时列出候选拒绝猜测，一个都不命中时列出已知目录。

它的 `message` 是必填的。零事件的会话在侧边栏不占行，不给首消息就创建出一个用户看不到、也点不进去的东西，所以工具直接拒绝；空会话请走侧边栏的「新建会话」按钮。

可选的模型路由指定新会话跑哪个模型：`provider` 与 `model` 一起传（`session_models` 会列出精确 id 与思考档位），可选 `reasoningEffort`。选择在首条消息投递之前写入，且**绝不会改动你的全局默认模型**。省略 `reasoningEffort` 时按已知信息补全：指定的模型若正是你在 GUI 最后一次手动切换选中的模型，就沿用那次手选的档位；否则用该模型 provider 声明的推荐档。

可选的 `agentPreset` 指定新会话跑哪个 Agent 预设：可以传精确 id，也可以传你嘴里那个称呼（「用那个写代码的预设」）。称呼在创建任何东西之前按预设名册的显示名解析（`session_presets` 列出名册；DSH 内置的标准 / 聊天 / PTC / 极简 / 创造五预设的显示名由插件按宿主内置文案补全，中文与英文称呼都能匹配）；命中多个时返回候选，一个不命中时返回完整名册，省略则用配置的默认预设。在没有预设名册的 Host 上指名预设会被明确拒绝，而不是被悄悄丢弃。

可选的 `forkFrom`（传 `"self"` 表示当前会话，或传目标会话 id / 标题）用于**分叉已有会话的历史上下文**（可配 `forkAtSeq` 指定截止事件序号，省略则切在最新完整回合边界），再按相同流程可选切模型、设标题并投递首条任务。分叉自动继承源会话的工作区与预设，不能与 `cwd` 或 `agentPreset` 同时传入。

六个工具均声明 `host: 'independent'`，在本地与 SSH 等远程执行环境会话下均可直接调用。

## 投递模型

投递是**单向、发完即结束**的。消息一送达，发起方这部分就结束了，无论对方是否回复；发起方之后不得读取或轮询目标。

结果重要时设 `reply: true`，插件会在正文末尾追加回信地址：

```
[来自会话「<发送方标题>」(<发送方 id>)]

<正文>

[回报方式：完成后用 session_send 把结果发给「<发送方标题>」(<发送方 id>)。发完即结束，不要等待或轮询。]
```

接收方用 `session_send` 发回即可，回信像普通消息一样进入发起方会话。两边都不需要读对方、也不需要轮询。

热会话和冷会话均通过宿主 `prompt` 准入，使用稳定请求 ID。`accepted` 表示宿主接受，`persisted: true` 表示宿主还确认了落盘检查点。结果为 `unknown` 时，用返回的 `requestId` 和相同目标、正文重试。首投结果未知时复用已返回的会话 ID。创建返回 `setup_failed` 时，先解决报告的配置问题，再提交首条消息。宿主可从已记录的事件恢复请求 ID，崩溃后的去重取决于事件是否已落盘。消息以普通用户来源投递，正文包含发起方身份。

## 「会话消息」与快捷入口用法

1. **输入框 `/` 菜单**：输入 `/` 选「会话消息」，在按工作区分组、带「运行中」角标的列表里挑一个会话（可搜索），会话 chip 插入在**光标处，不覆盖**已有文字。
2. **侧边栏右键菜单**（DSH 0.3+）：在侧边栏右键任意可发消息的会话，点「向此会话发消息」，直接把它的会话 chip 插入当前主会话的输入框。
3. **划选文字转发**（DSH 0.3+）：在聊天记录里划选一段内容，点击浮动栏里的「发给其他会话」，自动将选区引用进输入框并弹出会话选择器。
4. 接着写你的指令，例如"把接口变更同步给它，要它重新生成文档"。
5. 提交时 chip 序列化成 `[目标会话：<sessionId>]`，模型读到这个标记组织真正的正文并调用 `session_send`；在 DSH 0.3+ 的已发送气泡里，该标记会自动渲染成可点击跳转的内联会话 Chip。
6. **右侧 Session 面板**（DSH 0.3+）：在「跨会话交接」分组里集中查看本会话发出或创建的全部目标会话及其运行状态，点击直接跳转。

这个标记**刻意不是** `@[label](dsh-session:…)`：那个 URI 会让内置的 `session-reference` 插件注入目标会话的只读快照。方括号标记只是普通上下文，不会在背后读取任何会话内容。

## 环境要求

- DeepSeek Harness `>=0.2.2-rc.5`（当前类型检查与真实宿主契约测试对齐 `0.3.0-rc.5`，0.3+ 新增前端扩展均按需注入、旧宿主自动降级）
- Node `>= 22.19`
- Web profile（Client 半面向 `platform: web`）

唯一的运行时依赖是 peer `@deepseek-ai/schemastery`（`>=3.20.0 <4`），它提供本插件的 `Config` schema。其余 `@deepseek-ai/*` 引用仍然都是 `import type`，浏览器 bundle 的 React 与 Cordis 由 web shell 的冻结模块表提供。

## 配置

只有一个字段，可在插件页面即时修改：

| 字段 | 类型 | 默认值 | 含义 |
| --- | --- | --- | --- |
| `hideInPresets` | `string[]` | `['chat']` | 这些 Agent 预设下的 Agent 拿不到六个工具，输入框也隐藏 `/session-msg` 一行。空数组表示处处提供。 |

```yaml
- insert:
    - id: session-tools
      name: '@laoyuehanni/dsh-session-tools'
      config:
        hideInPresets: ['chat']   # 追加自己的预设 id，或用 [] 表示处处提供
```

工具仍然注册在 Host 上；被隐藏的预设下的 Agent 在自己的 scope 里被拒绝使用它们，会话换预设或列表变化时门禁会重新评估。没有 Agent 预设名册的部署不组合任何预设，因此不会隐藏任何东西。

## 实现要点

- **标题** 来自会话投影（`sessionProjections`，冷会话用可选的 `sessionProjectionCache`），不折叠日志，避免列表调用变慢。
- **归档 / 子代理判断** 读取 `workspaceRegistry.archivedSessionIds` 与会话头的 `origin`。
- **新建会话**：先把 `cwd` 解析成真实存在的目录（使用文件系统 `stat`）。参数不是目录时，按名字与 `workspaceRegistry.list()` 的标题/路径、以及可见会话的 `cwd` 匹配——分隔符、大小写与前后空格/下划线/连字符都归一化，所以口语名会落到侧边栏显示的那个目录。随后把目录注册成 Workspace（`workspaceRegistry.create`），再用 `workspaceId` 建会话——只传 `cwd` 建出来的会话不属于任何 Workspace，不会出现在侧边栏。省略 `cwd` 时继承调用方会话的目录；标题在 Agent 已加载时通过 `sessionTitle.rename` 设置，失败不视为错误。首消息是必填的，并走与 `session_send` 相同的交接路径，但准入结果未知时新会话可能暂时没有侧边栏行。可选的 `provider` / `model` / `reasoningEffort` 路由先对照 `sessionController.modelCatalog()` 校验（会话尚未创建，miss 零成本并附上完整目录），再在首条消息投递前经 `agent.model.select()` 写入——只给该会话追加一条 `model/selection` 事件，绝不触碰全局默认模型。可选的 `agentPreset` 同样在创建前对照 `agentPresets` 名册解析：精确 id 优先，其次对可用预设的显示名做归一化匹配（先精确、后包含），歧义列候选、miss 附全名册；无名册的部署指名预设会被拒绝而非静默丢弃。
- **读取会话**：`sessionQuery.readSurface(id)` 返回目标会话当前模型面，插件从中只投影 `user/message` 与 `assistant/message` 的 `text` 块——推理、图片、文件、工具调用与工具结果都不进结果。单条正文上限 4000 字，超出截断加省略号。
- **会话 chip** 是一个 `appearance: 'session'` 的 `ReferenceInsert`。它的序列化由插件自己注册的 trigger source（`codec.serialize`）负责，产出方括号标记。编辑器拒绝 chip 时，回退为把同样的标记以纯文本追加到已有草稿之后。
- **预设门禁** —— 组合在 `hideInPresets` 中某个预设下的 Agent，会为六个工具名拿到一条 `agent.ctx.tools.restrict({ deny: [...] })`，离开该预设时解除；插件在 `agent/created`、`agent-preset/selected` 与 volatile 配置变化时重新评估每个存活 Agent。浏览器半通过同步过来的 Config 读同一个字段，对这些会话隐藏 `/session-msg` 一行：日志已记录预设的会话从会话列表快照同步判定，日志没有记录的会话向 `agentPresets.composed` 读一次。

## 已知限制

- **旧版宿主（0.2.x）气泡里显示纯文本标记。** 在 DSH 0.3+ 上，插件通过 `uiConversation.userText` + `conversation.user.text.node` 将已发送消息中的 `[目标会话：<id>]` 渲染为可点击内联 Chip；缺少该扩展槽的旧宿主仍回退为纯文本。
- **选择面板的 `detail` 槽是左对齐的**（共享 `popupSelect` 外壳），目录与活跃时间仍在右侧合并显示；不过在 DSH 0.3+ 上已通过 `group` 按工作区吸顶分组、并通过 `badge` 单独标注「运行中」状态。
- **不保留跨重启的全局会话关系台账。** 插件只在当前会话的聊天历史里聚合并展示发出的交接记录，入站来源以 `[来自会话「…」(id)]` 信封留在目标会话历史里；上下文压缩之后，模型可能需要用 `session_list` 重新认一遍。
- **日志没有记录预设的会话会多显示一次。** `/session-msg` 的可用性是同步判定的，而空白会话的组合要从 Host 异步读取，所以读取落定之前打开的第一个 `/` 菜单里这一行仍然在；首轮前切换预设时缓存会随会话行更新自动失效，此后的每个菜单——以及日志已记录预设的会话——都按最新快照判定。

## 开发

```sh
pnpm install
pnpm run typecheck        # tsc --noEmit
pnpm run build:all        # tsc -> lib/，再用 tsdown -> lib/client.js
pnpm run check:decisions  # 决策记录校验
pnpm test                 # 验证 lib/ 的 Host 和 Client 产物
```

`lib/` 是构建产物，不入库；`prepublishOnly` 在每次发布前跑类型检查、决策记录校验、构建和测试。

非平凡变更必须在 [`docs/decisions/`](./docs/decisions) 留一条决策记录——格式与生命周期规则见它的 [README](./docs/decisions/README.md)，插件详情页文案见 [`docs/DETAIL.md`](./docs/DETAIL.md)，逐版本说明见 [`docs/releases/`](./docs/releases)。

## 许可

MIT
