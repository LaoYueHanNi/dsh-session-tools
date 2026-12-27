<div align="center">

<img src="./icon.svg" width="64" height="64" alt="dsh-session-tools icon" />

# dsh-session-tools

**Cross-Session messaging, creation/forking, and multi-entry handoff plugin for [DeepSeek Harness (dsh)][dsh].**

<p>
  <a href="https://www.npmjs.com/package/@laoyuehanni/dsh-session-tools"><img src="https://img.shields.io/npm/v/%40laoyuehanni%2Fdsh-session-tools?color=cb3837" alt="npm version" height="20" /></a>
  <a href="https://www.npmjs.com/package/@laoyuehanni/dsh-session-tools"><img src="https://img.shields.io/npm/dm/%40laoyuehanni%2Fdsh-session-tools?color=0ea5e9" alt="npm downloads" height="20" /></a>
  <a href="https://github.com/deepseek-ai/deepseek-harness"><img src="https://img.shields.io/badge/dsh-%3E%3D0.3.0--rc.1-6366f1" alt="dsh >= 0.3.0-rc.1" height="20" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/github/license/LaoYueHanNi/dsh-session-tools" alt="MIT License" height="20" /></a>
</p>

[简体中文](./README.zh.md) · **English**

[Installation](#installation) · [Tools](#tools) · [Delivery model](#delivery-model) · [Quick entry points](#the-session-message-flow--quick-entry-points) · [Configuration](#configuration) · [Development](#development)

</div>

<p align="center">
  <img src="docs/images/hero.jpg" alt="dsh-session-tools — Cross-Session messaging, creation/forking, and multi-entry handoff plugin for DeepSeek Harness" width="100%" />
</p>

---

## Highlights

| Capability | One-liner |
| --- | --- |
| **Six cross-Session tools** | Provides `session_list`, `session_models`, `session_presets`, `session_send`, `session_read`, and `session_create`, all declared `host: 'independent'` for both local and SSH/remote execution host Sessions. |
| **One-way delivery contract** | `session_send` is fire-and-forget so senders never read or poll targets; `reply: true` appends a return address so the receiver can send results back with `session_send`. |
| **Create & fork Sessions** | `session_create` creates Sessions by path or spoken name in a registered Workspace, or forks existing context via `forkFrom`, with optional model route and Agent preset selection. |
| **Handoff cards & inline chips** | Sends, creations, and forks show clickable receipt cards; incoming Web cards preview and expand; on DSH 0.3+, sent `[Target session: <id>]` markers render as clickable inline Session chips. |
| **Multi-entry handoffs, panel & Sidebar tab** | Pick targets from the composer `/` menu (**Session message**), sidebar right-click (**Message this Session**), or message selection bar (**Send to Session**); track outbound handoffs in the right-hand Session panel, and open the right Sidebar's **Session messages** tab to browse everything this Session sent and received in reverse chronological order. |
| **Preset-scoped gating** | `hideInPresets` (default `['chat']`) hides all six tools and the `/session-msg` entry for matching Agent presets, re-evaluated live. |

> There is deliberately **no verbatim-delivery command**: to send text unchanged, just say it in that Session yourself.

---

## Installation

Requires **dsh `>=0.3.0-rc.1`**, **Node `>=22.19`**, and a **Web profile** (type-checked and contract-tested against `0.4.0-rc.1`, with dual runtime compatibility for `0.3.x` and `0.4.x`; optional UI extensions attach conditionally and degrade gracefully on minimal profiles or earlier `0.3.x` hosts).

```sh
dsh plugin --profile web add @laoyuehanni/dsh-session-tools
```

> [!TIP]
> The package declares `dsh.bundle`, so it joins the profile's bundle stack automatically — no manual profile editing. Restart the profile (or reload the plugin) afterwards.

```sh
# Update the plugin
dsh plugin --profile web update @laoyuehanni/dsh-session-tools

# Remove the plugin
dsh plugin --profile web remove @laoyuehanni/dsh-session-tools
```

**Verify it**: ask the model *"list the Sessions I can message"* (`session_list`), then *"send … to …"* (`session_send`). Typing `/` yourself shows the **Session message** row.

---

## Tools

| Tool | What it does | When the model should reach for it |
| --- | --- | --- |
| `session_list` | Lists visible Sessions: id, title, cwd, Workspace id, creation and latest activity time, running flag, preset, archived / delegated flags; supports `workspace` and `includeArchived` filters | To resolve a conversation the user names in prose, or check whether a target is running before choosing `queue` vs `steer` |
| `session_models` | Lists every route the Host can run in a new Session, with display names, reasoning efforts, and the default selection | Before `session_create` names a model or effort, or when the user asks what is available |
| `session_presets` | Lists every Agent preset the Host can run in a new Session, with display names, descriptions, and the default mark | Before `session_create` names a preset, or when the user refers to a preset informally |
| `session_send` | Delivers one message into another Session's inbox | To hand work to another conversation, or to answer one that handed work here |
| `session_read` | Projects recent `user` / `assistant` text rows of one Session | Only when the user asks what that Session said — never to follow up on a send |
| `session_create` | Creates a Session in a registered Workspace or forks an existing Session via `forkFrom`, optionally titles it and selects its model, and delivers its required first message | To move separate work into its own conversation, or branch current context in parallel |

Targets resolve by exact id, then exact title, then case-insensitive substring; an ambiguous title returns candidates instead of guessing. Sending to the calling Session, to a delegated subagent Session, or to an archived Session is refused with an explanation.

<details>
<summary>Details: <code>session_create</code> directory, model route, preset resolution, and fork rules</summary>

- **Three ways to specify `cwd`**: an absolute path, a path relative to the calling Session, or the name the user actually said — a Workspace title, a directory's last segment like `alpha`, or a Session title. Spoken names resolve against the Workspaces and Session directories this Host already knows; a name matching several is refused with candidates, and an unknown one lists what is known.
- **Required first message**: a Session that never received an event carries no sidebar row, so a creation with no first message would produce something the user cannot see or open; the tool refuses it instead. For an empty conversation, use the sidebar's new-session button.
- **Optional model route**: pass `provider` and `model` together (`session_models` lists exact ids and reasoning efforts), optionally with `reasoningEffort`. The selection is recorded before the first message is delivered and never changes your global default model. When omitted, effort reuses your last manual GUI selection for that model, or falls back to the provider-recommended default.
- **Optional Agent preset**: `agentPreset` accepts an exact id or a spoken name ("the coding preset"). Names resolve against the preset roster's display names (`session_presets` lists them; the five built-in DSH presets — Standard / Chat / PTC / Minimal / Creator — carry their shipped Chinese and English names here) before anything is created; ambiguous matches return candidates, misses return the whole roster, and omitting it keeps the configured default. Naming a preset on a Host that composes no roster is refused instead of silently dropped.
- **Optional context fork**: `forkFrom` (`"self"` for the calling Session, or another Session id or title) forks an existing conversation with its history (optionally cut at `forkAtSeq`, defaulting to the latest completed turn boundary) before applying any title/model selection and delivering the first task. Because a forked Session inherits its source Workspace and preset, `forkFrom` cannot be combined with `cwd` or `agentPreset`.

</details>

---

## Delivery model

Delivery is **one-way and fire-and-forget**. A delivered message ends the sender's part whether or not the target answers, and the sender must not read or poll the target afterwards.

When the result matters, set `reply: true`. The plugin then appends a return address to the delivered body:

```
[来自会话「<sender title>」(<sender id>)]

<message>

[回报方式：完成后用 session_send 把结果发给「<sender title>」(<sender id>)。发完即结束，不要等待或轮询。]
```

The receiving model sends its answer back with `session_send`; it arrives in the originating conversation as an ordinary message from another Session. Neither side reads or polls the other.

Both live and cold Sessions use the Host's `prompt` admission with a stable request ID. `accepted` confirms admission. `persisted: true` also confirms that the Host acknowledged a durability checkpoint. After an `unknown` result, retry the same target and message with the returned `requestId`. Reuse the returned Session ID after an unconfirmed first delivery. If creation returns `setup_failed`, fix the reported setup issue before submitting the first message. The Host recovers recorded request IDs from its event history. Deduplication after a process crash depends on the request having reached durable storage. The ordinary user message includes the sender's identity in its text.

---

## The Session message flow & quick entry points

1. **Composer `/` menu**: type `/` and pick **Session message**, then pick a Session from the Workspace-grouped list (searchable; running Sessions carry a badge) to insert a Session chip **at the caret without overwriting** existing text.
2. **Sidebar context menu** (DSH 0.3+): right-click any sendable Session in the sidebar and choose **Message this Session** to insert its chip straight into the currently open main Session's composer.
3. **Message selection bar** (DSH 0.3+): highlight any text in a chat message and click **Send to Session** to quote the excerpt into the composer and open the Session picker immediately.
4. Type your instruction — e.g. *"sync the API change to it and have it regenerate the docs"*.
5. On submit the chip becomes `[Target session: <sessionId>]`; the model reads the marker, composes the actual message, and calls `session_send`. On DSH 0.3+, the sent bubble renders that marker as a clickable inline Session chip.
6. **Right-hand Session panel** (DSH 0.3+): the **Session handoffs** activity lists every Session handed work from the current conversation, with live running state and one-click navigation.
7. **Right Sidebar "Session messages" tab** (DSH 0.3+ with `sidebarRightTabs`): open it from the right Sidebar's `+` guide page or the command palette (`session-tools.messages`) to browse all outbound and inbound cross-Session messages for the current Session in one reverse-chronological list — with All / Sent / Received filters, live peer titles and running/archived status, New / Forked / Reply / Creator badges, multi-byte-safe first-sentence previews, and one-click jump to the peer Session (missing peers display their Session ID and stay non-clickable). Only reads the current Session's own snapshot plus the synced Session list; never reads other Sessions.

The marker is deliberately **not** `@[label](dsh-session:…)`: that URI is what makes the built-in `session-reference` plugin inject a read-only snapshot of the target. The bracket marker is plain context, so no Session content is ever read behind your back.

---

## Configuration

One field, editable live on the plugin's page:

| Field | Type | Default | Meaning |
| --- | --- | --- | --- |
| `hideInPresets` | `string[]` | `['chat']` | Agent preset ids whose Agents never receive the six tools, and whose composer hides the `/session-msg` row. An empty list offers them everywhere. |

```yaml
- insert:
    - id: session-tools
      name: '@laoyuehanni/dsh-session-tools'
      config:
        hideInPresets: ['chat']   # add your own preset ids, or [] to offer them everywhere
```

The tools stay registered on the Host; a hidden preset's Agents are denied them at their own scope, and the gate is re-evaluated whenever a Session changes preset or the list changes. A deployment without an Agent preset registry composes no preset, so nothing is hidden there.

The only runtime dependency is the peer `@deepseek-ai/schemastery` (`>=3.20.0 <4`), which supplies this plugin's `Config` schema. Every other `@deepseek-ai/*` import stays type-only, and the browser bundle resolves React and Cordis from the web shell's frozen module table.

<details>
<summary>Details: key implementation notes</summary>

- **Titles** come from Session projections (`sessionProjections`, with the optional `sessionProjectionCache` for cold rows) — no log folding, so listing stays cheap.
- **Archived / delegated** state comes from `workspaceRegistry.archivedSessionIds` and the Session header's `origin`.
- **Creating a Session** resolves `cwd` to an existing directory first (using filesystem `stat`). When the argument is not a directory, it is matched by name against `workspaceRegistry.list()` titles/paths and the listed Sessions' `cwd` values — separators, case, and padding punctuation are normalized. The directory is then registered as a Workspace (`workspaceRegistry.create`) and the Session is created from that `workspaceId`. An omitted `cwd` inherits the calling Session's directory; a title is applied through `sessionTitle.rename` on a best-effort basis. The first message travels the same handoff path as `session_send`; optional `provider`/`model`/`reasoningEffort` and `agentPreset` routes validate and resolve before creation.
- **Reading a Session** uses `sessionQuery.readSurface(id)` and projects only `text` blocks of `user/message` and `assistant/message` rows. Reasoning, images, files, tool calls, and tool results never enter the result; each message body is capped at 4000 characters.
- **The chip** is a `ReferenceInsert` with `appearance: 'session'`. Its serialization is owned by a trigger source this plugin registers (`codec.serialize`), which emits the bracket marker. When the editor refuses chips, the same marker is appended as plain text after the existing draft.
- **Preset gate**: an Agent whose composition names a preset from `hideInPresets` gets `agent.ctx.tools.restrict({ deny: [...] })` for the six tool names, lifted again when it leaves that preset; the plugin re-evaluates every live Agent on `agent/created`, `agent-preset/selected`, and volatile config changes. The browser half reads the same field through its synced Config: a recorded preset answers synchronously from the Session list snapshot, and a Session whose log records none is read once from `agentPresets.composed`.

</details>

---

## Known limitations

- **Plain text marker on minimal profiles or earlier 0.3.x hosts.** When `uiConversation.userText` and `conversation.user.text.node` are present, the sent `[Target session: <id>]` marker renders as a clickable inline chip; hosts without those slots fall back to plain text.
- **The picker's `detail` slot is left-aligned** in the shared `popupSelect` shell, so the directory and activity time remain combined on the right, though DSH 0.3+ groups rows by Workspace (`group`) and highlights running targets with a dedicated `badge`.
- **No global cross-restart relationship ledger.** Outbound handoffs are aggregated from the current conversation's own history, and inbound provenance survives as the `[来自会话「…」(id)]` envelope in the target's history; after context compaction, call `session_list` to re-derive targets when needed.
- **A Session whose log records no preset shows the row once.** `/session-msg` availability is synchronous, while a blank Session's composition is read from the Host asynchronously, so the first `/` menu opened before that read settles still lists the row. Switching presets before the first turn invalidates the cached read when the Session row updates, and every later menu answers from the latest snapshot.

---

## Development

```sh
pnpm install
pnpm run typecheck        # tsc --noEmit
pnpm run build:all        # tsc -> lib/, then tsdown -> lib/client.js
pnpm run check:decisions  # decision-record validation
pnpm test                 # Verify the built Host and Client entries in lib/
```

`lib/` is build output and never committed; `prepublishOnly` runs typecheck, decision-record validation, build, and tests before every publish.

Non-trivial changes carry a decision record under [`docs/decisions/`](./docs/decisions) — see its [README](./docs/decisions/README.md) for the format and lifecycle rules, [`docs/DETAIL.md`](./docs/DETAIL.md) / [`docs/DETAIL.zh.md`](./docs/DETAIL.zh.md) for the plugin detail page text, [`CHANGELOG.md`](./CHANGELOG.md) for the Keep-a-Changelog release history (synced automatically to GitHub Releases on tag push), and [`docs/releases/`](./docs/releases) for detailed per-version notes.

## License

[MIT](./LICENSE)

---

[dsh]: https://github.com/deepseek-ai/deepseek-harness
