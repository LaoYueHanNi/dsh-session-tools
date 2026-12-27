import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import React from 'react'
import * as jsxRuntime from 'react/jsx-runtime'

const entry = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
const react = { ...React, useSyncExternalStore: (_subscribe, getSnapshot) => getSnapshot() }
const modules = { react, 'react/jsx-runtime': jsxRuntime }
const mountedStyles = []
const mockDocument = {
  createElement: tag => ({ tagName: tag, textContent: '', remove() {} }),
  head: { append: el => mountedStyles.push(el) },
}
let client
runInNewContext(entry, {
  document: mockDocument,
  window: { __ModuleLoader__: { load: ({ factory }) => {
    client = factory(id => {
      assert.ok(Object.hasOwn(modules, id), `unexpected client import ${id}`)
      return modules[id]
    })
  } } },
})

let cardSlot
let incomingSlot
let dictionaries
const opened = []
const bindings = []
const source = { subscribe: () => () => {}, getSnapshot: () => currentSnapshot }
const navigation = { openSession: id => opened.push(id) }
const translate = locale => (key, params = {}) => dictionaries[locale][key].replace(/\{(\w+)\}/g, (token, name) => params[name] ?? token)
const ctx = {
  inject: (_services, activate) => activate(ctx),
  effect: activate => activate(),
  locale: {
    register: (_namespace, messages) => { dictionaries = messages },
    bind: () => translate('en'),
  },
  slots: {
    inject: (_slot, activate) => activate(),
    register(spec, render) {
      if (spec.name === 'conversation.chat.turnTail') cardSlot = { spec, render }
      if (spec.name === 'conversation.chat.user.before') incomingSlot = { spec, render }
    },
  },
  uiConversation: { binding: id => ({ target: target => {
    bindings.push({ id, target })
    return source
  } }) },
  get: key => key === 'uiWorkspace' ? navigation : undefined,
}
client.apply(ctx)
assert.ok(cardSlot, 'the client factory registers a turn-tail renderer')
assert.ok(incomingSlot, 'the client factory registers a user-row decoration')
assert.equal(cardSlot.spec.locale, 'session-tools-client')
assert.equal(incomingSlot.spec.locale, cardSlot.spec.locale)

const incomingMessages = [
  ['session-send:call-1:session-target', '[来自会话「原始会话」(session-origin)]\n\n第一句话。第二句话。\n\n[回报方式：请回信。]', ['Received from', '原始会话'], ['接收自', '原始会话'], '第一句话。'],
  ['session-create:call-2:session-target', '[来自会话「创建方」(session-origin)]\n\nFirst task. Second sentence.', ['Created by', '创建方', ''], ['由', '创建方', '创建'], 'First task.'],
  ['session-create:anonymous:session-target', '\n\nFirst sentence. Second sentence.', ['Session created'], ['会话已创建'], 'First sentence.'],
  ['session-send:long:session-target', '长'.repeat(150), ['Received a session message'], ['收到会话消息'], `${'长'.repeat(119)}…`],
  ['session-send:missing:session-target', undefined, ['Received a session message'], ['收到会话消息'], ''],
]
const incomingNodes = incomingMessages.flatMap(([rpcId, text]) => text === undefined ? [] : [{
  kind: 'user', data: { source: { kind: 'user', rpcId }, content: [{ type: 'text', text }] },
}])
let currentSnapshot = { nodes: { values: () => incomingNodes } }
const incomingInjected = incomingSlot.spec.inject('recipient')

for (const [rpcId, , englishTitle, chineseTitle, detail] of incomingMessages) {
  const matched = incomingSlot.spec.select({ kind: 'user', source: { kind: 'user', rpcId } })
  const component = incomingSlot.render({ matched, ...incomingInjected, t: translate('en') })
  const disclosure = component.type(component.props)
  assert.equal(disclosure.type, 'details')
  assert.equal(disclosure.props.open, undefined)
  const card = disclosure.props.children.props.children[0]
  assert.deepEqual([card.props.lead, card.props.name, card.props.trail], [
    englishTitle[0], englishTitle[1], englishTitle[2],
  ])
  assert.equal(card.props.detail, detail)
  assert.equal(disclosure.props.children.props.children[1].props.children.type, 'svg')
  const chineseIncoming = incomingSlot.render({ matched, ...incomingInjected, t: translate('zh') })
  const chineseCard = chineseIncoming.type(chineseIncoming.props).props.children.props.children[0]
  assert.deepEqual([chineseCard.props.lead, chineseCard.props.name, chineseCard.props.trail], [
    chineseTitle[0], chineseTitle[1], chineseTitle[2],
  ])
}
assert.equal(incomingSlot.spec.select({ kind: 'user', source: { kind: 'user', rpcId: 'ordinary-request' } }), null)
assert.equal(incomingSlot.spec.select({ kind: 'steering', source: { kind: 'user', rpcId: 'session-send:call-1:session-target' } }), null)
const historical = { kind: 'session-handoff', senderTitle: 'Original sender' }
assert.equal(incomingSlot.spec.select({ kind: 'user', source: historical }), historical)

function result(name, seq, payload, options = {}) {
  return {
    kind: 'tool-result', name, seq, callId: `${name}-${seq}`,
    isError: false, subCalls: [], content: [{ type: 'text', text: JSON.stringify(payload) }], ...options,
  }
}

const nodes = new Map([
  ['send', { kind: 'tool-call', data: { root: result('session_send', 9, { sessionId: 'target-2', title: 'Same title', accepted: true }) } }],
  ['nested', { kind: 'tool-call', data: { root: result('run_code', 6, {}, { subCalls: [
    result('session_create', 5, { sessionId: 'target-1', title: 'Same title', delivered: true }),
  ] }) } }],
  ['failed', { kind: 'tool-call', data: { root: result('session_send', 10, { sessionId: 'failed', accepted: true }, { isError: true }) } }],
  ['unknown', { kind: 'tool-call', data: { root: result('session_create', 11, { sessionId: 'unknown', delivered: false }) } }],
  ['contradictory', { kind: 'tool-call', data: { root: result('session_send', 12, { sessionId: 'uncertain', accepted: true, status: 'unknown' }) } }],
  ['other-turn', { kind: 'tool-call', data: { root: result('session_send', 18, { sessionId: 'target-3', accepted: true }) } }],
])
currentSnapshot = { nodes, locations: { getTurn: turn => turn === 1 ? ['send', 'nested', 'failed', 'unknown', 'contradictory'] : ['other-turn'] } }
const injected = cardSlot.spec.inject('origin')
const firstTurn = cardSlot.render({ ...injected, turn: { turn: 1 }, t: translate('en') })
const buttons = firstTurn.props.children
assert.equal(buttons.length, 2)
assert.match(buttons[0].props['aria-label'], /First message accepted/)
assert.match(buttons[1].props['aria-label'], /Message accepted/)
assert.equal(buttons[1].props.children[0].props.lead, 'Sent to')
assert.equal(buttons[1].props.children[0].props.name, 'Same title')
const chineseButton = cardSlot.render({ ...injected, turn: { turn: 1 }, t: translate('zh') }).props.children[1]
assert.equal(chineseButton.props.children[0].props.lead, '发送到')
assert.equal(chineseButton.props.children[0].props.name, 'Same title')
assert.equal(chineseButton.props.children[0].props.detail, '投递已受理')
assert.deepEqual(opened, [])
buttons[0].props.onClick()
buttons[1].props.onClick()
assert.deepEqual(opened, ['target-1', 'target-2'])
assert.deepEqual(bindings, [{ id: 'recipient', target: 'chat' }, { id: 'origin', target: 'chat' }])

const secondTurn = cardSlot.render({ ...injected, turn: { turn: 2 }, t: translate('en') })
assert.equal(secondTurn.props.children.length, 1)
assert.match(secondTurn.props.children[0].props['aria-label'], /Open Session/)
currentSnapshot = undefined
assert.equal(cardSlot.render({ ...injected, turn: { turn: 1 }, t: translate('en') }), null)

// Incoming handoff stylesheet regression across DSH 0.3.x and 0.4.0-rc.1 (`data-slot-factory`) DOM trees.
assert.equal(mountedStyles.length, 1, 'mounts incoming handoff style into document.head')
const cssText = mountedStyles[0].textContent

function parseCssRules(text) {
  const rules = []
  for (const block of text.split('}')) {
    const brace = block.indexOf('{')
    if (brace === -1) continue
    const rawSelectors = block.slice(0, brace).trim()
    const rawDecls = block.slice(brace + 1).trim()
    if (!rawSelectors || !rawDecls) continue
    const declarations = {}
    for (const decl of rawDecls.split(';')) {
      const colon = decl.indexOf(':')
      if (colon === -1) continue
      declarations[decl.slice(0, colon).trim()] = decl.slice(colon + 1).trim()
    }
    const selectors = rawSelectors.split(',').map(s => s.trim()).filter(Boolean)
    rules.push({ selectors, declarations })
  }
  return rules
}

function elNode(attrs = {}, children = [], inlineStyle = {}) {
  const node = { attrs, children, inlineStyle, parent: null }
  for (const child of children) child.parent = node
  return node
}

function splitTopLevelTokens(selector) {
  const tokens = []
  let buf = ''
  let depth = 0
  let inBracket = false
  const flushSimple = () => {
    if (buf.trim() !== '') {
      tokens.push({ type: 'simple', value: buf.trim() })
      buf = ''
    }
  }
  const pushCombinator = value => {
    flushSimple()
    if (tokens.length === 0) return
    const prev = tokens.at(-1)
    if (prev.type === 'combinator') {
      if (value !== ' ') prev.value = value
    } else {
      tokens.push({ type: 'combinator', value })
    }
  }
  for (let i = 0; i < selector.length; i++) {
    const ch = selector[i]
    if (ch === '[') inBracket = true
    else if (ch === ']') inBracket = false
    else if (!inBracket && ch === '(') depth++
    else if (!inBracket && ch === ')') depth--
    if (!inBracket && depth === 0 && (ch === '>' || ch === '~' || /\s/.test(ch))) {
      pushCombinator(ch === '>' || ch === '~' ? ch : ' ')
      continue
    }
    buf += ch
  }
  flushSimple()
  while (tokens.at(-1)?.type === 'combinator') tokens.pop()
  return tokens
}

function splitCompoundParts(simple) {
  const parts = []
  let i = 0
  while (i < simple.length) {
    if (simple[i] === '*') {
      parts.push('*')
      i++
    } else if (simple[i] === '[') {
      const end = simple.indexOf(']', i)
      parts.push(simple.slice(i, end + 1))
      i = end + 1
    } else if (simple[i] === ':') {
      const open = simple.indexOf('(', i)
      if (open === -1) {
        parts.push(simple.slice(i))
        break
      }
      let depth = 1
      let j = open + 1
      while (j < simple.length && depth > 0) {
        if (simple[j] === '(') depth++
        else if (simple[j] === ')') depth--
        j++
      }
      parts.push(simple.slice(i, j))
      i = j
    } else if (simple[i] === '>') {
      i++
    } else {
      let j = i
      while (j < simple.length && !'*[:'.includes(simple[j])) j++
      parts.push(simple.slice(i, j))
      i = j
    }
  }
  return parts.filter(Boolean)
}

function matchesHas(node, inner) {
  const trimmed = inner.trim()
  if (trimmed.startsWith('>')) {
    const rest = trimmed.slice(1).trim()
    return node.children.some(child => matchesSelector(child, rest, node))
  }
  const descendants = []
  const collect = cur => {
    for (const child of cur.children) {
      descendants.push(child)
      collect(child)
    }
  }
  collect(node)
  return descendants.some(desc => matchesSelector(desc, trimmed, node))
}

function matchesSimple(node, simple, hasRoot = null) {
  const parts = splitCompoundParts(simple)
  for (const part of parts) {
    if (part === '*' || part === 'summary') continue
    if (part.startsWith('[') && part.endsWith(']')) {
      const inner = part.slice(1, -1)
      const eq = inner.indexOf('=')
      if (eq === -1) {
        if (!(inner in node.attrs)) return false
      } else {
        const key = inner.slice(0, eq).trim()
        const val = inner.slice(eq + 1).trim().replace(/^["']|["']$/g, '')
        if (node.attrs[key] !== val) return false
      }
      continue
    }
    if (part.startsWith(':not(') && part.endsWith(')')) {
      if (matchesSimple(node, part.slice(5, -1), hasRoot)) return false
      continue
    }
    if (part.startsWith(':has(') && part.endsWith(')')) {
      if (!matchesHas(node, part.slice(5, -1))) return false
      continue
    }
    if (part === '::-webkit-details-marker') return false
    return false
  }
  return true
}

function matchesTokens(node, tokens, idx, boundaryRoot) {
  if (idx < 0) return true
  const token = tokens[idx]
  if (token.type !== 'simple') return false
  if (!matchesSimple(node, token.value, boundaryRoot)) return false
  if (idx === 0) return true
  const combinator = tokens[idx - 1].value
  if (combinator === '>') {
    if (!node.parent || node === boundaryRoot) return false
    return matchesTokens(node.parent, tokens, idx - 2, boundaryRoot)
  }
  if (combinator === ' ') {
    let anc = node.parent
    while (anc) {
      if (matchesTokens(anc, tokens, idx - 2, boundaryRoot)) return true
      if (anc === boundaryRoot) break
      anc = anc.parent
    }
    return false
  }
  if (combinator === '~') {
    if (!node.parent) return false
    const siblings = node.parent.children
    const pos = siblings.indexOf(node)
    for (let s = pos - 1; s >= 0; s--) {
      if (matchesTokens(siblings[s], tokens, idx - 2, boundaryRoot)) return true
    }
    return false
  }
  return false
}

function matchesSelector(node, selector, boundaryRoot = null) {
  if (selector.includes('::-webkit-details-marker')) return false
  const tokens = splitTopLevelTokens(selector)
  if (tokens.length === 0) return false
  return matchesTokens(node, tokens, tokens.length - 1, boundaryRoot)
}

function computedDeclarations(rules, node) {
  const result = { ...node.inlineStyle }
  for (const rule of rules) {
    if (rule.selectors.some(sel => matchesSelector(node, sel))) {
      Object.assign(result, rule.declarations)
    }
  }
  // Inline style overrides author stylesheet rules unless `!important`.
  for (const [k, v] of Object.entries(node.inlineStyle)) {
    if (!(result[k] ?? '').includes('!important')) result[k] = v
  }
  return result
}

function buildUserRowTree({ version, incoming, open }) {
  const bubble = elNode({ 'data-message-bubble': '', 'data-text-interaction-source': '' })
  const userStack = elNode({ class: 'userStack' }, [bubble])
  const contentChild = version === '0.4.0-rc.1'
    ? elNode(
      { 'data-plugin': '@deepseek-ai/dsh-client-ui-chat', 'data-slot-factory': 'conversation.chat.user.content' },
      [userStack],
      { display: 'contents' },
    )
    : userStack
  const details = incoming
    ? elNode({ 'data-session-incoming': '', ...(open ? { open: '' } : {}) })
    : null
  const beforeSlot = elNode(
    { 'data-slot': 'conversation.chat.user.before' },
    details ? [details] : [],
    { display: 'contents' },
  )
  const clockActions = elNode({ 'data-clock': 'start' })
  elNode({ class: 'userRow' }, [beforeSlot, contentChild, clockActions])
  return { userStack, bubble, clockActions, contentChild }
}

const cssRules = parseCssRules(cssText)
for (const version of ['0.3.x', '0.4.0-rc.1']) {
  const collapsed = buildUserRowTree({ version, incoming: true, open: false })
  assert.equal(computedDeclarations(cssRules, collapsed.userStack).display, 'none', `${version} collapsed hides userStack`)
  assert.equal(computedDeclarations(cssRules, collapsed.clockActions).display, 'none', `${version} collapsed hides clock actions`)

  const expanded = buildUserRowTree({ version, incoming: true, open: true })
  const expandedStack = computedDeclarations(cssRules, expanded.userStack)
  assert.notEqual(expandedStack.display, 'none', `${version} expanded keeps userStack visible`)
  assert.equal(expandedStack.width, '100%', `${version} expanded stretches userStack width`)
  assert.equal(expandedStack['max-width'], 'none', `${version} expanded lifts userStack max-width`)
  assert.equal(expandedStack['align-items'], 'stretch', `${version} expanded stretches userStack children`)
  const expandedBubble = computedDeclarations(cssRules, expanded.bubble)
  assert.equal(expandedBubble.background, 'transparent', `${version} expanded flattens bubble background`)
  assert.equal(expandedBubble.border, '0', `${version} expanded removes bubble border`)
  assert.equal(expandedBubble.padding, '8px 16px', `${version} expanded applies flat padding`)
  assert.equal(computedDeclarations(cssRules, expanded.clockActions).display, 'none', `${version} expanded hides clock actions`)

  const ordinary = buildUserRowTree({ version, incoming: false, open: false })
  assert.equal(computedDeclarations(cssRules, ordinary.userStack).display, undefined, `${version} ordinary message untouched`)
  assert.equal(computedDeclarations(cssRules, ordinary.bubble).background, undefined, `${version} ordinary bubble untouched`)
  assert.equal(computedDeclarations(cssRules, ordinary.clockActions).display, undefined, `${version} ordinary clock untouched`)
}

console.log('handoff cards: all assertions passed')

// The same built client bundle also exposes the candidate picker.
await import('./candidate-picker.mjs')
