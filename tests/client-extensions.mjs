/**
 * Behavioural tests for DSH 0.3.0-rc.5 browser extensions bundled into lib/client.js:
 * 1. Workspace grouping & running badge in `/session-msg` popupSelect options.
 * 2. Inline target-session chip in sent user bubbles (`uiConversation.userText` + `conversation.user.text.node`).
 * 3. Sidebar Session context menu (`contextMenus` on `target: 'session'`).
 * 4. Selection-bar forward action (`conversation.chat.selection-actions`) quoting text and opening the picker.
 * 5. Right-hand Session panel activity tracker (`sessionPanelActivities`) aggregating outbound handoffs.
 * 6. Forked-session receipt copy on turn-tail handoff cards.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { Context } from '@deepseek-ai/cordis'
import React from 'react'
import * as jsxRuntime from 'react/jsx-runtime'

const entry = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
const react = { ...React, useSyncExternalStore: (_subscribe, getSnapshot) => getSnapshot() }
const modules = { react, 'react/jsx-runtime': jsxRuntime }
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
  console,
})

const tick = () => new Promise(resolve => setTimeout(resolve, 0))
/** Normalize VM-realm arrays/objects into the host realm for strict deepEqual assertions. */
const plain = value => JSON.parse(JSON.stringify(value))

let dictionaries
const translate = locale => (key, params = {}) =>
  dictionaries[locale][key].replace(/\{(\w+)\}/g, (token, name) => params[name] ?? token)

const slots = new Map()
const userTextRules = []
const contextMenus = []
const panelActivities = []
const openedSessions = []
const insertedRefs = []
const insertedQuotes = []
const openedPopups = []
let focusCount = 0
let registeredCommand

const listListeners = new Set()
const workspaceListeners = new Set()
const chatListeners = new Set()
const localeListeners = new Set()

let sessionsSnapshot = {
  phase: 'ready',
  ids: ['main', 'peer-same', 'peer-other', 'peer-free', 'archived-peer', 'chat-main', 'side-1', 'sub-1', 'blank-1'],
  byId: {
    main: { id: 'main', title: '当前主会话', blank: false, running: false, retainedBy: { mainView: 1 }, updatedAt: 1000, projectionValues: { agentPreset: 'standard' } },
    'peer-same': { id: 'peer-same', title: '同工作区会话', blank: false, running: true, cwd: '/work/alpha', updatedAt: 2000 },
    'peer-other': { id: 'peer-other', title: '其他工作区会话', blank: false, running: false, cwd: '/work/beta', updatedAt: 1500 },
    'peer-free': { id: 'peer-free', title: '无工作区会话', blank: false, running: false, updatedAt: 1200 },
    'archived-peer': { id: 'archived-peer', title: '已归档会话', blank: false, running: false, updatedAt: 900 },
    'chat-main': { id: 'chat-main', title: '聊天会话', blank: false, running: false, projectionValues: { agentPreset: 'chat' }, updatedAt: 800 },
    'side-1': { id: 'side-1', title: '侧边对话', blank: false, origin: 'side', updatedAt: 700 },
    'sub-1': { id: 'sub-1', title: '子代理', blank: false, origin: 'subagent', updatedAt: 600 },
    'blank-1': { id: 'blank-1', displayTitle: '空白会话', blank: true, updatedAt: 500 },
  },
}

let workspacesSnapshot = {
  phase: 'ready',
  archivedSessionIds: ['archived-peer'],
  items: [
    { workspaceId: 'ws-alpha', title: 'Alpha 项目', path: '/work/alpha', sessionIds: ['main', 'peer-same'] },
    { workspaceId: 'ws-beta', title: 'Beta 项目', path: '/work/beta', sessionIds: ['peer-other'] },
  ],
}

function makeToolResult(name, seq, payload) {
  return {
    kind: 'tool-result',
    name,
    seq,
    callId: `${name}-${seq}`,
    isError: false,
    subCalls: [],
    content: [{ type: 'text', text: JSON.stringify(payload) }],
  }
}

let chatSnapshot = {
  nodes: new Map([
    ['n1', { kind: 'tool-call', data: { root: makeToolResult('session_send', 2, { sessionId: 'peer-same', title: '旧标题', accepted: true }) } }],
    ['n2', { kind: 'tool-call', data: { root: makeToolResult('session_send', 5, { sessionId: 'peer-same', title: '同工作区会话', accepted: true }) } }],
    ['n3', { kind: 'tool-call', data: { root: makeToolResult('session_create', 8, { sessionId: 'peer-other', title: '分叉目标', forkedFrom: 'main', delivered: true }) } }],
  ]),
  locations: { getTurn: () => ['n1', 'n2', 'n3'] },
}

const fakeInput = {
  state: { getSnapshot: () => ({ draft: 'hello', draftRev: 3, phase: 'idle' }) },
  insertReference: (chip, span) => { insertedRefs.push({ chip, span }); return true },
  insertQuote: text => { insertedQuotes.push(text); return true },
  setDraft: () => {},
  focus: () => { focusCount++ },
}

const sessionsService = {
  list: {
    getSnapshot: () => sessionsSnapshot,
    subscribe: listener => { listListeners.add(listener); return () => listListeners.delete(listener) },
  },
  scope: sessionId => ({ sessionId }),
}

const workspacesService = {
  list: {
    getSnapshot: () => workspacesSnapshot,
    subscribe: listener => { workspaceListeners.add(listener); return () => workspaceListeners.delete(listener) },
  },
}

const localeService = {
  register: (_ns, messages) => { dictionaries = messages },
  bind: () => key => dictionaries.zh[key],
  subscribe: listener => { localeListeners.add(listener); return () => localeListeners.delete(listener) },
  getSnapshot: () => ({ revision: 1 }),
}

// Mount through a real Cordis Context so any undeclared service access throws
// `cannot get property "<name>" without inject` just like in the live Web app.
const root = new Context()
root.provide('slots', {
  inject: (_name, activate) => activate(),
  register: (spec, component) => {
    slots.set(`${spec.name}:${spec.key ?? spec.id ?? 'default'}`, { spec, component })
  },
})
root.provide('uiConversation', {
  userText: { register: rule => { userTextRules.push(rule); return () => {} } },
  binding: () => ({
    target: () => ({
      getSnapshot: () => chatSnapshot,
      subscribe: listener => { chatListeners.add(listener); return () => chatListeners.delete(listener) },
    }),
  }),
})
root.provide('uiWorkspace', { openSession: id => openedSessions.push(id) })
root.provide('sessions', sessionsService)
root.provide('workspaces', workspacesService)
root.provide('conversation', { input: { for: () => fakeInput } })
root.provide('remote', {})
root.provide('commandUi', {
  register: spec => { registeredCommand = spec },
  popupFor: scope => ({
    open: (command, spec, context, segment) => {
      openedPopups.push({ scope, command, spec, context, segment })
    },
  }),
})
root.provide('inputTriggers', { registerSource: () => {} })
root.provide('contextMenus', {
  register: contribution => { contextMenus.push(contribution); return () => {} },
})
root.provide('sessionPanelActivities', {
  register: activity => { panelActivities.push(activity); return () => {} },
})

root.plugin(client)
await tick()

// Before `locale` is provided, optional extensions must not throw `without inject`
// and must fall back cleanly to English copy.
assert.equal(contextMenus.length, 1)
assert.equal(contextMenus[0].observe({ sessionId: 'peer-other', displayTitle: '其他工作区会话' }).length, 2)
assert.equal(panelActivities.length, 1)
assert.equal(panelActivities[0].title(), 'Session handoffs')
const preLocaleUnsub = panelActivities[0].observe('main').subscribe(() => {})
assert.equal(localeListeners.size, 0)
preLocaleUnsub()

// Late `locale` injection must update `host.t` dynamically and wire optional observers.
root.provide('locale', localeService)
await tick()
assert.equal(panelActivities[0].title(), '跨会话交接')
assert.equal(contextMenus[0].observe({ sessionId: 'peer-other', displayTitle: '其他工作区会话' }).length, 3)

// 1. `/session-msg` groups by Workspace (current first) and badges running Sessions.
assert.ok(registeredCommand)
const pickerRows = await registeredCommand.ui.options({ sessionId: 'main' }, new AbortController().signal)
assert.deepEqual(plain(pickerRows.map(row => row.id)), ['peer-same', 'peer-other', 'peer-free', 'chat-main'])
assert.deepEqual(plain(pickerRows[0].group), { name: 'current', label: '当前工作区 · Alpha 项目' })
assert.equal(pickerRows[0].badge, '运行中')
assert.deepEqual(plain(pickerRows[1].group), { name: 'ws:ws-beta', label: 'Beta 项目' })
assert.equal(pickerRows[1].badge, undefined)
assert.deepEqual(plain(pickerRows[2].group), { name: 'other', label: '其他会话' })

// 2. User-text rule and inline TargetSessionChip replace plain markers in sent bubbles.
assert.equal(userTextRules.length, 1)
const rule = userTextRules[0]
const text = '请看 [目标会话：peer-same] 和 [Target session: peer-other] 进展'
const firstHit = rule.match(text, 0)
assert.deepEqual(plain(firstHit), {
  id: 'session-tool-target',
  start: 3,
  end: 3 + '[目标会话：peer-same]'.length,
  data: { sessionId: 'peer-same' },
})
const secondHit = rule.match(text, firstHit.end)
assert.deepEqual(plain(secondHit), {
  id: 'session-tool-target',
  start: text.indexOf('[Target session: peer-other]'),
  end: text.indexOf('[Target session: peer-other]') + '[Target session: peer-other]'.length,
  data: { sessionId: 'peer-other' },
})
assert.equal(rule.match(text, secondHit.end), undefined)

const chipSlot = slots.get('conversation.user.text.node:session-tool-target')
assert.ok(chipSlot, 'inline user-text chip renderer registered')
const draftIconSlot = slots.get('conversation.input.reference.icon:session-tool-target')
assert.ok(draftIconSlot, 'DSH 0.4+ custom draft reference icon slot registered')
const draftIconEl = draftIconSlot.component({
  reference: 'peer-same',
  size: 14,
  className: 'composer-ref-icon',
  ...draftIconSlot.spec.inject('main'),
})
assert.equal(draftIconEl.type, 'svg')
assert.equal(draftIconEl.props.width, 14)
assert.equal(draftIconEl.props.height, 14)
assert.equal(draftIconEl.props.className, 'composer-ref-icon')
const chipInjected = chipSlot.spec.inject('main')
const interactiveChip = chipSlot.component({
  node: firstHit,
  raw: '[目标会话：peer-same]',
  interactive: true,
  ...chipInjected,
  t: translate('zh'),
})
assert.equal(interactiveChip.type, 'button')
assert.equal(interactiveChip.props['data-session-target-chip'], 'peer-same')
assert.equal(interactiveChip.props.children[1].props.children, '同工作区会话')
interactiveChip.props.onClick()
assert.deepEqual(openedSessions, ['peer-same'])

const staticChip = chipSlot.component({
  node: secondHit,
  raw: '[Target session: peer-other]',
  interactive: false,
  ...chipInjected,
  t: translate('en'),
})
assert.equal(staticChip.type, 'span')
assert.equal(staticChip.props.children[1].props.children, '其他工作区会话')

// 3. Sidebar context menu inserts target chip into active main Session's composer.
assert.equal(contextMenus.length, 1)
const menu = contextMenus[0]
assert.equal(menu.target, 'session')
assert.deepEqual(plain(menu.resolve({ sessionId: 'main', displayTitle: '当前主会话' })), [], 'self has no message action')
assert.deepEqual(plain(menu.resolve({ sessionId: 'archived-peer', displayTitle: '已归档会话' })), [], 'archived is excluded')
assert.deepEqual(plain(menu.resolve({ sessionId: 'side-1', displayTitle: '侧边对话' })), [], 'sidechat is excluded')
assert.deepEqual(plain(menu.resolve({ sessionId: 'sub-1', displayTitle: '子代理' })), [], 'subagent is excluded')
assert.deepEqual(plain(menu.resolve({ sessionId: 'blank-1', displayTitle: '空白会话' })), [], 'blank is excluded')

const peerMenu = menu.resolve({ sessionId: 'peer-other', displayTitle: '其他工作区会话' })
assert.equal(peerMenu.length, 1)
assert.equal(peerMenu[0].label, '向此会话发消息')
peerMenu[0].run()
await tick()
assert.equal(insertedRefs.length, 1)
assert.equal(insertedRefs[0].chip.ref, 'peer-other')
assert.equal(insertedRefs[0].chip.label, '其他工作区会话')

// Main Session in hidden preset suppresses the sidebar menu action too.
sessionsSnapshot = {
  ...sessionsSnapshot,
  byId: {
    ...sessionsSnapshot.byId,
    main: { ...sessionsSnapshot.byId.main, retainedBy: {} },
    'chat-main': { ...sessionsSnapshot.byId['chat-main'], retainedBy: { mainView: 1 } },
  },
}
assert.deepEqual(plain(menu.resolve({ sessionId: 'peer-other', displayTitle: '其他工作区会话' })), [])
sessionsSnapshot = {
  ...sessionsSnapshot,
  byId: {
    ...sessionsSnapshot.byId,
    main: { ...sessionsSnapshot.byId.main, retainedBy: { mainView: 1 } },
    'chat-main': { ...sessionsSnapshot.byId['chat-main'], retainedBy: {} },
  },
}

// 4. Selection-bar forward action quotes selection and opens the Session picker popup.
const selectionSlot = slots.get('conversation.chat.selection-actions:session-tools.send-selection')
assert.ok(selectionSlot, 'selection-actions slot registered')
const selectionInjected = selectionSlot.spec.inject('main')
let cleared = 0
let dismissed = 0
const hiddenSelection = selectionSlot.component({
  sessionId: 'chat-main',
  readText: () => 'hello',
  clearSelection: () => { cleared++ },
  dismiss: () => { dismissed++ },
  ...selectionInjected,
  t: translate('zh'),
})
assert.equal(hiddenSelection, null, 'hidden preset suppresses selection forward action')

const selectionButton = selectionSlot.component({
  sessionId: 'main',
  readText: () => '重要报错信息',
  clearSelection: () => { cleared++ },
  dismiss: () => { dismissed++ },
  ...selectionInjected,
  t: translate('zh'),
})
assert.equal(selectionButton.type, 'button')
assert.equal(selectionButton.props.children, '发给其他会话')
selectionButton.props.onClick()
assert.deepEqual(insertedQuotes, ['重要报错信息'])
assert.equal(cleared, 1)
assert.equal(dismissed, 1)
assert.equal(openedPopups.length, 1)
assert.equal(openedPopups[0].command, 'session-msg')
assert.equal(openedPopups[0].context.sessionId, 'main')
const forwardedPickerRows = await openedPopups[0].spec.options({ sessionId: 'main' }, new AbortController().signal)
assert.deepEqual(plain(forwardedPickerRows.map(row => row.id)), ['peer-same', 'peer-other', 'peer-free', 'chat-main'])

// Public 0.4.0 `CommandPopup` only guarantees `dismiss()`; when `open` is absent, selection forward still quotes and focuses composer.
{
  let focusOnlyCount = 0
  const dismissOnlyInput = {
    ...fakeInput,
    focus: () => { focusOnlyCount++ },
  }
  const dismissOnlyRoot = new Context()
  const dismissOnlySlots = new Map()
  dismissOnlyRoot.provide('slots', {
    inject: (_name, activate) => activate(),
    register: (spec, component) => { dismissOnlySlots.set(`${spec.name}:${spec.key ?? spec.id ?? 'default'}`, { spec, component }) },
  })
  dismissOnlyRoot.provide('uiConversation', {
    userText: { register: () => () => {} },
    binding: () => ({ target: () => ({ getSnapshot: () => chatSnapshot, subscribe: () => () => {} }) }),
  })
  dismissOnlyRoot.provide('sessions', sessionsService)
  dismissOnlyRoot.provide('workspaces', workspacesService)
  dismissOnlyRoot.provide('conversation', { input: { for: () => dismissOnlyInput } })
  dismissOnlyRoot.provide('remote', {})
  dismissOnlyRoot.provide('commandUi', {
    register: () => {},
    popupFor: () => ({ dismiss: () => {} }),
  })
  dismissOnlyRoot.provide('inputTriggers', { registerSource: () => {} })
  dismissOnlyRoot.plugin(client)
  await tick()
  const slot = dismissOnlySlots.get('conversation.chat.selection-actions:session-tools.send-selection')
  let clearedCount = 0
  let dismissedCount = 0
  const btn = slot.component({
    sessionId: 'main',
    readText: () => '兼容降级引文',
    clearSelection: () => { clearedCount++ },
    dismiss: () => { dismissedCount++ },
    ...slot.spec.inject('main'),
    t: translate('zh'),
  })
  btn.props.onClick()
  assert.equal(insertedQuotes.at(-1), '兼容降级引文')
  assert.equal(clearedCount, 1)
  assert.equal(dismissedCount, 1)
  assert.equal(focusOnlyCount, 1)
}

// 5. Session panel activity tracker aggregates outbound handoffs and reflects live status.
assert.equal(panelActivities.length, 1)
const activity = panelActivities[0]
assert.equal(activity.id, 'session-handoffs')
assert.equal(activity.title(), '跨会话交接')
const observed = activity.observe('main')
const unsubPanel = observed.subscribe(() => {})
assert.equal(localeListeners.size, 1, 'panel activity subscribes to optional locale when available')
assert.equal(workspaceListeners.size, 1, 'panel activity subscribes to optional workspaces when available')
unsubPanel()
assert.equal(localeListeners.size, 0)
assert.equal(workspaceListeners.size, 0)
const firstPanelItems = observed.getSnapshot()
assert.equal(firstPanelItems.length, 2)
// Latest handoff first: seq 8 (peer-other, forked) then seq 5 (peer-same, 2 messages, running).
assert.equal(firstPanelItems[0].id, 'peer-other')
assert.equal(firstPanelItems[0].status, 'done')
assert.equal(firstPanelItems[0].text, '其他工作区会话')
assert.deepEqual(plain(firstPanelItems[0].details.description), ['已分叉会话并投递任务'])
assert.equal(firstPanelItems[1].id, 'peer-same')
assert.equal(firstPanelItems[1].status, 'running')
assert.equal(firstPanelItems[1].text, '同工作区会话')
assert.deepEqual(plain(firstPanelItems[1].details.description), ['已投递 2 条消息'])
// Stable reference when nothing changed.
assert.strictEqual(observed.getSnapshot(), firstPanelItems)
// Click action navigates directly to the handed-off Session.
firstPanelItems[0].action.onClick()
assert.deepEqual(openedSessions.at(-1), 'peer-other')
// Live status flip yields a new snapshot.
sessionsSnapshot = {
  ...sessionsSnapshot,
  byId: {
    ...sessionsSnapshot.byId,
    'peer-same': { ...sessionsSnapshot.byId['peer-same'], running: false },
  },
}
const updatedPanelItems = observed.getSnapshot()
assert.notStrictEqual(updatedPanelItems, firstPanelItems)
assert.equal(updatedPanelItems[1].status, 'done')

// Archiving or permanently deleting a handed-off target removes its goto navigation action.
workspacesSnapshot = {
  ...workspacesSnapshot,
  archivedSessionIds: ['archived-peer', 'peer-other'],
}
const archivedPanelItems = observed.getSnapshot()
assert.notStrictEqual(archivedPanelItems, updatedPanelItems)
assert.equal(archivedPanelItems[0].action, undefined, 'archived Session drops goto action')
assert.ok(archivedPanelItems[1].action, 'active Session keeps goto action')

const { 'peer-same': _deletedPeer, ...remainingById } = sessionsSnapshot.byId
sessionsSnapshot = {
  ...sessionsSnapshot,
  ids: sessionsSnapshot.ids.filter(id => id !== 'peer-same'),
  byId: remainingById,
}
const deletedPanelItems = observed.getSnapshot()
assert.notStrictEqual(deletedPanelItems, archivedPanelItems)
assert.equal(deletedPanelItems[1].action, undefined, 'permanently deleted Session drops goto action')
assert.equal(deletedPanelItems[1].status, 'done')

// Package manifest lists both DSH 0.3 and DSH 0.4 command/input-trigger packages in dsh.client.inject.
const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
for (const dep of [
  '@deepseek-ai/dsh-client-commands',
  '@deepseek-ai/dsh-client-ui-commands',
  '@deepseek-ai/dsh-client-input-trigger',
  '@deepseek-ai/dsh-client-ui-input-trigger',
]) {
  assert.ok(manifest.dsh.client.inject.includes(dep), `dsh.client.inject includes ${dep}`)
}

// 6. Forked-session turn-tail card uses forked copy.
const turnTailSlot = slots.get('conversation.chat.turnTail:session-tools-handoff-receipts')
assert.ok(turnTailSlot)
const turnTailInjected = turnTailSlot.spec.inject('main')
const cards = turnTailSlot.component({ ...turnTailInjected, turn: { turn: 1 }, t: translate('zh') })
const forkCard = cards.props.children.find(button => button.props.children[0].props.name === '分叉目标')
assert.equal(forkCard.props.children[0].props.detail, '会话已分叉 · 首条消息已受理')
assert.ok(focusCount >= 0)

console.log('client extensions: all assertions passed')
