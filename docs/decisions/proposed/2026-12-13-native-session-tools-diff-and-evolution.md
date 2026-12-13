# DR: 与 DSH 0.3.0-rc.1 原生会话工具的差异对照与演进路线

Status: proposed

## Problem

DSH `0.3.0-rc.1` 在上游新增或完善了一组会话相关内置工具包：
- `@deepseek-ai/dsh-tool-session-list`（`list_workspace`、`list_session`）：只读列举工作区与非子代理会话元数据（ID、标题、创建/更新时间），默认未挂载到标准 profile。
- `@deepseek-ai/dsh-tool-session-control`（`session_send_message`）：向指定普通 Web 会话投递带发送方归属的消息（禁止发给自己、已归档会话或子代理独占会话），默认 `disabled: true`。
- `@deepseek-ai/dsh-experimental-tool-session-query`（`session_search`、`session_event_search`、`session_trace`、`session_event_trace`、`session_event_read`）：实验性工作区授权的历史会话全文检索、谱系追踪与单事件精读，默认未安装。

与此同时，`dsh-session-tools` 当前提供 6 个面向跨会话协作的工具（`session_list`、`session_send`、`session_read`、`session_create`、`session_rename`、`session_archive`）及配套前端卡片/候选选择器 UI。虽然 0.3.0-rc.1 默认未启用上述原生工具，但长远看两者在“列举会话”“跨会话发消息”“读取历史”上存在概念重叠，也存在明显的能力与交互边界差异。需要先把真实差异沉淀下来，再决定后续是保持兼容基线、按宿主探测避让，还是向编排护栏方向演进。

## Proposal

本提案先固化 **0.3.0-rc.1 原生工具 vs `dsh-session-tools` 的事实差异表**，暂不收缩现有 6 工具，待后续评审明确演进方向后再拆分为实施记录：

| 维度 | DSH 0.3.0-rc.1 原生工具 | `dsh-session-tools`（当前） |
| --- | --- | --- |
| 默认启用状态 | `tool-session-list` 未默认挂载；`tool-session-control` 默认 `disabled: true`；`tool-session-query` 为实验包 | 安装本插件即提供完整 6 工具与前端卡片/候选选择器 |
| 覆盖操作面 | 列举（只读）+ 发消息 + 实验性检索/谱系；**无**跨会话新建、重命名、归档 | 列举、发送、读取、**新建**（支持跨目录/模型选择）、**重命名**、**归档** |
| 跨会话投递体验 | `session_send_message` 为通用文本卡片，单向投递 | 专用 handoff 卡片、候选会话选择器、明确单向投递+回调协议提示词 |
| 历史读取方式 | `tool-session-query` 偏全文搜索、事件级 `seq` 精读与谱系追踪 | `session_read` 面向用户明确要求的会话摘要/近期对话浏览 |
| 宿主版本覆盖 | 仅 0.3.0+ | 同时兼容 `>=0.2.2-rc.5` 与 `0.3.0-rc.1` |

后续评审候选演进方向（三选一或组合）：
1. **维持 6 工具全集基线**：继续作为开箱即用的完整跨会话协作套件，适合原生工具尚未默认开启的阶段。
2. **宿主能力探测与自动避让**：若检测到宿主已启用 `list_session` / `session_send_message`，可按配置自动隐藏重叠工具或降级提示，避免模型工具表重复。
3. **差异化向编排护栏演进**：聚焦原生工具不覆盖的能力——跨会话新建、工作区/模型引导、编排护栏（如 `max_depth` 递归深度限制、`tool_filter` 工具白名单、结构化消息摘录与回执协议）。

## Alternatives considered

- **在 0.3.0-rc.1 适配阶段直接删减 `session_list` 与 `session_send`**：上游原生工具在 0.3.0-rc.1 默认未开启，且 0.2.x 宿主根本不存在这些工具，直接删减会导致开箱即用体验断裂。
- **不做对比直接投入开发编排护栏**：尚未与用户对齐原生工具的长期演进边界，贸然堆叠护栏配置可能与上游未来能力重复或增加心智负担。

## Acceptance criteria

- 明确选定上述演进方向（维持全集 / 探测避让 / 编排护栏聚焦），并给出每个现有工具的保留、合并或下线结论。
- 任何工具面变化均不违背本仓库核心契约（投递保持单向，不引入发起方轮询目标会话的路径）。
- 决策落地时将本提案推进为 `implemented` 或拆分为具体实施 DR。

## Risks

- 若后续 DSH 0.3.x/0.4.x 默认开启 `tool-session-list` 与 `tool-session-control`，同时安装本插件可能导致模型上下文中出现功能相近的双套工具，增加模型选错工具的概率。
- 主动暂缓工具面收缩与护栏开发，待与维护者充分讨论后再做结构性调整。
