/**
 * Session tools for DeepSeek Harness: list visible Sessions, hand one message
 * to another Session, or move separate work into a new Session.
 *
 * Delivery goes through the Session controller's `prompt` method, so it reuses
 * the same admission path as the Web client: request deduplication by
 * `requestId` and explicit resume of a cold Session. Acceptance is not persistence.
 *
 * @module dsh-session-tools
 */

import { stat } from 'node:fs/promises'
import type { Context, Volatile } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
// Type-only: pulls the ctx.tools declaration merge into this program.
import type {} from '@deepseek-ai/dsh-tools'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
// Type-only: pulls the ctx.sessionController declaration merge into this program.
import type {} from '@deepseek-ai/dsh-api-session-controller'
// Type-only: pulls the ctx.sessionQuery declaration merge into this program.
import type {} from '@deepseek-ai/dsh-session-query'
// Type-only: pulls the ctx.agents and ctx.sessions declaration merges into this program.
import type {} from '@deepseek-ai/dsh-agent'
import type { Agent, ModelSelection } from '@deepseek-ai/dsh-agent'
// Type-only: pulls the ctx.workspaceRegistry declaration merge into this program.
import type {} from '@deepseek-ai/dsh-workspace'
// Type-only: pulls the ctx.sessionProjections declaration merge into this program.
import type {} from '@deepseek-ai/dsh-session-projection'
// Type-only: pulls the ctx.sessionTitle declaration merge into this program.
import type {} from '@deepseek-ai/dsh-session-title'
import { DEFAULT_HIDE_IN_PRESETS } from './types.ts'

export const name = 'session-tools'

export const inject = ['tools', 'sessionController', 'sessionQuery', 'sessions', 'agents']

/** Payload emitted on `session-tools/session-created` after `session_create` spawns and hands off a Session. */
export interface SessionToolsCreatedEvent {
  readonly fromSessionId: string
  readonly toSessionId: string
  readonly title?: string
  readonly workspaceId: string
  readonly cwd: string
  readonly createdAt: number
}

/** Payload emitted on `session-tools/message-sent` after `session_send` receives an accepted delivery receipt. */
export interface SessionToolsMessageSentEvent {
  readonly fromSessionId: string
  readonly toSessionId: string
  readonly reply: boolean
  readonly sentAt: number
}

declare module '@deepseek-ai/cordis' {
  interface Events {
    /**
     * One session committed a different agent preset to its durable log.
     * Mirrors `@deepseek-ai/dsh-agent-preset-registry/types`, a package this
     * plugin deliberately does not depend on.
     * @mode emit
     */
    'agent-preset/selected'(sessionId: string, agentPreset: string): void
    /**
     * Volatile config values were committed into the running fiber without a
     * remount. Mirrors `@deepseek-ai/cordis-plugin-loader`.
     * @mode emit
     */
    'loader/volatile-update'(paths: readonly (readonly string[])[]): void
    /**
     * `session_create` created a new Session and submitted its opening handoff message.
     * @mode emit
     * @param event - lineage, Workspace, and working directory of the created Session.
     */
    'session-tools/session-created'(event: SessionToolsCreatedEvent): void
    /**
     * `session_send` delivered a message accepted by the target Session.
     * @mode emit
     * @param event - sender, recipient, and reply-request metadata.
     */
    'session-tools/message-sent'(event: SessionToolsMessageSentEvent): void
  }
}

/** Live configuration of the Host half; the browser half reads the same field through its synced Config. */
export interface Config {
  /**
   * Agent preset ids whose Agents never receive this plugin's tools. Editable
   * live: every live Agent is re-evaluated when the list changes.
   */
  hideInPresets: Volatile<string[]>
}

/** Runtime schema for {@link Config}; the volatile field is what the Plugins page edits in place. */
export const Config = z.object({
  hideInPresets: z.array(z.string().pattern(/\S/u)).default([...DEFAULT_HIDE_IN_PRESETS]).volatile()
    .description('Agent preset ids whose Agents never receive the session tools and whose composer hides the /session-msg command. An empty list offers them everywhere.'),
})

/** Rows returned when the caller does not ask for a size. */
const DEFAULT_LIMIT = 20

/** Largest page a single `session_list` call may return. */
const MAX_LIMIT = 50

/** Ambiguous or missing targets report at most this many candidates. */
const MAX_CANDIDATES = 5

/** Message rows a `session_read` call returns when the caller names no size. */
const DEFAULT_READ_LIMIT = 20

/** Largest message page a single `session_read` call may return. */
const MAX_READ_LIMIT = 50

/** Longest single message text echoed back to the reading model. */
const MAX_MESSAGE_CHARS = 4000

/** Model rows an unavailable-route error lists before it is cut. */
const MAX_CATALOG_ROWS = 40

/** Preset rows a roster error lists before it is cut. */
const MAX_PRESET_ROWS = 20

/** Roles a read may project; the surface also carries system, developer, and tool rows. */
const READ_ROLES = ['user', 'assistant'] as const

type ReadRole = (typeof READ_ROLES)[number]

/** Display copy this plugin falls back to for one shipped Agent preset. */
interface BuiltInPresetCopy {
  /** Primary display name, in the language this Host's users speak. */
  readonly name: string
  /** Names the preset also answers to in the other shipped language. */
  readonly aliasNames: readonly string[]
  readonly description: string
}

/**
 * Display copy for the four Agent presets DSH ships built in, checked against
 * the Web client dictionaries (dsh-client-ui-agent-preset/src/client/locales.ts).
 *
 * A shipped preset's Host declaration deliberately publishes no `name`: its
 * localized copy lives only in the Web client's locale dictionaries, which
 * Host-side tools cannot read. Without this fallback the roster lists bare
 * ids ("cordis"), so neither `session_presets` nor spoken-name matching can
 * answer to what the user actually says. The rule mirrors
 * `dsh-agent-preset-registry/display`: a declaration that publishes its own
 * `name` owns its copy and never sees this table, so an upstream declaration
 * that starts naming itself takes over automatically.
 */
const BUILT_IN_PRESET_COPY: Readonly<Record<string, BuiltInPresetCopy>> = {
  standard: {
    name: '标准模式',
    aliasNames: ['Standard mode'],
    description: '处理代码、文件和资料，适合大多数任务。Agent 会按需使用检索、编辑和终端等工具。',
  },
  chat: {
    name: '聊天模式',
    aliasNames: ['Chat mode'],
    description: '接近 DeepSeek 网页端的对话体验：按需联网搜索、阅读链接后作答。不读写文件，也不运行命令。',
  },
  ptc: {
    name: 'PTC 模式',
    aliasNames: ['PTC mode'],
    description: '包含标准模式的所有能力，更适合批量调用工具，并对结果进行筛选、整理、去重、统计或汇总的任务。',
  },
  minimal: {
    name: '极简模式',
    aliasNames: ['Minimal mode'],
    description: 'Agent 使用终端和图片读取工具，并支持上下文压缩，适合测试和对比其基础表现。',
  },
  cordis: {
    name: '创造模式',
    aliasNames: ['Creator mode'],
    description: '用对话定制 DSH：让 Agent 编写插件，添加新功能或界面；也能组合工具和提示词，创建自己的模式。',
  },
}

const LIST_DESCRIPTION = [
  'Discover Sessions, excluding the calling Session. Archived and delegated Sessions are included and marked (pass includeArchived: false to hide archived ones), but cannot be messaged; blank Sessions may be listed and addressed by ID.',
  'Returns sessionId, title, working directory, creation time, latest activity time (updatedAt, sorted newest activity first when available), live running flag, Agent preset, Workspace id, and archived/delegated flags.',
  'Use it to resolve a conversation the user names in prose before calling session_send, or to inspect whether a target is currently running before choosing queue vs steer.',
].join(' ')

const MODELS_DESCRIPTION = [
  'List the model routes this Host can run in a new Session: provider id, model id, display name, supported reasoning efforts, and the current default selection.',
  'Call it before session_create names a provider, model, or reasoning effort you are not sure about — including whenever the user names a model informally ("glm5.3", "minimax m3.1f", "go 的 v4.1flash"): match what they said against the display names and ids here instead of searching configuration files.',
  'These are Host-wide routes for new Sessions; subagent model selection is a separate surface with its own restrictions.',
].join(' ')

const PRESETS_DESCRIPTION = [
  'List the Agent presets this Host can run in a new Session: preset id, display name, description, the default mark, and any activation failure.',
  'Call it before session_create names an agentPreset you are not sure about — including whenever the user refers to a preset informally ("the coding preset", "用那个写代码的预设"): match what they said against the names and descriptions here instead of guessing an id.',
  'An empty roster means this deployment composes no Agent presets; omit agentPreset then.',
].join(' ')

const HANDOFF_RESPONSE = 'Run routine lookups and delivery without announcing each step. If the user only requested a handoff and it was accepted, respond in one short sentence in the user’s language. Do not repeat the task text, IDs, model settings, or receipt fields unless the user asks. Explain failures, uncertain delivery, or work you actually performed when relevant.'

const SEND_DESCRIPTION = [
  'Send one message to another Session and let it run on its own.',
  'The message enters that Session as a user message and may start a new turn there, so delivery is not execution confirmation.',
  'One-way by default. Set reply to true when you need the result: the delivered text then tells the target how to send its answer back to you.',
  'Never read or poll the target afterwards. A delivered message ends your part whether or not it answers. An answer reaches you the same way, as a message from another Session, so there is nothing to watch for.',
  'When the prompt opens with a target marker the user picked in the composer — `[目标会话：<sessionId>]` on a Chinese interface, `[Target session: <sessionId>]` on an English one — that Session is the target and the rest of the prompt is an INSTRUCTION about what to send: compose the message yourself (including asking for a report when the user wants one) instead of forwarding the instruction verbatim. Pass the sessionId in the marker directly as target.',
  'For status unknown, retry with the returned requestId and the same target, message, mode and reply. Do not create a new request id for a retry. Accepted confirms admission; persisted additionally confirms a host durability checkpoint. Neither reports execution.',
  'Pass target as a Session id or an exact Session title; an ambiguous title is rejected with candidates to choose from.',
  HANDOFF_RESPONSE,
].join(' ')

const CREATE_DESCRIPTION = [
  'Create a new Session in a directory this Host knows, then hand it its first message.',
  'Call it whenever the user wants work started, opened, or moved into a separate conversation, including when they name the place informally ("the alpha project", "that checkout from yesterday") instead of spelling a path.',
  'cwd accepts an absolute path, a path relative to the calling Session directory, or the name of a directory this Host already knows as a Workspace or a Session working directory, including a Session title the user referred to. A name matching several directories is rejected with candidates instead of guessed.',
  'message is required: a Session that never received an event stays blank and never appears in the sidebar, so every creation carries the task that Session starts with. For an empty conversation, the user creates one with the sidebar button.',
  'Pass provider and model together when the user names a model for the new Session ("open one with glm5.3"): call session_models first to resolve what they said against the exact provider and model ids. An unavailable route fails before anything is created, with the full model catalog attached so you can retry with the exact id. reasoningEffort is optional and must be one the model supports; when omitted, the Session reuses the effort you last selected manually for the same model (the Host default selection), else the model provider\'s recommended default effort.',
  'agentPreset optionally names the Agent preset the new Session runs: pass the exact id, or the name the user called the preset by ("the coding preset"). A name is matched against the roster\'s display names, several matches list the candidates, and a miss fails with the full roster attached before anything is created; call session_presets to see the ids and names first. Omit to use the configured default preset.',
  'Pass forkFrom ("self" for the calling Session, or another Session id or title) to branch an existing conversation with its history instead of starting blank; optionally pass forkAtSeq to cut at an exact event sequence (omitting it forks at the latest completed turn boundary). forkFrom inherits the source Workspace and preset, so do not combine it with cwd or agentPreset.',
  'The new Session joins the Workspace registered at its directory.',
  'If delivery status is unknown, do not create another Session: call session_send with the returned sessionId and requestId and the same message and reply.',
  'If status is setup_failed, the Session was created but no message was submitted. Tell the user which Session exists and what needs fixing before sending to it.',
  'Set reply to true when the new Session should send its result back to you when it finishes.',
  HANDOFF_RESPONSE,
].join(' ')

const READ_DESCRIPTION = [
  'Read the recent messages of one Session, only when the user explicitly asks to see what that Session said.',
  'Never call it to follow up on your own session_send and never poll another Session: once a message is delivered your task is over, whether or not the target has replied.',
  'Pass target as a Session id or an exact Session title; an ambiguous title is rejected with candidates to choose from.',
  'Returns only user and assistant rows that carry text, so tool calls and results are summarized away.',
].join(' ')

/** The Session header facts these tools read, structurally typed. */
interface SessionHeaderLike {
  readonly id: string
  readonly createdAt: number
  readonly cwd?: string
  readonly origin?: string
}

/** One listed logical Session, reduced to the header these tools need. */
interface SessionRecordLike {
  readonly header: SessionHeaderLike
}

/** One projected row in `session_list` output. */
interface SessionRow {
  readonly sessionId: string
  readonly title: string
  readonly createdAt: number
  readonly updatedAt?: number
  readonly cwd?: string
  readonly workspaceId?: string
  readonly running?: boolean
  readonly agentPreset?: string
  readonly archived?: boolean
  readonly delegated?: boolean
}

/** One directory resource inside a DSH 0.4+ Workspace environment. */
interface EnvironmentResourceLike {
  readonly kind?: unknown
  readonly path?: unknown
}

/** Minimal DSH 0.4+ Workspace environment snapshot. */
interface EnvironmentLike {
  readonly resources?: readonly EnvironmentResourceLike[]
}

/** Minimal DSH 0.4+ environment store on `ctx.workspaceRegistry.environments`. */
interface WorkspaceEnvironmentsLike {
  mainDirectory?(id: string): string
  get?(id: string): EnvironmentLike | undefined
}

/** One durable Workspace across DSH 0.3 (`path`) and DSH 0.4+ (`defaultEnvironmentId`). */
interface WorkspaceLike {
  readonly id?: string
  readonly path?: string
  readonly defaultEnvironmentId?: string
  readonly title?: string
  readonly sessionIds?: readonly string[]
  getSessionHeaders?(): readonly SessionHeaderLike[]
}

/** Directory-owning Workspace registry, as this plugin consumes it. */
interface WorkspaceRegistryLike {
  create(cwd: string): Promise<{ readonly id: string }>
  readonly archivedSessionIds?: readonly string[]
  readonly environments?: WorkspaceEnvironmentsLike
  list?(): readonly WorkspaceLike[]
  get?(id: string): WorkspaceLike | undefined
  resolveByPath?(path: string): Promise<unknown>
  resolveBySession?(sessionId: string): WorkspaceLike | undefined
}

/** One requested model route, exactly as the caller spelled it. */
interface ModelRoute {
  readonly provider: string
  readonly model: string
  readonly reasoningEffort?: string
}

/** Reasoning effort metadata for one catalog model entry. */
interface ModelCatalogEffortLike {
  readonly id: string
}

/** One catalog model entry returned by `ctx.modelController.catalog()`. */
interface ModelCatalogEntryLike {
  readonly id: string
  readonly name?: string
  readonly reasoning?: {
    readonly efforts?: readonly ModelCatalogEffortLike[]
    readonly defaultEffort?: string
  }
}

/** One provider group inside the Host model catalog. */
interface ModelCatalogGroupLike {
  readonly id: string
  readonly models: readonly ModelCatalogEntryLike[]
}

/** Minimal Host model catalog returned by `ctx.modelController.catalog()` (DSH 0.3+). */
interface ModelCatalogLike {
  readonly default: {
    readonly provider: string
    readonly model: string
    readonly reasoningEffort?: string
  }
  readonly groups: readonly ModelCatalogGroupLike[]
}

/** Minimal 0.3+ `ctx.modelController` service shape. */
interface ModelControllerLike {
  catalog(): Promise<ModelCatalogLike>
}

/** One declared Agent preset, reduced to the display facts this plugin reads. */
interface PresetLike {
  readonly id: string
  readonly name?: string
  readonly description?: string
  readonly broken?: string
}

/**
 * One roster row after built-in display-copy fallback: the declaration, plus
 * the localized alias names a shipped preset also answers to in matching.
 * Alias names never surface in tool output.
 */
type RosterPreset = PresetLike & { readonly aliasNames?: readonly string[] }

/** Preset registry as this plugin consumes it: the roster and the default id. */
interface AgentPresetsLike {
  readonly defaultId: string
  list(): Promise<readonly PresetLike[]>
  /** Preset one live Agent is composed under; absent on a registry without that runtime face. */
  composedPreset?(ctx: Context): string | undefined
}

/** One directory this Host already knows by name: a Workspace or a Session directory. */
interface KnownDirectory {
  readonly path: string
  readonly title?: string
  /** Set for DSH 0.4+ environment-backed Workspaces so shared-directory disambiguation preserves the matched Workspace id. */
  readonly workspaceId?: string
  /** Main directory of the matched Workspace when this entry represents an additional environment directory. */
  readonly workspaceMainPath?: string
}

/** Resolved creation target directory and optional pre-resolved Workspace id. */
interface ResolvedCreateTarget {
  readonly cwd: string
  readonly workspaceId?: string
}

/** Projection reader used to answer display metadata (`getProjections` / `getProjectionsFromCache`). */
interface ProjectionsLike {
  getProjections?(session: unknown, keys: readonly string[]): { readonly values?: ProjectionValues; readonly error?: unknown } | undefined
  getProjectionsFromCache?(
    header: unknown,
    keys: readonly string[],
    options?: { readonly acceptLowerFormatVersion?: boolean },
  ): { readonly values?: ProjectionValues; readonly error?: unknown } | undefined
}

/** The projection keys a Session listing is answered from. */
interface ProjectionValues {
  readonly title?: unknown
  readonly subagent?: unknown
  readonly agentPreset?: unknown
  readonly sessionListMetadata?: { readonly lastPromptAt?: unknown } | null
}

/** Projected facts for one listed Session, read without folding its log. */
interface ProjectedSessionInfo {
  readonly title?: string
  readonly lastPromptAt?: number
  readonly agentPreset?: string
}

/** Optional 0.3+ list-metadata reader on `ctx.sessionQuery`. */
interface SessionListMetadataHost {
  getListMetadata?(session: unknown): { readonly lastPromptAt?: unknown } | undefined
}

/** Optional 0.3+ fork capability on `ctx.sessionController`. */
interface SessionForkHost {
  fork?(request: { readonly sessionId: string; readonly atSeq?: number }): Promise<{ readonly sessionId: string }>
}

/** A tool execution fact surface: cancellation, call identity, and calling Agent. */
interface ExecLike {
  readonly signal: AbortSignal
  readonly callId: string
  readonly agent?: {
    readonly session?: {
      readonly id: string
      readonly header?: SessionHeaderLike
    }
  }
}

/** Sender identity plus whether a report was requested. */
interface HandoffOptions {
  readonly senderId?: string
  readonly senderTitle?: string
  readonly reply: boolean
}

/** Delivery inputs shared by `session_send` and `session_create`. */
interface DeliveryOptions {
  readonly mode: 'queue' | 'steer'
  readonly requestId: string
}

type DeliveryReceipt =
  | { readonly accepted: true; readonly persisted: boolean; readonly status: 'accepted' }
  | { readonly accepted: false; readonly persisted: false; readonly status: 'unknown' }

type Resolution =
  | { readonly kind: 'found'; readonly record: SessionRecordLike }
  | { readonly kind: 'self' }
  | { readonly kind: 'ambiguous'; readonly candidates: readonly SessionRecordLike[] }
  | { readonly kind: 'missing'; readonly candidates: readonly SessionRecordLike[] }

/**
 * Register all six tools for the lifetime of the plugin fiber.
 * @param ctx - Host context.
 * @param config - validated plugin config.
 */
export function apply(ctx: Context, config: Config): void {
  /** Names this plugin registered, which the per-preset gate denies as one set. */
  const toolNames: string[] = []
  const register = (tool: ToolDefinition): void => {
    toolNames.push(tool.name)
    ctx.tools.register(tool)
  }

  register({
    name: 'session_list',
    host: 'independent',
    description: LIST_DESCRIPTION,
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Case-insensitive text matched against Session titles, ids, and working directories. Omit to list the most recent Sessions.',
        },
        workspace: {
          type: 'string',
          description: 'Filter to Sessions belonging to one Workspace, matched by Workspace id, title, path, or directory tail.',
        },
        includeArchived: {
          type: 'boolean',
          description: 'Include archived Sessions in the listing (marked archived: true). Defaults to true; pass false to list only active Sessions.',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: MAX_LIMIT,
          description: `Maximum number of rows to return; defaults to ${DEFAULT_LIMIT}.`,
        },
      },
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          sessions: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                sessionId: { type: 'string' },
                title: { type: 'string' },
                cwd: { type: 'string' },
                workspaceId: { type: 'string' },
                createdAt: { type: 'integer' },
                updatedAt: { type: 'integer' },
                running: { type: 'boolean' },
                agentPreset: { type: 'string' },
                archived: { type: 'boolean' },
                delegated: { type: 'boolean' },
              },
              required: ['sessionId', 'title', 'createdAt'],
              additionalProperties: false,
            },
          },
          total: { type: 'integer' },
          shown: { type: 'integer' },
        },
        required: ['sessions', 'total', 'shown'],
        additionalProperties: false,
      },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    isConcurrencySafe: () => true,
    presentCall: () => ({ card: 'generic', title: '列出可发消息的会话', kind: 'read' }),
    async execute(args, exec) {
      const input = args as { query?: unknown, workspace?: unknown, includeArchived?: unknown, limit?: unknown }
      const requested = input.limit === undefined ? DEFAULT_LIMIT : Number(input.limit)
      const limit = Number.isSafeInteger(requested) && requested > 0
        ? Math.min(requested, MAX_LIMIT)
        : DEFAULT_LIMIT
      const query = (typeof input.query === 'string' ? input.query : '').trim().toLowerCase()
      const workspace = (typeof input.workspace === 'string' ? input.workspace : '').trim()
      const includeArchived = input.includeArchived !== false
      const rows = await collectSessions(ctx, exec as ExecLike, { query, workspace, includeArchived })
      return {
        sessions: rows.slice(0, limit),
        total: rows.length,
        shown: Math.min(rows.length, limit),
      }
    },
  })

  register({
    name: 'session_models',
    host: 'independent',
    description: MODELS_DESCRIPTION,
    parameters: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          default: {
            type: 'object',
            properties: {
              provider: { type: 'string' },
              model: { type: 'string' },
              reasoningEffort: { type: 'string' },
            },
            required: ['provider', 'model'],
            additionalProperties: false,
          },
          models: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                provider: { type: 'string' },
                model: { type: 'string' },
                name: { type: 'string' },
                efforts: { type: 'array', items: { type: 'string' } },
                defaultEffort: { type: 'string' },
              },
              required: ['provider', 'model'],
              additionalProperties: false,
            },
          },
          total: { type: 'integer' },
        },
        required: ['default', 'models', 'total'],
        additionalProperties: false,
      },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    isConcurrencySafe: () => true,
    presentCall: () => ({ card: 'generic', title: '查看可用模型', kind: 'read' }),
    async execute() {
      let catalog: ModelCatalogLike
      try {
        catalog = await readModelCatalog(ctx)
      } catch (error: unknown) {
        throw new Error(`session_models cannot read the model catalog: ${error instanceof Error ? error.message : String(error)}`)
      }
      const models: {
        provider: string
        model: string
        name?: string
        efforts?: string[]
        defaultEffort?: string
      }[] = []
      for (const group of catalog.groups) {
        for (const entry of group.models) {
          const efforts = entry.reasoning?.efforts ?? []
          const defaultEffort = entry.reasoning?.defaultEffort
          models.push({
            provider: group.id,
            model: entry.id,
            ...(typeof entry.name === 'string' && entry.name !== '' ? { name: entry.name } : {}),
            ...(efforts.length > 0
              ? {
                efforts: efforts.map(candidate => candidate.id),
                ...(typeof defaultEffort === 'string' ? { defaultEffort } : {}),
              }
              : {}),
          })
        }
      }
      return {
        default: {
          provider: catalog.default.provider,
          model: catalog.default.model,
          ...(catalog.default.reasoningEffort === undefined
            ? {}
            : { reasoningEffort: catalog.default.reasoningEffort as string }),
        },
        models,
        total: models.length,
      }
    },
  })

  register({
    name: 'session_presets',
    host: 'independent',
    description: PRESETS_DESCRIPTION,
    parameters: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          presets: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                name: { type: 'string' },
                description: { type: 'string' },
                isDefault: { type: 'boolean' },
                broken: { type: 'string' },
              },
              required: ['id'],
              additionalProperties: false,
            },
          },
          total: { type: 'integer' },
        },
        required: ['presets', 'total'],
        additionalProperties: false,
      },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    isConcurrencySafe: () => true,
    presentCall: () => ({ card: 'generic', title: '查看可用预设', kind: 'read' }),
    async execute() {
      const presets = ctx.get('agentPresets') as AgentPresetsLike | undefined
      if (presets === undefined) return { presets: [], total: 0 }
      const roster = await presetRoster(presets)
      const rows = roster.map(preset => ({
        id: preset.id,
        ...(preset.name === undefined ? {} : { name: preset.name }),
        ...(preset.description === undefined ? {} : { description: preset.description }),
        ...(preset.id === presets.defaultId ? { isDefault: true } : {}),
        ...(preset.broken === undefined ? {} : { broken: preset.broken }),
      }))
      return { presets: rows, total: rows.length }
    },
  })

  register({
    name: 'session_send',
    host: 'independent',
    description: SEND_DESCRIPTION,
    parameters: {
      type: 'object',
      properties: {
        target: {
          type: 'string',
          description: 'Session id or exact Session title. An ambiguous title returns candidates instead of guessing.',
        },
        message: {
          type: 'string',
          description: 'Message text delivered to the target Session as a user message.',
        },
        mode: {
          type: 'string',
          enum: ['queue', 'steer'],
          description: 'queue (default) queues the message for the next turn; steer adds it at the next step of the running turn.',
        },
        requestId: { type: 'string', description: 'Reuse the exact requestId returned by an unknown delivery to retry the same handoff. Omit for a new handoff.' },
        reply: {
          type: 'boolean',
          description: 'Ask the target to send its result back to the calling Session when it finishes. Off by default, which makes the message one-way.',
        },
      },
      required: ['target', 'message'],
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          sessionId: { type: 'string' },
          title: { type: 'string' },
          mode: { type: 'string' },
          delivery: { type: 'string', enum: ['relay', 'user'] },
          accepted: { type: 'boolean' },
          persisted: { type: 'boolean' },
          requestId: { type: 'string' },
          status: { type: 'string', enum: ['accepted', 'unknown'] },
        },
        required: ['sessionId', 'title', 'mode', 'delivery', 'accepted', 'persisted', 'requestId', 'status'],
        additionalProperties: false,
      },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    presentCall: args => ({
      card: 'generic',
      title: '向另一个会话发送消息',
      kind: 'other',
      rawInput: typeof (args as { target?: unknown })?.target === 'string'
        ? (args as { target: string }).target
        : undefined,
    }),
    presentResult: (args, result) => result.isError ? undefined : {
      card: 'generic',
      title: `会话交接结果「${String((args as { target?: unknown })?.target)}」`,
      content: [{ type: 'text', text: String((args as { message?: unknown })?.message) }],
    },
    async execute(args, exec) {
      const input = args as { target?: unknown, message?: unknown, mode?: unknown, reply?: unknown, requestId?: unknown }
      const target = typeof input.target === 'string' ? input.target.trim() : ''
      const message = typeof input.message === 'string' ? input.message.trim() : ''
      if (target === '') throw new Error('session_send requires a non-empty target')
      if (message === '') throw new Error('session_send requires a non-empty message')
      if (input.mode !== undefined && input.mode !== 'queue' && input.mode !== 'steer') {
        throw new Error('session_send mode must be "queue" or "steer"')
      }

      const facts = exec as ExecLike
      const records = await ctx.sessionQuery.listSessions(facts.signal) as readonly SessionRecordLike[]
      const archived = archivedSessionIds(ctx)
      const labels = projectedTitles(ctx, records)
      const self = facts.agent?.session?.id
      if (self === target) {
        throw new Error('session_send cannot target the Session that is calling it')
      }
      const recoveryAgent = typeof input.requestId === 'string' && input.requestId.startsWith('session-create:')
        && input.requestId.endsWith(`:${target}`) ? ctx.agents.get(target as never) : undefined
      const recoveryHeader = recoveryAgent?.session.header as SessionHeaderLike | undefined
      const resolution = resolveTarget(recoveryHeader === undefined || records.some(record => record.header.id === target)
        ? records : [...records, { header: recoveryHeader }], labels, target, self)

      if (resolution.kind === 'self') {
        throw new Error('session_send cannot target the Session that is calling it')
      }
      if (resolution.kind === 'missing') {
        throw new Error(`No Session matches target "${target}". Call session_list to find the Session id or exact title.`)
      }
      if (resolution.kind === 'ambiguous') {
        throw new Error(
          `Target "${target}" matches ${resolution.candidates.length} Sessions: `
          + `${renderCandidates(resolution.candidates, labels)}. `
          + 'Call session_send again with one sessionId.',
        )
      }

      const { header } = resolution.record
      const title = labels.get(header.id) ?? header.id
      if (header.origin === 'subagent') {
        throw new Error(
          `Session "${title}" is a delegated subagent Session; use send_message with its agent name instead`,
        )
      }
      if (archived.has(header.id)) {
        throw new Error(`Session "${title}" is archived; restore it in the Web client before sending`)
      }

      const mode = (input.mode ?? 'queue') as 'queue' | 'steer'
      const senderId = facts.agent?.session?.id
      const senderTitle = senderId === undefined ? undefined : labels.get(senderId) ?? senderId
      const body = withHandoffEnvelope(message, {
        ...(senderId === undefined ? {} : { senderId }),
        ...(senderTitle === undefined ? {} : { senderTitle }),
        reply: input.reply === true,
      })
      const requestId = typeof input.requestId === 'string' && input.requestId.trim() !== '' ? input.requestId.trim() : `session-send:${facts.callId}:${header.id}`
      const receipt = await deliverToSession(ctx, facts, header.id, body, { mode, requestId })
      if (receipt.status === 'accepted' && senderId !== undefined) {
        emitSessionToolsEvent(ctx, 'session-tools/message-sent', {
          fromSessionId: senderId,
          toSessionId: header.id,
          reply: input.reply === true,
          sentAt: Date.now(),
        })
      }
      return { sessionId: header.id, title, mode, delivery: 'user', requestId, ...receipt }
    },
  })

  register({
    name: 'session_create',
    host: 'independent',
    description: CREATE_DESCRIPTION,
    parameters: {
      type: 'object',
      properties: {
        cwd: {
          type: 'string',
          description: 'Directory the new Session owns. An absolute path, a path relative to the calling Session directory, or the name of a Workspace / Session directory or Session title the user referred to ("alpha"). Omit to reuse the calling Session directory. Mutually exclusive with forkFrom.',
        },
        title: {
          type: 'string',
          description: 'Session title shown in the sidebar. Omit to keep the generated title.',
        },
        message: {
          type: 'string',
          description: 'First message delivered to the new Session as a handoff, so it starts with the task. Required: a Session that never received an event stays blank and never appears in the sidebar.',
        },
        forkFrom: {
          type: 'string',
          description: 'Branch an existing Session with its conversation history instead of starting blank. Pass "self" for the calling Session, or a Session id or exact title. Inherits the source Workspace and Agent preset; cannot be combined with cwd or agentPreset.',
        },
        forkAtSeq: {
          type: 'integer',
          minimum: 0,
          description: 'Optional inclusive event sequence number to cut the forked history at (requires forkFrom). Omit to fork at the latest completed turn boundary.',
        },
        agentPreset: {
          type: 'string',
          description: 'Agent preset for the new Session: an exact preset id, or the name the user called the preset by. A miss fails with the preset roster attached. Omit to use the configured default. Mutually exclusive with forkFrom.',
        },
        provider: {
          type: 'string',
          description: 'Provider route for the model the new Session runs, e.g. "remote-magpie/zhipu". Pass together with model when the user names a model; the route is validated against the model catalog before anything is created.',
        },
        model: {
          type: 'string',
          description: 'Exact model id under provider, e.g. "glm-5.3". Resolve the name the user said to this id yourself; an unavailable route fails with the full catalog attached for the retry.',
        },
        reasoningEffort: {
          type: 'string',
          description: 'Optional reasoning effort; omit to reuse the effort last selected manually for the same model, else the model provider\'s recommended default.',
        },
        reply: {
          type: 'boolean',
          description: 'Ask the new Session to send its result back to the calling Session when it finishes. Off by default.',
        },
      },
      required: ['message'],
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          sessionId: { type: 'string' },
          title: { type: 'string' },
          cwd: { type: 'string' },
          forkedFrom: {
            type: 'string',
            description: 'Source Session id when the new Session was forked with forkFrom.',
          },
          model: {
            type: 'string',
            description: 'Selected model route as "provider/model" (plus " @ effort" when one was given), when the caller named a model.',
          },
          preset: {
            type: 'string',
            description: 'Preset id the new Session runs, when the caller named a preset; a spoken name is reported as its resolved id.',
          },
          delivered: { type: 'boolean' },
          persisted: { type: 'boolean' },
          requestId: { type: 'string' },
          status: { type: 'string', enum: ['accepted', 'unknown', 'setup_failed'] },
          failure: { type: 'string' },
        },
        required: ['sessionId', 'delivered', 'persisted', 'requestId', 'status'],
        additionalProperties: false,
      },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    presentCall: args => ({
      card: 'generic',
      title: typeof (args as { forkFrom?: unknown })?.forkFrom === 'string' && (args as { forkFrom: string }).forkFrom.trim() !== ''
        ? '分叉并创建会话'
        : '创建会话',
      kind: 'other',
      rawInput: typeof (args as { forkFrom?: unknown })?.forkFrom === 'string' && (args as { forkFrom: string }).forkFrom.trim() !== ''
        ? (args as { forkFrom: string }).forkFrom
        : typeof (args as { cwd?: unknown })?.cwd === 'string'
          ? (args as { cwd: string }).cwd
          : undefined,
    }),
    presentResult: (args, result) => result.isError ? undefined : {
      card: 'generic',
      title: `已创建会话「${typeof (args as { title?: unknown })?.title === 'string'
        ? (args as { title: string }).title
        : '新会话'}」`,
      ...typeof (args as { message?: unknown })?.message === 'string'
        ? { content: [{ type: 'text' as const, text: (args as { message: string }).message }] }
        : {},
    },
    async execute(args, exec) {
      const input = args as {
        cwd?: unknown
        title?: unknown
        message?: unknown
        forkFrom?: unknown
        forkAtSeq?: unknown
        agentPreset?: unknown
        provider?: unknown
        model?: unknown
        reasoningEffort?: unknown
        reply?: unknown
      }
      const facts = exec as ExecLike
      // A blank Session carries no event, so the sidebar lists no row for it
      // and the user cannot reach it. Every creation therefore hands over the
      // first task instead of leaving an empty shell behind.
      const message = typeof input.message === 'string' ? input.message.trim() : ''
      if (message === '') {
        throw new Error(
          'session_create requires a non-empty message: a Session that never received an event stays blank '
          + 'and never appears in the sidebar. Hand the new Session its first task, '
          + 'or create the empty conversation with the sidebar button.',
        )
      }
      const forkFromRaw = typeof input.forkFrom === 'string' ? input.forkFrom.trim() : ''
      const requested = typeof input.cwd === 'string' ? input.cwd.trim() : ''
      const requestedPreset = typeof input.agentPreset === 'string' ? input.agentPreset.trim() : ''
      if (input.forkAtSeq !== undefined && forkFromRaw === '') {
        throw new Error('session_create forkAtSeq requires forkFrom')
      }
      let forkAtSeq: number | undefined
      if (input.forkAtSeq !== undefined) {
        const parsedSeq = Number(input.forkAtSeq)
        if (!Number.isSafeInteger(parsedSeq) || parsedSeq < 0) {
          throw new Error('session_create forkAtSeq must be a non-negative safe integer')
        }
        forkAtSeq = parsedSeq
      }
      if (forkFromRaw !== '' && (requested !== '' || requestedPreset !== '')) {
        throw new Error('session_create cannot combine forkFrom with cwd or agentPreset; a forked Session inherits its source Workspace and preset')
      }

      // A named model is validated against the live catalog before the Session
      // exists: a miss must cost nothing, and the retry must carry the ids.
      // An omitted effort is completed from what the Host already knows —
      // the user's last manual selection for this very model, else the
      // provider's recommended default — so the Session never lands on an
      // unspecified "default" effort when better knowledge exists.
      const namedRoute = requestedModelRoute(input)
      const route = namedRoute === undefined ? undefined : await resolveModelRoute(ctx, namedRoute)
      // A named preset is resolved against the live roster under the same
      // miss-costs-nothing rule: before the Session exists, and against the
      // display names users actually say, so "the coding preset" lands on its
      // preset without the calling model guessing a slug id.
      const agentPreset = requestedPreset === '' ? undefined : await resolveAgentPreset(ctx, requestedPreset)

      const records = await ctx.sessionQuery.listSessions(facts.signal) as readonly SessionRecordLike[]
      const labels = projectedTitles(ctx, records)
      const senderId = facts.agent?.session?.id
      const senderTitle = senderId === undefined ? undefined : labels.get(senderId) ?? senderId
      const body = withHandoffEnvelope(message, {
        ...(senderId === undefined ? {} : { senderId }),
        ...(senderTitle === undefined ? {} : { senderTitle }),
        reply: input.reply === true,
      })

      let created: { readonly sessionId: string }
      let cwd: string | undefined
      let forkedFrom: string | undefined
      let workspaceId: string | undefined
      const registry = ctx.get('workspaceRegistry') as WorkspaceRegistryLike | undefined

      if (forkFromRaw !== '') {
        const forkHost = ctx.sessionController as unknown as SessionForkHost
        if (typeof forkHost.fork !== 'function') {
          throw new Error('session_create forkFrom is not supported by this Host (sessionController.fork is unavailable)')
        }
        const archived = archivedSessionIds(ctx)
        let sourceRecord: SessionRecordLike | undefined
        if (forkFromRaw.toLowerCase() === 'self') {
          if (senderId === undefined) {
            throw new Error('session_create forkFrom "self" requires a calling Session')
          }
          sourceRecord = records.find(record => record.header.id === senderId)
            ?? { header: facts.agent?.session?.header ?? { id: senderId, createdAt: Date.now() } }
        } else {
          const resolution = resolveTarget(records, labels, forkFromRaw, undefined)
          if (resolution.kind === 'missing') {
            throw new Error(`No Session matches forkFrom "${forkFromRaw}". Call session_list to find the Session id or exact title.`)
          }
          if (resolution.kind === 'ambiguous') {
            throw new Error(
              `forkFrom "${forkFromRaw}" matches ${resolution.candidates.length} Sessions: `
              + `${renderCandidates(resolution.candidates, labels)}. `
              + 'Call session_create again with one sessionId.',
            )
          }
          if (resolution.kind === 'self') {
            throw new Error('session_create forkFrom resolved unexpectedly')
          }
          sourceRecord = resolution.record
        }
        const sourceTitle = labels.get(sourceRecord.header.id) ?? sourceRecord.header.id
        if (sourceRecord.header.origin === 'subagent') {
          throw new Error(`Session "${sourceTitle}" is a delegated subagent Session and cannot be forked with session_create`)
        }
        if (archived.has(sourceRecord.header.id)) {
          throw new Error(`Session "${sourceTitle}" is archived; restore it in the Web client before forking`)
        }
        forkedFrom = sourceRecord.header.id
        cwd = sourceRecord.header.cwd ?? (forkedFrom === senderId ? facts.agent?.session?.header?.cwd : undefined)
        created = await forkHost.fork({
          sessionId: forkedFrom,
          ...(forkAtSeq === undefined ? {} : { atSeq: forkAtSeq }),
        })
        workspaceId = resolveSessionWorkspace(registry, created.sessionId)?.id
          ?? resolveSessionWorkspace(registry, forkedFrom)?.id
      } else {
        // Omitted cwd inherits the calling Session's environment-backed
        // Workspace on DSH 0.4+ (preserving multi-directory and shared-directory
        // Workspaces) or falls back to the calling Session's directory. Passing
        // nothing through would let the controller fall back to the profile
        // directory, which puts the new Session in the wrong workspace (or none at all).
        if (requested !== '') {
          const resolvedTarget = await resolveCreateDirectory(ctx, facts, requested)
          cwd = resolvedTarget.cwd
          workspaceId = resolvedTarget.workspaceId
        } else {
          const callingWorkspace = registry?.environments !== undefined
            ? resolveSessionWorkspace(registry, senderId)
            : undefined
          const isEnvironmentBacked = callingWorkspace !== undefined
            && typeof callingWorkspace.id === 'string' && callingWorkspace.id !== ''
            && typeof callingWorkspace.defaultEnvironmentId === 'string' && callingWorkspace.defaultEnvironmentId !== ''
          if (isEnvironmentBacked) {
            workspaceId = callingWorkspace.id
            cwd = workspaceMainDirectory(registry, callingWorkspace) ?? facts.agent?.session?.header?.cwd
          } else {
            cwd = facts.agent?.session?.header?.cwd
          }
          if (cwd !== undefined && !await directoryExists(cwd)) {
            throw new Error(`Session directory "${cwd}" does not exist`)
          }
        }
        // Register the directory as a Workspace before creating the Session, so
        // the new Session joins that Workspace and appears in the sidebar. A
        // Session created with a bare `cwd` belongs to no Workspace and stays
        // outside every grouped list. When an environment-backed Workspace was
        // uniquely matched by name or inherited from the calling Session, pass
        // its workspaceId directly so shared-directory or multi-directory
        // Workspaces do not collapse onto a single-directory registry entry.
        if (workspaceId === undefined && cwd !== undefined && registry !== undefined) {
          try {
            workspaceId = (await registry.create(cwd)).id
          } catch (error: unknown) {
            throw new Error(`Cannot register Workspace for "${cwd}": ${error instanceof Error ? error.message : String(error)}`)
          }
        }
        created = await ctx.sessionController.create({
          ...(workspaceId === undefined ? (cwd === undefined ? {} : { cwd }) : { workspaceId: workspaceId as never }),
          ...(agentPreset === undefined ? {} : { agentPreset }),
        })
      }
      const requestId = `session-create:${facts.callId}:${created.sessionId}`
      const agent = ctx.agents.get(created.sessionId as never)
      // The selection is recorded before the first message is delivered, so the
      // handoff's opening model turn already runs on the requested route, and
      // it appends only this Session's `model/selection` event — never the
      // Host-wide default the GUI selector saves alongside a manual switch.
      if (route !== undefined) {
        try {
          if (agent === undefined) throw new Error('No live Agent is available to apply the requested model')
          agent.model.select(route.reasoningEffort === undefined
            ? { provider: route.provider, model: route.model }
            : {
              provider: route.provider,
              model: route.model,
              reasoningEffort: route.reasoningEffort as Exclude<ModelSelection['reasoningEffort'], undefined>,
            })
        } catch (error: unknown) {
          return {
            sessionId: created.sessionId,
            ...(forkedFrom === undefined ? {} : { forkedFrom }),
            delivered: false,
            persisted: false,
            requestId,
            status: 'setup_failed',
            failure: `Cannot apply the requested model: ${error instanceof Error ? error.message : String(error)}`,
          }
        }
      }
      const title = typeof input.title === 'string' && input.title.trim() !== ''
        ? input.title.trim()
        : undefined
      if (title !== undefined && agent !== undefined) {
        try {
          ctx.get('sessionTitle')?.rename(agent.session, title)
        } catch {
          // Naming is best-effort; the Session exists either way.
        }
      }

      const receipt = await deliverToSession(ctx, facts, created.sessionId, body, { mode: 'queue', requestId })

      if (senderId !== undefined) {
        const resolvedWorkspaceId = workspaceId
          ?? resolveSessionWorkspace(registry, created.sessionId)?.id
          ?? (forkedFrom === undefined ? undefined : resolveSessionWorkspace(registry, forkedFrom)?.id)
          ?? ''
        const effectiveCwd = cwd ?? agent?.session?.header?.cwd ?? ''
        emitSessionToolsEvent(ctx, 'session-tools/session-created', {
          fromSessionId: senderId,
          toSessionId: created.sessionId,
          ...(title === undefined ? {} : { title }),
          workspaceId: resolvedWorkspaceId,
          cwd: effectiveCwd,
          createdAt: Date.now(),
        })
      }

      return {
        sessionId: created.sessionId,
        ...(title === undefined ? {} : { title }),
        ...(cwd === undefined ? {} : { cwd }),
        ...(forkedFrom === undefined ? {} : { forkedFrom }),
        ...(route === undefined ? {} : { model: describeModelRoute(route) }),
        ...(agentPreset === undefined ? {} : { preset: agentPreset }),
        delivered: receipt.accepted, persisted: receipt.persisted, requestId, status: receipt.status,
      }
    },
  })

  register({
    name: 'session_read',
    host: 'independent',
    description: READ_DESCRIPTION,
    parameters: {
      type: 'object',
      properties: {
        target: {
          type: 'string',
          description: 'Session id or exact Session title. An ambiguous title returns candidates instead of guessing.',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: MAX_READ_LIMIT,
          description: `Maximum number of messages to return, newest last; defaults to ${DEFAULT_READ_LIMIT}.`,
        },
        roles: {
          type: 'array',
          items: { type: 'string', enum: READ_ROLES },
          description: 'Roles to include; defaults to both user and assistant.',
        },
      },
      required: ['target'],
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          sessionId: { type: 'string' },
          title: { type: 'string' },
          total: { type: 'integer' },
          shown: { type: 'integer' },
          truncated: { type: 'boolean' },
          messages: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                seq: { type: 'integer' },
                role: { type: 'string' },
                time: { type: 'integer' },
                text: { type: 'string' },
              },
              required: ['seq', 'role', 'time', 'text'],
              additionalProperties: false,
            },
          },
        },
        required: ['sessionId', 'title', 'total', 'shown', 'truncated', 'messages'],
        additionalProperties: false,
      },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    isConcurrencySafe: () => true,
    presentCall: args => ({
      card: 'generic',
      title: '读取另一个会话的消息',
      kind: 'read',
      rawInput: typeof (args as { target?: unknown })?.target === 'string'
        ? (args as { target: string }).target
        : undefined,
    }),
    presentResult: (args, result) => result.isError ? undefined : {
      card: 'generic',
      title: typeof (args as { target?: unknown })?.target === 'string'
        ? `已读取「${(args as { target: string }).target}」的消息`
        : '已读取会话消息',
    },
    async execute(args, exec) {
      const input = args as { target?: unknown, limit?: unknown, roles?: unknown }
      const facts = exec as ExecLike
      const target = typeof input.target === 'string' ? input.target.trim() : ''
      if (target === '') throw new Error('session_read requires a non-empty target')
      const requested = input.limit === undefined ? DEFAULT_READ_LIMIT : Number(input.limit)
      const limit = Number.isSafeInteger(requested) && requested > 0
        ? Math.min(requested, MAX_READ_LIMIT)
        : DEFAULT_READ_LIMIT
      const roles = requestedRoles(input.roles)

      const records = await ctx.sessionQuery.listSessions(facts.signal) as readonly SessionRecordLike[]
      const labels = projectedTitles(ctx, records)
      // Reading the calling Session is legitimate, so self is not excluded here.
      const resolution = resolveTarget(records, labels, target, undefined)
      if (resolution.kind === 'missing') {
        throw new Error(`No Session matches target "${target}". Call session_list to find the Session id or exact title.`)
      }
      if (resolution.kind === 'ambiguous') {
        throw new Error(
          `Target "${target}" matches ${resolution.candidates.length} Sessions: `
          + `${renderCandidates(resolution.candidates, labels)}. `
          + 'Call session_read again with one sessionId.',
        )
      }
      if (resolution.kind === 'self') {
        throw new Error('session_read resolved the calling Session; pass its id or exact title instead')
      }

      const { header } = resolution.record
      const title = labels.get(header.id) ?? header.id
      let surface
      try {
        surface = await ctx.sessionQuery.readSurface(header.id as never)
      } catch (error: unknown) {
        const reason = error instanceof Error ? error.message : String(error)
        throw new Error(`Cannot read Session "${title}": ${reason}`)
      }

      const messages: { seq: number, role: ReadRole, time: number, text: string }[] = []
      for (const event of surface?.events ?? []) {
        const role = messageRole(event)
        if (role === undefined || !roles.includes(role)) continue
        const text = eventText(event)
        if (text === '') continue
        messages.push({ seq: event.seq, role, time: event.time, text: clipText(text) })
      }
      const window = messages.slice(-limit)
      return {
        sessionId: header.id,
        title,
        total: messages.length,
        shown: window.length,
        truncated: messages.length > window.length,
        messages: window,
      }
    },
  })

  installPresetGate(ctx, config, toolNames)
}

/**
 * Keep this plugin's tools out of the Agents composed under a configured preset.
 *
 * The tools stay registered on the Host, where every other composition sees
 * them; one Agent scope denies them as inherited tools while its composition
 * names a preset from `hideInPresets`. A restriction lives on the Agent's own
 * scope, so it outlives a preset switch until this plugin lifts it again —
 * which is why every preset selection and every volatile config change
 * re-evaluates each live Agent. A deployment without an Agent preset registry
 * composes no preset, so nothing is ever hidden there.
 * @param ctx - Host context.
 * @param config - validated plugin config.
 * @param toolNames - names this plugin registered.
 */
function installPresetGate(ctx: Context, config: Config, toolNames: readonly string[]): void {
  /** Lifting disposers of the restrictions currently held, by Agent. */
  const restrictions = new Map<Agent, () => void>()

  const presetOf = (agent: Agent): string | undefined => {
    const presets = ctx.get('agentPresets') as AgentPresetsLike | undefined
    return typeof presets?.composedPreset === 'function' ? presets.composedPreset(agent.ctx) : undefined
  }

  const sync = (agent: Agent): void => {
    const preset = presetOf(agent)
    const hide = preset !== undefined && config.hideInPresets.get().includes(preset)
    const lift = restrictions.get(agent)
    if (hide === (lift !== undefined)) return
    if (lift !== undefined) {
      restrictions.delete(agent)
      lift()
      return
    }
    restrictions.set(agent, agent.ctx.tools.restrict({ deny: [...toolNames] }))
  }

  /** A gate failure must never break Agent creation or a preset selection. */
  const syncSafely = (agent: Agent): void => {
    try {
      sync(agent)
    } catch (error: unknown) {
      ctx.logger.warn(
        `session-tools: cannot apply the preset gate to agent "${agent.id}": `
        + `${error instanceof Error ? error.message : String(error)}`,
      )
    }
  }

  const syncAll = (): void => {
    for (const agent of ctx.agents.list()) syncSafely(agent)
  }

  ctx.on('agent/created', ({ agent }) => {
    syncSafely(agent)
    return undefined
  })
  // The Agent's own scope disposes its restriction; forgetting the disposer
  // here keeps a later Agent from being mistaken for a gated one.
  ctx.on('agent/disposed', ({ agent }) => { restrictions.delete(agent) })
  ctx.on('agent-preset/selected', (sessionId) => {
    const agent = ctx.agents.get(sessionId as never)
    if (agent !== undefined) syncSafely(agent)
  })
  ctx.on('loader/volatile-update', syncAll)
  // A restriction belongs to the Agent's scope, not to this fiber, so plugin
  // unload has to lift every one this plugin still holds.
  ctx.effect(() => () => {
    for (const lift of restrictions.values()) lift()
    restrictions.clear()
  }, 'session-tools: preset gate')
  syncAll()
}

/**
 * Read the model route the caller requested, if any.
 * @param input - raw tool arguments.
 * @returns the route, or undefined when no model was named.
 * @throws when only half a route (provider or model alone) was supplied.
 */
function requestedModelRoute(input: { provider?: unknown, model?: unknown, reasoningEffort?: unknown }): ModelRoute | undefined {
  const provider = typeof input.provider === 'string' ? input.provider.trim() : ''
  const model = typeof input.model === 'string' ? input.model.trim() : ''
  const effort = typeof input.reasoningEffort === 'string' ? input.reasoningEffort.trim() : ''
  if (provider === '' && model === '' && effort === '') return undefined
  if (provider === '' || model === '') {
    throw new Error('session_create takes provider and model together; pass both, or neither to use the default model')
  }
  return {
    provider,
    model,
    ...(effort === '' ? {} : { reasoningEffort: effort }),
  }
}

/**
 * Validate a requested model route against the live model catalog, before the
 * Session exists, and complete an omitted reasoning effort.
 *
 * The catalog is the same source the GUI model picker renders, and its groups
 * already exclude providers without a currently available model, so a hit is
 * routable. A miss fails with the whole catalog attached, because the calling
 * model — not this plugin — is the one that resolves what the user said.
 *
 * Effort completion: the Host keeps exactly one default selection — the
 * provider/model/effort triple of the user's last manual switch. When its
 * route matches the requested one, its effort IS the effort the user last
 * chose for this model, so it is reused. Otherwise the provider-declared
 * recommended default effort applies. With neither available, the effort
 * stays omitted and the first model request follows the adapter default.
 * Both sources were validated when they were recorded, so no re-check runs.
 * @param ctx - Host context.
 * @param route - caller-requested provider and model.
 * @returns the route to record, with the effort completed when known.
 */
/**
 * Read the Host model catalog via `ctx.modelController.catalog()` (DSH 0.3+).
 * @param ctx - Host context.
 * @returns the live model catalog snapshot.
 */
async function readModelCatalog(ctx: Context): Promise<ModelCatalogLike> {
  const controller = ctx.get('modelController') as ModelControllerLike | undefined
  if (typeof controller?.catalog === 'function') {
    return await controller.catalog()
  }
  throw new Error('modelController.catalog() is unavailable on this Host')
}

async function resolveModelRoute(ctx: Context, route: ModelRoute): Promise<ModelRoute> {
  let catalog: ModelCatalogLike
  try {
    catalog = await readModelCatalog(ctx)
  } catch (error: unknown) {
    throw new Error(`session_create cannot read the model catalog: ${error instanceof Error ? error.message : String(error)}`)
  }
  const group = catalog.groups.find(candidate => candidate.id === route.provider)
  const entry = group?.models.find(candidate => candidate.id === route.model)
  if (group === undefined || entry === undefined) {
    throw new Error(
      `model "${route.provider}/${route.model}" is not in the model catalog. `
      + renderModelCatalog(catalog),
    )
  }
  const efforts = entry.reasoning?.efforts
  if (route.reasoningEffort !== undefined
    && !efforts?.some(candidate => candidate.id === route.reasoningEffort)) {
    throw new Error(
      `reasoning effort "${route.reasoningEffort}" is not supported by "${route.provider}/${route.model}". `
      + `Supported efforts: ${efforts?.map(candidate => candidate.id).join(', ') || '(none)'}.`,
    )
  }
  if (route.reasoningEffort !== undefined) return route
  const fromDefault = catalog.default.provider === route.provider && catalog.default.model === route.model
    ? catalog.default.reasoningEffort
    : undefined
  const effort = fromDefault ?? entry.reasoning?.defaultEffort
  if (effort !== undefined && !efforts?.some(candidate => candidate.id === effort)) {
    throw new Error(`reasoning effort "${effort}" is not supported by "${route.provider}/${route.model}". Supported efforts: ${efforts?.map(candidate => candidate.id).join(', ') || '(none)'}.`)
  }
  return effort === undefined ? route : { ...route, reasoningEffort: effort }
}

/**
 * Render the model catalog as one retry-ready list.
 *
 * Model ids may themselves contain slashes (e.g.
 * `remote-magpie/minimax-cn/MiniMax-M3.1-Flash` under provider
 * `magpie-anthropic`), so a bare `provider/model` join is ambiguous — the
 * caller cannot tell where one segment ends. Each row therefore labels the
 * two fields explicitly.
 * @param catalog - live Host model catalog.
 * @returns a sentence with up to {@link MAX_CATALOG_ROWS} labelled rows.
 */
function renderModelCatalog(catalog: {
  readonly default: { readonly provider: string, readonly model: string, readonly reasoningEffort?: string }
  readonly groups: readonly {
    readonly id: string
    readonly models: readonly { readonly id: string }[]
  }[]
}): string {
  const rows: string[] = []
  for (const group of catalog.groups) {
    for (const model of group.models) rows.push(`provider=${group.id} model=${model.id}`)
  }
  const shown = rows.slice(0, MAX_CATALOG_ROWS)
  const effort = catalog.default.reasoningEffort
  return `Default: provider=${catalog.default.provider} model=${catalog.default.model}${effort === undefined ? '' : ` @ ${effort}`}. `
    + `Available: ${shown.join('; ')}${rows.length > shown.length ? '; …' : ''}. `
    + 'Call session_create again with an exact provider and model id; session_models lists this catalog with reasoning efforts.'
}

/**
 * One-line label of the applied model route for the tool result.
 * @param route - the route that was recorded.
 * @returns `provider/model`, plus ` @ effort` when one was given.
 */
function describeModelRoute(route: ModelRoute): string {
  return `${route.provider}/${route.model}${route.reasoningEffort === undefined ? '' : ` @ ${route.reasoningEffort}`}`
}

/**
 * Resolve a requested Agent preset id or spoken name against the live roster,
 * before the Session exists.
 *
 * Unlike a model id, a preset id is a declared slug the user never says out
 * loud — what users name is the roster's display name ("the coding preset").
 * The exact id therefore wins first; a name is then matched, in normalized
 * form, against each usable preset's name, id, and localized aliases, exact
 * before partial. Every
 * ambiguous or missing outcome names the roster, because the calling model —
 * not this plugin — is the one that heard what the user actually said.
 *
 * A preset whose activation failed is never chosen by name (matching it would
 * only dead-end), but naming its exact id reports why it cannot run.
 * @param ctx - Host context.
 * @param requested - caller-supplied preset id or spoken name.
 * @returns the preset id the new Session runs.
 */
async function resolveAgentPreset(ctx: Context, requested: string): Promise<string> {
  const presets = ctx.get('agentPresets') as AgentPresetsLike | undefined
  if (presets === undefined) {
    throw new Error(
      'this deployment composes no Agent preset roster, so session_create cannot run a named preset. '
      + 'Omit agentPreset to use the default composition.',
    )
  }
  const roster = await presetRoster(presets)
  const exact = roster.find(preset => preset.id === requested)
  if (exact !== undefined) {
    if (exact.broken !== undefined) {
      throw new Error(`agent preset "${requested}" is currently unavailable: ${exact.broken}`)
    }
    return exact.id
  }
  const wanted = nameKey(requested)
  if (wanted !== '') {
    const usable = roster.filter(preset => preset.broken === undefined)
    for (const partial of [false, true]) {
      const candidates = presetMatches(usable, wanted, partial)
      const only = candidates[0]
      if (candidates.length === 1 && only !== undefined) return only.id
      if (candidates.length > 1) {
        throw new Error(
          `agent preset "${requested}" matches ${candidates.length} presets: ${renderPresetCandidates(candidates)}. `
          + 'Call session_create again with one preset id.',
        )
      }
    }
  }
  throw new Error(
    `agent preset "${requested}" is not in the preset roster. ${renderPresetRoster(roster, presets.defaultId)}`,
  )
}

/**
 * Read the preset roster, wrapping a registry failure as a tool error, and
 * complete each shipped preset with its built-in display copy.
 * @param presets - preset registry service.
 * @returns roster rows in registry order, with the fallback applied.
 */
async function presetRoster(presets: AgentPresetsLike): Promise<readonly RosterPreset[]> {
  try {
    return (await presets.list()).map(withBuiltInPresetCopy)
  } catch (error: unknown) {
    throw new Error(`cannot read the preset roster: ${error instanceof Error ? error.message : String(error)}`)
  }
}

/**
 * Complete one roster row with its built-in display copy, or pass it through.
 *
 * Mirrors `isBuiltInPreset` from `dsh-agent-preset-registry/display`: only a
 * shipped preset id that publishes no `name` counts as built in, so custom
 * declarations keep their own copy untouched, and a future upstream `name`
 * takes over automatically. A declared `description` still wins over the
 * fallback one; the alias names ride along for matching only.
 * @param preset - roster row exactly as the registry declared it.
 * @returns the row with name, description, and match aliases filled in.
 */
function withBuiltInPresetCopy(preset: PresetLike): RosterPreset {
  const copy = preset.name === undefined ? BUILT_IN_PRESET_COPY[preset.id] : undefined
  if (copy === undefined) return preset
  return {
    ...preset,
    name: copy.name,
    ...(preset.description === undefined ? { description: copy.description } : {}),
    aliasNames: copy.aliasNames,
  }
}

/**
 * Which usable presets answer to a normalized spoken name.
 *
 * The keys are the display name, the id, and every localized alias name a
 * built-in preset also answers to, so both「创造模式」and "Creator mode"
 * select `cordis`.
 * @param presets - presets without an activation failure.
 * @param wanted - normalized name the caller supplied.
 * @param partial - whether containment counts, or only an exact key.
 * @returns the matching presets, in roster order.
 */
function presetMatches(presets: readonly RosterPreset[], wanted: string, partial: boolean): readonly RosterPreset[] {
  return presets.filter(preset => {
    const keys = [nameKey(preset.name ?? ''), nameKey(preset.id), ...(preset.aliasNames ?? []).map(alias => nameKey(alias))]
    return partial
      ? keys.some(key => key.includes(wanted))
      : keys.some(key => key === wanted)
  })
}

/**
 * Render candidate rows for an error that asks the model to disambiguate.
 * @param candidates - matching presets.
 * @returns comma-separated `id (name)` entries.
 */
function renderPresetCandidates(candidates: readonly RosterPreset[]): string {
  return candidates
    .slice(0, MAX_CANDIDATES)
    .map(preset => `${preset.id}${preset.name === undefined ? '' : ` (${preset.name})`}`)
    .join(', ')
}

/**
 * Render the preset roster as one retry-ready list, default first.
 * @param roster - every declared preset, including broken ones.
 * @param defaultId - preset a request without a preset would run.
 * @returns a sentence with up to {@link MAX_PRESET_ROWS} labelled rows.
 */
function renderPresetRoster(roster: readonly RosterPreset[], defaultId: string): string {
  const rows = roster.map(preset =>
    `id=${preset.id}${preset.name === undefined ? '' : ` name=${preset.name}`}`
    + `${preset.id === defaultId ? ' (default)' : ''}${preset.broken === undefined ? '' : ' (broken)'}`)
  return `Default: ${defaultId}. `
    + `Available: ${rows.slice(0, MAX_PRESET_ROWS).join('; ')}${rows.length > MAX_PRESET_ROWS ? '; …' : ''}. `
    + 'Call session_create again with an exact preset id; session_presets lists this roster with descriptions.'
}

/**
 * Resolve a directory argument against the calling Session.
 * @param exec - tool execution facts.
 * @param value - absolute or relative directory.
 * @returns resolved directory path.
 */
function resolveDirectory(exec: ExecLike, value: string): string {
  if (/^[A-Za-z]:[\\/]/u.test(value) || value.startsWith('/') || value.startsWith('\\\\')) return value
  const base = exec.agent?.session?.header?.cwd
  return base === undefined ? value : `${base.replace(/[\\/]+$/u, '')}/${value}`
}

/**
 * Resolve the `cwd` argument of `session_create` to a directory that exists.
 *
 * Users rarely spell a path: they say "the alpha project" or "that
 * checkout from yesterday". An argument that names an existing directory wins
 * outright. Otherwise it is matched against the directories this Host already
 * knows — registered Workspaces and listed Session working directories — so a
 * spoken name lands where the sidebar shows it. Several matches are reported as
 * candidates rather than guessed, and a definite miss names the known
 * directories so the calling model can retry instead of inventing a path.
 * @param ctx - Host context.
 * @param exec - tool execution facts.
 * @param requested - caller-supplied directory or name.
 * @returns an existing absolute directory.
 */
async function resolveCreateDirectory(ctx: Context, exec: ExecLike, requested: string): Promise<ResolvedCreateTarget> {
  const direct = resolveDirectory(exec, requested)
  if (await directoryExists(direct)) return { cwd: direct }

  const known = await knownDirectories(ctx, exec)
  const paths: string[] = []
  const matchedEntries: KnownDirectory[] = []
  for (const entry of known) {
    if (!directoryMatches(entry, requested)) continue
    matchedEntries.push(entry)
    const canonicalPath = entry.workspaceMainPath ?? entry.path
    if (!paths.includes(canonicalPath)) paths.push(canonicalPath)
  }

  if (paths.length > 1) {
    throw new Error(
      `Session directory "${requested}" matches ${paths.length} known directories: ${paths.join(', ')}. `
      + 'Call session_create again with one full path.',
    )
  }
  const only = paths[0]
  if (only !== undefined && await directoryExists(only)) {
    const matchedWorkspaceIds = new Set(
      matchedEntries
        .map(entry => entry.workspaceId)
        .filter((id): id is string => typeof id === 'string' && id !== ''),
    )
    const uniqueWorkspaceId = matchedWorkspaceIds.size === 1 ? [...matchedWorkspaceIds][0] : undefined
    return uniqueWorkspaceId === undefined
      ? { cwd: only }
      : { cwd: only, workspaceId: uniqueWorkspaceId }
  }

  const inherited = exec.agent?.session?.header?.cwd
  throw new Error(
    `Session directory "${requested}" is neither an existing directory nor a known Workspace or Session directory. `
    + `${describeKnownDirectories(known, requested)} `
    + (inherited === undefined
      ? 'Call session_create again with an absolute path.'
      : `Omit cwd to use the calling Session directory (${inherited}), or pass an absolute path.`),
  )
}

/**
 * Whether a path currently names a directory.
 *
 * Filesystem metadata distinguishes a directory from an ordinary file.
 * @param path - candidate directory.
 * @returns whether the directory exists.
 */
async function directoryExists(path: string): Promise<boolean> {
  try {
    const info = await stat(path)
    if (!info.isDirectory()) throw new Error(`Session directory "${path}" is not a directory`)
    return true
  } catch (error: unknown) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT' || (error as NodeJS.ErrnoException).code === 'ENOTDIR') return false
    throw error
  }
}

/**
 * Emit a plugin lifecycle event without letting a missing `emit` surface (minimal
 * test doubles) or a throwing subscriber interrupt tool completion.
 * @param ctx - Host context.
 * @param event - Cordis event name.
 * @param payload - structured event payload.
 */
function emitSessionToolsEvent(
  ctx: Context,
  event: 'session-tools/session-created',
  payload: SessionToolsCreatedEvent,
): void
function emitSessionToolsEvent(
  ctx: Context,
  event: 'session-tools/message-sent',
  payload: SessionToolsMessageSentEvent,
): void
function emitSessionToolsEvent(
  ctx: Context,
  event: 'session-tools/session-created' | 'session-tools/message-sent',
  payload: SessionToolsCreatedEvent | SessionToolsMessageSentEvent,
): void {
  if (typeof ctx.emit !== 'function') return
  try {
    if (event === 'session-tools/session-created') {
      ctx.emit(event, payload as SessionToolsCreatedEvent)
    } else {
      ctx.emit(event, payload as SessionToolsMessageSentEvent)
    }
  } catch (error: unknown) {
    ctx.logger?.warn?.(
      `session-tools: listener for "${event}" threw: `
      + `${error instanceof Error ? error.message : String(error)}`,
    )
  }
}

/**
 * Resolve the Workspace currently owning `sessionId`, preferring
 * `registry.resolveBySession` and falling back to scanning `workspace.sessionIds`.
 * @param registry - optional Workspace registry.
 * @param sessionId - Session id to locate.
 * @returns owning Workspace, or undefined when not registered.
 */
function resolveSessionWorkspace(
  registry: WorkspaceRegistryLike | undefined,
  sessionId: string | undefined,
): WorkspaceLike | undefined {
  if (registry === undefined || sessionId === undefined || sessionId === '') return undefined
  if (typeof registry.resolveBySession === 'function') {
    try {
      const direct = registry.resolveBySession(sessionId)
      if (direct !== undefined) return direct
    } catch {
      // Fall through to scanning registered Workspaces.
    }
  }
  for (const workspace of safeWorkspaceList(registry)) {
    if (Array.isArray(workspace.sessionIds) && workspace.sessionIds.includes(sessionId)) {
      return workspace
    }
  }
  return undefined
}

/**
 * Read the main directory of one Workspace across DSH 0.4+ (`environments.mainDirectory`)
 * and DSH 0.3 (`workspace.path`).
 * @param registry - optional Workspace registry owning `environments`.
 * @param workspace - Workspace record.
 * @returns physical main directory, or undefined when unreadable.
 */
function workspaceMainDirectory(
  registry: WorkspaceRegistryLike | undefined,
  workspace: WorkspaceLike,
): string | undefined {
  if (typeof workspace.defaultEnvironmentId === 'string' && workspace.defaultEnvironmentId !== '') {
    try {
      const main = registry?.environments?.mainDirectory?.(workspace.defaultEnvironmentId)
      if (typeof main === 'string' && main !== '') return main
    } catch {
      // Missing environment record falls back to resources or legacy `path`.
    }
    try {
      const firstDir = registry?.environments?.get?.(workspace.defaultEnvironmentId)?.resources?.find(
        resource => resource?.kind === 'dir' && typeof resource.path === 'string' && resource.path !== '',
      )
      if (typeof firstDir?.path === 'string') return firstDir.path
    } catch {
      // Fall back to legacy `path` below.
    }
  }
  return typeof workspace.path === 'string' && workspace.path !== '' ? workspace.path : undefined
}

/**
 * Read every directory owned by one Workspace's default environment (main directory first),
 * falling back to `workspace.path` on DSH 0.3.
 * @param registry - optional Workspace registry owning `environments`.
 * @param workspace - Workspace record.
 * @returns ordered, deduplicated directory paths.
 */
function workspaceDirectories(
  registry: WorkspaceRegistryLike | undefined,
  workspace: WorkspaceLike,
): readonly string[] {
  const dirs: string[] = []
  const push = (candidate: unknown): void => {
    if (typeof candidate === 'string' && candidate !== '' && !dirs.includes(candidate)) {
      dirs.push(candidate)
    }
  }
  push(workspaceMainDirectory(registry, workspace))
  if (typeof workspace.defaultEnvironmentId === 'string' && workspace.defaultEnvironmentId !== '') {
    try {
      const resources = registry?.environments?.get?.(workspace.defaultEnvironmentId)?.resources
      if (Array.isArray(resources)) {
        for (const resource of resources) {
          if (resource?.kind === 'dir') push(resource.path)
        }
      }
    } catch {
      // Keep the already resolved main directory.
    }
  }
  return dirs
}

/**
 * The directories this Host can name: registered Workspaces, then the working
 * directory of every listed Session.
 * @param ctx - Host context.
 * @param exec - tool execution facts.
 * @returns known directories in Workspace order, then Session order.
 */
async function knownDirectories(ctx: Context, exec: ExecLike): Promise<readonly KnownDirectory[]> {
  const known: KnownDirectory[] = []
  const registry = ctx.get('workspaceRegistry') as WorkspaceRegistryLike | undefined
  if (typeof registry?.list === 'function') {
    try {
      for (const workspace of registry.list()) {
        if (workspace === undefined || workspace === null) continue
        const dirs = workspaceDirectories(registry, workspace)
        const mainDir = dirs[0]
        if (mainDir === undefined) continue
        const isEnvironmentBacked = typeof workspace.defaultEnvironmentId === 'string'
          && workspace.defaultEnvironmentId !== ''
          && registry.environments !== undefined
        const workspaceId = isEnvironmentBacked && typeof workspace.id === 'string' && workspace.id !== ''
          ? workspace.id
          : undefined
        const title = typeof workspace.title === 'string' && workspace.title !== '' ? workspace.title : undefined
        known.push({
          path: mainDir,
          ...(title === undefined ? {} : { title }),
          ...(workspaceId === undefined ? {} : { workspaceId }),
        })
        for (const extraDir of dirs.slice(1)) {
          known.push({
            path: extraDir,
            ...(workspaceId === undefined ? {} : { workspaceId, workspaceMainPath: mainDir }),
          })
        }
      }
    } catch {
      // An unavailable registry leaves only the Session directories below.
    }
  }
  const records = await ctx.sessionQuery.listSessions(exec.signal) as readonly SessionRecordLike[]
  const labels = projectedTitles(ctx, records)
  for (const record of records) {
    const cwd = record.header.cwd
    if (cwd === undefined || cwd === '') continue
    const title = labels.get(record.header.id)
    known.push({ path: cwd, ...(title === undefined ? {} : { title }) })
  }
  return known
}

/**
 * Whether one known directory answers to a spoken name.
 * The Workspace title, the directory's own last segment, and a multi-segment
 * suffix all count; separators and case are normalized away so
 * `alpha`, `Alpha Work`, and `dsh/alpha` name the same place.
 * @param entry - known directory.
 * @param requested - caller-supplied name.
 * @returns whether the name selects this directory.
 */
function directoryMatches(entry: KnownDirectory, requested: string): boolean {
  const wanted = nameKey(requested)
  if (wanted === '') return false
  const last = entry.path.split(/[\\/]+/u).filter(segment => segment !== '').at(-1)
  if (entry.title !== undefined && nameKey(entry.title) === wanted) return true
  if (last !== undefined && nameKey(last) === wanted) return true
  const suffix = pathKey(entry.path)
  const wantedSuffix = pathKey(requested)
  return suffix === wantedSuffix || suffix.endsWith(`/${wantedSuffix}`)
}

/**
 * Comparison key for one path segment or a Chinese/English directory name.
 * @param value - raw name.
 * @returns lowercased name without separators or padding punctuation.
 */
function nameKey(value: string): string {
  return value.toLowerCase().replace(/[\s_\-]+/gu, '')
}

/**
 * Comparison key for a whole directory path, keeping segment boundaries.
 * @param value - raw path.
 * @returns lowercased, separator-normalized path.
 */
function pathKey(value: string): string {
  return value.split(/[\\/]+/u).filter(segment => segment !== '').map(nameKey).join('/')
}

/**
 * Name the directories a failed resolution could have meant, closest first.
 * @param known - known directories.
 * @param requested - caller-supplied name.
 * @returns one sentence listing at most {@link MAX_CANDIDATES} paths.
 */
function describeKnownDirectories(known: readonly KnownDirectory[], requested: string): string {
  const paths: string[] = []
  for (const entry of known) if (!paths.includes(entry.path)) paths.push(entry.path)
  if (paths.length === 0) return 'No Workspace or Session directory is known yet.'
  const wanted = nameKey(requested)
  const related = paths.filter(path => wanted !== '' && nameKey(path).includes(wanted))
  const shown = (related.length > 0 ? related : paths).slice(0, MAX_CANDIDATES)
  return `Known directories: ${shown.join(', ')}${paths.length > shown.length ? ', …' : ''}.`
}

/**
 * Wrap one relayed message with the sending Session's identity, and with the
 * exact way to answer when the caller asked for a report.
 *
 * The identity prefix is the return address: without it a receiving model has
 * nowhere to send its answer, and the only alternative left would be for the
 * sender to read that Session, which this plugin deliberately never requires.
 * @param message - caller-supplied body.
 * @param options - sender identity and whether a report was requested.
 * @returns model-facing body.
 */
function withHandoffEnvelope(message: string, options: HandoffOptions): string {
  if (options.senderId === undefined || options.senderTitle === undefined) return message
  const head = `[来自会话「${options.senderTitle}」(${options.senderId})]`
  if (!options.reply) return `${head}\n\n${message}`
  return [
    head,
    '',
    message,
    '',
    `[回报方式：完成后用 session_send 把结果发给「${options.senderTitle}」(${options.senderId})。发完即结束，不要等待或轮询。]`,
  ].join('\n')
}

/**
 * Deliver one message to the target Session.
 *
 * The Session controller admits both hot and cold prompts with the same id.
 * @param ctx - Host context.
 * @param exec - tool execution facts.
 * @param targetSessionId - Session that receives the message.
 * @param body - model-facing text to deliver.
 * @param options - delivery mode and prompt request id.
 * @returns admission state and whether a durability checkpoint is confirmed.
 */
async function deliverToSession(
  ctx: Context,
  exec: ExecLike,
  targetSessionId: string,
  body: string,
  options: DeliveryOptions,
): Promise<DeliveryReceipt> {
  try {
    await ctx.sessionController.prompt({
      requestId: options.requestId as never,
      sessionId: targetSessionId as never,
      mode: options.mode,
      content: [{ type: 'text', text: body }],
    }, exec.signal)
  } catch {
    return { accepted: false, persisted: false, status: 'unknown' }
  }
  const agent = ctx.agents.get(targetSessionId as never)
  let persisted = false
  if (agent !== undefined) {
    try {
      persisted = await ctx.sessions.flush(agent.session)
    } catch {
      persisted = false
    }
  }
  return { accepted: true, persisted, status: 'accepted' }
}

/** Options for filtering a `session_list` projection. */
interface ListFilterOptions {
  readonly query: string
  readonly workspace: string
  readonly includeArchived: boolean
}

/**
 * Project the Sessions this caller may address, without the calling Session.
 * When activity metadata (`lastPromptAt`) is available from the Host, orders by
 * latest activity descending; otherwise preserves the Host listing order.
 * @param ctx - Host context.
 * @param exec - tool execution facts.
 * @param options - query, workspace, and archive filter options.
 * @returns projected Session rows.
 */
async function collectSessions(ctx: Context, exec: ExecLike, options: ListFilterOptions): Promise<SessionRow[]> {
  const registry = ctx.get('workspaceRegistry') as WorkspaceRegistryLike | undefined
  const workspaces = safeWorkspaceList(registry)
  let records: readonly SessionRecordLike[]
  let workspaceFilterIds: ReadonlySet<string> | undefined
  let workspaceFilterPaths: ReadonlySet<string> | undefined

  if (options.workspace !== '') {
    const matched = matchWorkspaces(registry, workspaces, options.workspace)
    if (matched.length === 0) return []
    const memberIds = new Set<string>()
    const memberPaths = new Set<string>()
    const headerRecords: SessionRecordLike[] = []
    let usedHeaderFastPath = true
    for (const workspace of matched) {
      if (Array.isArray(workspace.sessionIds)) {
        for (const id of workspace.sessionIds) memberIds.add(id)
      } else {
        for (const dir of workspaceDirectories(registry, workspace)) {
          memberPaths.add(pathKey(dir))
        }
      }
      if (typeof workspace.getSessionHeaders === 'function') {
        try {
          for (const header of workspace.getSessionHeaders()) headerRecords.push({ header })
        } catch {
          usedHeaderFastPath = false
        }
      } else {
        usedHeaderFastPath = false
      }
    }
    if (usedHeaderFastPath) {
      const seen = new Set<string>()
      records = headerRecords.filter(record => {
        if (seen.has(record.header.id)) return false
        seen.add(record.header.id)
        return true
      })
    } else {
      records = await ctx.sessionQuery.listSessions(exec.signal) as readonly SessionRecordLike[]
      workspaceFilterIds = memberIds
      workspaceFilterPaths = memberPaths
    }
  } else {
    records = await ctx.sessionQuery.listSessions(exec.signal) as readonly SessionRecordLike[]
  }

  const archived = archivedSessionIds(ctx)
  const infoById = projectedSessionInfo(ctx, records)
  const presets = ctx.get('agentPresets') as AgentPresetsLike | undefined
  const workspaceBySession = sessionWorkspaceIndex(registry, workspaces)
  const self = exec.agent?.session?.id
  const entries: { readonly row: SessionRow, readonly activity: number, readonly index: number }[] = []
  let hasActivityMetadata = false

  for (let index = 0; index < records.length; index++) {
    const record = records[index]
    if (record === undefined) continue
    const { header } = record
    if (self !== undefined && header.id === self) continue
    if (header.origin === 'side') continue
    const isArchived = archived.has(header.id)
    if (!options.includeArchived && isArchived) continue
    if (workspaceFilterIds !== undefined || workspaceFilterPaths !== undefined) {
      const byId = workspaceFilterIds?.has(header.id) === true
      const byPath = header.cwd !== undefined && workspaceFilterPaths?.has(pathKey(header.cwd)) === true
      if (!byId && !byPath) continue
    }
    const info = infoById.get(header.id)
    const liveAgent = ctx.agents.get(header.id as never) as (Agent & { readonly status?: unknown }) | undefined
    const running = liveAgent?.status === 'running'
    const composedPreset = liveAgent !== undefined && typeof presets?.composedPreset === 'function'
      ? safeComposedPreset(presets, liveAgent.ctx)
      : undefined
    const agentPreset = composedPreset ?? info?.agentPreset
    const workspaceId = workspaceBySession.bySessionId.get(header.id)
      ?? (header.cwd === undefined ? undefined : workspaceBySession.byPath.get(pathKey(header.cwd)))
    const lastPromptAt = info?.lastPromptAt
    if (lastPromptAt !== undefined) hasActivityMetadata = true
    const updatedAt = lastPromptAt === undefined
      ? undefined
      : Math.max(header.createdAt, lastPromptAt)
    const row: SessionRow = {
      sessionId: header.id,
      title: info?.title ?? header.id,
      createdAt: header.createdAt,
      ...(updatedAt === undefined ? {} : { updatedAt }),
      ...(header.cwd === undefined ? {} : { cwd: header.cwd }),
      ...(workspaceId === undefined ? {} : { workspaceId }),
      ...(running ? { running: true } : {}),
      ...(agentPreset === undefined ? {} : { agentPreset }),
      ...(isArchived ? { archived: true } : {}),
      ...(header.origin === 'subagent' ? { delegated: true } : {}),
    }
    if (options.query !== '' && !matchesQuery(row, options.query)) continue
    entries.push({ row, activity: updatedAt ?? header.createdAt, index })
  }

  if (hasActivityMetadata) {
    entries.sort((left, right) => right.activity - left.activity || left.index - right.index)
  }
  return entries.map(entry => entry.row)
}

/**
 * Safely read registered Workspaces without breaking when a registry is absent or throws.
 * @param registry - optional Workspace registry.
 * @returns registered Workspaces, or an empty array.
 */
function safeWorkspaceList(registry: WorkspaceRegistryLike | undefined): readonly WorkspaceLike[] {
  if (typeof registry?.list !== 'function') return []
  try {
    return registry.list()
  } catch {
    return []
  }
}

/**
 * Match Workspaces against an id, title, path, or directory tail (covering all
 * environment directories on DSH 0.4+ and `workspace.path` on DSH 0.3).
 * @param registry - optional Workspace registry owning `environments`.
 * @param workspaces - registered Workspaces.
 * @param filter - non-empty caller filter string.
 * @returns matching Workspaces.
 */
function matchWorkspaces(
  registry: WorkspaceRegistryLike | undefined,
  workspaces: readonly WorkspaceLike[],
  filter: string,
): readonly WorkspaceLike[] {
  const byId = workspaces.filter(workspace => workspace.id === filter)
  if (byId.length > 0) return byId
  const wanted = nameKey(filter)
  return workspaces.filter(workspace => {
    const title = typeof workspace.title === 'string' && workspace.title !== '' ? workspace.title : undefined
    if (title !== undefined && wanted !== '' && nameKey(title) === wanted) return true
    const dirs = workspaceDirectories(registry, workspace)
    return dirs.some(dir => directoryMatches({
      path: dir,
      ...(title === undefined ? {} : { title }),
    }, filter))
  })
}

/**
 * Build fast lookup maps from Session id and unique normalized directory path to Workspace id.
 * Membership (`sessionIds`) is authoritative; path fallback only records a directory when
 * exactly one Workspace claims it, avoiding misattribution when DSH 0.4+ Workspaces share a directory.
 * @param registry - optional Workspace registry owning `environments`.
 * @param workspaces - registered Workspaces.
 * @returns session-id and unique-path lookup tables.
 */
function sessionWorkspaceIndex(
  registry: WorkspaceRegistryLike | undefined,
  workspaces: readonly WorkspaceLike[],
): {
  readonly bySessionId: Map<string, string>
  readonly byPath: Map<string, string>
} {
  const bySessionId = new Map<string, string>()
  const ownersByPath = new Map<string, Set<string>>()
  for (const workspace of workspaces) {
    if (typeof workspace.id !== 'string' || workspace.id === '') continue
    for (const dir of workspaceDirectories(registry, workspace)) {
      const key = pathKey(dir)
      let owners = ownersByPath.get(key)
      if (owners === undefined) {
        owners = new Set<string>()
        ownersByPath.set(key, owners)
      }
      owners.add(workspace.id)
    }
    if (Array.isArray(workspace.sessionIds)) {
      for (const sessionId of workspace.sessionIds) {
        if (!bySessionId.has(sessionId)) bySessionId.set(sessionId, workspace.id)
      }
    }
  }
  const byPath = new Map<string, string>()
  for (const [key, owners] of ownersByPath) {
    if (owners.size === 1) {
      const [only] = owners
      if (only !== undefined) byPath.set(key, only)
    }
  }
  return { bySessionId, byPath }
}

/** Read a live Agent's composed preset without propagating registry failures. */
function safeComposedPreset(presets: AgentPresetsLike, agentCtx: Context): string | undefined {
  try {
    const id = presets.composedPreset?.(agentCtx)
    return typeof id === 'string' && id !== '' ? id : undefined
  } catch {
    return undefined
  }
}

/**
 * Whether one row mentions the filter text in a place a user would name.
 * @param row - projected Session row.
 * @param query - lowercased filter text.
 * @returns whether the row matches.
 */
function matchesQuery(row: SessionRow, query: string): boolean {
  return row.title.toLowerCase().includes(query)
    || row.sessionId.toLowerCase().includes(query)
    || (row.cwd ?? '').toLowerCase().includes(query)
}

/**
 * Read display titles, latest prompt timestamps, and recorded presets from
 * Session projections without folding any log.
 * Attached Sessions answer from their live cut and `sessionQuery.getListMetadata`;
 * cold Sessions read the current-format projection cache first, falling back to
 * `{ acceptLowerFormatVersion: true }` for lower-format titles.
 * @param ctx - Host context.
 * @param records - listed logical Sessions.
 * @returns projected metadata per Session id.
 */
function projectedSessionInfo(ctx: Context, records: readonly SessionRecordLike[]): Map<string, ProjectedSessionInfo> {
  const projections = ctx.get('sessionProjections') as ProjectionsLike | undefined
  const listMetadataHost = ctx.sessionQuery as unknown as SessionListMetadataHost | undefined
  const attached = new Map(ctx.sessions.list().map(session => [session.id as string, session]))
  const liveKeys = ['title', 'subagent', 'agentPreset']
  const coldKeys = ['title', 'subagent', 'sessionListMetadata', 'agentPreset']
  const lowerVersionKeys = ['title', 'subagent']
  const infoById = new Map<string, ProjectedSessionInfo>()

  for (const record of records) {
    const session = attached.get(record.header.id)
    let snapshot: { readonly values?: ProjectionValues; readonly error?: unknown } | undefined
    let lastPromptAt: number | undefined
    try {
      if (session !== undefined) {
        if (typeof projections?.getProjections === 'function') {
          snapshot = projections.getProjections(session, liveKeys)
        }
        if (typeof listMetadataHost?.getListMetadata === 'function') {
          const raw = listMetadataHost.getListMetadata(session)?.lastPromptAt
          if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) lastPromptAt = raw
        }
      } else if (typeof projections?.getProjectionsFromCache === 'function') {
        snapshot = projections.getProjectionsFromCache(record.header, coldKeys)
          ?? projections.getProjectionsFromCache(record.header, lowerVersionKeys, { acceptLowerFormatVersion: true })
      }
    } catch {
      // A projection that cannot answer for this Session falls back to defaults.
      snapshot = undefined
    }
    const values = snapshot !== undefined && snapshot.error === undefined ? snapshot.values : undefined
    const title = typeof values?.title === 'string' ? values.title : undefined
    const subagent = values?.subagent
    const label = subagent !== null && typeof subagent === 'object'
      && typeof (subagent as { label?: unknown }).label === 'string'
      ? (subagent as { label: string }).label
      : title
    if (lastPromptAt === undefined) {
      const cachedPromptAt = values?.sessionListMetadata?.lastPromptAt
      if (typeof cachedPromptAt === 'number' && Number.isFinite(cachedPromptAt) && cachedPromptAt > 0) {
        lastPromptAt = cachedPromptAt
      }
    }
    const agentPreset = typeof values?.agentPreset === 'string' && values.agentPreset !== ''
      ? values.agentPreset
      : undefined
    if (label !== undefined || lastPromptAt !== undefined || agentPreset !== undefined) {
      infoById.set(record.header.id, {
        ...(label === undefined ? {} : { title: label }),
        ...(lastPromptAt === undefined ? {} : { lastPromptAt }),
        ...(agentPreset === undefined ? {} : { agentPreset }),
      })
    }
  }
  return infoById
}

/**
 * Read display titles from Session projections without folding any log.
 * @param ctx - Host context.
 * @param records - listed logical Sessions.
 * @returns display title per Session id.
 */
function projectedTitles(ctx: Context, records: readonly SessionRecordLike[]): Map<string, string> {
  const labels = new Map<string, string>()
  for (const [id, info] of projectedSessionInfo(ctx, records)) {
    if (info.title !== undefined) labels.set(id, info.title)
  }
  return labels
}

/**
 * Read the archived Session ids the Workspace registry currently reports.
 * @param ctx - Host context.
 * @returns archived ids; empty without a registry.
 */
function archivedSessionIds(ctx: Context): Set<string> {
  const registry = ctx.get('workspaceRegistry') as WorkspaceRegistryLike | undefined
  return new Set(registry?.archivedSessionIds ?? [])
}

/**
 * Resolve a session id or exact title to one listed Session.
 * Ids win over titles, exact titles over substring titles, and every
 * ambiguous or unknown outcome returns the candidates the caller should show.
 * @param records - listed logical Sessions.
 * @param labels - display title per Session id.
 * @param target - id or title supplied by the model.
 * @param self - calling Session id.
 * @returns the resolution the caller reports from.
 */
function resolveTarget(
  records: readonly SessionRecordLike[],
  labels: Map<string, string>,
  target: string,
  self: string | undefined,
): Resolution {
  const byId = records.find(record => record.header.id === target)
  if (byId !== undefined) {
    return self !== undefined && byId.header.id === self ? { kind: 'self' } : { kind: 'found', record: byId }
  }

  const exact = records.filter(record => labels.get(record.header.id) === target)
  const exactFirst = exact[0]
  if (exact.length === 1 && exactFirst !== undefined) return resolveSelfCheck(exactFirst, self)
  if (exact.length > 1) return { kind: 'ambiguous', candidates: exact.slice(0, MAX_CANDIDATES) }

  const lower = target.toLowerCase()
  const partial = records.filter(record => (labels.get(record.header.id) ?? '').toLowerCase().includes(lower))
  const partialFirst = partial[0]
  if (partial.length === 1 && partialFirst !== undefined) return resolveSelfCheck(partialFirst, self)
  if (partial.length > 1) return { kind: 'ambiguous', candidates: partial.slice(0, MAX_CANDIDATES) }
  return { kind: 'missing', candidates: [] }
}

/**
 * Reject a resolved Session that is the caller itself.
 * @param record - resolved listed Session.
 * @param self - calling Session id.
 * @returns the resolution for a resolved record.
 */
function resolveSelfCheck(record: SessionRecordLike, self: string | undefined): Resolution {
  return self !== undefined && record.header.id === self ? { kind: 'self' } : { kind: 'found', record }
}

/**
 * Render candidate rows for an error that asks the model to disambiguate.
 * @param candidates - listed Sessions.
 * @param labels - display title per Session id.
 * @returns comma-separated `title (id)` entries.
 */
function renderCandidates(candidates: readonly SessionRecordLike[], labels: Map<string, string>): string {
  return candidates
    .map(record => `${labels.get(record.header.id) ?? record.header.id} (${record.header.id})`)
    .join(', ')
}

/**
 * Normalize the roles a `session_read` call asked for.
 * @param value - raw `roles` argument.
 * @returns roles to project; defaults to every readable role.
 */
function requestedRoles(value: unknown): readonly ReadRole[] {
  if (!Array.isArray(value)) return READ_ROLES
  const roles: ReadRole[] = []
  for (const role of value) {
    if ((role === 'user' || role === 'assistant') && !roles.includes(role)) roles.push(role)
  }
  return roles.length === 0 ? READ_ROLES : roles
}

/**
 * Role of one surface event, or undefined for rows a read does not project.
 * @param event - surface event from `sessionQuery.readSurface`.
 * @returns the readable role.
 */
function messageRole(event: { readonly type?: unknown }): ReadRole | undefined {
  if (event?.type === 'user/message') return 'user'
  if (event?.type === 'assistant/message') return 'assistant'
  return undefined
}

/**
 * Concatenate the visible text blocks of one surface event.
 * Reasoning, images, files, and tool calls are deliberately left out.
 * @param event - surface event from `sessionQuery.readSurface`.
 * @returns trimmed text, or an empty string when the row carries none.
 */
function eventText(event: { readonly data?: unknown }): string {
  const data = event?.data as { content?: unknown, message?: { content?: unknown } } | undefined
  const content = data?.content ?? data?.message?.content
  if (!Array.isArray(content)) return ''
  const parts: string[] = []
  for (const block of content) {
    const candidate = block as { type?: unknown, text?: unknown }
    if (candidate?.type === 'text' && typeof candidate.text === 'string') parts.push(candidate.text)
  }
  return parts.join('\n').trim()
}

/**
 * Bound one message text to the size a reading model should receive.
 * @param text - non-empty message text.
 * @returns the text, with an ellipsis when it was cut.
 */
function clipText(text: string): string {
  return text.length <= MAX_MESSAGE_CHARS ? text : `${text.slice(0, MAX_MESSAGE_CHARS)}…`
}
