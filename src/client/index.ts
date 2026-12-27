/**
 * Browser half of the session-tools plugin.
 *
 * Browser contributions:
 *
 * 1. A disclosure for an incoming Session message, plus the legacy source badge.
 * 2. A `/` command row (Session message / 会话消息): opening it lists Sessions, and picking one
 *    fills a target MARKER into the composer. Whatever the user types after the
 *    marker is an instruction for the model, which then composes the message and
 *    calls `session_send` — there is no direct-delivery command path on purpose.
 * 3. A clickable handoff receipt after the turn that sent a message or created a Session.
 *
 * The picker uses the shared `popupSelect` shell instead of a self-rendered
 * overlay: the shell owns its anchoring, surface material, search field, and
 * keyboard handling. Its detail slot is left-aligned, so the directory and the
 * activity time share one right-hand string rather than two aligned columns.
 *
 * This module is the bundle's entry: tsdown wraps it in the
 * `window.__ModuleLoader__.load` factory the web shell consumes, so the source
 * keeps plain ES-module imports. React and Cordis resolve through the shell's
 * frozen module table (declared external in tsdown.config.ts).
 *
 * @module dsh-session-tools/client
 */

import React from 'react'
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { SessionId } from '@deepseek-ai/dsh-session'
import { DEFAULT_HIDE_IN_PRESETS } from '../types.ts'
import { IncomingHandoff, isHandoffRequest, mountIncomingHandoffStyle, registerHandoffCards, SessionName } from './handoff-cards.tsx'
import { registerClientExtensions } from './extensions.tsx'
import { registerSessionMessagesTab } from './sidebar-messages.tsx'

/**
 * The narrow service surface this bundle touches, declared structurally so the
 * bundle compiles against its own contract instead of every published Client
 * typings revision. Each member mirrors the service it names.
 */
interface SlotsService {
  inject(slot: string, contribute: () => unknown): unknown
  register(spec: Record<string, unknown>, component: unknown): unknown
}

interface CommandsService {
  register(command: Record<string, unknown>): unknown
}

interface InputTriggersService {
  registerSource(source: Record<string, unknown>): unknown
}

interface LocaleService {
  register(namespace: string, dictionaries: Record<string, Record<string, string>>): unknown
  bind(namespace: string): (key: string, params?: Record<string, unknown>) => string
}

interface SessionSummaryLike {
  readonly cwd?: unknown
  readonly title?: unknown
  readonly displayTitle?: unknown
  readonly blank?: unknown
  readonly origin?: unknown
  readonly running?: unknown
  readonly updatedAt?: unknown
  readonly createdAt?: unknown
  readonly retainedBy?: Readonly<Record<string, unknown>> | null
  readonly projectionValues?: { readonly agentPreset?: unknown } | null
}

/** One browser-synced Config field: the frozen Host value, or undefined when the Host sends none. */
interface SyncedField<T> {
  get(): T | undefined
}

/**
 * Config object one client activation receives. Its fields are synced
 * references the Host's volatile Config publishes; a Client face must not
 * export a schema of its own, or the entry refuses to hand these over.
 */
interface SyncedConfig {
  readonly hideInPresets: SyncedField<readonly string[]>
}

/** Agent preset Remote read for a Session whose log records no preset. */
interface AgentPresetsRemote {
  composed(sessionId: string): Promise<{ readonly ok: boolean, readonly value: string | null } | undefined>
}

interface SessionIndex {
  getSnapshot(): { readonly ids?: readonly string[], readonly byId?: Record<string, SessionSummaryLike>, readonly phase?: string } | null | undefined
  subscribe?(listener: () => void): () => void
}

interface WorkspaceSummaryLike {
  readonly workspaceId?: string
  readonly path?: string
  readonly title?: string
  readonly sessionIds?: readonly string[]
}

interface SessionScope {
  readonly sessionId: string
}

interface ComposerInput {
  setDraft(text: string): unknown
  focus?(): unknown
  notify?(kind: string, text: string): unknown
  insertReference?(chip: Record<string, unknown>, span: Record<string, unknown>): boolean
  addReferences?(chips: readonly Record<string, unknown>[]): boolean
  state?: { getSnapshot?(): { draft?: unknown, draftRev?: unknown, phase?: unknown } | null | undefined }
}

interface ConversationService {
  input: { for(scope: SessionScope): ComposerInput }
}

interface SessionsService {
  list: SessionIndex
  scope(sessionId: string): SessionScope | undefined
}

/** A context that may carry the optional services this bundle injects. */
type Scope = ClientContext & {
  effect?(execute: () => unknown, label?: string): unknown
  slots: SlotsService
  sessions: SessionsService
  conversation: ConversationService
  workspaces: {
    readonly list: {
      getSnapshot(): {
        readonly items?: readonly WorkspaceSummaryLike[]
        readonly archivedSessionIds?: readonly string[]
        readonly phase?: string
      }
      subscribe?(listener: () => void): () => void
    }
  }
  remote?: { readonly agentPresets?: AgentPresetsRemote }
  inputTriggers?: InputTriggersService
  commandUi?: CommandsService
  locale?: LocaleService
}

/** Element factory with lax props typing: these trees carry CSS custom properties. */
const h = React.createElement as (
  type: string,
  props?: Record<string, unknown> | null,
  ...children: unknown[]
) => unknown

const BADGE_STYLE = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '4px',
  margin: '2px 0 6px',
  padding: '0',
  fontSize: '12px',
  lineHeight: '18px',
  color: 'var(--dsw-color-text-tertiary, #8b8f98)',
}

/** Longest title a picker row carries before it is cut for display. */
const MAX_ROW_TITLE = 80

/** Source name owning the target chip, so its serialization never becomes a session reference URI. */
const CHIP_SOURCE = 'session-tool-target'

/** Locale namespace this bundle registers its copy under. */
const NS = 'session-tools-client'

/** Every visible string this bundle renders, per locale. English is the fallback. */
const STRINGS = {
  en: {
    'command.label': 'Session message',
    'command.description': 'Pick a Session, then say what to send',
    'search.placeholder': 'Search sessions…',
    'search.empty': 'No Sessions to pick',
    'search.noResults': 'No matching Sessions',
    'untitled': 'Untitled Session',
    'marker.wrap': 'Target session: {}',
    'badge.prefix': 'Message from',
    'badge.running': 'Running',
    'group.current': 'Current workspace',
    'group.other': 'Other Sessions',
    'chip.target': 'Target session: {name}',
    'contextMenu.message': 'Message this Session',
    'selection.forward': 'Send to Session',
    'panel.handoffs': 'Session handoffs',
    'panel.handoff.created': 'Session created and task handed off',
    'panel.handoff.forked': 'Session forked and task handed off',
    'panel.handoff.sent': 'Message handed off',
    'panel.handoff.sentCount': '{} messages handed off',
    'handoff.incoming': 'Received a session message',
    'handoff.from.lead': 'Received from',
    'handoff.created': 'Session created',
    'handoff.createdBy.lead': 'Created by',
    'handoff.createdBy.trail': '',
    'handoff.to.lead': 'Sent to',
    'card.session': 'Session',
    'card.newSession': 'New Session',
    'card.accepted': 'Message accepted',
    'card.created': 'Session created · First message accepted',
    'card.forked': 'Session forked · First message accepted',
    'card.open': 'Open {name}',
    'notice.prefix': 'Session message: {}',
    'time.now': 'now',
    'sidebar.title': 'Session messages',
    'sidebar.guideDescription': 'Sent and received cross-Session messages in this Session',
    'sidebar.filterAria': 'Filter Session messages',
    'sidebar.listAria': 'Session messages list',
    'sidebar.filter.all': 'All',
    'sidebar.filter.out': 'Sent',
    'sidebar.filter.in': 'Received',
    'sidebar.dir.out': 'Sent',
    'sidebar.dir.in': 'Received',
    'sidebar.badge.created': 'New',
    'sidebar.badge.forked': 'Forked',
    'sidebar.badge.reply': 'Reply',
    'sidebar.badge.createdBy': 'Creator',
    'sidebar.status.running': 'Running',
    'sidebar.status.idle': 'Idle',
    'sidebar.status.archived': 'Archived',
    'sidebar.status.missing': 'Not in Session list',
    'sidebar.row.missing': 'This Session is no longer in the Session list',
    'sidebar.row.missingWithName': 'Not in Session list (previously "{name}")',
    'sidebar.row.archived': 'This Session is archived; restore it before opening',
    'sidebar.empty.all': 'No messages sent or received in this Session yet',
    'sidebar.empty.out': 'No messages sent from this Session yet',
    'sidebar.empty.in': 'No messages received in this Session yet',
    'sidebar.showAll': 'Show all',
    'sidebar.loadMore': 'Show more ({n} remaining)',
    'sidebar.note': 'Only lists messages sent or received by this Session; never reads other Sessions.',
    'sidebar.time.minutes': '{n}m ago',
    'sidebar.time.hours': '{n}h ago',
    'sidebar.time.yesterday': 'Yesterday',
    'sidebar.time.days': '{n}d ago',
    'sidebar.shortcut.noSession': 'Open a Session first',
    'sidebar.shortcut.unavailable': 'Session tools are hidden in this preset',
    'sidebar.relation.forkedSelf': 'Forked from this Session',
    'sidebar.relation.forkedFrom': 'Forked from {name}',
    'sidebar.relation.createdBy': 'Created this Session',
  },
  zh: {
    'command.label': '会话消息',
    'command.description': '选一个会话，然后告诉我要发什么',
    'search.placeholder': '搜索会话…',
    'search.empty': '没有可选择的会话',
    'search.noResults': '没有匹配的会话',
    'untitled': '未命名会话',
    'marker.wrap': '目标会话：{}',
    'badge.prefix': '收到消息，来自',
    'badge.running': '运行中',
    'group.current': '当前工作区',
    'group.other': '其他会话',
    'chip.target': '目标会话：{name}',
    'contextMenu.message': '向此会话发消息',
    'selection.forward': '发给其他会话',
    'panel.handoffs': '跨会话交接',
    'panel.handoff.created': '已创建会话并投递任务',
    'panel.handoff.forked': '已分叉会话并投递任务',
    'panel.handoff.sent': '已投递消息',
    'panel.handoff.sentCount': '已投递 {} 条消息',
    'handoff.incoming': '收到会话消息',
    'handoff.from.lead': '接收自',
    'handoff.created': '会话已创建',
    'handoff.createdBy.lead': '由',
    'handoff.createdBy.trail': '创建',
    'handoff.to.lead': '发送到',
    'card.session': '目标会话',
    'card.newSession': '新会话',
    'card.accepted': '投递已受理',
    'card.created': '会话已创建 · 首条消息已受理',
    'card.forked': '会话已分叉 · 首条消息已受理',
    'card.open': '打开 {name}',
    'notice.prefix': '会话消息：{}',
    'time.now': '刚刚',
    'sidebar.title': '会话消息',
    'sidebar.guideDescription': '集中查看本会话发出与收到的跨会话消息',
    'sidebar.filterAria': '按方向筛选会话消息',
    'sidebar.listAria': '会话消息列表',
    'sidebar.filter.all': '全部',
    'sidebar.filter.out': '发出',
    'sidebar.filter.in': '收到',
    'sidebar.dir.out': '发出',
    'sidebar.dir.in': '收到',
    'sidebar.badge.created': '新建',
    'sidebar.badge.forked': '分叉',
    'sidebar.badge.reply': '回报',
    'sidebar.badge.createdBy': '创建方',
    'sidebar.status.running': '运行中',
    'sidebar.status.idle': '空闲',
    'sidebar.status.archived': '已归档',
    'sidebar.status.missing': '已不在会话列表中',
    'sidebar.row.missing': '对方会话已不在会话列表中，无法跳转',
    'sidebar.row.missingWithName': '对方会话已不在列表中（原名：{name}）',
    'sidebar.row.archived': '该会话已归档，请取消归档后再打开',
    'sidebar.empty.all': '本会话还没有发出或收到会话消息',
    'sidebar.empty.out': '本会话还没有发出会话消息',
    'sidebar.empty.in': '本会话还没有收到会话消息',
    'sidebar.showAll': '查看全部',
    'sidebar.loadMore': '加载更多（剩余 {n} 条）',
    'sidebar.note': '仅整理本会话自己的发出与收到记录；不读取其它会话内容。',
    'sidebar.time.minutes': '{n} 分钟前',
    'sidebar.time.hours': '{n} 小时前',
    'sidebar.time.yesterday': '昨天',
    'sidebar.time.days': '{n} 天前',
    'sidebar.shortcut.noSession': '请先打开一个会话',
    'sidebar.shortcut.unavailable': '当前预设已隐藏会话工具',
    'sidebar.relation.forkedSelf': '从当前会话分叉',
    'sidebar.relation.forkedFrom': '从「{name}」分叉',
    'sidebar.relation.createdBy': '创建了当前会话',
  },
} as const

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    'session-tools-client': keyof typeof STRINGS.en
  }
}

/** Placeholder every template string carries; replaced with its one argument. */
const SLOT = '{}'

/** Translator accepting either a single `{}` positional arg or `{name}` named params. */
type ClientTranslate = (key: string, arg?: string | Record<string, string>) => string

/** Replace `{}` with the positional argument in a translated template. */
function fill(template: string, arg: string): string {
  return template.split(SLOT).join(arg)
}

/** Replace `{name}` named placeholders in a translated template. */
function fillParams(template: string, params: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/gu, (token, name: string) => (name in params ? params[name]! : token))
}

/** Format a template string with optional positional or named interpolation. */
function formatTemplate(template: string, arg?: string | Record<string, string>): string {
  if (arg === undefined) return template
  if (typeof arg === 'string') return fill(template, arg)
  return fillParams(template, arg)
}

/** English fallback translator used when no host `locale` service is active. */
function fallbackTranslate(key: string, arg?: string | Record<string, string>): string {
  const en = (STRINGS.en as Record<string, string>)[key]
  if (en === undefined) return key
  return formatTemplate(en, arg)
}

/** Titles captured when a chip is inserted, read back by the chip serializer. */
const chipTitles = new Map<string, string>()

/** One picker row. */
interface PickerOption {
  readonly id: string
  readonly label: string
  readonly badge?: string
  readonly detail?: string
  readonly group?: { readonly name: string; readonly label: string }
}

/**
 * Model-facing form of one target chip.
 *
 * Deliberately NOT `@[label](dsh-session:…)`: that URI is what makes the
 * session-reference plugin inject a read-only snapshot of the target. The
 * bracket marker below is only context for the model, so no session content
 * is ever read.
 * @param ref - target Session id.
 * @param t - active activation's translator.
 * @returns the marker text placed in the submitted prompt.
 */
function renderTargetMarker(ref: string, t: ClientTranslate): string {
  return `[${t('marker.wrap', ref)}]`
}

/**
 * Create the trigger source that owns the chip's serializer for one activation.
 * It returns no candidates and never picks: the picker itself is the `/` command row.
 */
function createChipSource(t: ClientTranslate) {
  return {
    trigger: '/',
    name: CHIP_SOURCE,
    showGroupTitle: false,
    async candidates(): Promise<never[]> {
      return []
    },
    onPick(): undefined {
      return undefined
    },
    codec: {
      clipboardText: (ref: string): string => `@${chipTitles.get(ref) ?? ref}`,
      async serialize(ref: string): Promise<string> {
        return renderTargetMarker(ref, t)
      },
    },
  }
}

/**
 * Menu glyph: a speech bubble with an outbound arrow.
 * @param props - element props supplied by the command row.
 * @returns the icon element.
 */
function SessionToolIcon(props: Record<string, unknown>): unknown {
  return h(
    'svg',
    {
      width: 16,
      height: 16,
      viewBox: '0 0 16 16',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.3,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      'aria-hidden': 'true',
      ...props,
    },
    h('path', { d: 'M2.5 3h7.5a1 1 0 0 1 1 1v4.2a1 1 0 0 1-1 1H6.2L3.5 11.6V9.2h-1a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z' }),
    h('path', { d: 'M12.9 7.4h.6a1 1 0 0 1 1 1v3.1a1 1 0 0 1-1 1h-.6v1.7l-2-1.7' }),
  )
}

/** The handoff source a row carries, or null for every other row. */
interface HandoffSource {
  readonly kind: 'session-handoff'
  readonly senderSessionId?: unknown
  readonly senderTitle?: unknown
}

/**
 * Recognize this plugin's handoffs from the host's recorded source.
 * @param owner - durable message source and row kind.
 * @returns the presentation variant, or null for other rows.
 */
function selectHandoff(owner: unknown): HandoffSource | { readonly kind: 'prompt-handoff'; readonly rpcId: string } | null {
  const source = owner !== null && typeof owner === 'object'
    ? (owner as { source?: unknown; kind?: unknown })
    : undefined
  const metadata = source?.source
  if (metadata === null || typeof metadata !== 'object') return null
  const { kind, rpcId } = metadata as { kind?: unknown; rpcId?: unknown }
  if (kind === 'session-handoff') return metadata as HandoffSource
  if (source?.kind === 'user' && kind === 'user' && isHandoffRequest(rpcId)) return { kind: 'prompt-handoff', rpcId }
  return null
}

/**
 * Source decoration for an incoming handoff.
 * @param props - matched handoff source.
 * @returns the disclosure or historical sender line.
 */
function HandoffBadge(props: {
  readonly matched: NonNullable<ReturnType<typeof selectHandoff>>
  readonly chat: React.ComponentProps<typeof IncomingHandoff>['chat']
  readonly t: React.ComponentProps<typeof IncomingHandoff>['t']
}): unknown {
  const source = props.matched
  if (source.kind === 'prompt-handoff') {
    return React.createElement(IncomingHandoff, { rpcId: source.rpcId, chat: props.chat, t: props.t })
  }
  const title = typeof source.senderTitle === 'string' && source.senderTitle !== ''
    ? source.senderTitle
    : typeof source.senderSessionId === 'string' ? source.senderSessionId : ''
  if (title === '') return null
  return h(
    'div',
    { style: BADGE_STYLE, 'data-session-handoff': source.senderSessionId ?? '' },
    h('span', null, props.t('badge.prefix')),
    React.createElement(SessionName, { name: title }),
  )
}

/**
 * Last path segment, so a row can name its workspace without the whole path.
 * @param path - absolute or Windows-style directory.
 * @returns the trailing segment, or an empty string.
 */
function lastSegment(path: unknown): string {
  if (typeof path !== 'string' || path === '') return ''
  const parts = path.replace(/[\\/]+$/u, '').split(/[\\/]/u)
  const tail = parts.length === 0 ? '' : parts[parts.length - 1]
  return typeof tail === 'string' ? tail : ''
}

/**
 * Compact relative age in the sidebar's own vocabulary.
 * @param timestamp - Unix epoch milliseconds.
 * @returns `刚刚`, `3m`, `2h`, `5d`, or a yyyy-mm-dd date; empty when unknown.
 */
function relativeTime(timestamp: unknown, t: ClientTranslate): string {
  if (typeof timestamp !== 'number' || !Number.isFinite(timestamp) || timestamp <= 0) return ''
  const elapsed = Date.now() - timestamp
  if (elapsed < 60_000) return t('time.now')
  const minutes = Math.floor(elapsed / 60_000)
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h`
  const days = Math.floor(hours / 24)
  if (days < 30) return `${days}d`
  return new Date(timestamp).toISOString().slice(0, 10)
}

/**
 * Build picker rows from the rc.5 catalog and archive metadata. The popup
 * filters these rows locally, so include the complete Host catalog and put
 * the unabridged title and ID in the searchable detail field.
 * When Workspace membership is present, group rows by Workspace (putting the
 * asking Session's Workspace first) and badge running targets.
 * Blank Sessions are intentionally omitted: they are reusable sidebar drafts.
 * @param ctx - client root context.
 * @param sessionId - asking Session.
 * @param signal - popup cancellation.
 * @param t - active activation's translator.
 * @returns sendable picker options, current Workspace first when grouped.
 */
async function sessionOptions(ctx: Scope, sessionId: string, signal: AbortSignal, t: ClientTranslate): Promise<PickerOption[]> {
  signal.throwIfAborted()
  const snapshot = ctx.sessions?.list?.getSnapshot()
  const workspace = ctx.workspaces?.list?.getSnapshot()
  // Archive membership is authoritative only after its baseline is ready.
  if (snapshot?.phase !== 'ready' || workspace?.phase !== 'ready'
    || !Array.isArray(snapshot.ids) || !Array.isArray(workspace.archivedSessionIds)) return []
  const archived = new Set(workspace.archivedSessionIds)
  const workspaces = Array.isArray(workspace.items) ? workspace.items : []
  const workspaceBySession = new Map<string, WorkspaceSummaryLike>()
  for (const item of workspaces) {
    if (Array.isArray(item.sessionIds)) {
      for (const memberId of item.sessionIds) {
        if (!workspaceBySession.has(memberId)) workspaceBySession.set(memberId, item)
      }
    }
  }
  const currentWorkspace = workspaceBySession.get(sessionId)
  const useGroups = workspaces.length > 0
  const currentGroupRows: PickerOption[] = []
  const otherRows: PickerOption[] = []

  for (const id of snapshot.ids) {
    const row = snapshot.byId?.[id]
    if (row === undefined || id === sessionId || row.origin === 'subagent' || row.origin === 'side' || row.blank !== false || archived.has(id)) continue
    const title = typeof row.title === 'string' && row.title.trim() !== ''
      ? row.title : typeof row.displayTitle === 'string' && row.displayTitle !== '' ? row.displayTitle : t('untitled')
    const label = title.length <= MAX_ROW_TITLE ? title : `${title.slice(0, MAX_ROW_TITLE)}…`
    const detail = [title, id, lastSegment(row.cwd), relativeTime(row.updatedAt, t)]
      .filter(part => part !== '').join(' · ')
    const badge = row.running === true ? t('badge.running') : undefined
    const ownerWs = workspaceBySession.get(id)
    const isCurrentWs = currentWorkspace !== undefined && ownerWs !== undefined
      && ownerWs.workspaceId !== undefined && ownerWs.workspaceId === currentWorkspace.workspaceId
    let group: { readonly name: string; readonly label: string } | undefined
    if (useGroups) {
      if (isCurrentWs) {
        const wsName = ownerWs.title?.trim() || lastSegment(ownerWs.path)
        group = {
          name: 'current',
          label: wsName !== '' ? `${t('group.current')} · ${wsName}` : t('group.current'),
        }
      } else if (ownerWs !== undefined) {
        const wsName = ownerWs.title?.trim() || lastSegment(ownerWs.path) || ownerWs.workspaceId || t('group.other')
        group = {
          name: `ws:${ownerWs.workspaceId ?? wsName}`,
          label: wsName,
        }
      } else {
        group = { name: 'other', label: t('group.other') }
      }
    }
    const option: PickerOption = {
      id,
      label,
      detail,
      ...(badge === undefined ? {} : { badge }),
      ...(group === undefined ? {} : { group }),
    }
    if (isCurrentWs) currentGroupRows.push(option)
    else otherRows.push(option)
  }
  return [...currentGroupRows, ...otherRows]
}

/**
 * Surface one composer failure both in the console and as a composer notice,
 * so a refused chip is diagnosable without opening devtools.
 * @param input - resolved input facade, when one was reached.
 * @param reason - short machine-readable reason.
 * @param t - active activation's translator.
 * @param detail - optional error or value behind the reason.
 */
function reportFillFailure(input: ComposerInput | undefined, reason: string, t: ClientTranslate, detail?: unknown): void {
  console.warn('[session-tools]', reason, detail)
  try {
    input?.notify?.('error', fill(t('notice.prefix'), reason))
  } catch {
    // A missing notice channel must not mask the failure itself.
  }
}

/**
 * Insert the chosen target as an `@`-style chip after the caret in the asking
 * Session's composer, leaving any text the user already typed untouched.
 *
 * The chip is what makes the selection visible as a token instead of plain
 * text; its serializer emits a localized target marker (`[目标会话：<sessionId>]` / `[Target session: <sessionId>]`), so the submitted prompt is
 * that marker followed by whatever the user typed. When the editor refuses
 * chips, the same marker is appended as plain text after the existing draft.
 * @param ctx - client root context.
 * @param sessionId - asking Session.
 * @param option - chosen target: id plus display label.
 * @param t - active activation's translator.
 * @returns whether the composer accepted the marker.
 */
function fillComposer(ctx: Scope, sessionId: string, option: PickerOption, t: ClientTranslate): boolean {
  let input: ComposerInput
  try {
    const scope = ctx.sessions.scope(sessionId)
    if (scope === undefined) {
      reportFillFailure(undefined, 'no session scope', t)
      return false
    }
    input = ctx.conversation.input.for(scope)
  } catch (error) {
    reportFillFailure(undefined, 'no input facade', t, error)
    return false
  }

  chipTitles.set(option.id, option.label)
  const chip = {
    source: CHIP_SOURCE,
    ref: option.id,
    label: option.label,
    appearance: 'session',
    clipboardText: `@${option.label}`,
  }

  // The picker closes after onSelect, and the composer leaves its read-only
  // phase one tick later, so insert on the next task rather than inline.
  setTimeout(() => {
    let inserted = false
    let state: { draft?: unknown, draftRev?: unknown, phase?: unknown } = {}
    try {
      state = input.state?.getSnapshot?.() ?? {}
    } catch {
      state = {}
    }

    // insertReference only guards phase and revision, while addReferences
    // also requires canInsertReferences, which stays false under a claimed
    // command. An empty span at the draft end inserts without deleting text.
    try {
      const end = typeof state.draft === 'string' ? state.draft.length : 0
      const span = {
        start: end,
        end,
        draftRev: typeof state.draftRev === 'number' ? state.draftRev : 0,
      }
      inserted = input.insertReference?.(chip, span) === true
    } catch (error) {
      reportFillFailure(input, 'insertReference threw', t, error)
    }
    if (!inserted) {
      try {
        inserted = input.addReferences?.([chip]) === true
      } catch (error) {
        reportFillFailure(input, 'addReferences threw', t, error)
      }
    }

    if (!inserted) {
      try {
        const existing = typeof state.draft === 'string' ? state.draft : ''
        // Drop the bare trigger character the picker was opened from.
        const kept = existing.replace(/^\/\s*/u, '')
        const marker = renderTargetMarker(option.id, t)
        input.setDraft(kept.trim() === '' ? `${marker} ` : `${kept.trimEnd()} ${marker} `)
        reportFillFailure(
          input,
          `chip refused (insertRef=${typeof input.insertReference}, addRefs=${typeof input.addReferences}, phase=${String(state.phase)}, used text marker)`,
          t,
        )
      } catch (error) {
        reportFillFailure(input, 'marker fallback threw', t, error)
      }
    }
    input.focus?.()
  }, 0)
  return true
}

export const name = 'session-tools-client'

export const inject = ['slots', 'commandUi', 'sessions', 'conversation', 'remote', 'inputTriggers']

/**
 * Build the per-Session availability answer for the `/session-msg` row, the
 * browser half of the Host's `hideInPresets` gate.
 *
 * A Session whose log records a preset answers from the list snapshot alone.
 * One that records none — a blank Session before its first turn, or a log an
 * importer wrote — has its composition read once from the Host; that read is
 * asynchronous, so the first menu after opening such a Session still offers
 * the row and every later menu uses the answer. An unknown preset never hides
 * the row: hiding is the configured exception, not the default.
 * @param ctx - client root context.
 * @param config - synced Config object of this activation, when the Host sends one.
 * @returns the predicate `available` calls with one Session id.
 */
function createPresetGate(ctx: Scope, config: SyncedConfig | undefined): (sessionId: string) => boolean {
  const hidden = (): readonly string[] => {
    const synced = config?.hideInPresets?.get()
    return Array.isArray(synced) ? synced : DEFAULT_HIDE_IN_PRESETS
  }
  /** Compositions read from the Host, by Session; undefined means "no preset composes it". */
  const composed = new Map<string, string | undefined>()
  /** Row snapshot reference observed when a Session's composed preset was cached, for invalidation. */
  const observedRows = new Map<string, SessionSummaryLike | undefined>()
  const reading = new Set<string>()

  // Invalidate cached Host reads when a blank Session's summary row changes
  // (e.g. after switching presets before its first turn commits one to the log).
  if (typeof ctx.sessions?.list?.subscribe === 'function') {
    ctx.effect?.(() => ctx.sessions.list.subscribe?.(() => {
      const byId = ctx.sessions.list.getSnapshot()?.byId
      for (const [sessionId, previousRow] of observedRows) {
        if (byId?.[sessionId] !== previousRow) {
          composed.delete(sessionId)
          observedRows.delete(sessionId)
        }
      }
    }), 'session-tools-client: preset gate cache invalidation')
  }

  const readComposed = (sessionId: string): string | undefined => {
    if (composed.has(sessionId)) return composed.get(sessionId)
    const presets = ctx.remote?.agentPresets
    if (typeof presets?.composed !== 'function') {
      composed.set(sessionId, undefined)
      observedRows.set(sessionId, ctx.sessions.list.getSnapshot()?.byId?.[sessionId])
      return undefined
    }
    if (!reading.has(sessionId)) {
      reading.add(sessionId)
      const rowAtRequest = ctx.sessions.list.getSnapshot()?.byId?.[sessionId]
      void (async () => {
        try {
          const result = await presets.composed(sessionId)
          composed.set(sessionId, result?.ok === true && typeof result.value === 'string' ? result.value : undefined)
          observedRows.set(sessionId, rowAtRequest)
        } catch {
          // The next Session summary that records a preset answers synchronously.
          composed.set(sessionId, undefined)
          observedRows.set(sessionId, rowAtRequest)
        } finally {
          reading.delete(sessionId)
        }
      })()
    }
    return undefined
  }

  return (sessionId: string): boolean => {
    const list = hidden()
    if (list.length === 0) return true
    const recorded = ctx.sessions.list.getSnapshot()?.byId?.[sessionId]?.projectionValues?.agentPreset
    const preset = typeof recorded === 'string' ? recorded : readComposed(sessionId)
    return preset === undefined || !list.includes(preset)
  }
}

/**
 * Register the browser contributions.
 * @param ctx - client root context.
 * @param config - synced Config object of this activation, when the Host sends one.
 */
export function apply(ctx: Scope, config?: SyncedConfig): void {
  const available = createPresetGate(ctx, config)
  let boundTranslate: ((key: string, params?: Record<string, unknown>) => string) | undefined
  const localeReadyListeners = new Set<() => void>()
  const translate: ClientTranslate = (key, arg) => {
    if (boundTranslate === undefined) return fallbackTranslate(key, arg)
    if (typeof arg === 'object' && arg !== null) {
      return fillParams(boundTranslate(key, arg), arg)
    }
    const template = boundTranslate(key)
    return arg === undefined ? template : fill(template, arg)
  }
  const onLocaleReady = (listener: () => void): (() => void) => {
    localeReadyListeners.add(listener)
    return () => { localeReadyListeners.delete(listener) }
  }

  registerHandoffCards(ctx, NS)
  // Register this bundle's copy under its own namespace and bind an activation-local
  // translator, so every visible string follows the interface language and HMR/reload
  // cleanly releases the namespace instead of throwing duplicate-locale errors.
  ctx.inject(['locale'], (scope) => {
    const typed = scope as Scope
    typed.effect?.(() => {
      let unregister: unknown
      try {
        unregister = typed.locale?.register(
          NS,
          STRINGS as unknown as Record<string, Record<string, string>>,
        )
      } catch (error) {
        // Keep binding if the host namespace is already populated, so copy never locks in English.
        console.warn('[session-tools] locale register skipped:', error)
      }
      const bound = typed.locale?.bind(NS)
      if (typeof bound === 'function') {
        boundTranslate = bound
        for (const listener of [...localeReadyListeners]) listener()
      }
      return () => {
        if (boundTranslate === bound) boundTranslate = undefined
        if (typeof unregister === 'function') {
          try {
            ;(unregister as () => void)()
          } catch {
            // Ignore teardown errors on an already-disposed locale service.
          }
        }
      }
    }, 'session-tools-client: locale dictionaries')
  })

  ctx.inject(['uiConversation'], scope => {
    const typed = scope as Scope
    return typed.slots.inject('conversation.chat.user.before', () => typed.slots.register({
      name: 'conversation.chat.user.before',
      locale: NS,
      select: selectHandoff,
      inject: (sessionId: SessionId) => ({ chat: scope.uiConversation.binding(sessionId).target('chat') }),
    }, HandoffBadge))
  })

  if (typeof document !== 'undefined') ctx.effect?.(mountIncomingHandoffStyle, 'session-tools-client: incoming handoff styles')

  // The chip's serializer has to be routable by source name; registering a
  // candidate-less source is the supported way to own one.
  const chipSource = createChipSource(translate)
  ctx.inject(['inputTriggers'], (scope) => {
    const typed = scope as Scope
    typed.effect?.(() => typed.inputTriggers?.registerSource(chipSource), 'session-tools-client: target chip source')
  })

  const buildPopupSpec = (scope: Scope) => ({
    searchLabels: () => ({
      placeholder: translate('search.placeholder'),
      empty: translate('search.empty'),
      noResults: translate('search.noResults'),
    }),
    options: (session: { readonly sessionId: string }, signal: AbortSignal) =>
      sessionOptions(scope, session.sessionId, signal, translate),
    onSelect: (option: PickerOption, session: { readonly sessionId: string }) => {
      fillComposer(scope, session.sessionId, option, translate)
    },
  })

  ctx.inject(['commandUi', 'workspaces'], (scope) => {
    const typed = scope as Scope
    // A client-owned command, so this row exists without a Host command
    // behind it and can carry the plugin's own icon and localized label.
    //
    // The pick fills a target MARKER, not a command line: the marker plus
    // whatever the user types next reaches the model as one ordinary
    // prompt, and the model then composes the message and calls
    // session_send.
    typed.effect?.(() => typed.commandUi?.register({
      name: 'session-msg',
      label: () => translate('command.label'),
      description: () => translate('command.description'),
      icon: SessionToolIcon,
      available: (session: { readonly sessionId: string }) => available(session.sessionId),
      ui: {
        kind: 'popupSelect',
        ...buildPopupSpec(typed),
      },
    }), 'session-tools-client: /session-msg picker')
  })

  registerClientExtensions(ctx, {
    namespace: NS,
    t: (key, arg) => translate(key, arg),
    icon: SessionToolIcon,
    chipTitles,
    isAvailable: available,
    fillComposer: (sessionId, option) => fillComposer(ctx, sessionId, option, translate),
    buildPopupSpec: scope => buildPopupSpec(scope as Scope),
  })

  registerSessionMessagesTab(ctx, {
    namespace: NS,
    t: translate,
    isAvailable: available,
    isLocaleReady: () => boundTranslate !== undefined,
    onLocaleReady,
  })
}
