import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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

  // When `modelController` is unavailable, `session_models` fails loudly instead of falling back to 0.2.x APIs.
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
  await assert.rejects(
    tools.get('session_models').execute({}, exec),
    /modelController\.catalog\(\) is unavailable/,
  )

  // DSH 0.3+ projections: `getProjections` (live), `getProjectionsFromCache` (cold +
  // `{ acceptLowerFormatVersion: true }` fallback), `getListMetadata` / `sessionListMetadata`
  // activity ordering, `agentPreset` / `running`, and default exclusion of `origin: 'side'`.
  const lowerVersionCalls = []
  const runningLiveAgent = { session: target, status: 'running', ctx: {} }
  apply({
    ...gate,
    tools: { register: tool => tools.set(tool.name, tool) },
    sessions: { list: () => [target] },
    sessionQuery: {
      listSessions: async () => [
        { header: { id: target.id, createdAt: 10, cwd: process.cwd() } },
        { header: { id: 'cold-plain', createdAt: 15, cwd: process.cwd() } },
        { header: { id: 'cold-legacy-format', createdAt: 12, cwd: process.cwd() } },
        { header: { id: 'cold-side', createdAt: 20, cwd: process.cwd(), origin: 'side' } },
      ],
      getListMetadata: session => session === target ? { lastPromptAt: 500 } : undefined,
    },
    get: name => name === 'sessionProjections'
      ? {
        getProjections: session => session === target ? { values: { title: '在线标题', agentPreset: 'ptc' } } : undefined,
        getProjectionsFromCache: (header, _keys, options) => {
          if (header.id === 'cold-plain' && options?.acceptLowerFormatVersion !== true) {
            return { values: { title: '冷会话标题', sessionListMetadata: { lastPromptAt: 900 }, agentPreset: 'standard' } }
          }
          if (header.id === 'cold-legacy-format') {
            lowerVersionCalls.push(options?.acceptLowerFormatVersion === true)
            if (options?.acceptLowerFormatVersion === true) return { values: { title: '旧格式冷标题' } }
          }
          return undefined
        },
      }
      : undefined,
    agents: { get: id => id === target.id ? runningLiveAgent : undefined, list: () => [runningLiveAgent] },
    sessionController: {},
  }, gate.config)
  const listed = await tools.get('session_list').execute({}, exec)
  assert.deepEqual(lowerVersionCalls, [false, true], 'cold misses fall back to acceptLowerFormatVersion: true')
  assert.deepEqual(
    listed.sessions.map(({ sessionId, title, updatedAt, running, agentPreset, delegated }) => ({
      sessionId, title, updatedAt, running, agentPreset, delegated,
    })),
    [
      { sessionId: 'cold-plain', title: '冷会话标题', updatedAt: 900, running: undefined, agentPreset: 'standard', delegated: undefined },
      { sessionId: target.id, title: '在线标题', updatedAt: 500, running: true, agentPreset: 'ptc', delegated: undefined },
      { sessionId: 'cold-legacy-format', title: '旧格式冷标题', updatedAt: undefined, running: undefined, agentPreset: undefined, delegated: undefined },
    ],
  )

  // A projection snapshot carrying `{ error }` degrades safely to the session id.
  apply({
    ...gate,
    tools: { register: tool => tools.set(tool.name, tool) },
    sessions: { list: () => [target] },
    sessionQuery: {
      listSessions: async () => [{ header: { id: target.id, createdAt: 10 } }],
    },
    get: name => name === 'sessionProjections'
      ? { getProjections: () => ({ error: new Error('stopped unit'), values: { title: 'should-not-leak' } }) }
      : undefined,
    agents: { get: () => undefined, list: () => [] },
    sessionController: {},
  }, gate.config)
  const degraded = await tools.get('session_list').execute({}, exec)
  assert.equal(degraded.sessions[0].title, target.id)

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

  // DSH 0.4.0-alpha.2+ environment-backed Workspaces (no `workspace.path`),
  // shared-directory multi-workspace disambiguation, multi-directory resources, and `origin: 'rewind'`.
  const v04Root = mkdtempSync(join(tmpdir(), 'dsh-st-v04-')).replaceAll('\\', '/')
  try {
    const sharedDir = `${v04Root}/shared-repo`
    const extraDir = `${v04Root}/extra-docs`
    mkdirSync(sharedDir, { recursive: true })
    mkdirSync(extraDir, { recursive: true })

    const v04Environments = new Map([
      ['env-1', { id: 'env-1', resources: [{ kind: 'dir', path: sharedDir }] }],
      ['env-2', { id: 'env-2', resources: [{ kind: 'dir', path: sharedDir }, { kind: 'dir', path: extraDir }] }],
    ])
    const v04Workspaces = [
      { id: 'ws-shared-1', title: '共享主工作区', defaultEnvironmentId: 'env-1', sessionIds: ['v04-s1'] },
      { id: 'ws-shared-2', title: '共享重构工作区', defaultEnvironmentId: 'env-2', sessionIds: ['v04-s2', 'v04-rewind'] },
    ]
    const v04Records = [
      { header: { id: 'v04-s1', createdAt: 10, cwd: sharedDir } },
      { header: { id: 'v04-s2', createdAt: 20, cwd: sharedDir } },
      { header: { id: 'v04-rewind', createdAt: 30, cwd: sharedDir, origin: 'rewind', parentSession: 'v04-s2' } },
      { header: { id: 'v04-unowned', createdAt: 40, cwd: sharedDir } },
    ]
    const v04CreateCalls = []
    const v04RegistryCreateCalls = []
    const v04PromptCalls = []
    const v04Tools = new Map()
    apply({
      ...gate,
      tools: { register: tool => v04Tools.set(tool.name, tool) },
      sessions: { list: () => [], flush: async () => true },
      sessionQuery: { listSessions: async () => v04Records },
      agents: { get: () => undefined, list: () => [] },
      get: name => name === 'workspaceRegistry'
        ? {
          archivedSessionIds: [],
          environments: {
            mainDirectory: id => {
              const env = v04Environments.get(id)
              if (env === undefined) throw new Error(`unknown env ${id}`)
              return env.resources[0].path
            },
            get: id => v04Environments.get(id),
          },
          list: () => v04Workspaces,
          create: async cwd => {
            v04RegistryCreateCalls.push(cwd)
            return { id: 'ws-shared-1' }
          },
        }
        : undefined,
      sessionController: {
        create: async req => {
          v04CreateCalls.push(req)
          return { sessionId: `v04-new-${v04CreateCalls.length}` }
        },
        prompt: async req => {
          v04PromptCalls.push(req)
          return { accepted: true }
        },
      },
    }, gate.config)

    // `session_list` filters by additional environment directory and preserves exact `sessionIds`
    // membership without misattributing an unowned shared-directory Session.
    const v04All = await v04Tools.get('session_list').execute({}, exec)
    const rowById = new Map(v04All.sessions.map(row => [row.sessionId, row]))
    assert.equal(rowById.get('v04-s1').workspaceId, 'ws-shared-1')
    assert.equal(rowById.get('v04-s2').workspaceId, 'ws-shared-2')
    assert.equal(rowById.get('v04-rewind').workspaceId, 'ws-shared-2')
    assert.equal(rowById.get('v04-rewind').delegated, undefined, 'rewind Sessions stay ordinary addressable Sessions')
    assert.equal(rowById.get('v04-unowned').workspaceId, undefined, 'shared-directory path does not guess a Workspace')

    const byExtraDir = await v04Tools.get('session_list').execute({ workspace: 'extra-docs' }, exec)
    assert.deepEqual(
      byExtraDir.sessions.map(row => row.sessionId).sort(),
      ['v04-rewind', 'v04-s2'],
      'workspace filter matches additional directories in the environment',
    )

    // `session_send` delivers normally to `origin: 'rewind'` Sessions.
    const rewindSent = await v04Tools.get('session_send').execute(
      { target: 'v04-rewind', message: '回退分支继续' },
      { ...exec, callId: 'call-rewind-send' },
    )
    assert.equal(rewindSent.accepted, true)
    assert.equal(v04PromptCalls.at(-1).sessionId, 'v04-rewind')

    // `session_create` matching the second shared-directory Workspace by title or extra directory
    // passes its exact `workspaceId` directly without calling `registry.create(cwd)`.
    const createdSecond = await v04Tools.get('session_create').execute(
      { cwd: '共享重构工作区', message: '进入第二个共享工作区' },
      { ...exec, callId: 'call-v04-ws2' },
    )
    assert.equal(createdSecond.cwd, sharedDir)
    assert.deepEqual(v04CreateCalls.at(-1), { workspaceId: 'ws-shared-2' })
    assert.equal(v04RegistryCreateCalls.length, 0)

    const createdViaExtra = await v04Tools.get('session_create').execute(
      { cwd: 'extra-docs', message: '通过附加目录定位工作区' },
      { ...exec, callId: 'call-v04-extra' },
    )
    assert.equal(createdViaExtra.cwd, sharedDir)
    assert.deepEqual(v04CreateCalls.at(-1), { workspaceId: 'ws-shared-2' })
    assert.equal(v04RegistryCreateCalls.length, 0)

    // Omitted `cwd` from a Session residing in a 0.4 multi-directory / shared-directory Workspace
    // inherits its owning `workspaceId` directly without collapsing via `registry.create(cwd)`,
    // even if the calling Session header cwd was pointing at an attached directory.
    const emitted = []
    const warnLogs = []
    let throwInListener = false
    const eventTools = new Map()
    apply({
      ...gate,
      logger: { warn: msg => warnLogs.push(msg) },
      emit(event, payload) {
        emitted.push({ event, payload })
        if (throwInListener) throw new Error('subscriber boom')
      },
      tools: { register: tool => eventTools.set(tool.name, tool) },
      sessions: { list: () => [], flush: async () => true },
      sessionQuery: { listSessions: async () => v04Records },
      agents: { get: () => undefined, list: () => [] },
      get: name => name === 'workspaceRegistry'
        ? {
          archivedSessionIds: [],
          environments: {
            mainDirectory: id => {
              const env = v04Environments.get(id)
              if (env === undefined) throw new Error(`unknown env ${id}`)
              return env.resources[0].path
            },
            get: id => v04Environments.get(id),
          },
          list: () => v04Workspaces,
          resolveBySession: sid => v04Workspaces.find(w => w.sessionIds.includes(sid)),
          create: async cwd => {
            v04RegistryCreateCalls.push(cwd)
            return { id: 'ws-shared-1' }
          },
        }
        : undefined,
      sessionController: {
        create: async req => {
          v04CreateCalls.push(req)
          return { sessionId: `v04-evt-${v04CreateCalls.length}` }
        },
        fork: async req => ({ sessionId: `v04-fork-${req.sessionId}` }),
        prompt: async req => {
          v04PromptCalls.push(req)
          return { accepted: true }
        },
      },
    }, gate.config)

    const inheritedMulti = await eventTools.get('session_create').execute(
      { title: '同需求派生任务', message: '继续协作' },
      {
        ...exec,
        callId: 'call-v04-inherit-multi',
        agent: { session: { id: 'v04-s2', header: { id: 'v04-s2', createdAt: 20, cwd: extraDir } } },
      },
    )
    assert.equal(inheritedMulti.cwd, sharedDir, 'omitted cwd aligns returned cwd with Workspace main directory')
    assert.deepEqual(v04CreateCalls.at(-1), { workspaceId: 'ws-shared-2' })
    assert.equal(v04RegistryCreateCalls.length, 0, 'inheriting 0.4 Workspace skips registry.create(cwd)')
    const createdEvt = emitted.at(-1)
    assert.equal(createdEvt.event, 'session-tools/session-created')
    assert.equal(createdEvt.payload.fromSessionId, 'v04-s2')
    assert.equal(createdEvt.payload.toSessionId, inheritedMulti.sessionId)
    assert.equal(createdEvt.payload.title, '同需求派生任务')
    assert.equal(createdEvt.payload.workspaceId, 'ws-shared-2')
    assert.equal(createdEvt.payload.cwd, sharedDir)
    assert.equal(typeof createdEvt.payload.createdAt, 'number')

    // Explicit `cwd` still respects the caller-requested directory and emits its real cwd.
    const explicitSubdir = await eventTools.get('session_create').execute(
      { cwd: extraDir, title: '子目录任务', message: '改文档' },
      {
        ...exec,
        callId: 'call-v04-explicit-dir',
        agent: { session: { id: 'v04-s2', header: { id: 'v04-s2', createdAt: 20, cwd: sharedDir } } },
      },
    )
    assert.equal(explicitSubdir.cwd, extraDir)
    assert.equal(v04RegistryCreateCalls.at(-1), extraDir)
    const explicitEvt = emitted.at(-1)
    assert.equal(explicitEvt.event, 'session-tools/session-created')
    assert.equal(explicitEvt.payload.cwd, extraDir)
    assert.equal(explicitEvt.payload.workspaceId, 'ws-shared-1')

    // `forkFrom` resolves source Workspace id and emits `session-tools/session-created`.
    const forkedEvtRes = await eventTools.get('session_create').execute(
      { forkFrom: 'self', title: '分叉探索', message: '试方案 B' },
      {
        ...exec,
        callId: 'call-v04-fork',
        agent: { session: { id: 'v04-s2', header: { id: 'v04-s2', createdAt: 20, cwd: sharedDir } } },
      },
    )
    assert.equal(forkedEvtRes.sessionId, 'v04-fork-v04-s2')
    const forkEvt = emitted.at(-1)
    assert.equal(forkEvt.event, 'session-tools/session-created')
    assert.equal(forkEvt.payload.fromSessionId, 'v04-s2')
    assert.equal(forkEvt.payload.toSessionId, 'v04-fork-v04-s2')
    assert.equal(forkEvt.payload.workspaceId, 'ws-shared-2')

    // `session_send` emits `session-tools/message-sent` on accepted delivery, and a throwing subscriber
    // is isolated with a warning instead of failing the tool call.
    throwInListener = true
    const sentWithEvt = await eventTools.get('session_send').execute(
      { target: 'v04-rewind', message: '同步进展', reply: true },
      {
        ...exec,
        callId: 'call-v04-send-evt',
        agent: { session: { id: 'v04-s2', header: { id: 'v04-s2', createdAt: 20, cwd: sharedDir } } },
      },
    )
    assert.equal(sentWithEvt.status, 'accepted')
    const sentEvt = emitted.at(-1)
    assert.equal(sentEvt.event, 'session-tools/message-sent')
    assert.equal(sentEvt.payload.fromSessionId, 'v04-s2')
    assert.equal(sentEvt.payload.toSessionId, 'v04-rewind')
    assert.equal(sentEvt.payload.reply, true)
    assert.equal(typeof sentEvt.payload.sentAt, 'number')
    assert.equal(warnLogs.length, 1)
    assert.match(warnLogs[0], /session-tools\/message-sent.*subscriber boom/)
  } finally {
    rmSync(v04Root, { recursive: true, force: true })
  }
} finally {
  await query.dispose()
  await projections.dispose()
  await store.dispose()
  await dataService.dispose()
}

console.log('host contracts: all assertions passed')
