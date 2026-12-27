/**
 * Behavioural tests for the Right-Sidebar "Session messages" tab bundled into lib/client.js
 * and its exported pure projection helpers in lib/client/sidebar-messages.js:
 * 1. Graceful degradation when the host lacks `sidebarRightTabs` (minimal profile / 0.3 host without the tab service).
 * 2. Strict Cordis `inject` boundary compliance, tab definition + guide entry + shortcut registration.
 * 3. Outbound + inbound collection, reverse-chronological interleaving, reply / created / forked /
 *    createdBy / steering / legacy handoff recognition.
 * 4. Direction filtering (`all` / `out` / `in`) with live counts and UI click switching.
 * 5. Multi-byte safe one-sentence preview extraction (CJK, surrogate pairs, ZWJ emoji, footer stripping).
 * 6. Missing peer (renders sessionId, non-clickable, never throws), archived peer, live status & title
 *    updates, empty state with plugin's own SVG icon, locale switching, and DSH theme token usage.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { Context } from '@deepseek-ai/cordis'
import React from 'react'
import * as jsxRuntime from 'react/jsx-runtime'
import {
  collectSessionMessages,
  extractMessagePreview,
  filterSessionMessages,
  formatMessageRelativeTime,
  parseIncomingEnvelope,
  truncateByChars,
} from '../lib/client/sidebar-messages.js'

const entry = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
const iconSvg = readFileSync(new URL('../icon.svg', import.meta.url), 'utf8')

// Lightweight stateless React hook harness so bundled components can be executed
// directly in Node (matching tests/client-extensions.mjs without requiring react-dom).
let hookStateSlots = []
let hookCursor = 0
let idCounter = 0

function resetHooks(initialStates = []) {
  hookStateSlots = [...initialStates]
  hookCursor = 0
  idCounter = 0
}

function renderWithHooks(fn, props) {
  hookCursor = 0
  return fn(props)
}

const reactStub = {
  ...React,
  useId: () => `:r${++idCounter}:`,
  useRef: initial => {
    const idx = hookCursor++
    if (!(idx in hookStateSlots)) hookStateSlots[idx] = { current: initial }
    return hookStateSlots[idx]
  },
  useState: initial => {
    const idx = hookCursor++
    if (!(idx in hookStateSlots)) {
      hookStateSlots[idx] = typeof initial === 'function' ? initial() : initial
    }
    const setState = next => {
      hookStateSlots[idx] = typeof next === 'function' ? next(hookStateSlots[idx]) : next
    }
    return [hookStateSlots[idx], setState]
  },
  useMemo: factory => factory(),
  useCallback: fn => fn,
  useEffect: () => {},
  useSyncExternalStore: (subscribe, getSnapshot) => {
    const off = subscribe(() => {})
    if (typeof off === 'function') off()
    return getSnapshot()
  },
}

const modules = { react: reactStub, 'react/jsx-runtime': jsxRuntime }
let client
runInNewContext(entry, {
  window: {
    __ModuleLoader__: {
      load: ({ id, factory }) => {
        assert.equal(id, '@laoyuehanni/dsh-session-tools')
        client = factory(name => {
          assert.ok(Object.hasOwn(modules, name), `unexpected client import ${name}`)
          return modules[name]
        })
      },
    },
  },
  setTimeout,
  clearInterval,
  setInterval,
  console,
})

const tick = () => new Promise(resolve => setTimeout(resolve, 0))

/** Walk a React element tree, expanding function components, and return matching elements. */
function findAll(node, predicate, results = []) {
  if (node === null || node === undefined || typeof node === 'boolean' || typeof node === 'string' || typeof node === 'number') {
    return results
  }
  if (Array.isArray(node)) {
    for (const child of node) findAll(child, predicate, results)
    return results
  }
  if (typeof node === 'object') {
    if (typeof node.type === 'function') {
      findAll(node.type(node.props), predicate, results)
      return results
    }
    if (predicate(node)) results.push(node)
    if (node.props && 'children' in node.props) {
      findAll(node.props.children, predicate, results)
    }
  }
  return results
}

function textContent(node) {
  if (node === null || node === undefined || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textContent).join('')
  if (typeof node === 'object') {
    if (typeof node.type === 'function') return textContent(node.type(node.props))
    if (node.props && 'children' in node.props) return textContent(node.props.children)
  }
  return ''
}

// ---------------------------------------------------------------------------
// 1. Degradation test: host without `sidebarRightTabs` still activates cleanly
// ---------------------------------------------------------------------------
{
  const legacySlots = new Map()
  let registeredCmd
  const legacyRoot = new Context()
  legacyRoot.provide('slots', {
    inject: (_name, activate) => activate(),
    register: (spec, component) => { legacySlots.set(`${spec.name}:${spec.key ?? spec.id ?? 'default'}`, { spec, component }) },
  })
  legacyRoot.provide('uiConversation', {
    binding: () => ({ target: () => ({ getSnapshot: () => undefined, subscribe: () => () => {} }) }),
  })
  legacyRoot.provide('sessions', {
    list: { getSnapshot: () => ({ phase: 'ready', ids: [], byId: {} }), subscribe: () => () => {} },
    scope: sessionId => ({ sessionId }),
  })
  legacyRoot.provide('workspaces', {
    list: { getSnapshot: () => ({ phase: 'ready', items: [], archivedSessionIds: [] }), subscribe: () => () => {} },
  })
  legacyRoot.provide('conversation', { input: { for: () => ({ setDraft: () => {} }) } })
  legacyRoot.provide('remote', {})
  legacyRoot.provide('commandUi', { register: spec => { registeredCmd = spec } })
  legacyRoot.provide('inputTriggers', { registerSource: () => {} })

  legacyRoot.plugin(client)
  await tick()

  assert.ok(registeredCmd, 'core /session-msg command still registers without sidebarRightTabs')
  assert.equal(legacySlots.has('sidebar.right.pane.tab:@laoyuehanni/dsh-session-tools'), false)
  assert.equal(legacySlots.has('sidebar.right.pane.tab.title:@laoyuehanni/dsh-session-tools'), false)
}

// ---------------------------------------------------------------------------
// 2. Full mounting on a real Cordis Context with strict inject boundary checks
// ---------------------------------------------------------------------------
let dictionaries
const translate = locale => (key, params = {}) =>
  dictionaries[locale][key].replace(/\{(\w+)\}/g, (token, name) => params[name] ?? token)

const slots = new Map()
const tabDefinitions = []
const shortcutCommands = []
const openedTabs = []
const openedSessions = []

const NOW = 1_760_000_000_000
let sessionsSnapshot = {
  phase: 'ready',
  ids: ['main', 'migrate', 'docs', 'review', 'creator', 'archived-peer', 'chat-main'],
  byId: {
    main: { id: 'main', title: '主会话', blank: false, running: false, projectionValues: { agentPreset: 'standard' } },
    migrate: { id: 'migrate', title: '迁移脚本', blank: false, running: true },
    docs: { id: 'docs', title: '文档整理', blank: false, running: false },
    review: { id: 'review', title: '接口评审', blank: false, running: false },
    creator: { id: 'creator', title: '上游规划', blank: false, running: false },
    'archived-peer': { id: 'archived-peer', title: '已归档会话', blank: false, running: false },
    'chat-main': { id: 'chat-main', title: '聊天会话', blank: false, running: false, projectionValues: { agentPreset: 'chat' } },
  },
}
let workspacesSnapshot = {
  phase: 'ready',
  archivedSessionIds: ['archived-peer'],
  items: [],
}

function makeToolResult(name, seq, payload, options = {}) {
  return {
    kind: 'tool-result',
    name,
    seq,
    time: options.time ?? (NOW - (100 - seq) * 60_000),
    callId: `${name}-${seq}`,
    isError: options.isError ?? false,
    args: options.args,
    call: options.call ?? null,
    subCalls: options.subCalls ?? [],
    content: [{ type: 'text', text: JSON.stringify(payload) }],
  }
}

function makeIncomingNode(seq, rpcId, text, options = {}) {
  return {
    kind: options.kind ?? 'user',
    anchorSeq: seq,
    data: {
      seq,
      time: options.time ?? (NOW - (100 - seq) * 60_000),
      source: options.source ?? { kind: 'user', rpcId },
      content: [{ type: 'text', text }],
    },
  }
}

let chatSnapshot = {
  nodes: {
    values: () => [
      // seq 1: current session was created by `creator`
      makeIncomingNode(
        1,
        'session-create:call-0:main',
        '[来自会话「上游规划」(creator)]\n\n请接手今天的发布前检查。第二句不进入首句预览。\n\n[回报方式：完成后用 session_send 把结果发给「上游规划」(creator)。发完即结束，不要等待或轮询。]',
      ),
      // seq 3: outbound fork (using call.argsRaw)
      {
        kind: 'tool-call',
        data: {
          root: makeToolResult(
            'session_create',
            3,
            { sessionId: 'review', title: '旧评审名', forkedFrom: 'main', delivered: true, status: 'accepted' },
            { call: { name: 'session_create', argsRaw: JSON.stringify({ message: '沿用刚才的上下文，评估 session_list 新增字段的影响。补充说明。' }) } },
          ),
        },
      },
      // seq 5: inbound message from a missing (deleted) session
      makeIncomingNode(
        5,
        'session-send:call-old:main',
        '[来自会话「已删除会话」(deleted-99a8)]\n\n提醒：发布前先跑一遍完整测试。',
      ),
      // seq 8: outbound create (using PartialArguments-like `textPrefix` + `value`)
      {
        kind: 'tool-call',
        data: {
          root: makeToolResult(
            'session_create',
            8,
            { sessionId: 'docs', title: '文档整理', delivered: true, status: 'accepted' },
            {
              args: {
                textPrefix: key => key === 'message' ? '把 README 中的安装步骤更新为最新写法，并同步中英文两份。' : undefined,
                value: key => key === 'reply' ? false : undefined,
              },
            },
          ),
        },
      },
      // seq 10: outbound send to `migrate` with `reply: true` (nested inside PTC subCalls)
      {
        kind: 'tool-call',
        data: {
          root: makeToolResult('run_code', 11, {}, {
            subCalls: [
              makeToolResult(
                'session_send',
                10,
                { sessionId: 'migrate', title: '迁移脚本', accepted: true, status: 'accepted' },
                {
                  args: {
                    text: key => key === 'message' ? '请在 staging 上执行 db/migrate_v3.sql，完成后回报耗时。' : undefined,
                    value: key => key === 'reply' ? true : undefined,
                  },
                },
              ),
            ],
          }),
        },
      },
      // Failed / unknown sends must be excluded
      {
        kind: 'tool-call',
        data: {
          root: makeToolResult('session_send', 12, { sessionId: 'docs', accepted: true }, { isError: true }),
        },
      },
      {
        kind: 'tool-call',
        data: {
          root: makeToolResult('session_send', 13, { sessionId: 'docs', accepted: true, status: 'unknown' }),
        },
      },
      // seq 15: inbound steering from `archived-peer` (never sent to before -> no reply badge)
      makeIncomingNode(
        15,
        'session-send:call-steer:main',
        '[来自会话「已归档会话」(archived-peer)]\n\n插话同步一下最新的发版时间。',
        { kind: 'steering' },
      ),
      // seq 20: inbound reply from `migrate` (after outbound seq 10 -> recognized as reply!)
      makeIncomingNode(
        20,
        'session-send:call-reply:main',
        '[来自会话「迁移脚本」(migrate)]\n\n迁移已完成：耗时 42s，失败行数 0。',
        { time: NOW - 15_000 },
      ),
      // seq 22: legacy session-handoff node
      makeIncomingNode(
        22,
        'ignored',
        '旧格式直达消息正文。',
        { source: { kind: 'session-handoff', senderSessionId: 'review', senderTitle: '接口评审' }, time: NOW - 5_000 },
      ),
    ],
  },
}

class StrictStore {
  constructor(read) {
    this.listeners = new Set()
    this._read = read
  }
  subscribe(listener) {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }
  getSnapshot() {
    return this._read()
  }
}

const strictChatStore = new StrictStore(() => chatSnapshot)
const strictSessionsStore = new StrictStore(() => sessionsSnapshot)
const strictWorkspacesStore = new StrictStore(() => workspacesSnapshot)
const strictLocaleStore = new StrictStore(() => ({ locale: currentLocale }))

let currentLocale = 'zh'
const root = new Context()
root.provide('slots', {
  inject: (_name, activate) => activate(),
  register: (spec, component) => { slots.set(`${spec.name}:${spec.key ?? spec.id ?? 'default'}`, { spec, component }) },
})
root.provide('uiConversation', {
  binding: () => ({
    target: () => strictChatStore,
  }),
})
root.provide('sessions', {
  list: strictSessionsStore,
  scope: sessionId => ({ sessionId }),
})
root.provide('conversation', { input: { for: () => ({ setDraft: () => {} }) } })
root.provide('remote', {})
root.provide('commandUi', { register: () => {} })
root.provide('inputTriggers', { registerSource: () => {} })
root.provide('sidebarRightTabs', {
  register: def => { tabDefinitions.push(def); return () => {} },
})
let commandTargetSessionId = 'main'
root.provide('sidebarRight', {
  openTab: (kind, opts) => { openedTabs.push({ kind, opts }) },
  commandTarget: () => commandTargetSessionId ? { sessionId: commandTargetSessionId } : undefined,
  openTabFromTarget: (kind, target) => { openedTabs.push({ kind, target }) },
})
root.provide('shortcuts', {
  register: cmd => { shortcutCommands.push(cmd); return () => {} },
})

root.plugin(client)
await tick()

// Even before optional `locale`, `workspaces`, and `uiWorkspace` are provided,
// registration and slot injection must succeed without Cordis `without inject` errors.
assert.equal(tabDefinitions.length, 1)
const tabDef = tabDefinitions[0]
assert.equal(tabDef.id, '@laoyuehanni/dsh-session-tools')
assert.equal(tabDef.kind, 'session-messages')
assert.equal(tabDef.priority, 'extension')
assert.equal(tabDef.title('sidebar://session-messages'), 'Session messages')
assert.equal(tabDef.guide.length, 1)
assert.equal(tabDef.guide[0].title(), 'Session messages')
assert.equal(typeof tabDef.guide[0].icon, 'function')

const bodySlot = slots.get('sidebar.right.pane.tab:@laoyuehanni/dsh-session-tools')
const titleSlot = slots.get('sidebar.right.pane.tab.title:@laoyuehanni/dsh-session-tools')
assert.ok(bodySlot, 'tab body slot registered')
assert.ok(titleSlot, 'tab title slot registered')
assert.equal(bodySlot.spec.locale, 'session-tools-client')
assert.equal(titleSlot.spec.locale, 'session-tools-client')
// Injecting before optional services are provided must not throw
const preOptionalInjected = bodySlot.spec.inject('main')
assert.equal(preOptionalInjected.openSession, undefined)
assert.equal(preOptionalInjected.workspacesList, undefined)

// Now provide optional `locale`, `workspaces`, and `uiWorkspace`
root.provide('locale', {
  register: (_ns, messages) => { dictionaries = messages },
  bind: () => key => dictionaries[currentLocale][key],
  subscribe(listener) { return strictLocaleStore.subscribe(listener) },
  getSnapshot() { return strictLocaleStore.getSnapshot() },
})
root.provide('workspaces', {
  list: strictWorkspacesStore,
})
root.provide('uiWorkspace', { openSession: id => openedSessions.push(id) })
await tick()

// Locale switches immediately update definition & guide labels
assert.equal(tabDef.title('sidebar://session-messages'), '会话消息')
assert.equal(tabDef.guide[0].title(), '会话消息')
currentLocale = 'en'
assert.equal(tabDef.title('sidebar://session-messages'), 'Session messages')
assert.equal(tabDef.guide[0].title(), 'Session messages')
currentLocale = 'zh'

// Shortcut command obeys hideInPresets and opens tab via openTabFromTarget
assert.equal(shortcutCommands.length, 1)
const cmd = shortcutCommands[0]
assert.equal(cmd.id, 'session-tools.messages')
assert.deepEqual(Object.keys(cmd.defaults), [])
commandTargetSessionId = 'chat-main'
assert.equal(cmd.resolve({ target: null }).status, 'blocked')
commandTargetSessionId = 'main'
const handled = cmd.resolve({ target: null })
assert.equal(handled.status, 'handled')
handled.run()
assert.equal(openedTabs.length, 1)
assert.equal(openedTabs[0].kind, 'session-messages')
assert.equal(openedTabs[0].target.sessionId, 'main')

// Tab title component renders the plugin's own SVG icon (matching icon.svg geometry) + localized title
resetHooks()
const zhTitleTree = renderWithHooks(titleSlot.component, { t: translate('zh') })
const titleSvgs = findAll(zhTitleTree, el => el.type === 'svg')
assert.equal(titleSvgs.length, 1)
assert.equal(titleSvgs[0].props.viewBox, '0 0 36 36')
assert.equal(titleSvgs[0].props['data-dsh-session-tools-icon'], '')
assert.ok(iconSvg.includes('M10.1 8.2H19.4'), 'icon.svg path matches')
assert.equal(textContent(zhTitleTree), '会话消息')

resetHooks()
const enTitleTree = renderWithHooks(titleSlot.component, { t: translate('en') })
assert.equal(textContent(enTitleTree), 'Session messages')

// ---------------------------------------------------------------------------
// 3. Collection, ordering, badges, missing/archived peers, live updates
// ---------------------------------------------------------------------------
const tZh = translate('zh')
const tEn = translate('en')

const items = collectSessionMessages(
  chatSnapshot,
  { getSnapshot: () => sessionsSnapshot },
  { getSnapshot: () => workspacesSnapshot },
  id => openedSessions.push(id),
  tZh,
)

// Expected seq descending order: 22 (legacy in review, reply because seq 3 sent to review),
// 20 (in migrate, reply because seq 10 sent to migrate),
// 15 (in archived-peer steering, no badge),
// 10 (out migrate, nested subCall),
// 8 (out docs, created),
// 5 (in deleted-99a8, missing),
// 3 (out review, forked),
// 1 (in creator, createdBy).
assert.deepEqual(items.map(i => i.seq), [22, 20, 15, 10, 8, 5, 3, 1])

// seq 22: legacy session-handoff from `review` (after outbound fork seq 3) -> reply
assert.equal(items[0].direction, 'in')
assert.equal(items[0].peerSessionId, 'review')
assert.equal(items[0].peerTitle, '接口评审')
assert.equal(items[0].badge, 'reply')
assert.equal(items[0].preview, '旧格式直达消息正文。')

// seq 20: reply from `migrate`, currently running
assert.equal(items[1].direction, 'in')
assert.equal(items[1].peerSessionId, 'migrate')
assert.equal(items[1].peerTitle, '迁移脚本')
assert.equal(items[1].peerStatus, 'running')
assert.equal(items[1].badge, 'reply')
assert.equal(items[1].navigable, true)
assert.equal(items[1].preview, '迁移已完成：耗时 42s，失败行数 0。')

// seq 15: steering message from archived peer (non-navigable until restored in DSH Web)
assert.equal(items[2].direction, 'in')
assert.equal(items[2].peerSessionId, 'archived-peer')
assert.equal(items[2].peerStatus, 'archived')
assert.equal(items[2].steered, true)
assert.equal(items[2].badge, null)
assert.equal(items[2].navigable, false)

// seq 10: outbound send with reply: true
assert.equal(items[3].direction, 'out')
assert.equal(items[3].peerSessionId, 'migrate')
assert.equal(items[3].badge, null)
assert.equal(items[3].replyRequested, true)
assert.equal(items[3].preview, '请在 staging 上执行 db/migrate_v3.sql，完成后回报耗时。')

// seq 8: outbound create
assert.equal(items[4].direction, 'out')
assert.equal(items[4].peerSessionId, 'docs')
assert.equal(items[4].badge, 'created')
assert.equal(items[4].preview, '把 README 中的安装步骤更新为最新写法，并同步中英文两份。')

// seq 5: missing peer shows raw sessionId and is not navigable
assert.equal(items[5].direction, 'in')
assert.equal(items[5].peerSessionId, 'deleted-99a8')
assert.equal(items[5].peerTitle, 'deleted-99a8')
assert.equal(items[5].fallbackTitle, '已删除会话')
assert.equal(items[5].peerStatus, 'missing')
assert.equal(items[5].navigable, false)
assert.equal(items[5].preview, '提醒：发布前先跑一遍完整测试。')

// seq 3: outbound fork uses live title ('接口评审' overrides stale receipt title '旧评审名')
assert.equal(items[6].direction, 'out')
assert.equal(items[6].peerTitle, '接口评审')
assert.equal(items[6].badge, 'forked')
assert.equal(items[6].forkedFrom, 'main')
assert.equal(items[6].preview, '沿用刚才的上下文，评估 session_list 新增字段的影响。')

// seq 1: session created by `creator`, reply footer stripped, only first sentence kept
assert.equal(items[7].direction, 'in')
assert.equal(items[7].peerSessionId, 'creator')
assert.equal(items[7].badge, 'createdBy')
assert.equal(items[7].replyRequested, true)
assert.equal(items[7].preview, '请接手今天的发布前检查。')

// ---------------------------------------------------------------------------
// 4. Filtering & counts
// ---------------------------------------------------------------------------
const allFiltered = filterSessionMessages(items, 'all')
assert.deepEqual(allFiltered.counts, { all: 8, out: 3, in: 5 })
assert.equal(allFiltered.shown.length, 8)

const outFiltered = filterSessionMessages(items, 'out')
assert.equal(outFiltered.shown.length, 3)
assert.ok(outFiltered.shown.every(i => i.direction === 'out'))

const inFiltered = filterSessionMessages(items, 'in')
assert.equal(inFiltered.shown.length, 5)
assert.ok(inFiltered.shown.every(i => i.direction === 'in'))

// ---------------------------------------------------------------------------
// 5. Multi-byte safe preview truncation & envelope parsing
// ---------------------------------------------------------------------------
{
  const parsed = parseIncomingEnvelope('[来自会话「研发 (v2)」(sess-42)]\n\n\n第一句！第二句。\n\n[回报方式：完成后用 session_send 发回。]')
  assert.equal(parsed.senderTitle, '研发 (v2)')
  assert.equal(parsed.senderId, 'sess-42')
  assert.equal(parsed.replyRequested, true)
  assert.equal(extractMessagePreview(parsed.body), '第一句！')

  // Surrogate pair emojis (2 UTF-16 code units each) must truncate to 119 emojis + '…' = 120 graphemes
  const rockets = '🚀'.repeat(130)
  const truncatedRockets = truncateByChars(rockets, 120)
  assert.equal(Array.from(truncatedRockets).length, 120)
  assert.ok(truncatedRockets.endsWith('…'))
  assert.doesNotMatch(truncatedRockets, /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/)

  // ZWJ family emojis must not be torn apart
  const families = '👨‍👩‍👧‍👦'.repeat(25)
  const truncatedFamilies = truncateByChars(families, 10)
  const graphemeCount = Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(truncatedFamilies)).length
  assert.equal(graphemeCount, 10)
  assert.ok(truncatedFamilies.endsWith('…'))

  // CJK truncation
  const longCjk = '测'.repeat(150)
  assert.equal(extractMessagePreview(longCjk), `${'测'.repeat(119)}…`)
}

// ---------------------------------------------------------------------------
// 6. Relative time formatting (zh + en)
// ---------------------------------------------------------------------------
assert.equal(formatMessageRelativeTime(NOW - 10_000, tZh, NOW), '刚刚')
assert.equal(formatMessageRelativeTime(NOW - 3 * 60_000, tZh, NOW), '3 分钟前')
assert.equal(formatMessageRelativeTime(NOW - 2 * 3_600_000, tZh, NOW), '2 小时前')
assert.equal(formatMessageRelativeTime(NOW - 25 * 3_600_000, tZh, NOW), '昨天')
assert.equal(formatMessageRelativeTime(NOW - 5 * 86_400_000, tZh, NOW), '5 天前')
assert.match(formatMessageRelativeTime(NOW - 45 * 86_400_000, tZh, NOW), /^\d{4}-\d{2}-\d{2}$/)
assert.equal(formatMessageRelativeTime(NOW - 3 * 60_000, tEn, NOW), '3m ago')
assert.equal(formatMessageRelativeTime(NOW - 25 * 3_600_000, tEn, NOW), 'Yesterday')
assert.equal(formatMessageRelativeTime(null, tZh, NOW), '')

// ---------------------------------------------------------------------------
// 7. Rendered body UI: click navigation, missing row non-clickable, filter click,
//    live status flip, and empty state with plugin's own SVG icon
// ---------------------------------------------------------------------------
{
  const bodyInjected = bodySlot.spec.inject('main')
  resetHooks()
  const tree = renderWithHooks(bodySlot.component, { ...bodyInjected, t: tZh })

  // Filter buttons show counts (全部 8, 发出 3, 收到 5)
  const filterBtns = findAll(tree, el => el.type === 'button' && el.props['data-dsh-sm-filter'])
  assert.equal(filterBtns.length, 3)
  assert.equal(textContent(filterBtns[0]), '全部8')
  assert.equal(textContent(filterBtns[1]), '发出3')
  assert.equal(textContent(filterBtns[2]), '收到5')
  assert.equal(filterBtns[0].props['aria-pressed'], true)

  // Navigable rows are buttons; missing and archived peer rows are non-clickable disabled divs
  const rowButtons = findAll(tree, el => el.type === 'button' && el.props['data-dsh-sm-row'] === '')
  const disabledRows = findAll(tree, el => el.type === 'div' && el.props['data-dsh-sm-row'] === '' && el.props['aria-disabled'] === 'true')
  const missingRows = findAll(tree, el => el.type === 'div' && el.props['data-dsh-sm-missing'] === 'true')
  assert.equal(rowButtons.length, 6)
  assert.equal(disabledRows.length, 2)
  assert.equal(missingRows.length, 1)
  assert.equal(missingRows[0].props['aria-disabled'], 'true')
  assert.equal(missingRows[0].props.onClick, undefined)
  assert.ok(textContent(missingRows[0]).includes('deleted-99a8'))

  // Clicking a navigable row opens the peer session
  const beforeClicks = openedSessions.length
  rowButtons[1].props.onClick()
  assert.equal(openedSessions.length, beforeClicks + 1)
  assert.equal(openedSessions.at(-1), 'migrate')

  // Clicking "发出" filter narrows rendered list to 3 outbound rows
  filterBtns[1].props.onClick()
  const outTree = renderWithHooks(bodySlot.component, { ...bodyInjected, t: tZh })
  const outButtons = findAll(outTree, el => el.type === 'button' && el.props['data-dsh-sm-row'] === '')
  assert.equal(outButtons.length, 3)
  assert.ok(outButtons.every(btn => btn.props['data-dsh-sm-direction'] === 'out'))

  // Live status & title update in sessionsSnapshot is reflected immediately
  sessionsSnapshot = {
    ...sessionsSnapshot,
    byId: {
      ...sessionsSnapshot.byId,
      migrate: { ...sessionsSnapshot.byId.migrate, title: '迁移脚本（已完成）', running: false },
    },
  }
  const updatedTree = renderWithHooks(bodySlot.component, { ...bodyInjected, t: tZh })
  const migrateRow = findAll(updatedTree, el => el.type === 'button' && el.props['data-dsh-sm-peer'] === 'migrate')[0]
  assert.ok(migrateRow)
  assert.ok(textContent(migrateRow).includes('迁移脚本（已完成）'))
  const migrateDot = findAll(migrateRow, el => el.props && 'data-dsh-sm-dot' in el.props)[0]
  assert.equal(migrateDot.props['data-dsh-sm-dot'], 'idle')

  // Empty state renders the plugin's own SVG icon and empty copy
  const savedChat = chatSnapshot
  chatSnapshot = { nodes: { values: () => [] } }
  resetHooks()
  const titleWithEmpty = renderWithHooks(titleSlot.component, { t: tZh })
  const emptyTree = renderWithHooks(bodySlot.component, { ...bodyInjected, t: tZh })
  const emptyIcons = findAll(emptyTree, el => el.type === 'svg' && el.props['data-dsh-session-tools-icon'] === '')
  assert.equal(emptyIcons.length, 1)
  assert.ok(textContent(emptyTree).includes('本会话还没有发出或收到会话消息'))
  // Multiple icons rendered together must carry distinct linearGradient ids
  const titleGradients = findAll(titleWithEmpty, el => el.type === 'linearGradient').map(el => el.props.id)
  const emptyGradients = findAll(emptyTree, el => el.type === 'linearGradient').map(el => el.props.id)
  assert.equal(titleGradients.length, 2)
  assert.equal(emptyGradients.length, 2)
  assert.notEqual(titleGradients[0], emptyGradients[0])

  // Filtered-empty state shows plugin icon and "Show all" recovery button
  chatSnapshot = {
    nodes: {
      values: () => [
        {
          kind: 'tool-call',
          data: {
            root: makeToolResult('session_send', 1, { sessionId: 'docs', accepted: true }, { args: { message: '仅有一条发出' } }),
          },
        },
      ],
    },
  }
  resetHooks()
  const onlyOutTree = renderWithHooks(bodySlot.component, { ...bodyInjected, t: tZh })
  const inFilterBtn = findAll(onlyOutTree, el => el.type === 'button' && el.props['data-dsh-sm-filter'] === 'in')[0]
  inFilterBtn.props.onClick()
  const filteredEmptyTree = renderWithHooks(bodySlot.component, { ...bodyInjected, t: tZh })
  assert.equal(findAll(filteredEmptyTree, el => el.type === 'svg' && el.props['data-dsh-session-tools-icon'] === '').length, 1)
  assert.ok(textContent(filteredEmptyTree).includes('本会话还没有收到会话消息'))
  const showAllBtn = findAll(filteredEmptyTree, el => el.type === 'button' && el.props['data-dsh-sm-action'] === 'show-all')[0]
  assert.ok(showAllBtn)
  showAllBtn.props.onClick()
  const restoredAllTree = renderWithHooks(bodySlot.component, { ...bodyInjected, t: tZh })
  assert.equal(findAll(restoredAllTree, el => el.type === 'button' && el.props['data-dsh-sm-row'] === '').length, 1)

  // Long list (> 100 rows) paginates initially and expands on "Load more"
  chatSnapshot = {
    nodes: {
      values: () => Array.from({ length: 120 }, (_, i) => ({
        kind: 'tool-call',
        data: {
          root: makeToolResult('session_send', i + 1, { sessionId: 'docs', accepted: true }, { args: { message: `第 ${i + 1} 条消息` } }),
        },
      })),
    },
  }
  resetHooks()
  const pagedTree = renderWithHooks(bodySlot.component, { ...bodyInjected, t: tZh })
  assert.equal(findAll(pagedTree, el => el.type === 'button' && el.props['data-dsh-sm-row'] === '').length, 100)
  const loadMoreBtn = findAll(pagedTree, el => el.type === 'button' && el.props['data-dsh-sm-action'] === 'load-more')[0]
  assert.ok(loadMoreBtn)
  assert.ok(textContent(loadMoreBtn).includes('20'))
  loadMoreBtn.props.onClick()
  const expandedTree = renderWithHooks(bodySlot.component, { ...bodyInjected, t: tZh })
  assert.equal(findAll(expandedTree, el => el.type === 'button' && el.props['data-dsh-sm-row'] === '').length, 120)

  chatSnapshot = savedChat
}

// Verify stylesheet inside built bundle relies on DSH theme tokens (`--dsw-alias-*`)
assert.match(entry, /--dsw-alias-label-primary/)
assert.match(entry, /--dsw-alias-state-business-primary/)
assert.match(entry, /--dsw-alias-state-success-primary/)
assert.match(entry, /--dsw-alias-state-warn-primary/)
assert.match(entry, /--dsw-alias-interactive-bg-hover/)

// ---------------------------------------------------------------------------
// 8. Locale HMR / reload lifecycle: unregister() must actually run on dispose
//    so a subsequent activation never throws duplicate-locale and never gets
//    stuck on the English fallback.
// ---------------------------------------------------------------------------
{
  const localeNamespaces = new Map()
  let activeLang = 'zh'
  const strictLocaleService = {
    register(ns, dicts) {
      let existing = localeNamespaces.get(ns)
      if (!existing) {
        existing = new Map()
        localeNamespaces.set(ns, existing)
      }
      for (const lang of Object.keys(dicts)) {
        if (existing.has(lang)) {
          throw new Error(`locale namespace "${ns}" already has locale "${lang}"`)
        }
      }
      for (const [lang, entries] of Object.entries(dicts)) existing.set(lang, entries)
      return () => {
        for (const lang of Object.keys(dicts)) existing.delete(lang)
      }
    },
    bind(ns) {
      return (key, params) => {
        const template = localeNamespaces.get(ns)?.get(activeLang)?.[key]
          ?? localeNamespaces.get(ns)?.get('en')?.[key]
          ?? key
        if (!params) return template
        return template.replace(/\{(\w+)\}/g, (token, name) => (name in params ? String(params[name]) : token))
      }
    },
    subscribe: () => () => {},
    getSnapshot: () => ({ locale: activeLang }),
  }

  const reloadRoot = new Context()
  const reloadTabs = []
  reloadRoot.provide('locale', strictLocaleService)
  reloadRoot.provide('slots', {
    inject: (_name, activate) => activate(),
    register: () => () => {},
  })
  reloadRoot.provide('uiConversation', {
    binding: () => ({ target: () => strictChatStore }),
  })
  reloadRoot.provide('sessions', {
    list: strictSessionsStore,
    scope: sessionId => ({ sessionId }),
  })
  reloadRoot.provide('workspaces', { list: strictWorkspacesStore })
  reloadRoot.provide('conversation', { input: { for: () => ({ setDraft: () => {} }) } })
  reloadRoot.provide('remote', {})
  reloadRoot.provide('commandUi', { register: () => () => {} })
  reloadRoot.provide('inputTriggers', { registerSource: () => () => {} })
  reloadRoot.provide('sidebarRightTabs', {
    register: def => {
      reloadTabs.push(def)
      return () => {
        const idx = reloadTabs.indexOf(def)
        if (idx >= 0) reloadTabs.splice(idx, 1)
      }
    },
  })

  const firstFork = reloadRoot.plugin(client)
  await tick()
  assert.equal(reloadTabs.length, 1)
  assert.equal(reloadTabs[0].title('sidebar://session-messages'), '会话消息')

  // Simulate client plugin reload (HMR / config reload): dispose then re-apply
  await firstFork.dispose()
  assert.equal(localeNamespaces.get('session-tools-client').size, 0, 'dispose must call locale unregister()')
  assert.equal(reloadTabs.length, 0)

  const secondFork = reloadRoot.plugin(client)
  await tick()
  assert.equal(reloadTabs.length, 1)
  assert.equal(reloadTabs[0].title('sidebar://session-messages'), '会话消息', 'reloaded activation must stay localized')
  assert.equal(reloadTabs[0].guide[0].title(), '会话消息')

  activeLang = 'en'
  assert.equal(reloadTabs[0].guide[0].title(), 'Session messages')
  activeLang = 'zh'
  assert.equal(reloadTabs[0].guide[0].title(), '会话消息')

  await secondFork.dispose()
}

// ---------------------------------------------------------------------------
// 9. Better Sidebar dual-host adapter:
//    - Prefers `betterSidebar.registerTab` over native `sidebarRightTabs` (strictly mutually exclusive).
//    - Refreshes `betterSidebar` registration once when `locale` arrives late (cold-start race).
//    - Renders full localized SessionMessagesBody via `betterSidebar` component props.
//    - Routes shortcut command through `betterSidebar.openTab`.
//    - Switches cleanly when `betterSidebar` mounts late and falls back to native when it unloads.
// ---------------------------------------------------------------------------
{
  const bsRoot = new Context()
  const bsRegisteredTabs = new Map()
  const bsRegisterHistory = []
  const bsOpenedTabs = []
  const nativeTabSet = new Set()
  const nativeSlotMap = new Map()
  const bsShortcutMap = new Map()
  const bsOpenedSessions = []
  let bsLocaleLang = 'zh'
  let bsLocaleDicts

  const betterSidebarService = {
    registerTab(spec) {
      if (bsRegisteredTabs.has(spec.id)) {
        throw new Error(`duplicate betterSidebar tab ${spec.id}`)
      }
      bsRegisteredTabs.set(spec.id, spec)
      bsRegisterHistory.push({ id: spec.id, titleAtRegister: typeof spec.title === 'function' ? spec.title() : spec.title })
      return () => {
        if (bsRegisteredTabs.get(spec.id) === spec) bsRegisteredTabs.delete(spec.id)
      }
    },
    openTab(seed, scope) {
      bsOpenedTabs.push({ seed, scope })
    },
  }

  bsRoot.provide('slots', {
    inject: (_name, activate) => activate(),
    register: (spec, component) => {
      const key = `${spec.name}:${spec.key ?? spec.id ?? 'default'}`
      nativeSlotMap.set(key, { spec, component })
      return () => { nativeSlotMap.delete(key) }
    },
  })
  bsRoot.provide('uiConversation', {
    binding: () => ({ target: () => strictChatStore }),
  })
  bsRoot.provide('sessions', {
    list: strictSessionsStore,
    scope: sessionId => ({ sessionId }),
  })
  bsRoot.provide('workspaces', { list: strictWorkspacesStore })
  bsRoot.provide('uiWorkspace', { openSession: id => bsOpenedSessions.push(id) })
  bsRoot.provide('conversation', { input: { for: () => ({ setDraft: () => {} }) } })
  bsRoot.provide('remote', {})
  bsRoot.provide('commandUi', { register: () => () => {} })
  bsRoot.provide('inputTriggers', { registerSource: () => () => {} })
  bsRoot.provide('sidebarRightTabs', {
    register: def => {
      nativeTabSet.add(def)
      return () => { nativeTabSet.delete(def) }
    },
  })
  bsRoot.provide('sidebarRight', {
    openTab: () => {},
    commandTarget: () => ({ sessionId: 'main' }),
    openTabFromTarget: () => {},
  })
  bsRoot.provide('shortcuts', {
    register: cmd => {
      bsShortcutMap.set(cmd.id, cmd)
      return () => { bsShortcutMap.delete(cmd.id) }
    },
  })

  // Start without betterSidebar and without locale -> native host activates first
  const pluginFork = bsRoot.plugin(client)
  await tick()
  assert.equal(nativeTabSet.size, 1, 'native sidebarRightTabs activates when betterSidebar is absent')
  assert.equal(nativeSlotMap.has('sidebar.right.pane.tab:@laoyuehanni/dsh-session-tools'), true)
  assert.equal(bsRegisteredTabs.size, 0)

  // Provide betterSidebar dynamically -> native must tear down and betterSidebar must take over
  const bsProviderFork = bsRoot.plugin(ctx => {
    ctx.provide('betterSidebar', betterSidebarService)
  })
  await tick()
  assert.equal(nativeTabSet.size, 0, 'native tab must be torn down when betterSidebar activates')
  assert.equal(nativeSlotMap.has('sidebar.right.pane.tab:@laoyuehanni/dsh-session-tools'), false)
  assert.equal(nativeSlotMap.has('sidebar.right.pane.tab.title:@laoyuehanni/dsh-session-tools'), false)
  assert.equal(bsRegisteredTabs.size, 1)

  const initialDescriptor = bsRegisteredTabs.get('dsh-session-tools:messages')
  assert.ok(initialDescriptor, 'registered under stable dsh-session-tools:messages id')
  assert.equal(initialDescriptor.nativeKind, 'session-messages')
  assert.equal(initialDescriptor.single, true)
  assert.equal(initialDescriptor.order, 40)
  assert.equal(initialDescriptor.title(), 'Session messages')

  // Now provide `locale` late -> betterSidebar registration refreshes once so NativeGuide repaints in Chinese
  bsRoot.provide('locale', {
    register: (_ns, dicts) => {
      bsLocaleDicts = dicts
      return () => { bsLocaleDicts = undefined }
    },
    bind: () => (key, params) => {
      const template = bsLocaleDicts?.[bsLocaleLang]?.[key] ?? bsLocaleDicts?.en?.[key] ?? key
      if (!params) return template
      return template.replace(/\{(\w+)\}/g, (token, name) => (name in params ? String(params[name]) : token))
    },
    subscribe: () => () => {},
    getSnapshot: () => ({ locale: bsLocaleLang }),
  })
  await tick()
  assert.equal(bsRegisterHistory.length, 2, 'late locale arrival triggers a one-shot betterSidebar refresh')
  assert.equal(bsRegisterHistory[1].titleAtRegister, '会话消息')

  const descriptor = bsRegisteredTabs.get('dsh-session-tools:messages')
  assert.equal(descriptor.title(), '会话消息')
  assert.equal(descriptor.description(), '集中查看本会话发出与收到的跨会话消息')
  const iconEl = descriptor.icon(16)
  resetHooks()
  const iconSvgs = findAll(iconEl, el => el.type === 'svg' && el.props['data-dsh-session-tools-icon'] === '')
  assert.equal(iconSvgs.length, 1)

  // Render the betterSidebar tab component with scope.sessionId
  resetHooks()
  const bsTree = renderWithHooks(descriptor.component, {
    scope: { sessionId: 'main' },
    visible: true,
  })
  const bsFilters = findAll(bsTree, el => el.type === 'button' && el.props['data-dsh-sm-filter'])
  assert.equal(bsFilters.length, 3)
  assert.equal(textContent(bsFilters[0]), '全部8')
  const bsRows = findAll(bsTree, el => el.type === 'button' && el.props['data-dsh-sm-row'] === '')
  assert.equal(bsRows.length, 6)
  bsRows[1].props.onClick()
  assert.equal(bsOpenedSessions.at(-1), 'migrate')

  // Shortcut routes through betterSidebar.openTab when betterSidebar is active
  const bsCmd = bsShortcutMap.get('session-tools.messages')
  assert.ok(bsCmd)
  const resolved = bsCmd.resolve({ target: null })
  assert.equal(resolved.status, 'handled')
  resolved.run()
  assert.equal(bsOpenedTabs.length, 1)
  assert.equal(bsOpenedTabs[0].seed.type, 'dsh-session-tools:messages')
  assert.equal(bsOpenedTabs[0].scope.sessionId, 'main')

  // Unload betterSidebar -> native host automatically restores
  await bsProviderFork.dispose()
  await tick()
  assert.equal(bsRegisteredTabs.size, 0)
  assert.equal(nativeTabSet.size, 1, 'native sidebarRightTabs must restore when betterSidebar unloads')
  assert.equal(nativeSlotMap.has('sidebar.right.pane.tab:@laoyuehanni/dsh-session-tools'), true)

  await pluginFork.dispose()
}

console.log('sidebar messages: all assertions passed')
