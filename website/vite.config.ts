import { copyFileSync, createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { extname, resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { parseChangelogMarkdown } from './changelog-parser'

const ROOT_DIR = resolve(__dirname, '..')
const DOCS_IMAGES_DIR = resolve(ROOT_DIR, 'docs/images')
const ROOT_ICON_PATH = resolve(ROOT_DIR, 'icon.svg')
const ROOT_PKG_PATH = resolve(ROOT_DIR, 'package.json')
const ROOT_CHANGELOG_PATH = resolve(ROOT_DIR, 'CHANGELOG.md')
const ROOT_SRC_INDEX_PATH = resolve(ROOT_DIR, 'src/index.ts')

const VIRTUAL_CHANGELOG_ID = 'virtual:changelog'
const RESOLVED_VIRTUAL_CHANGELOG_ID = `\0${VIRTUAL_CHANGELOG_ID}`

const rootPkg = JSON.parse(readFileSync(ROOT_PKG_PATH, 'utf8')) as {
  name: string
  version: string
  license?: string
  engines?: { dsh?: string; node?: string }
  repository?: { url?: string }
}

/**
 * 构建期自动从主入口源码识别已注册的 session_* 工具数量（随发版同步，避免手写过时）。
 */
function readRegisteredToolCount(): number {
  if (!existsSync(ROOT_SRC_INDEX_PATH)) return 6
  try {
    const src = readFileSync(ROOT_SRC_INDEX_PATH, 'utf8')
    const names = new Set<string>()
    const re = /\bname:\s*['"](session_[a-z0-9_]+)['"]/g
    let match: RegExpExecArray | null
    while ((match = re.exec(src)) !== null) {
      if (match[1]) names.add(match[1])
    }
    return names.size > 0 ? names.size : 6
  } catch {
    return 6
  }
}

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.svg'])

const MIME_MAP: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
}

/**
 * 将仓库根目录的 docs/images/、icon.svg 与 CHANGELOG.md 直接映射为站点单源事实（SSOT）：
 * - 开发 / 预览模式：拦截 /screenshots/* 与 /icon.svg 实时直出，监听 CHANGELOG.md 热更新
 * - 生产构建：打包完成后同步复制到 dist/screenshots/ 与 dist/icon.svg
 */
function repoAssetsPlugin(basePath: string): Plugin {
  const normalizedBase = basePath.endsWith('/') ? basePath : `${basePath}/`

  const resolveAssetFile = (rawUrl: string | undefined): string | null => {
    if (!rawUrl) return null
    const pathname = rawUrl.split('?')[0] ?? ''
    const rel = pathname.startsWith(normalizedBase)
      ? pathname.slice(normalizedBase.length)
      : pathname.replace(/^\/+/, '')

    if (rel === 'icon.svg') {
      return existsSync(ROOT_ICON_PATH) ? ROOT_ICON_PATH : null
    }
    if (rel.startsWith('screenshots/')) {
      const filename = rel.slice('screenshots/'.length)
      if (!filename || filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
        return null
      }
      const ext = extname(filename).toLowerCase()
      if (!IMAGE_EXTS.has(ext)) return null
      const fullPath = resolve(DOCS_IMAGES_DIR, filename)
      return existsSync(fullPath) && statSync(fullPath).isFile() ? fullPath : null
    }
    return null
  }

  return {
    name: 'repo-assets-ssot',
    resolveId(id) {
      if (id === VIRTUAL_CHANGELOG_ID) return RESOLVED_VIRTUAL_CHANGELOG_ID
      return null
    },
    load(id) {
      if (id !== RESOLVED_VIRTUAL_CHANGELOG_ID) return null
      const md = existsSync(ROOT_CHANGELOG_PATH) ? readFileSync(ROOT_CHANGELOG_PATH, 'utf8') : ''
      const releases = parseChangelogMarkdown(md)
      return `export const CHANGELOG_RELEASES = ${JSON.stringify(releases)};\nexport default CHANGELOG_RELEASES;\n`
    },
    transformIndexHtml: {
      order: 'post',
      handler() {
        return [
          {
            tag: 'link',
            attrs: {
              rel: 'icon',
              type: 'image/svg+xml',
              href: `${normalizedBase}icon.svg`,
            },
            injectTo: 'head',
          },
        ]
      },
    },
    configureServer(server) {
      server.watcher.add(ROOT_CHANGELOG_PATH)
      server.watcher.on('change', (file) => {
        if (resolve(file) === ROOT_CHANGELOG_PATH) {
          const mod = server.moduleGraph.getModuleById(RESOLVED_VIRTUAL_CHANGELOG_ID)
          if (mod) server.moduleGraph.invalidateModule(mod)
          server.ws.send({ type: 'full-reload' })
        }
      })
      server.middlewares.use((req, res, next) => {
        const filePath = resolveAssetFile(req.url)
        if (!filePath) return next()
        const ext = extname(filePath).toLowerCase()
        res.setHeader('Content-Type', MIME_MAP[ext] ?? 'application/octet-stream')
        res.setHeader('Cache-Control', 'no-cache')
        createReadStream(filePath).pipe(res)
      })
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        const filePath = resolveAssetFile(req.url)
        if (!filePath) return next()
        const ext = extname(filePath).toLowerCase()
        res.setHeader('Content-Type', MIME_MAP[ext] ?? 'application/octet-stream')
        createReadStream(filePath).pipe(res)
      })
    },
    closeBundle() {
      const outDir = resolve(__dirname, 'dist')
      const outShots = resolve(outDir, 'screenshots')
      mkdirSync(outShots, { recursive: true })
      if (existsSync(ROOT_ICON_PATH)) {
        copyFileSync(ROOT_ICON_PATH, resolve(outDir, 'icon.svg'))
      }
      if (existsSync(DOCS_IMAGES_DIR)) {
        for (const name of readdirSync(DOCS_IMAGES_DIR)) {
          const ext = extname(name).toLowerCase()
          if (!IMAGE_EXTS.has(ext)) continue
          const srcPath = resolve(DOCS_IMAGES_DIR, name)
          if (statSync(srcPath).isFile()) {
            copyFileSync(srcPath, resolve(outShots, name))
          }
        }
      }
    },
  }
}

export default defineConfig(() => {
  const base = process.env.SITE_BASE ?? '/dsh-session-tools/'
  return {
    base,
    plugins: [react(), repoAssetsPlugin(base)],
    define: {
      __PLUGIN_VERSION__: JSON.stringify(rootPkg.version),
      __PLUGIN_PACKAGE__: JSON.stringify(rootPkg.name),
      __PLUGIN_DSH_ENGINE__: JSON.stringify(rootPkg.engines?.dsh ?? '>=0.3.0-rc.1'),
      __PLUGIN_NODE_ENGINE__: JSON.stringify(rootPkg.engines?.node ?? '>=22.19'),
      __PLUGIN_LICENSE__: JSON.stringify(rootPkg.license ?? 'MIT'),
      __PLUGIN_TOOL_COUNT__: JSON.stringify(readRegisteredToolCount()),
    },
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      rollupOptions: {
        input: {
          main: resolve(__dirname, 'index.html'),
          showcase: resolve(__dirname, 'showcase/index.html'),
          changelog: resolve(__dirname, 'changelog/index.html'),
        },
      },
    },
  }
})
