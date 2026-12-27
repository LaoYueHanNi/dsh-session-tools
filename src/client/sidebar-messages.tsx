/**
 * Right-Sidebar "Session messages" (`session-messages`) tab for dsh-session-tools.
 *
 * Shows outbound and inbound cross-Session messages for the current Session only,
 * strictly respecting the one-way delivery contract:
 * - Outbound items come from accepted `session_send` / `session_create` tool results
 *   in the current Session's own `ChatSnapshot` (reading the message preview from the
 *   paired call's arguments, never from the target Session).
 * - Inbound items come from handoff `user` / `steering` nodes in the same snapshot
 *   (parsing the `[来自会话「…」(id)]` envelope and stripping any trailing reply footer).
 * - Live peer title, running state, and archive state come strictly from the already
 *   browser-synced `sessions.list` and optional `workspaces.list` snapshots.
 *
 * All Sidebar Right services attach through optional `ctx.inject(...)` so minimal
 * profiles or 0.3 hosts without `sidebarRightTabs` activate the plugin normally without
 * mounting this tab.
 *
 * @module dsh-session-tools/client/sidebar-messages
 */

import React, { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { ChatNode, ChatSnapshot, ToolCallBlock } from '@deepseek-ai/dsh-client-ui-chat/client'
import type { SessionId } from '@deepseek-ai/dsh-session'
import { activeMainSessionId, type ClientSessionList, type ClientWorkspaceList } from './extensions.tsx'
import { isHandoffRequest } from './handoff-cards.tsx'

/** Unique implementation identity registered in `sidebarRightTabs` and keyed pane slots. */
export const SESSION_MESSAGES_TAB_ID = '@laoyuehanni/dsh-session-tools'

/** Stable descriptor id registered in third-party `betterSidebar` when present. */
export const SESSION_MESSAGES_BETTER_SIDEBAR_TAB_ID = 'dsh-session-tools:messages'

/** Tab kind opened via `sidebarRight.openTab('session-messages')` and guide entries. */
export const SESSION_MESSAGES_TAB_KIND = 'session-messages'

/** Shortcut command id registered when the host exposes `shortcuts` + a right-sidebar host. */
export const SESSION_MESSAGES_COMMAND_ID = 'session-tools.messages'

/** Filter tab selection for the Session messages list. */
export type SessionMessageFilter = 'all' | 'out' | 'in'

/** Message direction relative to the current Session. */
export type SessionMessageDirection = 'out' | 'in'

/** Compact semantic badge describing the relation or origin of one message row. */
export type SessionMessageBadge = 'created' | 'forked' | 'reply' | 'createdBy' | null

/** Live peer availability derived from `sessions.list` and `workspaces.list`. */
export type SessionPeerStatus = 'running' | 'idle' | 'archived' | 'missing'

/** One rendered row in the Session messages list. */
export interface SessionMessageItem {
  readonly key: string
  readonly direction: SessionMessageDirection
  readonly seq: number
  readonly time: number | null
  readonly peerSessionId: string | null
  readonly fallbackTitle: string | null
  readonly peerTitle: string
  readonly peerStatus: SessionPeerStatus
  readonly navigable: boolean
  readonly badge: SessionMessageBadge
  readonly preview: string
  readonly forkedFrom?: string
  readonly replyRequested?: boolean
  readonly steered?: boolean
}

/** Shared client runtime helpers passed from `src/client/index.ts`. */
export interface SidebarMessagesHost {
  readonly namespace: 'session-tools-client'
  readonly t: (key: string, arg?: string | Record<string, string>) => string
  readonly isAvailable: (sessionId: string) => boolean
  readonly isLocaleReady?: () => boolean
  readonly onLocaleReady?: (listener: () => void) => () => void
}

/** Narrow props passed by `betterSidebar.registerTab` to a registered tab component. */
export interface BetterSidebarSessionMessagesProps {
  readonly sessionId?: SessionId
  readonly scope?: { readonly sessionId?: SessionId }
  readonly params?: { readonly sessionId?: SessionId }
  readonly tab?: {
    readonly id?: string
    readonly params?: { readonly sessionId?: SessionId }
  }
  readonly visible?: boolean
}

/** Minimal `ctx.betterSidebar` tab descriptor (zero runtime dependency on `dsh-better-sidebar`). */
export interface BetterSidebarTabSpecLike {
  readonly id: string
  readonly nativeKind?: string
  readonly title: string | (() => string)
  readonly description?: string | (() => string)
  readonly icon?: React.ReactNode | ((size: number) => React.ReactNode)
  readonly order?: number
  readonly single?: boolean
  readonly dedupeKey?: (tab?: unknown) => string | undefined
  readonly component: React.ComponentType<BetterSidebarSessionMessagesProps>
}

/** Minimal `ctx.betterSidebar` service face (third-party plugin, optional). */
export interface BetterSidebarLike {
  registerTab(spec: BetterSidebarTabSpecLike): (() => void) | void
  openTab(
    seed: { readonly type: string; readonly sessionId?: SessionId },
    scope?: { readonly sessionId: SessionId },
  ): void
  closeTab?(tabId: string, scope?: { readonly sessionId: SessionId }): void
}

/** Optional observable active-session key source exposed by `uiSession.adapter.current`. */
interface CurrentSessionKeySource {
  getSnapshot(): { readonly key?: string } | undefined
  subscribe(listener: () => void): () => void
}

/** Type guard for optional third-party `betterSidebar` service availability. */
export function isBetterSidebarLike(candidate: unknown): candidate is BetterSidebarLike {
  if (typeof candidate !== 'object' || candidate === null) return false
  const bs = candidate as Partial<BetterSidebarLike>
  return typeof bs.registerTab === 'function' && typeof bs.openTab === 'function'
}

/** Narrow live chat subscription matching `uiConversation.binding(id).target('chat')`. */
export interface LocalChatSource {
  getSnapshot(): ChatSnapshot | undefined
  subscribe(listener: () => void): () => void
}

/** Optional live locale observable for triggering re-renders on language switches. */
interface LocaleObservable {
  subscribe?(listener: () => void): () => void
  getSnapshot?(): { readonly revision?: number; readonly locale?: string } | undefined
}

/** Narrow structural contract for DSH `sidebarRightTabs`. */
interface SidebarRightTabsService {
  register(definition: {
    readonly id: string
    readonly kind: string
    readonly priority?: 'extension' | 'builtin' | 'fallback'
    readonly title: (address: string) => string
    readonly guide?: readonly {
      readonly id: string
      readonly commandId?: string
      readonly order: number
      readonly title: () => string
      readonly description?: () => string
      readonly icon?: React.ComponentType<{ readonly size?: number; readonly className?: string }>
    }[]
  }): () => void
}

/** Narrow structural contract for DSH `sidebarRight`. */
interface SidebarRightService {
  openTab(kind: string, options?: Record<string, unknown>): void
  commandTarget?(element?: Element | null): { readonly sessionId: string } | undefined
  openTabFromTarget?(kind: string, target: { readonly sessionId: string }): void
}

/** Narrow structural contract for DSH `shortcuts`. */
interface ShortcutsService {
  register(command: {
    readonly id: string
    readonly label: () => string
    readonly aliases?: readonly string[]
    readonly defaults: Readonly<Record<string, unknown>>
    readonly regions: readonly string[]
    readonly modals: readonly string[]
    readonly resolve: (input: { readonly target: Element | null }) =>
      | { readonly status: 'handled'; readonly run: () => void }
      | { readonly status: 'blocked'; readonly reason: string }
  }): () => void
}

/** Maximum user-perceived characters kept in a one-sentence preview. */
const MAX_PREVIEW_CHARS = 120

/** Initial rendered row ceiling for very long Sessions; users can load more in chunks. */
const INITIAL_VISIBLE_ROWS = 100

/** Incremental chunk size when expanding a long list. */
const VISIBLE_ROWS_STEP = 100

/** Relative time refresh interval while the tab is visible. */
const RELATIVE_TIME_TICK_MS = 30_000

/** Maximum recursive depth when traversing nested PTC tool call trees. */
const MAX_TOOL_TREE_DEPTH = 64

/** Maximum UTF-16 prefix requested from `PartialArguments` for preview extraction. */
const MAX_ARG_MESSAGE_SCAN = 600

/** Pattern matching the plugin's handoff envelope `[来自会话「<title>」(<sessionId>)]`. */
const INCOMING_ENVELOPE_RE = /^\[来自会话「([^\r\n]+)」\(([^\r\n()]+)\)\](?:\r?\n\r?\n|\r?\n|$)/u

/** Pattern matching the optional trailing reply instruction added when `reply: true`. */
const REPLY_FOOTER_RE = /(?:\r?\n\r?\n|\r?\n)\[回报方式：[^\r\n]+\]\s*$/u

/** Sentence segmenter for concise one-sentence previews. */
const sentenceSegmenter = typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter(undefined, { granularity: 'sentence' })
  : null

/** Grapheme segmenter so multi-byte / ZWJ emojis are never split mid-character. */
const graphemeSegmenter = typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
  : null

/** Intermediate record derived purely from the current Session's `ChatSnapshot`. */
interface RawSessionMessage {
  readonly key: string
  readonly direction: SessionMessageDirection
  readonly seq: number
  readonly time: number | null
  readonly peerSessionId: string | null
  readonly fallbackTitle: string | null
  readonly badge: SessionMessageBadge
  readonly preview: string
  readonly forkedFrom?: string
  readonly replyRequested?: boolean
  readonly steered?: boolean
}

/** Cache raw parsed rows by the snapshot's materialized node array identity. */
const rawMessagesByNodes = new WeakMap<readonly ChatNode[], readonly RawSessionMessage[]>()

/**
 * Truncate text by user-perceived characters (grapheme clusters when `Intl.Segmenter`
 * is available, falling back to Unicode code points) without splitting surrogate pairs
 * or ZWJ emoji sequences.
 * @param text - input string.
 * @param maxChars - maximum character count including ellipsis.
 * @returns truncated text.
 */
export function truncateByChars(text: string, maxChars: number = MAX_PREVIEW_CHARS): string {
  if (maxChars <= 0) return ''
  if (text.length <= maxChars && !/[\uD800-\uDFFF]/u.test(text)) return text
  const units = graphemeSegmenter !== null
    ? Array.from(graphemeSegmenter.segment(text), item => item.segment)
    : Array.from(text)
  if (units.length <= maxChars) return text
  if (maxChars === 1) return '…'
  return `${units.slice(0, maxChars - 1).join('')}…`
}

/**
 * Parse the handoff envelope and trailing reply footer from an incoming message body.
 * Legacy envelopes without an id still yield their body and sender title safely.
 * @param text - full user/steering message text.
 * @returns parsed sender metadata and clean body text.
 */
export function parseIncomingEnvelope(text: string): {
  readonly senderId: string | null
  readonly senderTitle: string | null
  readonly body: string
  readonly replyRequested: boolean
} {
  const matched = INCOMING_ENVELOPE_RE.exec(text)
  const senderTitle = matched?.[1]?.trim() || null
  const senderId = matched?.[2]?.trim() || null
  let body = matched === null ? text : text.slice(matched[0].length)
  const replyRequested = REPLY_FOOTER_RE.test(body)
  if (replyRequested) {
    body = body.replace(REPLY_FOOTER_RE, '')
  }
  return { senderId, senderTitle, body, replyRequested }
}

/**
 * Extract a concise one-sentence preview from plain message text, skipping empty
 * leading lines and safely truncating multi-byte characters.
 * @param text - body text with any handoff envelope already stripped.
 * @param maxChars - character ceiling (default 120).
 * @returns normalized single-sentence preview, or empty string.
 */
export function extractMessagePreview(text: string, maxChars: number = MAX_PREVIEW_CHARS): string {
  const trimmed = text.trim()
  if (trimmed === '') return ''
  const firstLine = trimmed.split(/\r?\n/u).map(line => line.trim()).find(line => line !== '') ?? ''
  if (firstLine === '') return ''
  const firstSentence = sentenceSegmenter !== null
    ? (sentenceSegmenter.segment(firstLine)[Symbol.iterator]().next().value?.segment.trim() ?? firstLine)
    : firstLine
  return truncateByChars(firstSentence, maxChars)
}

/** Validate a Unix epoch millisecond timestamp. */
function validTime(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null
}

/**
 * Read the outgoing `message` and `reply` arguments from a settled `ToolCallBlock`,
 * supporting `PartialArguments`, `call.argsRaw`, and plain object mocks.
 */
function readOutboundArgs(block: ToolCallBlock): { readonly message: string; readonly reply: boolean } {
  const rawArgs = 'args' in block ? (block.args as unknown) : undefined
  let message: string | undefined
  let reply = false

  if (rawArgs !== null && typeof rawArgs === 'object') {
    const partial = rawArgs as {
      readonly textPrefix?: (key: string, maxLength: number) => string | undefined
      readonly text?: (key: string) => string | undefined
      readonly value?: (key: string) => unknown
      readonly message?: unknown
      readonly reply?: unknown
    }
    if (typeof partial.textPrefix === 'function') {
      try {
        message = partial.textPrefix('message', MAX_ARG_MESSAGE_SCAN)
      } catch {
        message = undefined
      }
    }
    if (message === undefined && typeof partial.text === 'function') {
      try {
        message = partial.text('message')
      } catch {
        message = undefined
      }
    }
    if (typeof partial.value === 'function') {
      try {
        reply = partial.value('reply') === true
      } catch {
        reply = false
      }
    }
    if (message === undefined && typeof partial.message === 'string') {
      message = partial.message
    }
    if (!reply && partial.reply === true) {
      reply = true
    }
  }

  if (message === undefined && 'call' in block && block.call !== null && typeof block.call === 'object') {
    const argsRaw = (block.call as { readonly argsRaw?: unknown }).argsRaw
    if (typeof argsRaw === 'string' && argsRaw.trim() !== '') {
      try {
        const parsed = JSON.parse(argsRaw) as Record<string, unknown>
        if (parsed !== null && typeof parsed === 'object') {
          if (typeof parsed.message === 'string') message = parsed.message
          if (parsed.reply === true) reply = true
        }
      } catch {
        // Malformed or truncated argsRaw simply leaves the preview empty.
      }
    }
  }

  return { message: message ?? '', reply }
}

/** Recursively collect accepted outbound `session_send` / `session_create` calls. */
function collectOutboundBlocks(
  block: ToolCallBlock,
  out: RawSessionMessage[],
  depth: number,
  seen: Set<object>,
): void {
  if (depth > MAX_TOOL_TREE_DEPTH || seen.has(block)) return
  seen.add(block)

  if ('kind' in block && block.kind === 'tool-result' && !block.isError
    && (block.name === 'session_send' || block.name === 'session_create')) {
    const created = block.name === 'session_create'
    for (const part of block.content) {
      if (part.type !== 'text') continue
      let value: unknown
      try {
        value = JSON.parse(part.text)
      } catch {
        continue
      }
      if (value === null || typeof value !== 'object' || !('sessionId' in value)
        || typeof value.sessionId !== 'string' || value.sessionId.trim() === '') continue
      if ('status' in value && value.status !== 'accepted') continue
      if (created ? !('delivered' in value && value.delivered === true) : !('accepted' in value && value.accepted === true)) continue

      const sessionId = value.sessionId.trim()
      const title = 'title' in value && typeof value.title === 'string' && value.title.trim() !== ''
        ? value.title.trim()
        : null
      const forkedFrom = 'forkedFrom' in value && typeof value.forkedFrom === 'string' && value.forkedFrom.trim() !== ''
        ? value.forkedFrom.trim()
        : undefined
      const { message, reply } = readOutboundArgs(block)
      const badge: SessionMessageBadge = forkedFrom !== undefined ? 'forked' : created ? 'created' : null
      const time = validTime((block as { readonly time?: unknown }).time)
        ?? validTime((block as { readonly callTime?: unknown }).callTime)

      out.push({
        key: `out:${block.callId}:${block.seq}`,
        direction: 'out',
        seq: block.seq,
        time,
        peerSessionId: sessionId,
        fallbackTitle: title,
        badge,
        preview: extractMessagePreview(message),
        ...(forkedFrom === undefined ? {} : { forkedFrom }),
        ...(reply ? { replyRequested: true } : {}),
      })
      break
    }
  }

  if (Array.isArray(block.subCalls)) {
    for (const child of block.subCalls) {
      collectOutboundBlocks(child, out, depth + 1, seen)
    }
  }
}

/** Extract concatenated text parts from a user or steering node. */
function textOfContent(content: unknown): string {
  if (!Array.isArray(content)) return ''
  const parts: string[] = []
  for (const part of content) {
    if (part !== null && typeof part === 'object' && (part as { readonly type?: unknown }).type === 'text') {
      const text = (part as { readonly text?: unknown }).text
      if (typeof text === 'string') parts.push(text)
    }
  }
  return parts.join('\n')
}

/**
 * Extract all raw outbound and inbound cross-Session messages from one `ChatSnapshot`,
 * sorted newest-first by `seq` (then `time`), with inbound replies inferred when this
 * Session previously sent a message (`outbound.seq < inbound.seq`) to the same peer.
 */
function extractRawMessages(snapshot: ChatSnapshot | undefined): readonly RawSessionMessage[] {
  if (snapshot === undefined) return []
  const rawValues = snapshot.nodes.values()
  const cacheKey = Array.isArray(rawValues) ? (rawValues as readonly ChatNode[]) : null
  if (cacheKey !== null) {
    const cached = rawMessagesByNodes.get(cacheKey)
    if (cached !== undefined) return cached
  }

  const outbound: RawSessionMessage[] = []
  const inboundPending: Array<{
    readonly key: string
    readonly seq: number
    readonly time: number | null
    readonly peerSessionId: string | null
    readonly fallbackTitle: string | null
    readonly createdBy: boolean
    readonly preview: string
    readonly replyRequested: boolean
    readonly steered: boolean
  }> = []

  const seenBlocks = new Set<object>()
  let fallbackIndex = 0

  for (const node of rawValues as Iterable<ChatNode>) {
    fallbackIndex += 1
    if (node.kind === 'tool-call') {
      collectOutboundBlocks(node.data.root, outbound, 0, seenBlocks)
      continue
    }
    if (node.kind !== 'user' && node.kind !== 'steering') continue
    const data = node.data as {
      readonly seq?: unknown
      readonly time?: unknown
      readonly source?: unknown
      readonly content?: unknown
    }
    const source = data.source
    if (source === null || typeof source !== 'object') continue
    const meta = source as {
      readonly kind?: unknown
      readonly rpcId?: unknown
      readonly senderSessionId?: unknown
      readonly senderTitle?: unknown
    }
    const isPromptHandoff = meta.kind === 'user' && isHandoffRequest(meta.rpcId)
    const isLegacyHandoff = meta.kind === 'session-handoff'
    if (!isPromptHandoff && !isLegacyHandoff) continue

    const rawText = textOfContent(data.content)
    const parsed = parseIncomingEnvelope(rawText)
    const legacyId = typeof meta.senderSessionId === 'string' && meta.senderSessionId.trim() !== ''
      ? meta.senderSessionId.trim()
      : null
    const legacyTitle = typeof meta.senderTitle === 'string' && meta.senderTitle.trim() !== ''
      ? meta.senderTitle.trim()
      : null
    const peerSessionId = parsed.senderId ?? legacyId
    const fallbackTitle = parsed.senderTitle ?? legacyTitle
    const seq = typeof data.seq === 'number' && Number.isFinite(data.seq)
      ? data.seq
      : typeof (node as { readonly anchorSeq?: unknown }).anchorSeq === 'number'
        && Number.isFinite((node as { readonly anchorSeq?: number }).anchorSeq)
        ? (node as { readonly anchorSeq: number }).anchorSeq
        : -fallbackIndex
    const rpcId = isPromptHandoff ? (meta.rpcId as string) : `legacy:${seq}:${fallbackIndex}`
    const createdBy = isPromptHandoff && rpcId.startsWith('session-create:')

    inboundPending.push({
      key: `in:${seq}:${rpcId}`,
      seq,
      time: validTime(data.time),
      peerSessionId,
      fallbackTitle,
      createdBy,
      preview: extractMessagePreview(parsed.body),
      replyRequested: parsed.replyRequested,
      steered: node.kind === 'steering',
    })
  }

  // Earliest outbound seq per peer determines whether a later inbound message is a reply.
  const firstOutboundSeqByPeer = new Map<string, number>()
  for (const item of outbound) {
    if (item.peerSessionId === null) continue
    const prev = firstOutboundSeqByPeer.get(item.peerSessionId)
    if (prev === undefined || item.seq < prev) {
      firstOutboundSeqByPeer.set(item.peerSessionId, item.seq)
    }
  }

  const combined: RawSessionMessage[] = [...outbound]
  for (const item of inboundPending) {
    const earliestSent = item.peerSessionId === null ? undefined : firstOutboundSeqByPeer.get(item.peerSessionId)
    const badge: SessionMessageBadge = item.createdBy
      ? 'createdBy'
      : earliestSent !== undefined && earliestSent < item.seq
        ? 'reply'
        : null
    combined.push({
      key: item.key,
      direction: 'in',
      seq: item.seq,
      time: item.time,
      peerSessionId: item.peerSessionId,
      fallbackTitle: item.fallbackTitle,
      badge,
      preview: item.preview,
      ...(item.replyRequested ? { replyRequested: true } : {}),
      ...(item.steered ? { steered: true } : {}),
    })
  }

  combined.sort((left, right) =>
    (right.seq - left.seq)
    || ((right.time ?? 0) - (left.time ?? 0))
    || left.key.localeCompare(right.key))

  if (cacheKey !== null) {
    rawMessagesByNodes.set(cacheKey, combined)
  }
  return combined
}

/**
 * Project all outbound and inbound cross-Session messages for the current Session,
 * enriching each peer with live title, running state, archive state, and navigation
 * eligibility from already-synced client snapshots.
 */
export function collectSessionMessages(
  snapshot: ChatSnapshot | undefined,
  sessionsList: ClientSessionList | undefined,
  workspacesList: ClientWorkspaceList | undefined,
  openSession: ((id: SessionId) => void) | undefined,
  t: (key: string, params?: Record<string, string>) => string,
): readonly SessionMessageItem[] {
  const raw = extractRawMessages(snapshot)
  if (raw.length === 0) return []

  const sessionsSnapshot = sessionsList?.getSnapshot()
  const byId = sessionsSnapshot?.byId
  const listLoading = sessionsSnapshot?.phase !== undefined
    && sessionsSnapshot.phase !== 'ready'
    && (byId === undefined || Object.keys(byId).length === 0)
  const archivedRaw = workspacesList?.getSnapshot()?.archivedSessionIds
  const archived = Array.isArray(archivedRaw) && archivedRaw.length > 0 ? new Set(archivedRaw) : null
  const canNavigate = typeof openSession === 'function'

  return raw.map(item => {
    const peerId = item.peerSessionId
    if (peerId === null) {
      return {
        ...item,
        peerTitle: item.fallbackTitle ?? t('untitled'),
        peerStatus: 'missing' as const,
        navigable: false,
      }
    }
    const live = byId?.[peerId]
    if (live === undefined) {
      if (listLoading) {
        return {
          ...item,
          peerTitle: item.fallbackTitle ?? peerId,
          peerStatus: 'idle' as const,
          navigable: false,
        }
      }
      return {
        ...item,
        peerTitle: peerId,
        peerStatus: 'missing' as const,
        navigable: false,
      }
    }
    const liveTitle = typeof live.title === 'string' && live.title.trim() !== ''
      ? live.title.trim()
      : typeof live.displayTitle === 'string' && live.displayTitle.trim() !== ''
        ? live.displayTitle.trim()
        : item.fallbackTitle ?? t('untitled')
    const peerStatus: SessionPeerStatus = archived?.has(peerId) === true
      ? 'archived'
      : live.running === true
        ? 'running'
        : 'idle'
    return {
      ...item,
      peerTitle: liveTitle,
      peerStatus,
      // DSH Web does not open archived Sessions in the main view; keep them non-navigable until restored.
      navigable: canNavigate && peerStatus !== 'archived',
    }
  })
}

/**
 * Filter Session messages by direction (`all` | `out` | `in`) and compute counts
 * for all three filter tabs in one pass.
 */
export function filterSessionMessages(
  items: readonly SessionMessageItem[],
  filter: SessionMessageFilter,
): {
  readonly shown: readonly SessionMessageItem[]
  readonly counts: { readonly all: number; readonly out: number; readonly in: number }
} {
  let outCount = 0
  let inCount = 0
  for (const item of items) {
    if (item.direction === 'out') outCount += 1
    else inCount += 1
  }
  const shown = filter === 'all' ? items : items.filter(item => item.direction === filter)
  return {
    shown,
    counts: { all: items.length, out: outCount, in: inCount },
  }
}

/**
 * Format a localized human-friendly relative timestamp for a message row.
 * Dates older than 30 days render in local `YYYY-MM-DD`.
 */
export function formatMessageRelativeTime(
  timestamp: number | null,
  t: (key: string, params?: Record<string, string>) => string,
  now: number = Date.now(),
): string {
  if (timestamp === null || !Number.isFinite(timestamp) || timestamp <= 0) return ''
  const elapsed = Math.max(0, now - timestamp)
  if (elapsed < 60_000) return t('time.now')
  const minutes = Math.floor(elapsed / 60_000)
  if (minutes < 60) return t('sidebar.time.minutes', { n: String(minutes) })
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return t('sidebar.time.hours', { n: String(hours) })
  const days = Math.floor(hours / 24)
  if (days === 1) return t('sidebar.time.yesterday')
  if (days < 30) return t('sidebar.time.days', { n: String(days) })
  const date = new Date(timestamp)
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/**
 * This plugin's own artwork (matching repository root `icon.svg`), rendered with
 * per-instance gradient ids so multiple icons in the tab strip, guide page, and
 * empty state never collide in DOM `<defs>`.
 */
export function PluginSessionMessagesIcon({
  size = 16,
  width,
  height,
  className,
  style,
}: {
  readonly size?: number
  readonly width?: number
  readonly height?: number
  readonly className?: string
  readonly style?: React.CSSProperties
}) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/gu, '')
  const srcId = `dsh_st_src_${uid}`
  const dstId = `dsh_st_dst_${uid}`
  const w = width ?? size
  const h = height ?? size
  return (
    <svg
      width={w}
      height={h}
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      data-dsh-session-tools-icon=""
      className={className}
      style={{ flex: 'none', display: 'block', ...style }}
    >
      <path
        d="M10.1 8.2H19.4C20.836 8.2 22 9.364 22 10.8V15.6C22 17.036 20.836 18.2 19.4 18.2H13.4L10.4 20.8Q10.1 21.06 10.1 20.66V18.2C8.664 18.2 7.5 17.036 7.5 15.6V10.8C7.5 9.364 8.664 8.2 10.1 8.2Z"
        fill={`url(#${srcId})`}
        fillOpacity="0.88"
      />
      <path
        d="M11.2 12.1H18.2M11.2 14.5H15.4"
        stroke="#FFFFFF"
        strokeOpacity="0.88"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <path
        d="M16.6 15.4H25.9C27.336 15.4 28.5 16.564 28.5 18V22.8C28.5 24.236 27.336 25.4 25.9 25.4V27.86Q25.9 28.26 25.6 28.0L22.6 25.4H16.6C15.164 25.4 14 24.236 14 22.8V18C14 16.564 15.164 15.4 16.6 15.4Z"
        fill={`url(#${dstId})`}
        fillOpacity="0.92"
      />
      <path
        d="M18.2 20.4H24.1M21.85 18.15L24.1 20.4L21.85 22.65"
        stroke="#FFFFFF"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <defs>
        <linearGradient id={srcId} x1="14.75" y1="8.2" x2="14.75" y2="20.8" gradientUnits="userSpaceOnUse">
          <stop stopColor="#7AC2FF" />
          <stop offset="1" stopColor="#4A65E8" />
        </linearGradient>
        <linearGradient id={dstId} x1="21.25" y1="15.4" x2="21.25" y2="28" gradientUnits="userSpaceOnUse">
          <stop stopColor="#4AE5AC" />
          <stop offset="1" stopColor="#098E9A" />
        </linearGradient>
      </defs>
    </svg>
  )
}

/** Component stylesheet scoped under `[data-dsh-session-messages]`, using DSH `--dsw-alias-*` tokens. */
const SIDEBAR_MESSAGES_STYLE = `
[data-dsh-session-messages]{container-type:inline-size;display:flex;flex-direction:column;flex:1 1 auto;height:100%;min-width:0;min-height:0;color:var(--dsw-alias-label-primary,inherit);font-size:var(--dsh-content-font-size-secondary,13px);line-height:1.5;--sm-border:var(--dsw-alias-border-l3,var(--dsw-alias-border-l2,var(--dsw-alias-border-l1,currentColor)));--sm-sub:var(--dsw-alias-label-secondary,inherit);--sm-muted:var(--dsw-alias-label-tertiary,var(--dsw-alias-label-secondary,inherit));--sm-accent:var(--dsw-alias-state-business-primary,currentColor);--sm-ok:var(--dsw-alias-state-success-primary,currentColor);--sm-run:var(--dsw-alias-state-warn-primary,currentColor);--sm-hover:var(--dsw-alias-interactive-bg-hover,transparent)}
[data-dsh-sm-filters]{display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:10px 12px 6px;flex:none}
[data-dsh-sm-filter]{display:inline-flex;align-items:center;gap:5px;font:inherit;font-size:12px;line-height:18px;padding:3px 11px;border-radius:999px;border:1px solid var(--sm-border);background:transparent;color:var(--sm-sub);cursor:pointer;transition:background-color 120ms ease,border-color 120ms ease,color 120ms ease}
[data-dsh-sm-filter]:hover{background:var(--sm-hover);color:var(--dsw-alias-label-primary,inherit)}
[data-dsh-sm-filter][aria-pressed='true']{background:color-mix(in srgb,var(--sm-accent) 12%,transparent);color:var(--sm-accent);border-color:color-mix(in srgb,var(--sm-accent) 45%,transparent);font-weight:500}
[data-dsh-sm-count]{font-variant-numeric:tabular-nums;opacity:.85}
[data-dsh-sm-list]{list-style:none;margin:0;padding:4px 8px 16px;overflow-y:auto;overflow-x:hidden;display:flex;flex-direction:column;gap:2px;flex:1 1 auto;min-height:0}
[data-dsh-sm-row]{display:block;width:100%;box-sizing:border-box;text-align:start;font:inherit;color:inherit;background:transparent;border:0;border-radius:var(--dsw-radius-md,10px);padding:9px 10px}
button[data-dsh-sm-row]{cursor:pointer;transition:background-color 120ms ease}
button[data-dsh-sm-row]:hover{background:var(--sm-hover)}
[data-dsh-sm-row][data-dsh-sm-missing='true']{cursor:default;opacity:.85}
[data-dsh-sm-filter]:focus-visible,button[data-dsh-sm-row]:focus-visible,[data-dsh-sm-action]:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color,var(--sm-accent));outline-offset:-2px}
[data-dsh-sm-head]{display:flex;align-items:center;gap:7px;min-width:0}
[data-dsh-sm-dir]{flex:none;width:20px;height:20px;border-radius:6px;display:grid;place-items:center;font-size:12px;font-weight:600;line-height:1}
[data-dsh-sm-dir='out']{background:color-mix(in srgb,var(--sm-accent) 15%,transparent);color:var(--sm-accent)}
[data-dsh-sm-dir='in']{background:color-mix(in srgb,var(--sm-ok) 16%,transparent);color:var(--sm-ok)}
[data-dsh-sm-title]{flex:1 1 60px;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:600;color:var(--dsw-alias-label-primary,inherit)}
[data-dsh-sm-row][data-dsh-sm-missing='true'] [data-dsh-sm-title]{color:var(--sm-muted);font-weight:400;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:12px}
[data-dsh-sm-dot]{width:7px;height:7px;border-radius:50%;flex:none}
[data-dsh-sm-dot='running']{background:var(--sm-run);animation:dsh-sm-pulse 1.3s ease-in-out infinite}
[data-dsh-sm-dot='idle']{background:var(--sm-ok)}
[data-dsh-sm-dot='archived']{background:var(--dsw-alias-state-idle-primary,var(--sm-muted))}
@keyframes dsh-sm-pulse{50%{opacity:.35}}
[data-dsh-sm-badge]{flex:none;max-width:84px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px;line-height:16px;padding:0 6px;border-radius:4px;border:1px solid var(--sm-border);color:var(--sm-sub)}
[data-dsh-sm-time]{flex:none;white-space:nowrap;font-size:11px;color:var(--sm-muted);font-variant-numeric:tabular-nums}
[data-dsh-sm-preview]{margin:3px 0 0 27px;color:var(--sm-sub);font-size:12.5px;line-height:1.45;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;word-break:break-word}
[data-dsh-sm-empty]{flex:1 1 auto;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:36px 20px;text-align:center;color:var(--sm-muted)}
[data-dsh-sm-empty-title]{margin:0;color:var(--sm-sub);font-size:13px}
[data-dsh-sm-action]{font:inherit;font-size:12px;padding:4px 12px;border-radius:999px;border:1px solid var(--sm-border);background:transparent;color:var(--dsw-alias-label-primary,inherit);cursor:pointer}
[data-dsh-sm-action]:hover{background:var(--sm-hover)}
[data-dsh-sm-more]{display:flex;justify-content:center;padding:8px 0 4px}
[data-dsh-sm-note]{flex:none;padding:8px 14px;font-size:11.5px;line-height:1.4;color:var(--sm-muted);border-top:.5px solid var(--sm-border)}
@container (max-width:240px){[data-dsh-sm-filters]{padding:8px 8px 4px;gap:4px}[data-dsh-sm-list]{padding:4px 6px 12px}[data-dsh-sm-row]{padding:8px 6px}[data-dsh-sm-preview]{margin-inline-start:0}}
@media (prefers-reduced-motion:reduce){[data-dsh-sm-dot='running']{animation:none}[data-dsh-sm-filter],button[data-dsh-sm-row]{transition:none}}
`

/** Mount the scoped stylesheet once into `document.head` and return its disposer. */
function mountSidebarMessagesStyle(): () => void {
  const existing = document.querySelector('style[data-dsh-session-messages-style]')
  if (existing !== null) return () => {}
  const stylesheet = document.createElement('style')
  stylesheet.setAttribute('data-dsh-session-messages-style', '')
  stylesheet.textContent = SIDEBAR_MESSAGES_STYLE
  document.head.append(stylesheet)
  return () => stylesheet.remove()
}

/**
 * Tab chip title rendered in `sidebar.right.pane.tab.title`: the plugin's own
 * icon followed by the live localized tab title (updates immediately on locale switch).
 */
export function SessionMessagesTitle({ t }: { readonly t: (key: string) => string }) {
  return (
    <>
      <PluginSessionMessagesIcon size={16} />
      {t('sidebar.title')}
    </>
  )
}

export interface SessionMessagesBodyProps {
  readonly sessionId?: SessionId
  readonly chat: LocalChatSource
  readonly sessionsList?: ClientSessionList
  readonly workspacesList?: ClientWorkspaceList
  readonly locale?: LocaleObservable
  readonly openSession?: (id: SessionId) => void
  readonly useTabInfo?: () => { readonly tab: { readonly visible?: boolean } }
  readonly t: (key: string, params?: Record<string, string>) => string
}

const NOOP = () => {}

/** Resolve the localized badge label for a message row. */
function badgeLabelOf(badge: SessionMessageBadge, t: SessionMessagesBodyProps['t']): string {
  switch (badge) {
    case 'created':
      return t('sidebar.badge.created')
    case 'forked':
      return t('sidebar.badge.forked')
    case 'reply':
      return t('sidebar.badge.reply')
    case 'createdBy':
      return t('sidebar.badge.createdBy')
    case null:
      return ''
  }
}

/** Resolve the localized peer status label for tooltips and screen readers. */
function statusLabelOf(status: SessionPeerStatus, t: SessionMessagesBodyProps['t']): string {
  switch (status) {
    case 'running':
      return t('sidebar.status.running')
    case 'idle':
      return t('sidebar.status.idle')
    case 'archived':
      return t('sidebar.status.archived')
    case 'missing':
      return t('sidebar.status.missing')
  }
}

/**
 * Right-Sidebar body component listing outbound and inbound cross-Session messages
 * for the current Session in reverse chronological order.
 */
export function SessionMessagesBody({
  sessionId,
  chat,
  sessionsList,
  workspacesList,
  locale,
  openSession,
  useTabInfo,
  t,
}: SessionMessagesBodyProps) {
  const tabInfo = useTabInfo?.()
  const visible = tabInfo?.tab?.visible !== false

  const subscribeChat = useCallback((listener: () => void) => chat.subscribe(listener), [chat])
  const getChatSnapshot = useCallback(() => chat.getSnapshot(), [chat])
  const subscribeSessions = useCallback(
    (listener: () => void) => sessionsList?.subscribe?.(listener) ?? NOOP,
    [sessionsList],
  )
  const getSessionsSnapshot = useCallback(() => sessionsList?.getSnapshot(), [sessionsList])
  const subscribeWorkspaces = useCallback(
    (listener: () => void) => workspacesList?.subscribe?.(listener) ?? NOOP,
    [workspacesList],
  )
  const getWorkspacesSnapshot = useCallback(() => workspacesList?.getSnapshot(), [workspacesList])
  const subscribeLocale = useCallback(
    (listener: () => void) => locale?.subscribe?.(listener) ?? NOOP,
    [locale],
  )
  const getLocaleSnapshot = useCallback(() => locale?.getSnapshot?.(), [locale])

  const chatSnapshot = useSyncExternalStore(subscribeChat, getChatSnapshot)
  const sessionsSnapshot = useSyncExternalStore(subscribeSessions, getSessionsSnapshot)
  const workspacesSnapshot = useSyncExternalStore(subscribeWorkspaces, getWorkspacesSnapshot)
  const localeSnapshot = useSyncExternalStore(subscribeLocale, getLocaleSnapshot)

  const [filter, setFilter] = useState<SessionMessageFilter>('all')
  const [visibleLimit, setVisibleLimit] = useState(INITIAL_VISIBLE_ROWS)
  const [clockTick, setClockTick] = useState(0)
  const listRef = useRef<HTMLUListElement | null>(null)

  const items = useMemo(
    () => collectSessionMessages(chatSnapshot, sessionsList, workspacesList, openSession, t),
    [chatSnapshot, sessionsSnapshot, workspacesSnapshot, localeSnapshot, sessionsList, workspacesList, openSession, t],
  )

  const { shown, counts } = useMemo(
    () => filterSessionMessages(items, filter),
    [items, filter],
  )

  // Periodically refresh relative timestamps while visible and non-empty.
  useEffect(() => {
    if (!visible || shown.length === 0) return
    const timer = setInterval(() => {
      setClockTick(tick => tick + 1)
    }, RELATIVE_TIME_TICK_MS)
    return () => clearInterval(timer)
  }, [visible, shown.length])

  const selectFilter = useCallback((next: SessionMessageFilter) => {
    setFilter(next)
    setVisibleLimit(INITIAL_VISIBLE_ROWS)
  }, [])

  const onListKeyDown = useCallback((event: React.KeyboardEvent<HTMLUListElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Home' && event.key !== 'End') return
    const container = listRef.current
    if (container === null) return
    const buttons = Array.from(container.querySelectorAll<HTMLButtonElement>('button[data-dsh-sm-row]'))
    if (buttons.length === 0) return
    const currentIndex = buttons.indexOf(document.activeElement as HTMLButtonElement)
    let nextIndex = 0
    if (event.key === 'Home') nextIndex = 0
    else if (event.key === 'End') nextIndex = buttons.length - 1
    else if (event.key === 'ArrowDown') nextIndex = currentIndex < 0 ? 0 : Math.min(buttons.length - 1, currentIndex + 1)
    else nextIndex = currentIndex <= 0 ? 0 : currentIndex - 1
    const target = buttons[nextIndex]
    if (target !== undefined) {
      event.preventDefault()
      target.focus()
    }
  }, [])

  const now = useMemo(() => Date.now(), [clockTick, chatSnapshot, sessionsSnapshot])
  const renderedRows = shown.length > visibleLimit ? shown.slice(0, visibleLimit) : shown
  const remaining = shown.length - renderedRows.length

  const filterButtons: readonly { readonly id: SessionMessageFilter; readonly label: string; readonly count: number }[] = [
    { id: 'all', label: t('sidebar.filter.all'), count: counts.all },
    { id: 'out', label: t('sidebar.filter.out'), count: counts.out },
    { id: 'in', label: t('sidebar.filter.in'), count: counts.in },
  ]

  const emptyMessage = counts.all === 0
    ? t('sidebar.empty.all')
    : filter === 'out'
      ? t('sidebar.empty.out')
      : t('sidebar.empty.in')

  return (
    <section data-dsh-session-messages="" aria-label={t('sidebar.title')}>
      <div role="group" aria-label={t('sidebar.filterAria')} data-dsh-sm-filters="">
        {filterButtons.map(entry => (
          <button
            key={entry.id}
            type="button"
            data-dsh-sm-filter={entry.id}
            aria-pressed={filter === entry.id}
            onClick={() => selectFilter(entry.id)}
          >
            <span>{entry.label}</span>
            <span data-dsh-sm-count="">{entry.count}</span>
          </button>
        ))}
      </div>

      {renderedRows.length === 0 ? (
        <div data-dsh-sm-empty="" role="status">
          <PluginSessionMessagesIcon size={32} />
          <p data-dsh-sm-empty-title="">{emptyMessage}</p>
          {counts.all > 0 && filter !== 'all' && (
            <button
              type="button"
              data-dsh-sm-action="show-all"
              onClick={() => selectFilter('all')}
            >
              {t('sidebar.showAll')}
            </button>
          )}
        </div>
      ) : (
        <ul
          ref={listRef}
          role="list"
          data-dsh-sm-list=""
          aria-label={t('sidebar.listAria')}
          onKeyDown={onListKeyDown}
        >
          {renderedRows.map(item => {
            const dirLabel = item.direction === 'out' ? t('sidebar.dir.out') : t('sidebar.dir.in')
            const badgeText = badgeLabelOf(item.badge, t)
            const timeText = formatMessageRelativeTime(item.time, t, now)
            const statusText = statusLabelOf(item.peerStatus, t)
            const isMissing = item.peerStatus === 'missing'
            const isArchived = item.peerStatus === 'archived'
            const archivedBadge = isArchived ? t('sidebar.status.archived') : ''
            const secondaryBadge = badgeText !== '' ? badgeText : archivedBadge
            const relationHint = item.badge === 'forked' && item.forkedFrom !== undefined
              ? item.forkedFrom === sessionId
                ? t('sidebar.relation.forkedSelf')
                : t('sidebar.relation.forkedFrom', {
                  name: sessionsSnapshot?.byId?.[item.forkedFrom]?.title?.toString().trim()
                    || sessionsSnapshot?.byId?.[item.forkedFrom]?.displayTitle?.toString().trim()
                    || item.forkedFrom,
                })
              : item.badge === 'createdBy'
                ? t('sidebar.relation.createdBy')
                : ''
            const baseTooltip = isMissing
              ? item.fallbackTitle !== null && item.fallbackTitle !== item.peerTitle
                ? t('sidebar.row.missingWithName', { name: item.fallbackTitle })
                : t('sidebar.row.missing')
              : isArchived
                ? t('sidebar.row.archived')
                : item.navigable
                  ? t('card.open', { name: item.peerTitle })
                  : item.peerTitle
            const tooltip = relationHint !== '' ? `${baseTooltip} · ${relationHint}` : baseTooltip
            const ariaParts = [dirLabel, item.peerTitle, statusText, badgeText, relationHint, timeText].filter(Boolean)
            const content = (
              <>
                <span data-dsh-sm-head="">
                  <span data-dsh-sm-dir={item.direction} aria-hidden="true">
                    {item.direction === 'out' ? '↗' : '↙'}
                  </span>
                  <span data-dsh-sm-title="">{item.peerTitle}</span>
                  {!isMissing && (
                    <span
                      data-dsh-sm-dot={item.peerStatus}
                      title={statusText}
                      aria-hidden="true"
                    />
                  )}
                  {secondaryBadge !== '' && (
                    <span data-dsh-sm-badge="">{secondaryBadge}</span>
                  )}
                  {timeText !== '' && (
                    <span data-dsh-sm-time="">{timeText}</span>
                  )}
                </span>
                {item.preview !== '' && (
                  <span data-dsh-sm-preview="">{item.preview}</span>
                )}
              </>
            )

            return (
              <li key={item.key}>
                {item.navigable && item.peerSessionId !== null && typeof openSession === 'function' ? (
                  <button
                    type="button"
                    data-dsh-sm-row=""
                    data-dsh-sm-direction={item.direction}
                    data-dsh-sm-peer={item.peerSessionId}
                    title={tooltip}
                    aria-label={ariaParts.join(' · ')}
                    onClick={() => openSession(item.peerSessionId as SessionId)}
                  >
                    {content}
                  </button>
                ) : (
                  <div
                    role="group"
                    data-dsh-sm-row=""
                    data-dsh-sm-direction={item.direction}
                    data-dsh-sm-missing={isMissing ? 'true' : undefined}
                    aria-disabled="true"
                    aria-label={ariaParts.join(' · ')}
                    title={tooltip}
                  >
                    {content}
                  </div>
                )}
              </li>
            )
          })}
          {remaining > 0 && (
            <li data-dsh-sm-more="">
              <button
                type="button"
                data-dsh-sm-action="load-more"
                onClick={() => setVisibleLimit(limit => limit + VISIBLE_ROWS_STEP)}
              >
                {t('sidebar.loadMore', { n: String(remaining) })}
              </button>
            </li>
          )}
        </ul>
      )}

      <div data-dsh-sm-note="">{t('sidebar.note')}</div>
    </section>
  )
}

/** Normalize a non-empty Session id candidate from host props or adapters. */
function normalizeSessionId(candidate: unknown): SessionId | undefined {
  return typeof candidate === 'string' && candidate.trim() !== ''
    ? (candidate as SessionId)
    : undefined
}

/**
 * Create a self-contained tab body component for `betterSidebar.registerTab`.
 * Resolves the active `sessionId` from `scope`, tab params, `uiSession.adapter.current`,
 * or `sessions.list`, then delegates rendering to {@link SessionMessagesBody}.
 */
function createBetterSidebarSessionMessagesComponent(deps: {
  readonly getContext: () => ClientContext
  readonly getBindingOf: () => ((sessionId: SessionId) => { target(name: 'chat'): LocalChatSource }) | undefined
  readonly getSessionsList: () => ClientSessionList | undefined
  readonly t: (key: string, params?: Record<string, string>) => string
}): React.ComponentType<BetterSidebarSessionMessagesProps> {
  const { getContext, getBindingOf, getSessionsList, t } = deps

  return function BetterSidebarSessionMessagesView(props: BetterSidebarSessionMessagesProps) {
    const scopeCtx = getContext()
    const sessionsList = getSessionsList()
    const currentSource = (scopeCtx.get('uiSession' as never) as {
      readonly adapter?: { readonly current?: CurrentSessionKeySource }
    } | undefined)?.adapter?.current

    const subscribeCurrent = useCallback(
      (listener: () => void) => currentSource?.subscribe?.(listener) ?? NOOP,
      [currentSource],
    )
    const getCurrentKey = useCallback(
      () => currentSource?.getSnapshot?.()?.key,
      [currentSource],
    )
    const subscribeSessions = useCallback(
      (listener: () => void) => sessionsList?.subscribe?.(listener) ?? NOOP,
      [sessionsList],
    )
    const getActiveMainId = useCallback(
      () => activeMainSessionId(sessionsList),
      [sessionsList],
    )

    const currentKey = useSyncExternalStore(subscribeCurrent, getCurrentKey)
    const mainSessionId = useSyncExternalStore(subscribeSessions, getActiveMainId)

    const sessionId = normalizeSessionId(props.scope?.sessionId)
      ?? normalizeSessionId(props.sessionId)
      ?? normalizeSessionId(props.params?.sessionId)
      ?? normalizeSessionId(props.tab?.params?.sessionId)
      ?? normalizeSessionId(currentKey)
      ?? normalizeSessionId(mainSessionId)

    const bindingOf = getBindingOf()
    const chat = useMemo(
      () => (sessionId !== undefined && bindingOf !== undefined ? bindingOf(sessionId).target('chat') : undefined),
      [bindingOf, sessionId],
    )
    const useTabInfo = useCallback(
      () => ({ tab: { visible: props.visible !== false } }),
      [props.visible],
    )

    if (sessionId === undefined || chat === undefined) return null

    const navigation = scopeCtx.get('uiWorkspace') as { openSession?: (id: SessionId) => void } | undefined
    const workspaces = scopeCtx.get('workspaces') as { list?: ClientWorkspaceList } | undefined
    const locale = scopeCtx.get('locale') as LocaleObservable | undefined

    const openSession = typeof navigation?.openSession === 'function'
      ? (id: SessionId) => { navigation.openSession?.(id) }
      : undefined

    return (
      <SessionMessagesBody
        sessionId={sessionId}
        chat={chat}
        {...(sessionsList === undefined ? {} : { sessionsList })}
        {...(workspaces?.list === undefined ? {} : { workspacesList: workspaces.list })}
        {...(locale === undefined ? {} : { locale })}
        {...(openSession === undefined ? {} : { openSession })}
        useTabInfo={useTabInfo}
        t={t}
      />
    )
  }
}

/**
 * Optionally mount the Right-Sidebar "Session messages" tab, preferring
 * `betterSidebar.registerTab` when the third-party Better Sidebar plugin is
 * active and falling back cleanly to native `sidebarRightTabs` + `slots`
 * otherwise. The two host adapters stay strictly mutually exclusive so the
 * `session-messages` kind and guide entry are never registered twice.
 * @param ctx - client root context.
 * @param host - shared helpers owned by `src/client/index.ts`.
 */
export function registerSessionMessagesTab(ctx: ClientContext, host: SidebarMessagesHost): void {
  type TabScope = ClientContext & {
    effect?(execute: () => unknown, label?: string): unknown
    sidebarRightTabs?: SidebarRightTabsService
    slots?: {
      inject(slot: string, contribute: () => unknown): unknown
      register(spec: Record<string, unknown>, component: unknown): unknown
    }
    uiConversation?: {
      binding?(sessionId: SessionId): { target(name: 'chat'): LocalChatSource }
    }
    sessions?: {
      list?: ClientSessionList
    }
  }

  let disposed = false
  let activeHost: 'none' | 'better-sidebar' | 'native' = 'none'
  let registeredWithLocale = false

  let betterSidebar: BetterSidebarLike | undefined
  let betterSidebarCtx: TabScope | undefined
  let betterSidebarDisposers: Array<() => void> = []

  let nativeScope: TabScope | undefined
  let nativeDisposers: Array<() => void> = []

  let shortcutsScope: (ClientContext & {
    effect?(execute: () => unknown, label?: string): unknown
    shortcuts?: ShortcutsService
  }) | undefined
  let sidebarRight: SidebarRightService | undefined
  let shortcutDispose: (() => void) | undefined

  const disposeList = (disposers: Array<() => void>): void => {
    while (disposers.length > 0) {
      const fn = disposers.pop()
      try {
        fn?.()
      } catch {
        // Ignore teardown failures from already-disposed host services.
      }
    }
  }

  const formatForBody = (key: string, params?: Record<string, string>): string => host.t(key, params)

  const syncShortcut = (): void => {
    const canOpen = activeHost === 'better-sidebar'
      ? betterSidebar !== undefined
      : (sidebarRight !== undefined && activeHost === 'native')
    if (!canOpen || shortcutsScope?.shortcuts === undefined || disposed) {
      if (shortcutDispose !== undefined) {
        const dispose = shortcutDispose
        shortcutDispose = undefined
        try {
          dispose()
        } catch {
          // Ignore teardown failures on an already-disposed shortcuts host.
        }
      }
      return
    }
    if (shortcutDispose !== undefined) return

    try {
      const maybeDispose = shortcutsScope.shortcuts.register({
        id: SESSION_MESSAGES_COMMAND_ID,
        label: () => host.t('sidebar.title'),
        aliases: ['session messages', 'handoff messages', '会话消息'],
        defaults: {},
        regions: ['page', 'editable', 'terminal'],
        modals: [],
        resolve: ({ target: element }) => {
          const sr = sidebarRight
          const bs = activeHost === 'better-sidebar' ? betterSidebar : undefined
          if (bs !== undefined) {
            const targetFromHost = typeof sr?.commandTarget === 'function' ? sr.commandTarget(element) : undefined
            const list = betterSidebarCtx?.sessions?.list ?? nativeScope?.sessions?.list
            const targetSessionId = normalizeSessionId(targetFromHost?.sessionId)
              ?? normalizeSessionId(activeMainSessionId(list))
            if (targetSessionId === undefined) {
              return { status: 'blocked', reason: host.t('sidebar.shortcut.noSession') }
            }
            if (!host.isAvailable(targetSessionId)) {
              return { status: 'blocked', reason: host.t('sidebar.shortcut.unavailable') }
            }
            return {
              status: 'handled',
              run: () => {
                bs.openTab(
                  { type: SESSION_MESSAGES_BETTER_SIDEBAR_TAB_ID, sessionId: targetSessionId },
                  { sessionId: targetSessionId },
                )
              },
            }
          }
          if (sr === undefined) return { status: 'blocked', reason: host.t('sidebar.shortcut.noSession') }
          if (typeof sr.commandTarget === 'function' && typeof sr.openTabFromTarget === 'function') {
            const target = sr.commandTarget(element)
            if (target === undefined) return { status: 'blocked', reason: host.t('sidebar.shortcut.noSession') }
            if (!host.isAvailable(target.sessionId)) {
              return { status: 'blocked', reason: host.t('sidebar.shortcut.unavailable') }
            }
            return {
              status: 'handled',
              run: () => { sr.openTabFromTarget?.(SESSION_MESSAGES_TAB_KIND, target) },
            }
          }
          return {
            status: 'handled',
            run: () => { sr.openTab(SESSION_MESSAGES_TAB_KIND) },
          }
        },
      })
      if (typeof maybeDispose === 'function') shortcutDispose = maybeDispose
    } catch {
      shortcutDispose = undefined
    }
  }

  const teardownNative = (): void => {
    disposeList(nativeDisposers)
    if (activeHost === 'native') {
      activeHost = 'none'
      registeredWithLocale = false
      syncShortcut()
    }
  }

  const teardownBetterSidebar = (): void => {
    disposeList(betterSidebarDisposers)
    betterSidebar = undefined
    if (activeHost === 'better-sidebar') {
      activeHost = 'none'
      registeredWithLocale = false
      syncShortcut()
    }
  }

  const registerBetterSidebarTab = (bs: BetterSidebarLike, scope: TabScope): boolean => {
    const disposers: Array<() => void> = []
    try {
      const bindingOf = typeof scope.uiConversation?.binding === 'function'
        ? scope.uiConversation.binding.bind(scope.uiConversation)
        : undefined
      const BetterSidebarComponent = createBetterSidebarSessionMessagesComponent({
        getContext: () => scope,
        getBindingOf: () => bindingOf,
        getSessionsList: () => scope.sessions?.list,
        t: formatForBody,
      })
      if (typeof document !== 'undefined') {
        const unmountStyle = mountSidebarMessagesStyle()
        if (typeof unmountStyle === 'function') disposers.push(unmountStyle)
      }
      const disposeTab = bs.registerTab({
        id: SESSION_MESSAGES_BETTER_SIDEBAR_TAB_ID,
        nativeKind: SESSION_MESSAGES_TAB_KIND,
        title: () => host.t('sidebar.title'),
        description: () => host.t('sidebar.guideDescription'),
        icon: (size: number) => React.createElement(PluginSessionMessagesIcon, { size }),
        order: 40,
        single: true,
        dedupeKey: () => SESSION_MESSAGES_TAB_KIND,
        component: BetterSidebarComponent,
      })
      if (typeof disposeTab === 'function') disposers.push(disposeTab)
      betterSidebarDisposers = disposers
      registeredWithLocale = host.isLocaleReady?.() ?? true
      return true
    } catch {
      disposeList(disposers)
      return false
    }
  }

  const activateBetterSidebar = (bs: BetterSidebarLike, scope: TabScope): void => {
    if (disposed) return
    if (activeHost === 'better-sidebar' && betterSidebar === bs) return
    // Tear down native registrations first so the two hosts never compete for `session-messages`.
    teardownNative()
    teardownBetterSidebar()
    betterSidebar = bs
    betterSidebarCtx = scope
    if (!registerBetterSidebarTab(bs, scope)) {
      betterSidebar = undefined
      return
    }
    activeHost = 'better-sidebar'
    syncShortcut()
  }

  const tryActivateNative = (): void => {
    if (disposed) return
    // Better Sidebar always wins when present.
    if (betterSidebar !== undefined || activeHost === 'better-sidebar') return
    if (activeHost === 'native' || nativeScope === undefined) return
    const typed = nativeScope
    if (typeof typed.sidebarRightTabs?.register !== 'function') return
    if (typeof typed.uiConversation?.binding !== 'function') return
    const bindingOf = typed.uiConversation.binding.bind(typed.uiConversation)
    const disposers: Array<() => void> = []

    try {
      const disposeTab = typed.sidebarRightTabs.register({
        id: SESSION_MESSAGES_TAB_ID,
        kind: SESSION_MESSAGES_TAB_KIND,
        priority: 'extension',
        title: () => host.t('sidebar.title'),
        guide: [{
          id: 'messages',
          commandId: SESSION_MESSAGES_COMMAND_ID,
          order: 40,
          title: () => host.t('sidebar.title'),
          description: () => host.t('sidebar.guideDescription'),
          icon: PluginSessionMessagesIcon,
        }],
      })
      if (typeof disposeTab === 'function') disposers.push(disposeTab)

      let bodyRegDispose: (() => void) | undefined
      const disposeBody = typed.slots?.inject('sidebar.right.pane.tab', () => {
        const dispose = typed.slots?.register({
          name: 'sidebar.right.pane.tab',
          key: SESSION_MESSAGES_TAB_ID,
          locale: host.namespace,
          inject: (sessionId: SessionId) => {
            // Optional services are read through `scope.get(...)` to respect strict Cordis inject boundaries.
            const navigation = typed.get('uiWorkspace') as { openSession?: (id: SessionId) => void } | undefined
            const workspaces = typed.get('workspaces') as { list?: ClientWorkspaceList } | undefined
            const locale = typed.get('locale') as LocaleObservable | undefined
            return {
              sessionId,
              chat: bindingOf(sessionId).target('chat'),
              sessionsList: typed.sessions?.list,
              workspacesList: workspaces?.list,
              locale,
              openSession: typeof navigation?.openSession === 'function'
                ? (id: SessionId) => navigation.openSession?.(id)
                : undefined,
            }
          },
        }, SessionMessagesBody)
        if (typeof dispose === 'function') {
          const fn = dispose as () => void
          bodyRegDispose = fn
          return () => {
            if (bodyRegDispose === fn) bodyRegDispose = undefined
            fn()
          }
        }
        return dispose
      })
      disposers.push(() => {
        const reg = bodyRegDispose
        bodyRegDispose = undefined
        if (typeof disposeBody === 'function') (disposeBody as () => void)()
        reg?.()
      })

      let titleRegDispose: (() => void) | undefined
      const disposeTitle = typed.slots?.inject('sidebar.right.pane.tab.title', () => {
        const dispose = typed.slots?.register({
          name: 'sidebar.right.pane.tab.title',
          key: SESSION_MESSAGES_TAB_ID,
          locale: host.namespace,
        }, SessionMessagesTitle)
        if (typeof dispose === 'function') {
          const fn = dispose as () => void
          titleRegDispose = fn
          return () => {
            if (titleRegDispose === fn) titleRegDispose = undefined
            fn()
          }
        }
        return dispose
      })
      disposers.push(() => {
        const reg = titleRegDispose
        titleRegDispose = undefined
        if (typeof disposeTitle === 'function') (disposeTitle as () => void)()
        reg?.()
      })

      if (typeof document !== 'undefined') {
        const unmountStyle = mountSidebarMessagesStyle()
        if (typeof unmountStyle === 'function') disposers.push(unmountStyle)
      }

      nativeDisposers = disposers
      activeHost = 'native'
      registeredWithLocale = host.isLocaleReady?.() ?? true
      syncShortcut()
    } catch {
      disposeList(disposers)
      nativeDisposers = []
    }
  }

  // When `locale` initializes asynchronously after `betterSidebar.registerTab`
  // (e.g. Desktop's async locale bootstrap), re-publish the tab once so Better
  // Sidebar's NativeGuide re-renders with localized copy instead of keeping the
  // initial English fallback.
  if (typeof host.onLocaleReady === 'function') {
    const unsubLocale = host.onLocaleReady(() => {
      if (disposed || registeredWithLocale) return
      if (activeHost === 'better-sidebar' && betterSidebar !== undefined && betterSidebarCtx !== undefined) {
        const bs = betterSidebar
        const scope = betterSidebarCtx
        disposeList(betterSidebarDisposers)
        if (!registerBetterSidebarTab(bs, scope)) {
          betterSidebar = undefined
          activeHost = 'none'
          tryActivateNative()
        }
      }
    })
    ;(ctx as TabScope).effect?.(() => () => { unsubLocale() }, 'session-tools-client: locale refresh for betterSidebar')
  }

  ctx.inject(['betterSidebar' as never, 'uiConversation', 'sessions'], (scope) => {
    const typed = scope as TabScope
    let active = true
    const tryBind = (): void => {
      if (disposed || !active) return
      const candidate = typed.get('betterSidebar' as never)
      if (!isBetterSidebarLike(candidate)) return
      activateBetterSidebar(candidate, typed)
    }
    if (isBetterSidebarLike(typed.get('betterSidebar' as never))) {
      tryBind()
    } else if (typeof queueMicrotask === 'function') {
      // Class fields on Service subclasses may finish initializing right after super().
      queueMicrotask(tryBind)
    } else {
      void Promise.resolve().then(tryBind)
    }
    typed.effect?.(() => () => {
      active = false
      if (betterSidebarCtx === typed) betterSidebarCtx = undefined
      if (activeHost === 'better-sidebar') {
        teardownBetterSidebar()
        tryActivateNative()
      }
    }, 'session-tools-client: betterSidebar tab adapter')
  })

  ctx.inject(['sidebarRightTabs', 'slots', 'uiConversation', 'sessions'], (scope) => {
    const typed = scope as TabScope
    nativeScope = typed
    tryActivateNative()
    typed.effect?.(() => () => {
      if (nativeScope === typed) {
        teardownNative()
        nativeScope = undefined
      }
    }, 'session-tools-client: native right sidebar tab adapter')
  })

  ctx.inject(['sidebarRight'], (scope) => {
    const typed = scope as ClientContext & {
      effect?(execute: () => unknown, label?: string): unknown
      sidebarRight?: SidebarRightService
    }
    const sr = typed.sidebarRight
    if (typeof sr?.openTab !== 'function') return
    sidebarRight = sr
    syncShortcut()
    typed.effect?.(() => () => {
      if (sidebarRight === sr) {
        sidebarRight = undefined
        syncShortcut()
      }
    }, 'session-tools-client: sidebarRight shortcut target')
  })

  // Optional command / shortcut registration: no default keybinding so it never collides,
  // while letting users open the tab from the command palette or bind their own key.
  ctx.inject(['shortcuts'], (scope) => {
    const typed = scope as ClientContext & {
      effect?(execute: () => unknown, label?: string): unknown
      shortcuts?: ShortcutsService
    }
    if (typeof typed.shortcuts?.register !== 'function') return
    shortcutsScope = typed
    syncShortcut()
    typed.effect?.(() => () => {
      if (shortcutsScope === typed) {
        shortcutsScope = undefined
        syncShortcut()
      }
    }, 'session-tools-client: right sidebar shortcut command')
  })

  ;(ctx as TabScope).effect?.(() => () => {
    disposed = true
    teardownBetterSidebar()
    teardownNative()
    shortcutsScope = undefined
    sidebarRight = undefined
    syncShortcut()
  }, 'session-tools-client: right sidebar tab lifecycle')
}
