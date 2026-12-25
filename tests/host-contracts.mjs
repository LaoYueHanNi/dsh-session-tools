import assert from 'node:assert/strict'
import { Context } from '@deepseek-ai/cordis'
import { createAssistantMessage, createUserMessage } from '@deepseek-ai/dsh-llm'
import { SESSION_FORMAT_VERSION } from '@deepseek-ai/dsh-session'
import PersistedSessionDataService from '@deepseek-ai/dsh-session-data-persisted'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import SessionQueryEngine from '@deepseek-ai/dsh-session-query'
import SessionStore from '@deepseek-ai/dsh-session-store'
import { apply } from '../lib/index.js'

class LocalSessionQuery extends SessionQueryEngine {}

/** Host double pieces every `apply()` call needs for the preset gate; no Agent here is ever hidden. */
const gate = {
  on: () => () => {},
  effect: execute => { execute() },
  logger: { warn: () => {} },
  agents: { get: () => undefined, list: () => [] },
  config: { hideInPresets: { get: () => [] } },
}

const ctx = new Context()
const dataService = await ctx.plugin(PersistedSessionDataService)
const store = await ctx.plugin(SessionStore)
const projections = await ctx.plugin(SessionProjectionRegistry)
const query = await ctx.plugin(LocalSessionQuery)
try {
  const data = await ctx.sessionData.create({
    version: SESSION_FORMAT_VERSION,
    id: 'host-contract-target',
    createdAt: Date.now(),
    isSeeded: false,
    cwd: process.cwd(),
  })
  const target = ctx.sessions.prepare(data, { mode: 'create' })
  ctx.sessions.enter(target)
  ctx.sessions.announce(target)
  const userSeq = target.append('user/message', createUserMessage({
    content: [{ type: 'text', text: '真实宿主的用户提问' }],
    source: { kind: 'user' },
  }), { surfaceOp: 'append' }).seq
  const assistantSeq = target.append('assistant/message', {
    turn: 0,
    step: 0,
    stream: [],
    message: createAssistantMessage({
      content: [
        { type: 'reasoning', text: '不应返回内部推理' },
        { type: 'text', text: '真实宿主的助手回答' },
      ],
      source: { provider: 'fixture', model: 'fixture' },
    }),
  }, { surfaceOp: 'append' }).seq

  const tools = new Map()
  apply({
    ...gate,
    tools: { register: tool => tools.set(tool.name, tool) },
    sessions: ctx.sessions,
    sessionQuery: ctx.sessionQuery,
    get: () => undefined,
  }, gate.config)
  const read = tools.get('session_read')
  const exec = { signal: new AbortController().signal }
  const both = await read.execute({ target: target.id }, exec)
  const userOnly = await read.execute({ target: target.id, roles: ['user'] }, exec)
  const tail = await read.execute({ target: target.id, limit: 1 }, exec)

  const user = { seq: userSeq, role: 'user', text: '真实宿主的用户提问' }
  const assistant = { seq: assistantSeq, role: 'assistant', text: '真实宿主的助手回答' }
  const messageFields = ({ seq, role, text }) => ({ seq, role, text })
  assert.deepEqual(both.messages.map(messageFields), [user, assistant])
  assert.deepEqual(userOnly.messages.map(messageFields), [user])
  assert.deepEqual(tail.messages.map(messageFields), [assistant])
  assert.equal(tail.truncated, true)

  // DSH 0.3+: `modelController.catalog()` replaces removed `sessionController.modelCatalog()`.
  let promptCalls = 0
  const catalog03 = {
    default: { provider: 'fixture', model: 'fixture' },
    groups: [{ id: 'fixture', models: [{ id: 'fixture', name: 'Fixture 0.3' }] }],
  }
  apply({
    ...gate,
    tools: { register: tool => tools.set(tool.name, tool) },
    sessions: ctx.sessions,
    sessionQuery: ctx.sessionQuery,
    get: name => name === 'modelController' ? { catalog: async () => catalog03 } : undefined,
    agents: { get: () => undefined, list: () => [] },
    sessionController: {
      create: async () => ({ sessionId: 'already-created' }),
      prompt: async () => { promptCalls++ },
    },
  }, gate.config)
  const listedModels = await tools.get('session_models').execute({}, exec)
  assert.equal(listedModels.total, 1)
  assert.equal(listedModels.models[0].name, 'Fixture 0.3')

  const failure = await tools.get('session_create').execute({
    provider: 'fixture', model: 'fixture', message: '首条任务',
  }, { ...exec, callId: 'setup-regression' })
  assert.equal(failure.status, 'setup_failed')
  assert.equal(failure.sessionId, 'already-created')
  assert.equal(failure.delivered, false)
  assert.match(failure.failure, /No live Agent/)
  assert.equal(promptCalls, 0)

  // Legacy 0.2.x fallback: still works when `modelController` is absent and `sessionController.modelCatalog` exists.
  apply({
    ...gate,
    tools: { register: tool => tools.set(tool.name, tool) },
    sessions: ctx.sessions,
    sessionQuery: ctx.sessionQuery,
    get: () => undefined,
    agents: { get: () => undefined, list: () => [] },
    sessionController: {
      modelCatalog: async () => ({
        default: { provider: 'legacy', model: 'legacy-m' },
        groups: [{ id: 'legacy', models: [{ id: 'legacy-m' }] }],
      }),
    },
  }, gate.config)
  const legacyModels = await tools.get('session_models').execute({}, exec)
  assert.equal(legacyModels.default.provider, 'legacy')

  // DSH 0.3+ projections: `getProjections` (live) and `getProjectionsFromCache` (cold),
  // plus default exclusion of `origin: 'side'` sidechat conversations.
  apply({
    ...gate,
    tools: { register: tool => tools.set(tool.name, tool) },
    sessions: { list: () => [target] },
    sessionQuery: {
      listSessions: async () => [
        { header: { id: target.id, createdAt: 10, cwd: process.cwd() } },
        { header: { id: 'cold-plain', createdAt: 15, cwd: process.cwd() } },
        { header: { id: 'cold-side', createdAt: 20, cwd: process.cwd(), origin: 'side' } },
      ],
    },
    get: name => name === 'sessionProjections'
      ? {
        getProjections: session => session === target ? { values: { title: '在线标题' } } : undefined,
        getProjectionsFromCache: header => header.id === 'cold-plain' ? { values: { title: '冷会话标题' } } : undefined,
      }
      : undefined,
    agents: { get: () => undefined, list: () => [] },
    sessionController: {},
  }, gate.config)
  const listed = await tools.get('session_list').execute({}, exec)
  assert.deepEqual(
    listed.sessions.map(({ sessionId, title, delegated }) => ({ sessionId, title, delegated })),
    [
      { sessionId: target.id, title: '在线标题', delegated: undefined },
      { sessionId: 'cold-plain', title: '冷会话标题', delegated: undefined },
    ],
  )

  const requests = []
  const agent = { session: target }
  apply({
    ...gate,
    tools: { register: tool => tools.set(tool.name, tool) },
    sessions: ctx.sessions,
    sessionQuery: ctx.sessionQuery,
    get: () => undefined,
    agents: { get: id => id === target.id ? agent : undefined, list: () => [] },
    sessionController: { prompt: async request => { requests.push(request) } },
  }, gate.config)
  const send = tools.get('session_send')
  const sendArgs = { target: target.id, message: '宿主回执检查' }
  const unchecked = await send.execute(sendArgs, { ...exec, callId: 'checkpoint-fixture' })
  assert.equal(unchecked.accepted, true)
  assert.equal(unchecked.persisted, false)

  let checkpointSessionId
  const unsubscribe = ctx.on('session/flush', (session) => { checkpointSessionId = session.id })
  try {
    const checked = await send.execute({ ...sendArgs, requestId: unchecked.requestId }, { ...exec, callId: 'checkpoint-retry' })
    assert.equal(checked.status, 'accepted')
    assert.equal(checked.persisted, true)
    assert.equal(checkpointSessionId, target.id)
    assert.deepEqual(requests.map(request => request.requestId), [unchecked.requestId, unchecked.requestId])
  } finally {
    unsubscribe()
  }
} finally {
  await query.dispose()
  await projections.dispose()
  await store.dispose()
  await dataService.dispose()
}

console.log('host contracts: all assertions passed')
