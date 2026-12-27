export type Lang = 'zh' | 'en'

export const SITE_META = {
  pluginName: 'dsh-session-tools',
  packageName: __PLUGIN_PACKAGE__,
  version: __PLUGIN_VERSION__,
  license: __PLUGIN_LICENSE__,
  toolCount: __PLUGIN_TOOL_COUNT__,
  dshRequirement: `DSH ${__PLUGIN_DSH_ENGINE__}`,
  nodeRequirement: `Node ${__PLUGIN_NODE_ENGINE__}`,
  repoUrl: 'https://github.com/LaoYueHanNi/dsh-session-tools',
  releasesUrl: 'https://github.com/LaoYueHanNi/dsh-session-tools/releases',
  changelogUrl: 'https://github.com/LaoYueHanNi/dsh-session-tools/blob/main/CHANGELOG.md',
  npmUrl: 'https://www.npmjs.com/package/@laoyuehanni/dsh-session-tools',
  dshUrl: 'https://github.com/deepseek-ai/deepseek-harness',
  installCommand: `dsh plugin --profile web add ${__PLUGIN_PACKAGE__}`,
  updateCommand: `dsh plugin --profile web update ${__PLUGIN_PACKAGE__}`,
  /**
   * B 站宣传片链接
   */
  bilibiliVideoUrl: 'https://www.bilibili.com/video/BV1anSEzLEJm/',
} as const

export function assetUrl(relativePath: string): string {
  const base = import.meta.env.BASE_URL
  const cleanBase = base.endsWith('/') ? base : `${base}/`
  return `${cleanBase}${relativePath.replace(/^\/+/, '')}`
}

export function pageUrl(path: '' | 'showcase/' | 'changelog/'): string {
  const base = import.meta.env.BASE_URL
  const cleanBase = base.endsWith('/') ? base : `${base}/`
  return `${cleanBase}${path}`
}

export type ShowcaseCategory = 'all' | 'overview' | 'dispatch' | 'cards' | 'messages'

export interface ShowcaseItem {
  id: string
  index: string
  category: Exclude<ShowcaseCategory, 'all'>
  featured?: boolean
  resolution: string
  /** 仅含中文界面截图时设为 true，英文站下提示 ZH UI 并隐藏无效的灯箱语言切换 */
  zhOnlyUi?: boolean
  files: {
    zh: string
    en: string
  }
  title: Record<Lang, string>
  subtitle: Record<Lang, string>
  painSolved: Record<Lang, string>
  highlights: Record<Lang, string[]>
}

export const SHOWCASE_ITEMS: ShowcaseItem[] = [
  {
    id: 'hero',
    index: '01',
    category: 'overview',
    featured: true,
    resolution: '1344 × 756',
    files: {
      zh: 'screenshots/hero_zh.jpg',
      en: 'screenshots/hero.jpg',
    },
    title: {
      zh: '全景能力一览 · 跨会话派活、建会话分叉与收件追踪',
      en: 'Full Overview · Cross-Session Dispatch, Create / Fork & Tracking',
    },
    subtitle: {
      zh: '围绕「单向投递、发完即结束、忙完主动回报」设计，把 `/` 快捷派活、交接回执卡片、上下文分叉与右侧栏消息追踪无缝融入 DSH Web。',
      en: 'Built around one-way fire-and-forget handoff with async callbacks — bringing / dispatch, receipt cards, context forking and sidebar tracking right into DSH Web.',
    },
    painSolved: {
      zh: '一站消除三大痛点',
      en: 'Eliminates all 3 bottlenecks',
    },
    highlights: {
      zh: ['单向异步 · 绝不轮询', '按目录建会话 / 一键分叉', '本地与 SSH 远程均可用'],
      en: ['One-way async · never polls', 'Create by dir / fork context', 'Local & SSH remote ready'],
    },
  },
  {
    id: 'slash-menu',
    index: '02',
    category: 'dispatch',
    resolution: '1662 × 482',
    zhOnlyUi: true,
    files: {
      zh: 'screenshots/slash-menu_zh.png',
      en: 'screenshots/slash-menu_zh.png',
    },
    title: {
      zh: '输入框 / 菜单「会话消息」与多入口快捷派活',
      en: 'Composer / Menu "Session message" & Multi-Entry Dispatch',
    },
    subtitle: {
      zh: '在输入框敲 `/` 选择「会话消息」，按工作区吸顶分组并附「运行中」角标，选中后在光标处插入会话 Chip（不覆盖已有文字）；同时支持侧边栏右键与聊天划选文字转发。',
      en: 'Type / to open Session message grouped by workspace with live Running badges. Inserts a session chip at the caret without overwriting draft text — also reachable from sidebar right-click and text selection.',
    },
    painSolved: {
      zh: '解决痛点 01 · 人肉传话筒',
      en: 'Solves Pain 01 · Manual Copy-Paste Relay',
    },
    highlights: {
      zh: ['按工作区吸顶分组与实时搜索', '序列化为 [目标会话：<id>]，不暗中灌快照', '支持侧边栏右键与划选文字转发'],
      en: ['Sticky workspace groups & instant search', 'Serializes to [Target session: <id>], no hidden snapshot injection', 'Sidebar right-click & chat selection forward'],
    },
  },
  {
    id: 'handoff-cards',
    index: '03',
    category: 'cards',
    resolution: '1664 × 1676',
    zhOnlyUi: true,
    files: {
      zh: 'screenshots/handoff-cards_zh.png',
      en: 'screenshots/handoff-cards_zh.png',
    },
    title: {
      zh: '交接回执卡片、收件预览展开与气泡内联 Chip',
      en: 'Handoff Receipt Cards, Expandable Inbox & Inline Bubble Chips',
    },
    subtitle: {
      zh: '已发送气泡里的 `[目标会话：<id>]` 直接渲染为可点击跳转的内联 Chip；发送、新建或分叉完成后展示回执卡片；入站消息折叠为首句预览，点击即可展开完整正文。',
      en: 'Sent [Target session: <id>] markers render as clickable inline chips. Outbound sends, creates and forks display clickable receipt cards, while incoming messages collapse to a clean preview that expands on click.',
    },
    painSolved: {
      zh: '解决痛点 02 & 03 · 轻量边界',
      en: 'Solves Pain 02 & 03 · Clean Boundaries',
    },
    highlights: {
      zh: ['发送 / 创建 / 分叉回执一键跳转目标', '入站收件卡片默认折叠，按需展开正文', '适配 DSH 0.3.x 与 0.4.x 双版本渲染'],
      en: ['1-click jump from send / create / fork receipts', 'Collapsible incoming preview cards', 'Compatible with both DSH 0.3.x and 0.4.x'],
    },
  },
  {
    id: 'session-messages',
    index: '04',
    category: 'messages',
    resolution: '1330 × 640',
    zhOnlyUi: true,
    files: {
      zh: 'screenshots/session-messages_zh.png',
      en: 'screenshots/session-messages_zh.png',
    },
    title: {
      zh: '右侧边栏「会话消息」页签集中追踪往来',
      en: 'Right Sidebar "Session messages" Tab for Live Tracking',
    },
    subtitle: {
      zh: '在右侧 Sidebar 标签页按时间倒序混排当前会话发出与收到的全部跨会话消息，支持「全部 / 发出 / 收到」计数过滤、对方实时运行/归档状态与点击直达。仅整理本会话快照，绝不偷读其他会话。',
      en: 'Chronological feed of every outbound and inbound handoff for the current session with All / Sent / Received counts, live target running/archived status, and 1-click navigation — reading only the current session snapshot.',
    },
    painSolved: {
      zh: '解决痛点 01 & 03 · 异步可追踪',
      en: 'Solves Pain 01 & 03 · Async Visibility',
    },
    highlights: {
      zh: ['全部 / 发出 / 收到计数过滤与分页', '标记新建 / 分叉 / 回报 / 创建方类型', '零跨会话偷读，刷新后自动恢复页签'],
      en: ['All / Sent / Received filter counts & pagination', 'Badges for Created / Forked / Reply / Initiator', 'Zero cross-session snooping; persists across reloads'],
    },
  },
]

export interface ToolSummary {
  name: string
  accent: 'sky' | 'emerald' | 'neutral'
  role: Record<Lang, string>
  desc: Record<Lang, string>
}

export const TOOL_MATRIX: ToolSummary[] = [
  {
    name: 'session_send',
    accent: 'sky',
    role: { zh: '单向投递', en: 'One-way handoff' },
    desc: { zh: '送达即结束；reply: true 自动附回信地址，由对方主动发回', en: 'Fire-and-forget delivery; reply: true appends callback envelope' },
  },
  {
    name: 'session_create',
    accent: 'emerald',
    role: { zh: '新建 / 分叉', en: 'Create / Fork' },
    desc: { zh: '按路径或口语名建会话并自动注册 Workspace，或 forkFrom 分叉上下文', en: 'Create by path/spoken name or forkFrom existing context with required first message' },
  },
  {
    name: 'session_list',
    accent: 'neutral',
    role: { zh: '定位目标', en: 'Discover targets' },
    desc: { zh: '列出可见会话标题、工作区、运行态与活跃时间，支持按工作区筛选', en: 'List visible sessions, workspaces, running state and recency with filters' },
  },
  {
    name: 'session_read',
    accent: 'neutral',
    role: { zh: '按需投影', en: 'Explicit read' },
    desc: { zh: '仅用户明确要求查看某会话时投影对话文本，绝不用于轮询跟进', en: 'Projects text turns only when the user explicitly asks — never for polling' },
  },
  {
    name: 'session_models',
    accent: 'neutral',
    role: { zh: '模型目录', en: 'Model routes' },
    desc: { zh: '查询本 Host 可用模型路由与思考档位，新建会话独立选型不改全局默认', en: 'List available model routes & reasoning efforts without touching global defaults' },
  },
  {
    name: 'session_presets',
    accent: 'neutral',
    role: { zh: '预设名册', en: 'Agent presets' },
    desc: { zh: '列出可用 Agent 预设及双语名称，支持口语称呼解析后启动新会话', en: 'Inspect available Agent presets and resolve informal names before session creation' },
  },
]

export const VIDEO_CHAPTERS = [
  { time: '0:00', code: 'S0', zh: '片头钩子 · 多会话并行时，你还在当人肉搬运工？', en: 'Hook · Still acting as a human copy-paste relay across sessions?' },
  { time: '0:04', code: 'S1', zh: '真实痛点 · 心流中断、上下文膨胀串味与 Naive 轮询陷阱', en: 'Real Pain Points · Context switching, bloated sessions & naive polling traps' },
  { time: '0:13', code: 'S2', zh: '核心契约 · 单向异步投递主动回报 + 按目录新建与上下文分叉', en: 'Why Built This Way · One-way delivery + async callback, create & forkFrom' },
  { time: '0:26', code: 'S3', zh: '实机一镜 · / 会话消息、右键派活、收件展开与右侧栏消息追踪', en: 'Live One-Take · / menu, right-click send, receipt cards & sidebar messages' },
  { time: '0:48', code: 'S4', zh: '终端安装 · 一行命令装完即用 + 三大特性徽章', en: 'Terminal Install · One command to install + 3 core guarantees' },
  { time: '0:54', code: 'S5', zh: '开源收尾 · 让每个会话各司其职，不再人肉传话（MIT）', en: 'Open Source Outro · Keep every session focused (MIT)' },
] as const
