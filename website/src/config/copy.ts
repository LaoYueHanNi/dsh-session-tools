import { SITE_META, type Lang } from './site'

type L = Record<Lang, string>

export const PAGE_TITLES = {
  home: {
    zh: 'dsh-session-tools · 告别跨会话人肉复制粘贴，让每个会话各司其职',
    en: 'dsh-session-tools · Stop copy-pasting between DSH sessions',
  } satisfies L,
  showcase: {
    zh: '实机展示 · dsh-session-tools',
    en: 'Showcase · dsh-session-tools',
  } satisfies L,
  changelog: {
    zh: '更新日志 · dsh-session-tools',
    en: 'Changelog · dsh-session-tools',
  } satisfies L,
}

export const NAV = {
  pains: { zh: '痛点与机制', en: 'Pain Points' },
  tools: { zh: '工具全景', en: 'Tools' },
  video: { zh: '宣传片', en: 'Video' },
  trust: { zh: '设计边界', en: 'Boundaries' },
  install: { zh: '安装', en: 'Install' },
  showcase: { zh: '实机展示', en: 'Showcase' },
  changelog: { zh: '更新日志', en: 'Changelog' },
  home: { zh: '首页', en: 'Home' },
} satisfies Record<string, L>

export const HERO = {
  eyebrow: {
    zh: `DeepSeek Harness 插件 · ${SITE_META.license} 开源`,
    en: `DeepSeek Harness Plugin · ${SITE_META.license} Open Source`,
  },
  line1: { zh: '多会话并行时，', en: 'Running parallel sessions,' },
  line2: { zh: '你还在当人肉搬运工？', en: 'still playing copy-paste relay?' },
  desc: {
    zh: '面向 DeepSeek Harness 的跨会话派活、建会话分叉与异步回报插件。单向投递发完即结束，绝不轮询、绝不暗中偷读，让每个会话各司其职。',
    en: 'Cross-session handoff, create/fork and multi-entry dispatch for DeepSeek Harness. One-way fire-and-forget delivery with async callbacks — zero polling, zero hidden reads.',
  },
  ctaShowcase: { zh: '看实机截图', en: 'See real screenshots' },
  ctaGithub: { zh: 'GitHub 源码', en: 'View on GitHub' },
  stats: [
    { value: String(SITE_META.toolCount), label: { zh: '个跨会话工具（本地 & SSH）', en: 'cross-session tools (local & SSH)' } },
    { value: '0', label: { zh: '轮询等待与暗中偷读', en: 'polling or hidden history reads' } },
    { value: '1', label: { zh: '行命令装完即用', en: 'command to install' } },
  ],
} satisfies Record<string, unknown>

export const PAIN_HEADER = {
  eyebrow: { zh: 'WHY WE BUILT THIS · 真实痛点与解法', en: 'WHY WE BUILT THIS · REAL PAIN POINTS' },
  title: { zh: '当项目同时开了后端、前端、文档多个会话', en: 'When backend, frontend and docs run in separate sessions' },
  desc: {
    zh: '每个痛点右侧都是脱胎自宣传片的交互演示动画 —— 先看没有边界的跨会话协作有多卡手，再看单向派活与上下文分叉如何优雅化解。',
    en: 'Each pain point ships with an interactive stage adapted from our promo video — feel the friction first, then step through how one-way handoff & forking solve it cleanly.',
  },
}

export interface PainCopy {
  index: string
  tag: L
  title: L
  desc: L
  symptoms: L[]
  solutionTitle: L
  solutions: L[]
  accent: string
  solveAccent: string
}

export const PAINS: PainCopy[] = [
  {
    index: '01',
    tag: { zh: '心流中断', en: 'Broken Flow' },
    title: { zh: '来回切窗口，当人肉传话筒', en: 'Bouncing between tabs as a human relay' },
    desc: {
      zh: '后端刚改完鉴权字段，你得切去文档与前端会话，手工总结上下文、⌘C/⌘V 贴过去、再切回来盯进度——每次跨仓协同都得亲自当中间人。',
      en: 'Your backend session just changed auth fields. Now you switch to docs and frontend, summarize by hand, copy-paste context, and jump back — playing middleman on every handoff.',
    },
    symptoms: [
      { zh: '反复切窗 ⌘C / ⌘V 传话', en: 'Constant tab switching & copy-paste' },
      { zh: '重述上下文打断主线心流', en: 'Re-explaining context breaks focus' },
      { zh: '发完还得切过去盯对方进度', en: 'Manual check-ins on target progress' },
    ],
    solutionTitle: { zh: '多入口顺手派活 + 集中追踪往来', en: 'Multi-entry dispatch + unified tracking' },
    solutions: [
      { zh: '输入框敲 / 选「会话消息」，按工作区吸顶分组并在光标处插 Chip', en: 'Type / → Session message grouped by workspace, inserts a chip at caret' },
      { zh: '侧边栏右键「向此会话发消息」与聊天划选文字直接转发', en: 'Sidebar right-click & chat selection "Send to another session"' },
      { zh: '右侧栏「会话消息」页签倒序汇总发出/收到，点击直达对方会话', en: 'Right sidebar "Session messages" tab tracks sent & received with 1-click jump' },
    ],
    accent: '#fb923c',
    solveAccent: '#5ea8ff',
  },
  {
    index: '02',
    tag: { zh: '上下文污染', en: 'Context Bloat' },
    title: { zh: '全塞一个会话，膨胀又串味', en: 'Stuffing everything into one bloated session' },
    desc: {
      zh: '为了省得切换，把支线排查、方案试错、文档同步全堆进主会话；Context Window 迅速飙红变慢，想新开一个又得把背景从头重讲一遍。',
      en: 'To avoid switching, you pile bug hunts, experiments and docs into the main session. Context bloats and drifts — yet starting fresh means re-explaining everything.',
    },
    symptoms: [
      { zh: '上下文飙红，回复变慢费用涨', en: 'Context spikes, slower & pricier turns' },
      { zh: '支线试错干扰主线判断', en: 'Side quests pollute main reasoning' },
      { zh: '新开会话要从头重讲前情提要', en: 'Starting fresh requires repeating history' },
    ],
    solutionTitle: { zh: '按目录开新会话 + 带上下文一键分叉', en: 'Create by directory + 1-click context fork' },
    solutions: [
      { zh: 'session_create 支持路径或口语名，自动注册 Workspace 并投递首任务', en: 'session_create accepts paths or spoken names, registers Workspace & starts work' },
      { zh: '可选指定独立模型路线与 Agent 预设，绝不改动全局默认模型', en: 'Optionally pick model route & Agent preset without touching global defaults' },
      { zh: 'forkFrom: "self" 从当前回合一键分叉，并行探索第二方案互不污染', en: 'forkFrom: "self" forks current history so parallel tracks stay isolated' },
    ],
    accent: '#fbbf24',
    solveAccent: '#34d399',
  },
  {
    index: '03',
    tag: { zh: 'Naive 方案陷阱', en: 'Naive Pitfalls' },
    title: { zh: '不能让会话互读或死等轮询', en: 'Why cross-reading and polling break down' },
    desc: {
      zh: '如果图省事把对方完整聊天记录灌进本会话，Token 瞬间翻倍且污染上下文；如果让发起方原地轮询等结果，主回合会被直接卡死。',
      en: 'Dumping another session’s full history explodes token usage and noise; polling until the target finishes deadlocks the caller’s turn.',
    },
    symptoms: [
      { zh: 'while (running) poll() 卡死主回合', en: 'Polling loops lock the caller turn' },
      { zh: 'inject(fullHistory) 瞬间炸穿 Token', en: 'Injecting full history blows up tokens' },
      { zh: '@ 引用在背后偷灌只读快照', en: 'Implicit @ refs silently inject snapshots' },
    ],
    solutionTitle: { zh: '克制的单向投递 + 主动异步回报契约', en: 'Restrained one-way delivery + async callback' },
    solutions: [
      { zh: 'session_send 送达即结束，绝不轮询也绝不暗中读取对方上下文', en: 'session_send finishes upon delivery — never polls, never peeks' },
      { zh: 'reply: true 自动附加回信地址，对方忙完主动发回并渲染收件卡片', en: 'reply: true appends callback info so the receiver replies when done' },
      { zh: '刻意序列化为 [目标会话：<id>] 纯文本标记，不触发只读快照注入', en: 'Uses [Target session: <id>] deliberately so no hidden snapshot gets injected' },
    ],
    accent: '#f87171',
    solveAccent: '#2dd4bf',
  },
]

export const DEMO = {
  replay: { zh: '重播', en: 'Replay' },
  autoplay: { zh: '自动演示中', en: 'Auto-playing' },
  paused: { zh: '已暂停 · 点击步骤切换', en: 'Paused · click a step' },
}

export const SOLUTION_BANNER = {
  label: { zh: 'CORE THESIS', en: 'CORE THESIS' },
  text: {
    zh: '真正缺的不是更长的上下文，而是一条单向、轻量、可回报的跨会话派活通道',
    en: 'What you really need isn’t a longer context — it’s a one-way, lightweight, callback-ready handoff channel',
  },
  tail: { zh: '去实机页看真实界面', en: 'Inspect real UI screenshots' },
}

export const TOOLS_SECTION = {
  eyebrow: { zh: 'TOOL MATRIX · 工具全景', en: 'TOOL MATRIX · OVERVIEW' },
  title: {
    zh: `${SITE_META.toolCount} 个跨会话工具，本地与 SSH 远程均可用`,
    en: `${SITE_META.toolCount} cross-session tools for local & SSH remote sessions`,
  },
  desc: {
    zh: '全部声明 host: "independent"，统一受 hideInPresets（默认 ["chat"]）门禁管理，仅在工程模式下按需露出。',
    en: 'All declared host: "independent" and gated by hideInPresets (default ["chat"]) so casual chat stays clutter-free.',
  },
}

export const VIDEO = {
  eyebrow: { zh: 'BILIBILI SHOWCASE · 60s 实录宣传片', en: 'BILIBILI SHOWCASE · 60S PROMO VIDEO' },
  title: { zh: '想看完整 2K 60fps 实机一镜到底？去 B 站直接看', en: 'Watch the 60s 2K 60fps live walkthrough on Bilibili' },
  desc: {
    zh: '60 秒紧凑节奏：三大痛点拆解 → 单向投递与上下文分叉原理 → 真实 DSH Web 暗黑界面一镜到底实录 → 一行命令安装。',
    en: '60 tight seconds: 3 developer pain points → one-way handoff & context forking architecture → real DSH Web dark-mode one-take → one-line install.',
  },
  badge: { zh: '首发宣传片 · 2K 60fps', en: 'Launch PV · 2K 60fps' },
  cardTitle: {
    zh: '【DSH 开源】dsh-session-tools：告别跨会话人肉复制粘贴！',
    en: 'dsh-session-tools: Stop Copy-Pasting Between DSH Sessions!',
  },
  cardSummary: {
    zh: '从真实痛点讲起，演示为什么坚持「单向派活 + 主动回报」，并在真实 DSH Web 中一镜到底跑完 / 选会话、右键派活、收件展开与右侧栏追踪。',
    en: 'Starts with real multi-session pain, explains why one-way async handoff wins, and walks through / dispatch, right-click send, receipt expansion and sidebar tracking live.',
  },
  watchFull: { zh: '前往 B 站观看完整视频 ↗', en: 'Watch full video on Bilibili ↗' },
  comingSoon: { zh: 'B 站投稿链接待绑定（入口已预留）', en: 'Bilibili link slot reserved' },
  watchOnBilibili: { zh: '在 B 站观看', en: 'Watch on Bilibili' },
  chapters: { zh: '60 秒时间轴章节', en: '60s Timeline Chapters' },
}

export const TRUST = {
  eyebrow: { zh: 'DESIGN CONTRACT & BOUNDARIES', en: 'DESIGN CONTRACT & BOUNDARIES' },
  title: { zh: '克制边界，把主动权留给每个会话', en: 'Restrained by design. Every session stays in control.' },
  items: [
    {
      title: { zh: '绝不轮询等待', en: 'Never polls' },
      desc: { zh: '消息送达即结束发起方回合；回报由接收方忙完后主动 session_send 发回。', en: 'Caller turn ends on delivery; receivers send results back when ready.' },
    },
    {
      title: { zh: '绝不暗中偷读', en: 'No silent reads' },
      desc: { zh: '[目标会话：<id>] 刻意避开只读快照注入；session_read 仅在用户明确要求时投影文本。', en: '[Target session: <id>] avoids implicit snapshot injection; session_read is user-driven only.' },
    },
    {
      title: { zh: '幂等持久准入', en: 'Idempotent admission' },
      desc: { zh: '热会话与冷会话统一经宿主 prompt 准入，带稳定 requestId 区分 accepted / persisted / unknown。', en: 'Hot and cold sessions enter through Host prompt admission with stable requestId deduplication.' },
    },
    {
      title: { zh: '本地与 SSH 通用', en: 'Local & SSH ready' },
      desc: { zh: '六个工具均声明 host: "independent"，远程执行环境会话同样无缝跨会话投递。', en: 'All tools declare host: "independent", working identically in local and SSH remote sessions.' },
    },
    {
      title: { zh: '按预设精细门禁', en: 'Preset gating' },
      desc: { zh: '通过 hideInPresets（默认 ["chat"]）同时屏蔽工具与 / 入口，支持配置热更新。', en: 'hideInPresets (default ["chat"]) hides both tools and / entry dynamically with hot reload.' },
    },
  ],
}

export const INSTALL = {
  eyebrow: { zh: 'INSTALL', en: 'INSTALL' },
  title: { zh: '一行命令，装完即用', en: 'One command. Ready in seconds.' },
  desc: { zh: `需要 web profile（dsh web） · ${SITE_META.nodeRequirement}`, en: `Requires the web profile (dsh web) · ${SITE_META.nodeRequirement}` },
  tabs: {
    cli: { zh: '命令行安装', en: 'CLI Install' },
    gui: { zh: 'GUI 插件市场', en: 'GUI' },
    config: { zh: '预设门禁配置', en: 'Preset Config' },
  },
  gui: {
    zh: `打开 DeepSeek Harness → 设置 → 插件，搜索 ${SITE_META.packageName} 点击安装，装完重载即可在输入框敲 / 看到「会话消息」。`,
    en: `Open DeepSeek Harness → Settings → Plugins, search ${SITE_META.packageName} and click Install — then reload and type / to see "Session message".`,
  },
  configDesc: {
    zh: '插件只有一个配置项 hideInPresets（默认 ["chat"]），可在插件页即时修改，也可写入 cordis.yml；设为空数组 [] 表示所有预设均提供。',
    en: 'One single config field hideInPresets (default ["chat"]) — editable live in Plugin Settings or cordis.yml. Set [] to enable in every preset.',
  },
  copy: { zh: '复制', en: 'Copy' },
  copied: { zh: '已复制', en: 'Copied' },
  badges: [
    { zh: '单向异步 · 绝不轮询', en: 'One-way async · never polls' },
    { zh: '建会话 & 上下文分叉', en: 'Create & fork sessions' },
    { zh: '默认避开 chat 预设', en: 'Hidden in chat preset by default' },
  ],
}

export const FOOTER = {
  tagline: { zh: '让每个会话各司其职，不再人肉传话', en: 'Keep every session focused — no more human copy-paste relay' },
  license: { zh: `${SITE_META.license} 开源免费`, en: `${SITE_META.license} licensed · free forever` },
  builtFor: { zh: '为 DeepSeek Harness 打造', en: 'Built for DeepSeek Harness' },
}

export const SHOWCASE = {
  eyebrow: { zh: 'SHOWCASE · REAL SCREENSHOTS', en: 'SHOWCASE · REAL SCREENSHOTS' },
  title: { zh: '实机展示', en: 'See it in action' },
  desc: {
    zh: '全部直出自仓库现有高清实机截图（脱敏演示会话，所见即所得）。点击任意图片可进入全屏灯箱，支持 1:1 放大查看长图细节与方向键快速切换。',
    en: 'Directly sourced from our repository HD captures (sanitized demo sessions, what you see is what runs). Click any shot for full-size lightbox inspection with 1:1 zoom and keyboard navigation.',
  },
  filters: {
    all: { zh: '全部', en: 'All' },
    overview: { zh: '全景概览', en: 'Overview' },
    dispatch: { zh: '快捷派活', en: 'Dispatch' },
    cards: { zh: '交接卡片', en: 'Handoff Cards' },
    messages: { zh: '消息页签', en: 'Messages Tab' },
  },
  viewFull: { zh: '查看大图', en: 'View full size' },
  zhUiBadge: { zh: '中文界面实机图', en: 'ZH UI capture' },
  videoBarTitle: { zh: '想看完整流程动起来的样子？', en: 'Want to see the full workflow live?' },
  videoBarDesc: { zh: '60 秒 2K 60fps 宣传片，真实暗黑界面一镜到底演示派活、回执与右侧栏追踪。', en: '60s 2K 60fps promo with a continuous live dark-mode walkthrough.' },
  videoBarSoon: { zh: 'B 站宣传片即将上线', en: 'Bilibili video coming soon' },
  lightbox: {
    close: { zh: '关闭 (Esc)', en: 'Close (Esc)' },
    prev: { zh: '上一张 (←)', en: 'Previous (←)' },
    next: { zh: '下一张 (→)', en: 'Next (→)' },
    zoomIn: { zh: '原始尺寸 (Z)', en: 'Actual size (Z)' },
    zoomOut: { zh: '适应窗口 (Z)', en: 'Fit to window (Z)' },
    compare: { zh: '截图语言', en: 'Screenshot language' },
  },
  ctaTitle: { zh: '心动了？一行命令装上试试', en: 'Like what you see? Install in one line' },
}

export const LATEST_RELEASE = {
  eyebrow: { zh: 'LATEST RELEASE · 自动同步自 CHANGELOG.md', en: 'LATEST RELEASE · AUTO-SYNCED FROM CHANGELOG.md' },
  title: { zh: '最新版本动态', en: "What's new in the latest release" },
  viewAll: { zh: '查看完整更新日志', en: 'View full changelog' },
  versionsCount: { zh: '个历史版本', en: 'releases' },
}

export const CHANGELOG = {
  eyebrow: { zh: 'CHANGELOG · 自动同步自仓库根目录', en: 'CHANGELOG · SYNCED FROM REPO ROOT' },
  releasesUnit: { zh: '个版本', en: 'releases' },
  title: { zh: '更新日志', en: 'Changelog' },
  desc: {
    zh: '构建期直接解析仓库根目录 CHANGELOG.md 自动生成，每次发版升号或发布 Release 后自动同步更新。',
    en: 'Parsed directly from root CHANGELOG.md at build time and automatically refreshed on every version bump or GitHub Release.',
  },
  searchPlaceholder: { zh: '搜索版本号、工具名、功能关键词或修复项…', en: 'Filter by version, tool name, or keyword…' },
  enNote: 'Note: Release notes below are synced verbatim from root CHANGELOG.md (maintained in Chinese).',
  versions: { zh: '版本索引', en: 'Versions' },
  latest: { zh: '最新', en: 'Latest' },
  empty: { zh: '没有匹配的版本或变更条目。', en: 'No matching releases or entries.' },
  clearSearch: { zh: '清空筛选', en: 'Clear filter' },
  ctaTitle: { zh: '已经安装过旧版？一行命令更新到最新', en: 'Already installed? Update in one command' },
}
