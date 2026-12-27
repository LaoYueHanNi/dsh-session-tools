/**
 * DSH 0.3.0+ optional browser extensions for session-tools:
 *
 * 1. Inline target-session chip in sent user bubbles (`uiConversation.userText` +
 *    `conversation.user.text.node`), replacing plain `[目标会话：<id>]` / `[Target session: <id>]`
 *    text with a clickable chip without overriding the user node renderer.
 * 2. Sidebar Session context menu (`contextMenus` on `target: 'session'`), letting the
 *    user pick a Session straight from the sidebar to insert its target chip into the
 *    currently open main Session's composer.
 * 3. Selection-bar forward action (`conversation.chat.selection-actions`), quoting a
 *    selected message excerpt into the composer and immediately opening the Session picker.
 * 4. Session panel activity tracker (`sessionPanelActivities`), listing Sessions that
 *    this Session handed work to, with live running state and one-click navigation —
 *    purely from local chat + Session-list snapshots (never reading target transcripts).
 *
 * Every extension attaches through optional `ctx.inject` + capability checks so older
 * hosts and minimal profiles silently skip unavailable surfaces without blocking activation.
 *
 * @module dsh-session-tools/client/extensions
 */

import React, { useSyncExternalStore } from 'react'
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { ChatSnapshot } from '@deepseek-ai/dsh-client-ui-chat/client'
import type { SessionId } from '@deepseek-ai/dsh-session'
import { collectAllReceipts, type Receipt } from './handoff-cards.tsx'

/** Narrow session-list row shape read by client extensions. */
export interface ClientSessionRow {
  readonly id?: unknown
  readonly title?: unknown
  readonly displayTitle?: unknown
  readonly blank?: unknown
  readonly origin?: unknown
  readonly running?: unknown
  readonly updatedAt?: unknown
  readonly createdAt?: unknown
  readonly cwd?: unknown
  readonly retainedBy?: Readonly<Record<string, unknown>> | null
  readonly projectionValues?: { readonly agentPreset?: unknown } | null
}

/** Observable session list snapshot shared across client extensions. */
export interface ClientSessionList {
  getSnapshot(): {
    readonly ids?: readonly string[]
    readonly byId?: Record<string, ClientSessionRow>
    readonly phase?: string
  } | null | undefined
  subscribe?(listener: () => void): () => void
}

/** Minimal observable workspace list snapshot. */
export interface ClientWorkspaceList {
  getSnapshot(): {
    readonly items?: readonly {
      readonly workspaceId?: string
      readonly path?: string
      readonly title?: string
      readonly sessionIds?: readonly string[]
    }[]
    readonly archivedSessionIds?: readonly string[]
    readonly phase?: string
  }
  subscribe?(listener: () => void): () => void
}

/** Minimal composer input facade needed by selection forward and context menu actions. */
export interface ClientComposerInput {
  insertQuote?(text: string): boolean
  setDraft(text: string): unknown
  focus?(): unknown
  canInsertReferences?(): boolean
  state?: { getSnapshot?(): { readonly draft?: unknown } | null | undefined }
}

/**
 * Narrow `popupFor` controller exposed by `commandUi` in DSH 0.3+.
 * Public `0.4.0` `CommandPopup` only declares `dismiss()`, so `open` is probed safely at runtime.
 */
export interface ClientPopupController {
  dismiss?(): void
  open?(
    command: string,
    spec: {
      searchLabels?(): { readonly placeholder: string; readonly empty: string; readonly noResults: string }
      options(context: { readonly sessionId: string }, signal: AbortSignal): Promise<readonly ClientPickerOption[]>
      onSelect(option: ClientPickerOption, context: { readonly sessionId: string }): void | Promise<void>
    },
    context: { readonly sessionId: string },
    segment: { readonly via: 'enter'; readonly token: string },
  ): void
}

/** One picker row shared between `/session-msg` and selection forwarding. */
export interface ClientPickerOption {
  readonly id: string
  readonly label: string
  readonly badge?: string
  readonly detail?: string
  readonly group?: { readonly name: string; readonly label: string }
}

/** Shared client runtime helpers passed from `src/client/index.ts`. */
export interface ExtensionHost {
  readonly namespace: 'session-tools-client'
  readonly t: (key: string, arg?: string) => string
  readonly icon: (props: Record<string, unknown>) => unknown
  readonly chipTitles: ReadonlyMap<string, string>
  readonly isAvailable: (sessionId: string) => boolean
  readonly fillComposer: (sessionId: string, option: ClientPickerOption) => boolean
  readonly buildPopupSpec: (scope: ClientContext) => {
    searchLabels(): { readonly placeholder: string; readonly empty: string; readonly noResults: string }
    options(session: { readonly sessionId: string }, signal: AbortSignal): Promise<readonly ClientPickerOption[]>
    onSelect(option: ClientPickerOption, session: { readonly sessionId: string }): void
  }
}

/** Pattern matching localized target markers emitted by `renderTargetMarker`. */
const TARGET_MARKER_PATTERN = /\[(?:目标会话：|Target session:\s*)([^\r\n\]]+)\]/gu

/** User-text rule id and keyed slot key for inline target chips. */
export const TARGET_USER_TEXT_ID = 'session-tool-target'

/** Activity id reported to `sessionPanelActivities`. */
export const HANDOFF_ACTIVITY_ID = 'session-handoffs'

/**
 * Forward user-text matcher recognizing `[目标会话：<sessionId>]` and
 * `[Target session: <sessionId>]` inside sent user messages.
 */
export const targetSessionUserTextRule = {
  id: TARGET_USER_TEXT_ID,
  order: 50,
  match(
    this: void,
    text: string,
    from: number,
  ): { readonly id: typeof TARGET_USER_TEXT_ID; readonly start: number; readonly end: number; readonly data: { readonly sessionId: string } } | undefined {
    TARGET_MARKER_PATTERN.lastIndex = Math.max(0, from)
    const matched = TARGET_MARKER_PATTERN.exec(text)
    if (matched === null) return undefined
    const rawId = matched[1]?.trim() ?? ''
    if (rawId === '') return undefined
    return {
      id: TARGET_USER_TEXT_ID,
      start: matched.index,
      end: matched.index + matched[0].length,
      data: { sessionId: rawId },
    }
  },
}

const inlineChipStyle: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 4,
  maxWidth: '100%',
  verticalAlign: 'baseline',
  padding: '0 7px',
  margin: '0 2px',
  borderRadius: 6,
  border: '1px solid var(--dsw-alias-border-l2, var(--dsw-alias-border-l1, currentColor))',
  background: 'var(--dsw-alias-interactive-bg-hover, var(--dsw-alias-card-tile-fill, transparent))',
  color: 'var(--dsw-alias-label-primary, inherit)',
  font: 'inherit',
  fontSize: '0.92em',
  fontWeight: 500,
  lineHeight: '1.45',
  textDecoration: 'none',
}

const inlineChipLabelStyle: React.CSSProperties = {
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  minWidth: 0,
}

const selectionButtonStyle: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 5,
  padding: '4px 9px',
  border: 0,
  borderRadius: 6,
  background: 'transparent',
  color: 'inherit',
  font: 'inherit',
  fontSize: 12,
  fontWeight: 500,
  lineHeight: '18px',
  cursor: 'pointer',
  whiteSpace: 'nowrap',
}

/** Resolve the best display title for a target Session from the live list snapshot. */
function displayTitleOf(
  list: ClientSessionList | undefined,
  chipTitles: ReadonlyMap<string, string>,
  sessionId: string,
): string {
  const row = list?.getSnapshot()?.byId?.[sessionId]
  if (typeof row?.title === 'string' && row.title.trim() !== '') return row.title.trim()
  if (typeof row?.displayTitle === 'string' && row.displayTitle.trim() !== '') return row.displayTitle.trim()
  return chipTitles.get(sessionId) ?? sessionId
}

/**
 * Find the Session currently open in the main conversation area by reading
 * the `mainView` retention mark maintained by `ui-workspace`.
 * @param list - live Session list service.
 * @returns the active main Session id, or undefined when none is open.
 */
export function activeMainSessionId(list: ClientSessionList | undefined): string | undefined {
  const snapshot = list?.getSnapshot()
  const byId = snapshot?.byId
  if (byId === undefined) return undefined
  const ids = Array.isArray(snapshot?.ids) ? snapshot.ids : Object.keys(byId)
  for (const id of ids) {
    const retained = byId[id]?.retainedBy
    if (retained !== null && typeof retained === 'object' && typeof retained.mainView === 'number' && retained.mainView > 0) {
      return id
    }
  }
  return undefined
}

interface TargetChipProps {
  readonly node: { readonly data: { readonly sessionId: string } }
  readonly raw: string
  readonly interactive?: boolean
  readonly list?: ClientSessionList
  readonly chipTitles: ReadonlyMap<string, string>
  readonly openSession?: (id: SessionId) => void
  readonly icon: (props: Record<string, unknown>) => unknown
  readonly t: (key: string, params?: Record<string, string>) => string
}

/**
 * Inline clickable Session chip rendered inside sent user bubbles in place of
 * `[目标会话：<sessionId>]` / `[Target session: <sessionId>]`.
 */
function TargetSessionChip({
  node,
  raw,
  interactive,
  list,
  chipTitles,
  openSession,
  icon,
  t,
}: TargetChipProps) {
  const sessionId = node.data.sessionId
  const subscribe = list?.subscribe ?? (() => () => {})
  const label = useSyncExternalStore(
    subscribe,
    () => displayTitleOf(list, chipTitles, sessionId),
  )
  const clickable = interactive !== false && typeof openSession === 'function'
  const tooltip = `${t('chip.target', { name: label })} (${sessionId})`
  const glyph = icon({ width: 13, height: 13, style: { flex: 'none', opacity: 0.8 } }) as React.ReactNode

  if (clickable) {
    return (
      <button
        type="button"
        data-session-target-chip={sessionId}
        title={tooltip}
        aria-label={t('card.open', { name: label })}
        style={{ ...inlineChipStyle, cursor: 'pointer' }}
        onClick={() => openSession(sessionId as SessionId)}
      >
        {glyph}
        <span style={inlineChipLabelStyle}>{label}</span>
      </button>
    )
  }

  return (
    <span
      data-session-target-chip={sessionId}
      title={raw}
      style={inlineChipStyle}
    >
      {glyph}
      <span style={inlineChipLabelStyle}>{label}</span>
    </span>
  )
}

/**
 * Draft reference chip icon rendered inside the composer for `session-tool-target`
 * references on DSH 0.4.0-alpha.2+ (`conversation.input.reference.icon`).
 * Older hosts that do not declare this slot automatically fall back to the
 * chip's `appearance: 'session'` glyph.
 */
function DraftTargetReferenceIcon({
  size,
  className,
  icon,
}: {
  readonly size?: number
  readonly className?: string
  readonly icon: (props: Record<string, unknown>) => unknown
}) {
  const dimension = typeof size === 'number' && Number.isFinite(size) && size > 0 ? size : 14
  return icon({
    width: dimension,
    height: dimension,
    ...(className === undefined ? {} : { className }),
    style: { flex: 'none' },
  }) as React.ReactElement
}

interface SelectionActionProps {
  readonly sessionId: string
  readonly readText: () => string | null
  readonly clearSelection: () => void
  readonly dismiss: () => void
  readonly t: (key: string) => string
  readonly onForward: (sessionId: string, text: string) => boolean
  readonly eligible: (sessionId: string) => boolean
}

/** Secondary selection-bar button that quotes the excerpt and opens the target Session picker. */
function SelectionForwardAction({
  sessionId,
  readText,
  clearSelection,
  dismiss,
  t,
  onForward,
  eligible,
}: SelectionActionProps) {
  if (!eligible(sessionId)) return null
  const label = t('selection.forward')
  return (
    <button
      type="button"
      data-session-selection-forward=""
      aria-label={label}
      style={selectionButtonStyle}
      onPointerDown={event => { event.preventDefault() }}
      onClick={() => {
        const text = readText()
        if (text === null || text.trim() === '') {
          dismiss()
          return
        }
        if (!onForward(sessionId, text)) return
        clearSelection()
        dismiss()
      }}
    >
      {label}
    </button>
  )
}

interface PanelActivityItem {
  readonly id: string
  readonly status: 'running' | 'done'
  readonly text: string
  readonly time?: number | null
  readonly action?: { readonly kind: 'goto'; readonly onClick: () => void }
  readonly contextMenu?: { readonly kind: 'session'; readonly value: { readonly sessionId: SessionId; readonly displayTitle: string } }
  readonly details?: { readonly description?: readonly string[] }
}

interface HandoffTargetAggregate {
  readonly sessionId: SessionId
  readonly fallbackTitle?: string
  readonly created: boolean
  readonly forked: boolean
  readonly count: number
  readonly lastSeq: number
}

/**
 * Deduplicate chronological handoff receipts by target Session, preserving
 * latest-first activity order and whether any handoff created or forked it.
 */
function aggregateHandoffTargets(receipts: readonly Receipt[]): readonly HandoffTargetAggregate[] {
  const byTarget = new Map<string, HandoffTargetAggregate>()
  for (const receipt of receipts) {
    const existing = byTarget.get(receipt.sessionId)
    byTarget.set(receipt.sessionId, {
      sessionId: receipt.sessionId,
      ...(receipt.title !== undefined
        ? { fallbackTitle: receipt.title }
        : existing?.fallbackTitle !== undefined ? { fallbackTitle: existing.fallbackTitle } : {}),
      created: (existing?.created ?? false) || receipt.created,
      forked: (existing?.forked ?? false) || receipt.forked === true,
      count: (existing?.count ?? 0) + 1,
      lastSeq: receipt.seq,
    })
  }
  return [...byTarget.values()].sort((left, right) => right.lastSeq - left.lastSeq)
}

/**
 * Build `SessionPanelActivityItem` rows for one Session from its own chat
 * snapshot and the already-synced Session/Workspace snapshots (never reading target content).
 * Sessions permanently deleted (`byId` missing once ready) or archived omit `goto`
 * so the Session panel never offers a dead navigation button.
 */
function buildPanelActivityItems(
  snapshot: ChatSnapshot | undefined,
  sessionsList: ClientSessionList | undefined,
  workspacesList: ClientWorkspaceList | undefined,
  openSession: ((id: SessionId) => void) | undefined,
  t: (key: string, arg?: string) => string,
): readonly PanelActivityItem[] {
  const targets = aggregateHandoffTargets(collectAllReceipts(snapshot))
  if (targets.length === 0) return []
  const sessionsSnapshot = sessionsList?.getSnapshot()
  const byId = sessionsSnapshot?.byId
  const listReady = sessionsSnapshot?.phase === 'ready'
  const archivedRaw = workspacesList?.getSnapshot()?.archivedSessionIds
  const archived = Array.isArray(archivedRaw) && archivedRaw.length > 0 ? new Set(archivedRaw) : null
  return targets.map(target => {
    const live = byId?.[target.sessionId]
    const isMissing = listReady && live === undefined
    const isArchived = archived?.has(target.sessionId) === true
    const navigable = typeof openSession === 'function' && !isMissing && !isArchived
    const liveTitle = typeof live?.title === 'string' && live.title.trim() !== ''
      ? live.title.trim()
      : typeof live?.displayTitle === 'string' && live.displayTitle.trim() !== ''
        ? live.displayTitle.trim()
        : undefined
    const text = liveTitle ?? target.fallbackTitle ?? target.sessionId
    const status: 'running' | 'done' = !isMissing && !isArchived && live?.running === true ? 'running' : 'done'
    const updatedAt = typeof live?.updatedAt === 'number' && Number.isFinite(live.updatedAt) && live.updatedAt > 0
      ? live.updatedAt
      : null
    const kindNote = target.forked
      ? t('panel.handoff.forked')
      : target.created
        ? t('panel.handoff.created')
        : target.count > 1
          ? t('panel.handoff.sentCount', String(target.count))
          : t('panel.handoff.sent')
    return {
      id: target.sessionId,
      status,
      text,
      time: updatedAt,
      ...(navigable
        ? { action: { kind: 'goto' as const, onClick: () => openSession(target.sessionId) } }
        : {}),
      contextMenu: { kind: 'session' as const, value: { sessionId: target.sessionId, displayTitle: text } },
      details: { description: [kindNote] },
    }
  })
}

/** Shallow structural equality for panel activity items so snapshots stay stable for React. */
function sameActivityItems(left: readonly PanelActivityItem[], right: readonly PanelActivityItem[]): boolean {
  if (left.length !== right.length) return false
  for (let i = 0; i < left.length; i++) {
    const a = left[i]
    const b = right[i]
    if (a === undefined || b === undefined) return false
    if (a.id !== b.id || a.status !== b.status || a.text !== b.text || a.time !== b.time) return false
    if ((a.action !== undefined) !== (b.action !== undefined)) return false
    if (a.details?.description?.[0] !== b.details?.description?.[0]) return false
  }
  return true
}

/**
 * Register all optional DSH 0.3.0+ browser extensions on the given client context.
 * @param ctx - client root context.
 * @param host - shared helpers owned by `src/client/index.ts`.
 */
export function registerClientExtensions(ctx: ClientContext, host: ExtensionHost): void {
  const anyCtx = ctx as ClientContext & {
    effect?(execute: () => unknown, label?: string): unknown
    slots?: {
      inject(slot: string, contribute: () => unknown): unknown
      register(spec: Record<string, unknown>, component: unknown): unknown
    }
    uiConversation?: {
      userText?: { register(rule: typeof targetSessionUserTextRule): () => void }
      binding?(sessionId: SessionId): { target(name: 'chat'): { getSnapshot(): ChatSnapshot | undefined; subscribe(listener: () => void): () => void } }
    }
    sessions?: {
      list?: ClientSessionList
      scope?(sessionId: string): { readonly sessionId: string } | undefined
    }
    workspaces?: { list?: ClientWorkspaceList }
    conversation?: { input?: { for(scope: { readonly sessionId: string }): ClientComposerInput } }
    commandUi?: { popupFor?(scope: { readonly sessionId: string }): ClientPopupController }
    contextMenus?: {
      register(contribution: {
        readonly id: string
        readonly target: 'session'
        readonly order: number
        readonly observe?: (target: { readonly sessionId: SessionId; readonly displayTitle: string }) => readonly unknown[]
        readonly resolve: (target: { readonly sessionId: SessionId; readonly displayTitle: string }) => readonly {
          readonly id: string
          readonly label: string
          readonly icon?: { readonly key: string }
          readonly separatorBefore?: boolean
          readonly disabled?: boolean
          readonly run: () => void
        }[]
      }): () => void
    }
    sessionPanelActivities?: {
      register(activity: {
        readonly id: string
        readonly title: () => string
        readonly order?: number
        readonly showOnIsland?: boolean
        readonly observe: (sessionId: SessionId) => {
          getSnapshot(): readonly PanelActivityItem[]
          subscribe(listener: () => void): () => void
        }
      }): () => void
    }
    locale?: { subscribe?(listener: () => void): () => void; getSnapshot?(): { readonly revision?: number } }
  }

  // 1. Inline target-session chip in sent user bubbles + DSH 0.4+ custom draft reference chip icon.
  ctx.inject(['slots', 'uiConversation'], (scope) => {
    const typed = scope as typeof anyCtx
    typed.slots?.inject('conversation.input.reference.icon', () => typed.slots?.register({
      name: 'conversation.input.reference.icon',
      key: TARGET_USER_TEXT_ID,
      inject: () => ({ icon: host.icon }),
    }, DraftTargetReferenceIcon))
    if (typeof typed.uiConversation?.userText?.register !== 'function') return
    typed.effect?.(
      () => typed.uiConversation?.userText?.register(targetSessionUserTextRule),
      'session-tools-client: user-text target chip rule',
    )
    typed.slots?.inject('conversation.user.text.node', () => typed.slots?.register({
      name: 'conversation.user.text.node',
      key: TARGET_USER_TEXT_ID,
      priority: 100,
      locale: host.namespace,
      inject: () => {
        const navigation = typed.get('uiWorkspace') as { openSession?: (id: SessionId) => void } | undefined
        return {
          list: typed.sessions?.list,
          chipTitles: host.chipTitles,
          openSession: typeof navigation?.openSession === 'function'
            ? (id: SessionId) => navigation.openSession?.(id)
            : undefined,
          icon: host.icon,
        }
      },
    }, TargetSessionChip))
  })

  // 2. Sidebar Session context menu: pick a Session straight into the current main composer.
  ctx.inject(['contextMenus', 'sessions', 'conversation'], (scope) => {
    const typed = scope as typeof anyCtx
    if (typeof typed.contextMenus?.register !== 'function') return
    typed.slots?.inject('contextMenu.icon', () => typed.slots?.register({
      name: 'contextMenu.icon',
      key: 'session-tools.message',
    }, host.icon))

    typed.effect?.(() => typed.contextMenus?.register({
      id: 'session-tools.message',
      target: 'session',
      order: 280,
      observe: () => {
        const workspaces = typed.get('workspaces') as { list?: ClientWorkspaceList } | undefined
        const locale = typed.get('locale') as { subscribe?(listener: () => void): () => void; getSnapshot?(): { readonly revision?: number } } | undefined
        return [
          ...(typed.sessions?.list !== undefined ? [typed.sessions.list] : []),
          ...(workspaces?.list !== undefined ? [workspaces.list] : []),
          ...(locale !== undefined ? [locale] : []),
        ]
      },
      resolve: (target) => {
        const currentId = activeMainSessionId(typed.sessions?.list)
        if (currentId === undefined || currentId === target.sessionId) return []
        if (!host.isAvailable(currentId)) return []
        const targetRow = typed.sessions?.list?.getSnapshot()?.byId?.[target.sessionId]
        if (targetRow?.origin === 'subagent' || targetRow?.origin === 'side' || targetRow?.blank === true) return []
        const workspaces = typed.get('workspaces') as { list?: ClientWorkspaceList } | undefined
        const archived = workspaces?.list?.getSnapshot()?.archivedSessionIds
        if (Array.isArray(archived) && archived.includes(target.sessionId)) return []
        const label = target.displayTitle.trim() !== ''
          ? target.displayTitle.trim()
          : displayTitleOf(typed.sessions?.list, host.chipTitles, target.sessionId)
        return [{
          id: 'message',
          label: host.t('contextMenu.message'),
          icon: { key: 'session-tools.message' },
          separatorBefore: true,
          run: () => {
            host.fillComposer(currentId, { id: target.sessionId, label })
          },
        }]
      },
    }), 'session-tools-client: session context menu')
  })

  // 3. Selection-bar forward action: quote selected text and open the Session picker.
  ctx.inject(['slots', 'sessions', 'conversation', 'workspaces'], (scope) => {
    const typed = scope as typeof anyCtx
    const eligible = (sessionId: string): boolean => {
      if (!host.isAvailable(sessionId)) return false
      const row = typed.sessions?.list?.getSnapshot()?.byId?.[sessionId]
      return row?.origin !== 'subagent' && row?.origin !== 'side'
    }
    const onForward = (sessionId: string, text: string): boolean => {
      const sessionScope = typed.sessions?.scope?.(sessionId)
      if (sessionScope === undefined) return false
      let input: ClientComposerInput
      try {
        const facade = typed.conversation?.input?.for(sessionScope)
        if (facade === undefined) return false
        input = facade
      } catch {
        return false
      }
      let inserted = false
      if (typeof input.insertQuote === 'function') {
        try {
          inserted = input.insertQuote(text) === true
        } catch {
          inserted = false
        }
      }
      if (!inserted) {
        try {
          const existing = typeof input.state?.getSnapshot?.()?.draft === 'string'
            ? (input.state.getSnapshot()?.draft as string)
            : ''
          const quoted = text.trim().split(/\r?\n/u).map(line => `> ${line}`).join('\n')
          input.setDraft(existing.trim() === '' ? `${quoted}\n\n` : `${existing.trimEnd()}\n\n${quoted}\n\n`)
          inserted = true
        } catch {
          return false
        }
      }
      try {
        const popup = typed.commandUi?.popupFor?.(sessionScope)
        if (typeof popup?.open === 'function') {
          popup.open('session-msg', host.buildPopupSpec(scope), { sessionId }, { via: 'enter', token: '' })
        } else {
          input.focus?.()
        }
      } catch {
        input.focus?.()
      }
      return inserted
    }
    typed.slots?.inject('conversation.chat.selection-actions', () => typed.slots?.register({
      name: 'conversation.chat.selection-actions',
      id: 'session-tools.send-selection',
      order: 200,
      locale: host.namespace,
      inject: () => ({ onForward, eligible }),
    }, SelectionForwardAction))
  })

  // 4. Right-hand Session panel activity tracker for outbound handoffs.
  ctx.inject(['sessionPanelActivities', 'uiConversation', 'sessions'], (scope) => {
    const typed = scope as typeof anyCtx
    if (typeof typed.sessionPanelActivities?.register !== 'function') return
    if (typeof typed.uiConversation?.binding !== 'function') return
    const bindingOf = typed.uiConversation.binding.bind(typed.uiConversation)

    typed.slots?.inject('conversation.session.panel.activity.icon', () => typed.slots?.register({
      name: 'conversation.session.panel.activity.icon',
      key: HANDOFF_ACTIVITY_ID,
    }, host.icon))

    typed.effect?.(() => typed.sessionPanelActivities?.register({
      id: HANDOFF_ACTIVITY_ID,
      order: 240,
      showOnIsland: true,
      title: () => host.t('panel.handoffs'),
      observe: (sessionId) => {
        const chat = bindingOf(sessionId).target('chat')
        let cached: readonly PanelActivityItem[] = []
        const compute = (): readonly PanelActivityItem[] => {
          const navigation = typed.get('uiWorkspace') as { openSession?: (id: SessionId) => void } | undefined
          const workspaces = typed.get('workspaces') as { list?: ClientWorkspaceList } | undefined
          const openSession = typeof navigation?.openSession === 'function'
            ? (id: SessionId) => navigation.openSession?.(id)
            : undefined
          const next = buildPanelActivityItems(chat.getSnapshot(), typed.sessions?.list, workspaces?.list, openSession, host.t)
          if (!sameActivityItems(cached, next)) cached = next
          return cached
        }
        return {
          getSnapshot: compute,
          subscribe: (listener) => {
            const offs: Array<() => void> = [chat.subscribe(listener)]
            if (typeof typed.sessions?.list?.subscribe === 'function') {
              offs.push(typed.sessions.list.subscribe(listener))
            }
            const workspaces = typed.get('workspaces') as { list?: ClientWorkspaceList } | undefined
            if (typeof workspaces?.list?.subscribe === 'function') {
              offs.push(workspaces.list.subscribe(listener))
            }
            const locale = typed.get('locale') as { subscribe?(listener: () => void): () => void } | undefined
            if (typeof locale?.subscribe === 'function') {
              offs.push(locale.subscribe(listener))
            }
            return () => {
              for (const off of offs) off()
            }
          },
        }
      },
    }), 'session-tools-client: session panel handoff activities')
  })
}
