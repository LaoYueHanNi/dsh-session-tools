import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import React from 'react'
import * as jsxRuntime from 'react/jsx-runtime'
import { apply as applyHost, Config as HostConfig } from '../lib/index.js'

const TOOL_NAMES = ['session_list', 'session_models', 'session_presets', 'session_send', 'session_create', 'session_read']

// --- Config schema -------------------------------------------------------------

const defaults = HostConfig({})
assert.deepEqual(defaults.hideInPresets.get(), ['chat'], 'the shipped default hides the chat preset')
assert.deepEqual(HostConfig({ hideInPresets: [] }).hideInPresets.get(), [], 'an explicit empty list hides nothing')
assert.deepEqual(
  HostConfig({ hideInPresets: ['chat', 'minimal'] }).hideInPresets.get(),
  ['chat', 'minimal'],
  'a configured list replaces the default',
)
assert.throws(() => HostConfig({ hideInPresets: [''] }), /hideInPresets/, 'a blank preset id is refused')
assert.throws(() => HostConfig({ hideInPresets: 'chat' }), /hideInPresets/, 'a bare string is not a list')

// --- Host gate ----------------------------------------------------------------

/**
 * One Host double with an Agent preset registry whose composition reads the
 * Agent a context belongs to.
 */
function createHost({ withPresets = true } = {}) {
  const listeners = new Map()
  const cleanups = []
  const warnings = []
  const registered = new Map()
  const agents = new Map()
  const agentByCtx = new Map()
  const restricted = []
  const lifted = []
  let hidden = ['chat']
  let failRestrict = false

  const makeAgent = (id, preset) => {
    const agent = {
      id,
      preset,
      ctx: {
        tools: {
          restrict(filter) {
            if (failRestrict) throw new Error('restriction refused')
            restricted.push({ id, deny: [...filter.deny] })
            return () => { lifted.push(id) }
          },
        },
      },
    }
    agentByCtx.set(agent.ctx, agent)
    agents.set(id, agent)
    return agent
  }

  const ctx = {
    tools: {
      register(tool) {
        registered.set(tool.name, tool)
        return () => registered.delete(tool.name)
      },
    },
    sessions: { list: () => [] },
    agents: { get: id => agents.get(id), list: () => [...agents.values()] },
    sessionQuery: {},
    sessionController: {},
    get: name => name === 'agentPresets' && withPresets
      ? { defaultId: 'standard', list: async () => [], composedPreset: agentCtx => agentByCtx.get(agentCtx)?.preset }
      : undefined,
    on(name, listener) {
      const set = listeners.get(name) ?? new Set()
      set.add(listener)
      listeners.set(name, set)
      return () => set.delete(listener)
    },
    effect(execute) {
      const dispose = execute()
      if (typeof dispose === 'function') cleanups.push(dispose)
      return () => {}
    },
    logger: { warn: (...args) => warnings.push(args.join(' ')) },
  }

  return {
    ctx,
    makeAgent,
    cleanups,
    warnings,
    registered,
    restricted,
    lifted,
    agents,
    config: { hideInPresets: { get: () => [...hidden] } },
    emit: (name, ...args) => { for (const listener of [...(listeners.get(name) ?? [])]) listener(...args) },
    setHidden: next => { hidden = next },
    setFailRestrict: next => { failRestrict = next },
    idsRestricted: () => restricted.map(row => row.id),
  }
}

// Agents that already exist when the plugin loads are gated at load.
{
  const host = createHost()
  const chat = host.makeAgent('chat-agent', 'chat')
  const standard = host.makeAgent('standard-agent', 'standard')
  const unbound = host.makeAgent('free-agent', undefined)
  applyHost(host.ctx, host.config)

  assert.deepEqual([...host.registered.keys()].sort(), [...TOOL_NAMES].sort(), 'every tool stays registered on the Host')
  assert.deepEqual(host.idsRestricted(), ['chat-agent'], 'only the chat-composed Agent is restricted')
  assert.deepEqual(host.restricted[0].deny.sort(), [...TOOL_NAMES].sort(), 'the restriction denies all six tools')
  assert.equal(host.lifted.length, 0, 'nothing is lifted at load')

  // A restriction outlives a preset switch until this plugin lifts it.
  chat.preset = 'standard'
  host.emit('agent-preset/selected', 'chat-agent', 'standard')
  assert.deepEqual(host.lifted, ['chat-agent'], 'leaving the hidden preset lifts the restriction')
  host.emit('agent-preset/selected', 'chat-agent', 'standard')
  assert.equal(host.restricted.length, 1, 'a repeated selection does not re-restrict a visible Agent')

  chat.preset = 'chat'
  host.emit('agent-preset/selected', 'chat-agent', 'chat')
  assert.deepEqual(host.idsRestricted(), ['chat-agent', 'chat-agent'], 're-entering the hidden preset restricts again')

  // A newly created Agent is gated before its first turn.
  host.emit('agent/created', { agent: host.makeAgent('late-chat', 'chat') })
  host.emit('agent/created', { agent: host.makeAgent('late-standard', 'standard') })
  assert.deepEqual(host.idsRestricted(), ['chat-agent', 'chat-agent', 'late-chat'], 'agent/created gates new Agents')

  // A volatile config change re-evaluates every live Agent.
  host.setHidden([])
  host.emit('loader/volatile-update', [['hideInPresets']])
  assert.deepEqual(
    host.lifted,
    ['chat-agent', 'chat-agent', 'late-chat'],
    'an empty list lifts every restriction, including the one re-entered after a switch',
  )
  assert.equal(host.idsRestricted().length, 3, 'an empty list restricts nobody')

  host.setHidden(['minimal', 'chat'])
  host.emit('loader/volatile-update', [['hideInPresets']])
  assert.deepEqual(host.idsRestricted().slice(3), ['chat-agent', 'late-chat'], 'a changed list re-restricts')

  // A disposed Agent's restriction died with its scope; unloading must not lift it twice.
  const disposed = host.makeAgent('disposed-chat', 'chat')
  host.emit('agent/created', { agent: disposed })
  host.emit('agent/disposed', { agent: disposed })
  host.agents.delete('disposed-chat')
  for (const dispose of host.cleanups) dispose()
  assert.deepEqual(host.lifted.slice(-2).sort(), ['chat-agent', 'late-chat'], 'unload lifts only live restrictions')
  assert.equal(host.lifted.includes('disposed-chat'), false, 'a disposed Agent is never lifted')
  assert.equal(standard.preset, 'standard')
  assert.equal(unbound.preset, undefined)
}

// A deployment without an Agent preset registry composes no preset, so nothing is hidden.
{
  const host = createHost({ withPresets: false })
  host.makeAgent('any-agent', 'chat')
  applyHost(host.ctx, host.config)
  assert.equal(host.restricted.length, 0, 'no registry means no gate')
  assert.deepEqual([...host.registered.keys()].length, TOOL_NAMES.length, 'the tools are still registered')
}

// A refused restriction is reported, never thrown into Agent creation.
{
  const host = createHost()
  host.setFailRestrict(true)
  host.makeAgent('chat-agent', 'chat')
  assert.doesNotThrow(() => applyHost(host.ctx, host.config), 'a gate failure does not break plugin activation')
  assert.equal(host.warnings.length, 1, 'the failure is reported once')
  assert.match(host.warnings[0], /session-tools: cannot apply the preset gate to agent "chat-agent"/)
  assert.match(host.warnings[0], /restriction refused/)
}

// --- Client gate --------------------------------------------------------------

const modules = { react: React, 'react/jsx-runtime': jsxRuntime }
let client
runInNewContext(readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8'), {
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

/**
 * One browser double whose list snapshot carries the recorded presets.
 * @param options - recorded presets per Session, the Remote composition read, and the synced config.
 * @returns the context to activate and an accessor for the registered command.
 */
function createClient({ byId = {}, composed, config } = {}) {
  let command
  const ctx = {
    inject: (_deps, activate) => activate(ctx),
    effect: activate => activate(),
    slots: { inject: () => {}, register: () => {} },
    commandUi: { register: spec => { command = spec; return () => { command = undefined } } },
    inputTriggers: { registerSource: () => {} },
    sessions: {
      list: { getSnapshot: () => ({ ids: Object.keys(byId), byId, phase: 'ready' }) },
      scope: () => undefined,
    },
    conversation: { input: { for: () => ({ setDraft() {} }) } },
    workspaces: { list: { getSnapshot: () => ({ phase: 'ready', archivedSessionIds: [] }) } },
    ...(composed === undefined ? {} : { remote: { agentPresets: { composed } } }),
    get: () => undefined,
  }
  client.apply(ctx, config)
  assert.ok(command, 'the /session-msg row is registered')
  return { available: sessionId => command.available({ sessionId }) }
}

const tick = () => new Promise(resolve => setTimeout(resolve, 0))

// A recorded preset answers synchronously from the list snapshot.
{
  const gate = createClient({
    byId: {
      'chat-session': { id: 'chat-session', blank: false, projectionValues: { agentPreset: 'chat' } },
      'standard-session': { id: 'standard-session', blank: false, projectionValues: { agentPreset: 'standard' } },
      'null-session': { id: 'null-session', blank: true, projectionValues: { agentPreset: null } },
    },
    composed: async () => ({ ok: true, value: 'chat' }),
  })
  assert.equal(gate.available('chat-session'), false, 'a chat Session hides the command')
  assert.equal(gate.available('standard-session'), true, 'a standard Session keeps it')
  assert.equal(gate.available('unknown-session'), true, 'an unknown Session keeps it')
}

// A Session whose log records none is read from the Host once; the first menu still offers the row.
{
  let reads = 0
  const gate = createClient({
    byId: { 'blank-session': { id: 'blank-session', blank: true } },
    composed: async () => { reads++; return { ok: true, value: 'chat' } },
  })
  assert.equal(gate.available('blank-session'), true, 'the first menu before the read settles keeps the row')
  await tick()
  assert.equal(gate.available('blank-session'), false, 'the settled read hides the row')
  assert.equal(gate.available('blank-session'), false, 'the answer is cached')
  assert.equal(reads, 1, 'the composition is read once per Session')
}

// A refused or empty read never hides the row.
{
  const refused = createClient({
    byId: { 'blank-session': { id: 'blank-session', blank: true } },
    composed: async () => { throw new Error('offline') },
  })
  refused.available('blank-session')
  await tick()
  assert.equal(refused.available('blank-session'), true, 'a failed read keeps the row')

  const unbound = createClient({
    byId: { 'blank-session': { id: 'blank-session', blank: true } },
    composed: async () => ({ ok: true, value: null }),
  })
  unbound.available('blank-session')
  await tick()
  assert.equal(unbound.available('blank-session'), true, 'a Session without a composition keeps the row')
}

// The synced configuration decides; an absent one falls back to the shipped default.
{
  const byId = {
    'chat-session': { id: 'chat-session', blank: false, projectionValues: { agentPreset: 'chat' } },
    'minimal-session': { id: 'minimal-session', blank: false, projectionValues: { agentPreset: 'minimal' } },
  }
  const empty = createClient({ byId, config: { hideInPresets: { get: () => [] } } })
  assert.equal(empty.available('chat-session'), true, 'an empty list hides nothing')

  const widened = createClient({ byId, config: { hideInPresets: { get: () => ['chat', 'minimal'] } } })
  assert.equal(widened.available('chat-session'), false)
  assert.equal(widened.available('minimal-session'), false)

  const unsynced = createClient({ byId, config: { hideInPresets: { get: () => undefined } } })
  assert.equal(unsynced.available('chat-session'), false, 'no synced value falls back to the default list')
  assert.equal(unsynced.available('minimal-session'), true)

  const noRemote = createClient({ byId: { 'blank-session': { id: 'blank-session', blank: true } } })
  assert.equal(noRemote.available('blank-session'), true, 'a browser without the Remote keeps the row')
}

// Switching a blank Session's preset before its first turn invalidates the cached Remote read.
{
  const listeners = new Set()
  let currentPreset = 'chat'
  let reads = 0
  let byId = { 'blank-session': { id: 'blank-session', blank: true } }
  let command
  const ctx = {
    inject: (_deps, activate) => activate(ctx),
    effect: activate => activate(),
    slots: { inject: () => {}, register: () => {} },
    commandUi: { register: spec => { command = spec } },
    inputTriggers: { registerSource: () => {} },
    sessions: {
      list: {
        getSnapshot: () => ({ ids: Object.keys(byId), byId, phase: 'ready' }),
        subscribe: listener => { listeners.add(listener); return () => listeners.delete(listener) },
      },
      scope: () => undefined,
    },
    conversation: { input: { for: () => ({ setDraft() {} }) } },
    workspaces: { list: { getSnapshot: () => ({ phase: 'ready', archivedSessionIds: [] }) } },
    remote: { agentPresets: { composed: async () => { reads++; return { ok: true, value: currentPreset } } } },
    get: () => undefined,
  }
  client.apply(ctx)
  assert.equal(command.available({ sessionId: 'blank-session' }), true)
  await tick()
  assert.equal(command.available({ sessionId: 'blank-session' }), false)
  assert.equal(reads, 1)

  // Unrelated list notification keeps the cached row reference intact.
  for (const listener of listeners) listener()
  assert.equal(command.available({ sessionId: 'blank-session' }), false)
  assert.equal(reads, 1)

  // Updating the blank Session's row invalidates the cache and triggers a fresh composed read.
  currentPreset = 'standard'
  byId = { 'blank-session': { id: 'blank-session', blank: true, updatedAt: 42 } }
  for (const listener of listeners) listener()
  assert.equal(command.available({ sessionId: 'blank-session' }), true)
  await tick()
  assert.equal(command.available({ sessionId: 'blank-session' }), true)
  assert.equal(reads, 2)
}

console.log('preset gate: all assertions passed')
