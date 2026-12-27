<div align="center">

<img src="./icon.svg" width="64" height="64" alt="dsh-session-tools 图标" />

# dsh-session-tools

**面向 [DeepSeek Harness (dsh)][dsh] 的跨会话消息投递、会话创建分叉与多入口派活插件。**

<p>
  <a href="https://www.npmjs.com/package/@laoyuehanni/dsh-session-tools"><img src="https://img.shields.io/npm/v/%40laoyuehanni%2Fdsh-session-tools?color=cb3837" alt="npm version" height="20" /></a>
  <a href="https://www.npmjs.com/package/@laoyuehanni/dsh-session-tools"><img src="https://img.shields.io/npm/dm/%40laoyuehanni%2Fdsh-session-tools?color=0ea5e9" alt="npm downloads" height="20" /></a>
  <a href="https://github.com/deepseek-ai/deepseek-harness"><img src="https://img.shields.io/badge/dsh-%3E%3D0.3.0--rc.1-6366f1" alt="dsh >= 0.3.0-rc.1" height="20" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/github/license/LaoYueHanNi/dsh-session-tools" alt="MIT License" height="20" /></a>
</p>

**简体中文** · [English](./README.md)

[快速安装](#安装) · [六个工具](#工具) · [投递模型](#投递模型) · [快捷入口](#会话消息与快捷入口用法) · [配置](#配置) · [本地开发](#开发)

</div>

<p align="center">
  <img src="docs/images/hero_zh.jpg" alt="dsh-session-tools — 面向 DeepSeek Harness 的跨会话消息投递、会话创建分叉与多入口派活插件" width="100%" />
</p>

---

## 核心亮点

| 能力 | 一句话说明 |
| --- | --- |
| **六个跨会话工具** | 提供 `session_list`、`session_models`、`session_presets`、`session_send`、`session_read`、`session_create`，均声明 `host: 'independent'`，本地与 SSH/远程执行环境会话皆可调用。 |
| **单向投递契约** | `session_send` 发出即结束，杜绝发起方读取或轮询目标会话；`reply: true` 时自动附加回信地址，由接收方主动发回。 |
| **建会话与上下文分叉** | `session_create` 支持按路径/口语名新建会话并自动注册 Workspace，或通过 `forkFrom` 分叉已有会话上下文，可选指定模型路由与 Agent 预设。 |
| **交接卡片与内联 Chip** | 发送、创建、分叉成功后展示可点击回执卡片；Web 收件卡片支持预览展开；DSH 0.3+ 已发送气泡中的 `[目标会话：<id>]` 直接渲染为可点击会话 Chip。 |
| **多入口派活、面板与右侧栏标签页** | 支持输入框 `/` 菜单「会话消息」、侧边栏右键「向此会话发消息」、划选文字「发给其他会话」；右侧 Session 面板追踪本会话发出的交接，右侧 Sidebar 还提供「**会话消息**」标签页，按时间倒序集中浏览本会话发出与收到的全部跨会话消息。 |
| **按预设精细门禁** | 通过 `hideInPresets` 配置（默认 `['chat']`），在指定 Agent 预设下同时隐藏六个工具与 `/session-msg` 前端入口，支持热更新。 |

> 没有“原样直发”的命令行通道：要一字不改地发，直接去那个会话里说就行。

---

## 安装

需要 **dsh `>=0.3.0-rc.1`**、**Node `>=22.19`** 以及 **Web profile**（类型检查与真实宿主契约测试当前对齐 `0.4.0-rc.1`，同时保持 `0.3.x` 与 `0.4.x` 双版本运行时兼容；可选前端扩展按需注入，精简 profile 或早期 `0.3.x` 宿主自动降级）。

```sh
dsh plugin --profile web add @laoyuehanni/dsh-session-tools
```

> [!TIP]
> 包内声明了 `dsh.bundle`，执行 `add` 会自动挂入 profile 的 bundle 栈，无需手动修改配置。装完重启 profile（或重载插件）即可生效。

```sh
# 更新插件
dsh plugin --profile web update @laoyuehanni/dsh-session-tools

# 移除插件
dsh plugin --profile web remove @laoyuehanni/dsh-session-tools
```

**快速验证**：让模型“列一下可以发消息的会话”（`session_list`），再“给某某会话发：……”（`session_send`）；在输入框敲 `/` 即可看到「**会话消息**」（英文界面显示 Session message）。

---

## 工具

| 工具 | 作用 | 模型什么时候该用 |
| --- | --- | --- |
| `session_list` | 列出可见会话：id、标题、cwd、所属工作区、创建与最近活跃时间、运行态、预设、归档 / 子代理标记；支持按 `workspace` 和 `includeArchived` 筛选 | 用户用自然语言提到某个会话时先定位它，或发消息前确认对方是否正在运行 |
| `session_models` | 列出本 Host 可在新会话运行的全部模型路由，含显示名、思考档位与默认选择 | `session_create` 要指定模型 / 档位之前，或用户问有哪些模型时 |
| `session_presets` | 列出本 Host 可在新会话运行的全部 Agent 预设，含显示名、描述与默认标记 | `session_create` 要指定预设之前，或用户随口提到某个预设时 |
| `session_send` | 把一条消息投递进另一个会话的收件箱 | 把活分给另一个会话，或回复一个把活分过来的会话 |
| `session_read` | 投影某个会话最近的 `user` / `assistant` 文本行 | 仅当用户要看那个会话说了什么——**绝不**用于跟进自己发出的消息 |
| `session_create` | 按目录建新会话（自动注册 Workspace），或通过 `forkFrom` 从当前/指定会话分叉上下文；可选设标题、预设与模型路由，并投递必填首消息 | 把独立工作挪进新会话，或带着当前上下文分叉并行探索 |

目标解析顺序：精确 id → 精确标题 → 忽略大小写的子串。标题有歧义时返回候选而不是猜。向自己、向子代理会话、向已归档会话发送都会被拒绝并说明原因。

<details>
<summary>展开详情：<code>session_create</code> 的目录、模型路由、预设解析与分叉规则</summary>

- **目录三种给法**：绝对路径、相对发起会话的路径，或者用户嘴里那个名字（Workspace 标题、目录末级段如 `alpha`，或某个会话的标题）。名字按本 Host 已登记的 Workspace 与可见会话目录匹配；命中多个时列出候选拒绝猜测，一个都不命中时列出已知目录。
- **首消息必填**：零事件的会话在侧边栏不占行，不给首消息就创建出一个用户看不到、也点不进去的东西，所以工具直接拒绝；空会话请走侧边栏的「新建会话」按钮。
- **可选模型路由**：`provider` 与 `model` 一起传（`session_models` 会列出精确 id 与思考档位），可选 `reasoningEffort`。选择在首条消息投递之前写入，且**绝不会改动全局默认模型**。省略 `reasoningEffort` 时按已知信息补全：若正是 GUI 最后一次手动切换选中的模型，就沿用那次手选的档位；否则用该模型 provider 声明的推荐档。
- **可选 Agent 预设**：`agentPreset` 可传精确 id，也可传称呼（「用那个写代码的预设」）。称呼在创建任何东西之前按预设名册的显示名解析（`session_presets` 列出名册；DSH 内置的标准 / 聊天 / PTC / 极简 / 创造五预设的显示名由插件按宿主内置文案补全，中英文称呼都能匹配）；命中多个返回候选，未命中返回完整名册，省略则用配置的默认预设。在没有预设名册的 Host 上指名预设会被明确拒绝，而不是悄悄丢弃。
- **可选上下文分叉**：`forkFrom`（传 `"self"` 表示当前会话，或传目标会话 id / 标题）用于分叉已有会话的历史上下文（可配 `forkAtSeq` 指定截止事件序号，省略则切在最新完整回合边界），再按相同流程可选切模型、设标题并投递首条任务。分叉自动继承源会话的工作区与预设，不能与 `cwd` 或 `agentPreset` 同时传入。

</details>

---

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

---

## 「会话消息」与快捷入口用法

1. **输入框 `/` 菜单**：输入 `/` 选「会话消息」，在按工作区分组、带「运行中」角标的列表里挑一个会话（可搜索），会话 chip 插入在**光标处，不覆盖**已有文字。
2. **侧边栏右键菜单**（DSH 0.3+）：在侧边栏右键任意可发消息的会话，点「向此会话发消息」，直接把它的会话 chip 插入当前主会话的输入框。
3. **划选文字转发**（DSH 0.3+）：在聊天记录里划选一段内容，点击浮动栏里的「发给其他会话」，自动将选区引用进输入框并弹出会话选择器。
4. 接着写你的指令，例如“把接口变更同步给它，要它重新生成文档”。
5. 提交时 chip 序列化成 `[目标会话：<sessionId>]`，模型读到这个标记组织真正的正文并调用 `session_send`；在 DSH 0.3+ 的已发送气泡里，该标记会自动渲染成可点击跳转的内联会话 Chip。
6. **右侧 Session 面板**（DSH 0.3+）：在「跨会话交接」分组里集中查看本会话发出或创建的全部目标会话及其运行状态，点击直接跳转。
7. **右侧 Sidebar「会话消息」标签页**（DSH 0.3+，需宿主提供 `sidebarRightTabs`）：通过右侧栏标签栏 `+` 的引导页或命令面板（`session-tools.messages`）打开，按时间倒序混排展示当前会话发出的和收到的全部跨会话消息——支持「全部 / 发出 / 收到」计数过滤、对方实时标题与运行/归档状态、新建 / 分叉 / 回报 / 创建方标记、首句预览与点击直达对方会话（对方已不在列表时显示会话 ID 且不可点击）。仅整理本会话自己的快照与已同步的会话列表，不读取其它会话内容。

这个标记**刻意不是** `@[label](dsh-session:…)`：那个 URI 会让内置的 `session-reference` 插件注入目标会话的只读快照。方括号标记只是普通上下文，不会在背后读取任何会话内容。

<p align="center">
  <img src="docs/images/slash-menu_zh.png" alt="输入框 / 菜单中的「会话消息」入口实机截图" width="100%" />
</p>

<p align="center">
  <img src="docs/images/handoff-cards_zh.png" alt="跨会话交接回执卡片、收件预览卡片与已发送气泡内联会话 Chip 实机截图" width="100%" />
</p>

<p align="center">
  <img src="docs/images/session-messages_zh.png" alt="右侧边栏「会话消息」页签集中追踪本会话发出与收到的跨会话消息" width="100%" />
</p>

---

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

唯一的运行时依赖是 peer `@deepseek-ai/schemastery`（`>=3.20.0 <4`），用于提供 `Config` schema。其余 `@deepseek-ai/*` 引用均为 `import type`，浏览器 bundle 的 React 与 Cordis 由 web shell 的冻结模块表提供。

<details>
<summary>展开详情：核心实现要点</summary>

- **标题**：来自会话投影（`sessionProjections`，冷会话用可选的 `sessionProjectionCache`），不折叠日志，避免列表调用变慢。
- **归档 / 子代理判断**：读取 `workspaceRegistry.archivedSessionIds` 与会话头的 `origin`。
- **新建会话**：先把 `cwd` 解析成真实存在的目录（使用文件系统 `stat`）。参数不是目录时，按名字与 `workspaceRegistry.list()` 的标题/路径、以及可见会话的 `cwd` 匹配——分隔符、大小写与前后空格/下划线/连字符都归一化。随后把目录注册成 Workspace（`workspaceRegistry.create`），再用 `workspaceId` 建会话。省略 `cwd` 时继承调用方会话的目录；标题在 Agent 已加载时通过 `sessionTitle.rename` 设置，失败不视为错误。首消息走与 `session_send` 相同的交接路径；`provider` / `model` / `reasoningEffort` 与 `agentPreset` 均在创建前完成校验与解析，避免产生无效会话。
- **读取会话**：`sessionQuery.readSurface(id)` 返回目标会话当前模型面，插件从中只投影 `user/message` 与 `assistant/message` 的 `text` 块——推理、图片、文件、工具调用与工具结果都不进结果。单条正文上限 4000 字，超出截断加省略号。
- **会话 chip**：`appearance: 'session'` 的 `ReferenceInsert`。序列化由插件自己注册的 trigger source（`codec.serialize`）负责，产出方括号标记；编辑器拒绝 chip 时回退为纯文本追加。
- **预设门禁**：组合在 `hideInPresets` 中某个预设下的 Agent 会为六个工具名拿到一条 `agent.ctx.tools.restrict({ deny: [...] })`，离开该预设时解除；在 `agent/created`、`agent-preset/selected` 与 volatile 配置变化时重新评估。浏览器半通过同步过来的 Config 读同一个字段：日志已记录预设的会话从会话列表快照同步判定，日志未记录的会话向 `agentPresets.composed` 读一次。

</details>

---

## 已知限制

- **精简 profile 或早期 0.3.x 宿主气泡里显示纯文本标记。** 当宿主提供 `uiConversation.userText` 与 `conversation.user.text.node` 时，已发送消息中的 `[目标会话：<id>]` 会渲染为可点击内联 Chip；缺少该扩展槽的环境仍回退为纯文本。
- **选择面板的 `detail` 槽是左对齐的**（共享 `popupSelect` 外壳），目录与活跃时间仍在右侧合并显示；不过在 DSH 0.3+ 上已通过 `group` 按工作区吸顶分组、并通过 `badge` 单独标注「运行中」状态。
- **不保留跨重启的全局会话关系台账。** 插件只在当前会话的聊天历史里聚合并展示发出的交接记录，入站来源以 `[来自会话「…」(id)]` 信封留在目标会话历史里；上下文压缩之后，模型可能需要用 `session_list` 重新认一遍。
- **日志没有记录预设的会话会多显示一次。** `/session-msg` 的可用性是同步判定的，而空白会话的组合要从 Host 异步读取，所以读取落定之前打开的第一个 `/` 菜单里这一行仍然在；首轮前切换预设时缓存会随会话行更新自动失效，此后的每个菜单——以及日志已记录预设的会话——都按最新快照判定。

---

## 开发

```sh
pnpm install
pnpm run typecheck        # tsc --noEmit
pnpm run build:all        # tsc -> lib/，再用 tsdown -> lib/client.js
pnpm run check:decisions  # 决策记录校验
pnpm test                 # 验证 lib/ 的 Host 和 Client 产物
```

`lib/` 是构建产物，不入库；`prepublishOnly` 在每次发布前跑类型检查、决策记录校验、构建和测试。

非平凡变更必须在 [`docs/decisions/`](./docs/decisions) 留一条决策记录——格式与生命周期规则见它的 [README](./docs/decisions/README.md)，插件详情页文案见 [`docs/DETAIL.zh.md`](./docs/DETAIL.zh.md) / [`docs/DETAIL.md`](./docs/DETAIL.md)，统一更新日志见 [`CHANGELOG.md`](./CHANGELOG.md)（推送 tag 时自动同步为 GitHub Release），逐版本详述见 [`docs/releases/`](./docs/releases)。

## 许可

[MIT](./LICENSE)

---

[dsh]: https://github.com/deepseek-ai/deepseek-harness
