#!/usr/bin/env node
/**
 * One-command bilingual README screenshot capturer for dsh-session-tools.
 *
 * Pipeline (mirrors dsh-git-worktree/scripts/capture-readme-shots.mjs):
 *   1. Prepares a tiny fictional workspace directory (`acme-web`).
 *   2. Provisions an isolated `DSH_HOME` whose `web` profile links this plugin,
 *      so the developer's real `~/.dsh` is never read or modified.
 *   3. Boots `dsh web` on a fixed port with an overlay that turns the native
 *      directory chooser into the in-page picker, parses the login URL.
 *   4. Drives the page through Kimi WebBridge (`http://127.0.0.1:10086`):
 *      dismisses onboarding dialogs, adds the fictional workspace, switches
 *      language, opens each target view, and captures its bounding box with
 *      CDP `Page.captureScreenshot` at DPR 2.
 *   5. Closes the tab and stops the server.
 *
 * Usage:
 *   node scripts/capture-readme-shots.mjs
 *   node scripts/capture-readme-shots.mjs --only slash-menu --lang zh
 *   node scripts/capture-readme-shots.mjs --no-build --keep
 *   node scripts/capture-readme-shots.mjs --url http://127.0.0.1:3192/?token=...   (reuse a running server)
 *
 * Output: docs/images/<shot>.png (en) and docs/images/<shot>_zh.png (zh).
 */
import { spawn, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(__dirname, '..')
const OUT_DIR = path.join(REPO_ROOT, 'docs', 'images')
const IS_WIN = process.platform === 'win32'
let KIMI_BASE = process.env.KIMI_WEBBRIDGE_URL || 'http://127.0.0.1:10086'
const SESSION_NAME = 'dsh-session-tools-readme-shots'
const PROFILE = 'web'
const ALL_SHOTS = ['slash-menu', 'session-panel', 'plugin-settings']

const PICKER_OVERLAY = `# Makes the adaptive directory picker resolve the in-browser dialog (mirrors deepseek-harness apps/web/tests/pin-browse-picker.overlay.yml).
- id: connection
  config:
    trustedHosts: !!js ctx.webStartup.trustedHosts.concat(['directory-picker.preview.invalid'])
`

function parseArgs(argv) {
  const o = {
    url: '',
    webbridge: KIMI_BASE,
    only: [...ALL_SHOTS],
    langs: ['en', 'zh'],
    port: 3192,
    home: path.join(os.tmpdir(), 'dsh-session-tools-shots-home'),
    demoRoot: path.join(os.tmpdir(), 'dsh-session-tools-demo'),
    width: 1560,
    height: 1180,
    dpr: 2,
    build: true,
    keep: false,
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--url') o.url = argv[++i]
    else if (a === '--webbridge') o.webbridge = argv[++i]
    else if (a === '--only') o.only = argv[++i].split(',').map(s => s.trim()).filter(Boolean)
    else if (a === '--lang') {
      const v = argv[++i]
      o.langs = v === 'both' ? ['en', 'zh'] : v.split(',').map(s => s.trim()).filter(Boolean)
    } else if (a === '--port') o.port = Number(argv[++i])
    else if (a === '--home') o.home = argv[++i]
    else if (a === '--demo-root') o.demoRoot = argv[++i]
    else if (a === '--width') o.width = Number(argv[++i])
    else if (a === '--height') o.height = Number(argv[++i])
    else if (a === '--dpr') o.dpr = Number(argv[++i])
    else if (a === '--no-build') o.build = false
    else if (a === '--keep') o.keep = true
    else if (a === '--help' || a === '-h') {
      console.log(
        `Usage: node scripts/capture-readme-shots.mjs [--only ${ALL_SHOTS.join(',')}] [--lang en|zh|both] [--port 3192] [--home <dir>] [--url <running-server-url>] [--webbridge http://127.0.0.1:10086] [--no-build] [--keep]`,
      )
      process.exit(0)
    }
  }
  o.home = path.resolve(o.home)
  o.demoRoot = path.resolve(o.demoRoot)
  return o
}

const sleep = ms => new Promise(r => setTimeout(r, ms))

function prepareDemoWorkspace(demoRoot) {
  const wsDir = path.join(demoRoot, 'acme-web')
  fs.mkdirSync(wsDir, { recursive: true })
  const readme = path.join(wsDir, 'README.md')
  if (!fs.existsSync(readme)) {
    fs.writeFileSync(readme, '# acme-web\n\nFictional demo workspace for dsh-session-tools screenshots.\n')
  }
  return wsDir
}

// ───────────────────────── WebBridge helpers ─────────────────────────

let TAB_ID
/** '' for English, '_zh' for Chinese output files. */
let LANG_SUFFIX = ''

async function kimiCmd(action, args = {}) {
  const body = { action, args: TAB_ID && action !== 'navigate' ? { ...args, tabId: TAB_ID } : args, session: SESSION_NAME }
  const r = await fetch(`${KIMI_BASE}/command`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(35000),
  })
  const json = await r.json()
  if (!json.ok) throw new Error(`Kimi ${action} failed: ${json.error?.code || ''} ${json.error?.message || JSON.stringify(json)}`)
  return json.data
}

const evalJs = async code => (await kimiCmd('evaluate', { code }))?.value
const cdp = (method, params = {}) => kimiCmd('cdp', { method, params })

async function waitFor(expr, timeoutMs = 8000, label = expr) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await evalJs(`(() => { try { return Boolean(${expr}) } catch { return false } })()`)) return true
    await sleep(150)
  }
  throw new Error(`Timed out waiting for: ${label}`)
}

const PAGE_HELPERS = `(() => {
  if (window.__dst) return true
  const visible = el => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' }
  const label = el => ((el.getAttribute('aria-label') || '') + '\\u0000' + (el.textContent || '').replace(/\\s+/g, ' ').trim())
  const exact = (el, texts) => { const [a, t] = label(el).split('\\u0000'); return texts.some(x => a === x || t === x) }
  const prefix = (el, texts) => { const [a, t] = label(el).split('\\u0000'); return texts.some(x => a.startsWith(x) || t.startsWith(x)) }
  const SEL = 'button,[role=button],[role=menuitem],[role=option],[role=tab],a'
  window.__dst = {
    visible,
    find(texts, root) { const all = [...(root || document).querySelectorAll(SEL)].filter(visible); return all.find(el => exact(el, texts)) || all.find(el => prefix(el, texts)) },
    click(texts, root) { const el = this.find(texts, root); if (!el) return false; el.click(); return true },
    rect(els) {
      const rs = els.filter(Boolean).map(e => e.getBoundingClientRect())
      if (!rs.length) return null
      const l = Math.min(...rs.map(r => r.left)), t = Math.min(...rs.map(r => r.top))
      const rr = Math.max(...rs.map(r => r.right)), b = Math.max(...rs.map(r => r.bottom))
      return { x: l, y: t, width: rr - l, height: b - t }
    },
    composerInput() {
      return [...document.querySelectorAll('textarea,[contenteditable=true]')].find(visible) || null
    },
    menus() { return [...document.querySelectorAll('[role=menu],[role=listbox]')].filter(visible) },
    dialogs() { return [...document.querySelectorAll('[role=dialog]')].filter(visible) },
    sidebarRight() {
      const s = document.querySelector('[data-sidebar-scrollport]')
      if (!s) return 0
      let el = s
      while (el.parentElement && el.getBoundingClientRect().height < innerHeight * 0.6) el = el.parentElement
      return el.getBoundingClientRect().right
    },
  }
  return true
})()`

const ensureHelpers = () => evalJs(PAGE_HELPERS)
const clickText = async (texts, root = 'document') => evalJs(`(() => window.__dst.click(${JSON.stringify(texts)}, ${root}))()`)
const mustClick = async (texts, what, root = 'document') => {
  if (!(await clickText(texts, root))) throw new Error(`Could not click ${what || texts.join('/')}`)
}
const escape = () => evalJs(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`)

// ───────────────────────── Page setup ─────────────────────────

async function dismissOnboarding() {
  for (let i = 0; i < 6; i++) {
    await sleep(500)
    const acted = await evalJs(`(() => {
      const g = window.__dst, d = g.dialogs()[0]
      if (!d) return 'none'
      if (g.click(['继续', 'Continue'], d)) return 'continue'
      if (g.click(['关闭', 'Close'], d)) return 'close'
      return 'unknown'
    })()`)
    if (acted === 'none') return
  }
}

async function addWorkspace(wsPath) {
  await mustClick(['添加工作区', 'Add workspace'], 'Add workspace')
  await waitFor(`window.__dst.dialogs().length`, 6000, 'directory picker dialog')
  await sleep(300)
  await evalJs(`(() => {
    const d = window.__dst.dialogs()[0]
    window.__dst.click(['编辑路径', 'Edit path'], d)
  })()`)
  await waitFor(`(() => { const d = window.__dst.dialogs()[0]; return Boolean(d && [...d.querySelectorAll('input')].find(window.__dst.visible)) })()`, 4000, 'path input')
  const set = await evalJs(`(() => {
    const d = window.__dst.dialogs()[0]
    const input = [...d.querySelectorAll('input')].find(i => window.__dst.visible(i))
    if (!input) return false
    input.focus()
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(wsPath)})
    input.dispatchEvent(new Event('input', { bubbles: true }))
    return true
  })()`)
  if (!set) throw new Error('Directory picker has no path input')
  await sleep(200)
  await evalJs(`(() => {
    const d = window.__dst.dialogs()[0]
    const input = [...d.querySelectorAll('input')].find(i => window.__dst.visible(i))
    input?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }))
  })()`)
  await waitFor(`(() => { const d = window.__dst.dialogs()[0]; return Boolean(d && !d.querySelector('input')) })()`, 5000, 'picker navigated to path')
  await sleep(300)
  await mustClick(['打开', 'Open', '选择此目录', 'Select this folder'], 'confirm workspace directory', 'window.__dst.dialogs()[0]')
  await waitFor(`!window.__dst.dialogs().length`, 6000, 'directory picker closed')
  await sleep(600)
}

async function switchLocale(lang) {
  await escape()
  await sleep(200)
  await mustClick(['设置', 'Settings'], 'Settings')
  await waitFor(`window.__dst.dialogs().length`, 5000, 'Settings dialog')
  await sleep(300)
  const target = lang === 'zh' ? ['简体中文', '中文'] : ['English']
  await clickText(['通用', 'General'], 'window.__dst.dialogs()[0]')
  await sleep(200)
  await evalJs(`(() => {
    const d = window.__dst.dialogs()[0]
    if (!d) return false
    const btns = [...d.querySelectorAll('button,[role=radio],[role=option]')].filter(window.__dst.visible)
    const hit = btns.find(b => ${JSON.stringify(target)}.some(t => (b.textContent || '').includes(t)))
    if (hit) { hit.click(); return true }
    return false
  })()`)
  await sleep(400)
  await escape()
  await sleep(300)
}

async function resetUi() {
  for (let i = 0; i < 3; i++) {
    await escape()
    await sleep(120)
  }
}

async function capture(rectExpr, name, pad = 24) {
  const box = await evalJs(`(() => {
    const r = (${rectExpr})
    if (!r || r.width < 10 || r.height < 10) return null
    const sr = window.__dst.sidebarRight()
    const x = Math.max(sr, r.x - ${pad})
    const y = Math.max(0, r.y - ${pad})
    const right = Math.min(innerWidth, r.x + r.width + ${pad})
    const bottom = Math.min(innerHeight, r.y + r.height + ${pad})
    return { x, y, width: right - x, height: bottom - y, scale: 1 }
  })()`)
  if (!box) throw new Error(`Empty capture bounds for ${name}`)

  await evalJs(`(() => { const v = document.getElementById('kimi-webbridge-agent-visuals'); if (v) v.style.visibility = 'hidden' })()`)
  try {
    const res = await cdp('Page.captureScreenshot', { format: 'png', clip: box, fromSurface: true })
    fs.mkdirSync(OUT_DIR, { recursive: true })
    const outPath = path.join(OUT_DIR, `${name}${LANG_SUFFIX}.png`)
    fs.writeFileSync(outPath, Buffer.from(res.data, 'base64'))
    console.log(`   saved ${path.relative(REPO_ROOT, outPath)} (${Math.round(box.width)}x${Math.round(box.height)} CSS px)`)
  } finally {
    await evalJs(`(() => { const v = document.getElementById('kimi-webbridge-agent-visuals'); if (v) v.style.visibility = '' })()`)
  }
}

// ───────────────────────── Shots ─────────────────────────

const SHOTS = {
  async 'slash-menu'() {
    await resetUi()
    const ok = await evalJs(`(() => {
      const el = window.__dst.composerInput()
      if (!el) return false
      el.focus()
      if (el.tagName === 'TEXTAREA') {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, '/')
        el.dispatchEvent(new Event('input', { bubbles: true }))
      } else {
        document.execCommand('insertText', false, '/')
      }
      return true
    })()`)
    if (!ok) throw new Error('Composer input not found')
    await waitFor(`window.__dst.menus().length || document.body.innerText.includes('会话消息') || document.body.innerText.includes('Session message')`, 5000, 'slash menu')
    await sleep(400)
    await capture(
      `window.__dst.rect([window.__dst.composerInput(), ...window.__dst.menus()])`,
      'slash-menu',
      32,
    )
    await resetUi()
  },

  async 'session-panel'() {
    await resetUi()
    await clickText(['跨会话交接', 'Session handoffs'])
    await sleep(500)
    await capture(
      `(() => {
        const panel = [...document.querySelectorAll('aside,section,[role=region]')].filter(window.__dst.visible).find(el => /跨会话交接|Session handoffs/.test(el.textContent || ''))
        return window.__dst.rect([panel || document.body])
      })()`,
      'session-panel',
      16,
    )
    await resetUi()
  },

  async 'plugin-settings'() {
    await resetUi()
    await mustClick(['设置', 'Settings'], 'Settings')
    await waitFor(`window.__dst.dialogs().length`, 5000, 'Settings dialog')
    await sleep(300)
    await clickText(['插件', 'Plugins'], 'window.__dst.dialogs()[0]')
    await sleep(400)
    await evalJs(`(() => {
      const d = window.__dst.dialogs()[0]
      if (!d) return
      const hit = [...d.querySelectorAll('button,a,[role=listitem]')].filter(window.__dst.visible).find(el => /dsh-session-tools|session-tools/.test(el.textContent || ''))
      hit?.click()
    })()`)
    await sleep(500)
    await capture(`window.__dst.rect([window.__dst.dialogs()[0]])`, 'plugin-settings', 24)
    await resetUi()
  },
}

// ───────────────────────── Environment ─────────────────────────

function sh(cmd, args, env = {}) {
  const bin = IS_WIN ? `${cmd}.cmd` : cmd
  return execFileSync(bin, args, {
    cwd: REPO_ROOT,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'inherit'],
    encoding: 'utf8',
    shell: IS_WIN,
  })
}

function ensureProfile(home) {
  fs.mkdirSync(home, { recursive: true })
  const pkgPath = path.join(home, 'profiles', PROFILE, 'package.json')
  const pkg = fs.existsSync(pkgPath) ? JSON.parse(fs.readFileSync(pkgPath, 'utf8')) : {}
  if (!pkg.dependencies?.['@laoyuehanni/dsh-session-tools']) {
    console.log('• Linking plugin into the profile …')
    sh('dsh', ['plugin', '--profile', PROFILE, 'add', `link:${REPO_ROOT}`], { DSH_HOME: home })
  }
}

function startServer(home, port) {
  fs.rmSync(path.join(home, 'storages'), { recursive: true, force: true })
  fs.rmSync(path.join(home, 'sessions'), { recursive: true, force: true })
  const overlay = path.join(home, 'picker.overlay.yml')
  fs.writeFileSync(overlay, PICKER_OVERLAY)
  const child = spawn(
    IS_WIN ? 'dsh.cmd' : 'dsh',
    ['--profile', PROFILE, '--patch', overlay, '--no-open', '--port', String(port)],
    { env: { ...process.env, DSH_HOME: home }, stdio: ['ignore', 'pipe', 'pipe'], shell: IS_WIN },
  )
  return new Promise((resolve, reject) => {
    let buf = ''
    const timer = setTimeout(() => reject(new Error(`dsh web did not print its URL in 90s:\n${buf}`)), 90000)
    const onData = d => {
      buf += d.toString()
      const m = buf.match(/dsh web: (http:\/\/\S+)/)
      if (m) {
        clearTimeout(timer)
        resolve({ child, url: m[1] })
      }
    }
    child.stdout.on('data', onData)
    child.stderr.on('data', onData)
    child.on('exit', code => reject(new Error(`dsh exited early (${code}):\n${buf}`)))
  })
}

async function main() {
  const opts = parseArgs(process.argv.slice(2))
  KIMI_BASE = opts.webbridge
  const status = await fetch(`${KIMI_BASE}/status`, { signal: AbortSignal.timeout(8000) }).then(r => r.json()).catch(() => null)
  if (!status?.extension_connected) {
    throw new Error(`Kimi WebBridge extension is not connected at ${KIMI_BASE}`)
  }

  let server
  let url = opts.url
  try {
    if (!url) {
      if (opts.build) {
        console.log('• Building plugin …')
        sh('pnpm', ['run', 'build:all'])
      }
      console.log('• Preparing demo workspace …')
      const ws = prepareDemoWorkspace(opts.demoRoot)
      ensureProfile(opts.home)
      console.log('• Starting dsh web …')
      server = await startServer(opts.home, opts.port)
      url = server.url
      opts.ws = fs.realpathSync(ws)
    }
    const nav = await kimiCmd('navigate', { url, newTab: true, group_title: 'session-tools README shots' })
    TAB_ID = nav.tabId
    await cdp('Emulation.setDeviceMetricsOverride', { width: opts.width, height: opts.height, deviceScaleFactor: opts.dpr, mobile: false })
    await sleep(2500)
    await ensureHelpers()
    await dismissOnboarding()
    if (!opts.url) await addWorkspace(opts.ws)
    for (const lang of opts.langs) {
      console.log(`• Language: ${lang}`)
      await switchLocale(lang)
      LANG_SUFFIX = lang === 'zh' ? '_zh' : ''
      await ensureHelpers()
      for (const name of opts.only) {
        if (!SHOTS[name]) throw new Error(`Unknown shot "${name}"`)
        console.log(` - ${name}`)
        await SHOTS[name]()
        await resetUi()
      }
    }
  } finally {
    try { await cdp('Emulation.clearDeviceMetricsOverride') } catch { /* tab may already be closed */ }
    if (TAB_ID && !opts.keep) {
      try { await kimiCmd('close_tab') } catch { /* already closed */ }
    }
    if (server && !opts.keep) {
      if (IS_WIN && server.child.pid) {
        try { execFileSync('taskkill', ['/PID', String(server.child.pid), '/T', '/F'], { stdio: 'ignore' }) } catch { /* already exited */ }
      } else {
        server.child.kill('SIGTERM')
      }
    }
  }
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
