import { useEffect, useState } from 'react'
import { FolderPlus, GitBranch, Sparkles } from 'lucide-react'
import { DemoStage, type StageStep } from './DemoStage'
import { useStepper } from './useStepper'
import { useInView } from '../../components/common'
import { usePick } from '../../i18n'

const STEPS: StageStep[] = [
  { label: { zh: '全塞一个会话', en: 'One mega-session' }, tone: 'bad' },
  { label: { zh: '按目录建会话', en: 'Create by dir' }, tone: 'good' },
  { label: { zh: '一键上下文分叉', en: 'Fork context' }, tone: 'good' },
]
const DURATIONS = [5800, 5000, 5400]

const MIXED_TAGS = [
  { zh: '重构 OAuth2 鉴权', en: 'Refactor OAuth2' },
  { zh: '查生产 502 日志', en: 'Debug prod 502 logs' },
  { zh: '试探 PKCE 无状态流', en: 'Try PKCE stateless flow' },
  { zh: '同步 OpenAPI 文档', en: 'Update OpenAPI docs' },
  { zh: '排查发布脚本报错', en: 'Fix release script error' },
]

export function ForkCreateDemo() {
  const pick = usePick()
  const [ref, inView] = useInView<HTMLDivElement>({ threshold: 0.35 })
  const { step, auto, cycle, goTo, replay, duration } = useStepper(DURATIONS, inView)
  const [fill, setFill] = useState(34)

  useEffect(() => {
    if (step !== 0) {
      setFill(34)
      return
    }
    setFill(34)
    const marks = [
      [400, 52],
      [1100, 68],
      [1800, 81],
      [2500, 93],
    ] as const
    const timers = marks.map(([ms, val]) => window.setTimeout(() => setFill(val), ms))
    return () => timers.forEach((t) => window.clearTimeout(t))
  }, [step, cycle])

  const danger = fill >= 80

  return (
    <div ref={ref}>
      <DemoStage
        title={pick({ zh: 'session_create · 新建与上下文分叉', en: 'session_create · Create & Context Fork' })}
        steps={STEPS}
        step={step}
        auto={auto}
        cycle={cycle}
        duration={duration}
        onStep={goTo}
        onReplay={replay}
      >
        {step === 0 ? (
          <div key={`bloat-${cycle}`} style={{ display: 'flex', flexDirection: 'column', height: '100%', gap: 14 }}>
            <div className={`checkout-box ${danger ? 'is-bad' : ''}`} style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
              <div className="checkout-box__label">
                <span>{pick({ zh: '主会话 · 重构 OAuth2 鉴权', en: 'Main session · Refactor OAuth2' })}</span>
                <span style={{ color: danger ? 'var(--rose)' : 'var(--amber)', fontWeight: 700 }}>
                  {danger ? pick({ zh: '⚠ 上下文严重串味', en: '⚠ Context polluted' }) : pick({ zh: '持续膨胀中…', en: 'Growing…' })}
                </span>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, margin: '8px 0 14px' }}>
                {MIXED_TAGS.map((tag, i) => (
                  <span
                    key={tag.en}
                    className="task"
                    style={{
                      animationDelay: `${180 + i * 480}ms`,
                      borderColor: i >= 2 ? 'rgba(251, 191, 36, 0.35)' : 'var(--line-2)',
                    }}
                  >
                    <i style={{ background: i === 0 ? '#5ea8ff' : i >= 3 ? '#fb7185' : '#fbbf24' }} />
                    {pick(tag)}
                  </span>
                ))}
              </div>

              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, marginBottom: 7 }} className="mono">
                  <span style={{ color: 'var(--muted)' }}>Context Window</span>
                  <span style={{ color: danger ? '#fda4af' : '#fcd34d', fontWeight: 700 }}>
                    {fill}% · {danger ? pick({ zh: '噪点飙升 / 费用翻倍', en: 'High noise / 2× cost' }) : pick({ zh: '杂讯累积', en: 'Noise rising' })}
                  </span>
                </div>
                <div className="ctx-meter">
                  <div
                    className={`ctx-meter__bar ${danger ? 'is-danger' : ''}`}
                    style={{ width: `${fill}%` }}
                  />
                </div>
              </div>

              <div className="bloat-notes">
                <span>✕ {pick({ zh: '支线排查污染主线判断', en: 'Side quests drift main logic' })}</span>
                <span>✕ {pick({ zh: '新开会话又要重讲前情提要', en: 'Fresh session needs full recap' })}</span>
              </div>
            </div>
          </div>
        ) : step === 1 ? (
          <div key={`create-${cycle}`} style={{ display: 'flex', flexDirection: 'column', height: '100%', gap: 14 }}>
            <div className="call-strip mono">
              <FolderPlus size={14} style={{ color: 'var(--sky)', flexShrink: 0 }} />
              <span>
                session_create(cwd: <b style={{ color: 'var(--ice)' }}>"docs-site"</b>, model:{' '}
                <b style={{ color: 'var(--emerald)' }}>"deepseek-chat"</b>)
              </span>
            </div>

            <div className="create-flow">
              <div className="node-card node-card--sky wt-card">
                <div className="mono" style={{ fontSize: 11, color: 'var(--ice)' }}>api-server</div>
                <div style={{ fontWeight: 700, fontSize: 14, marginTop: 4 }}>
                  {pick({ zh: '重构 OAuth2 鉴权', en: 'Refactor OAuth2' })}
                </div>
                <div className="mono" style={{ fontSize: 11.5, color: 'var(--emerald)', marginTop: 10 }}>
                  ✓ Context 38% · {pick({ zh: '主线清爽', en: 'Main stays clean' })}
                </div>
              </div>

              <svg className="tree-svg" width="56" height="120" viewBox="0 0 56 120" style={{ width: 56, height: 120, flexShrink: 0 }}>
                <path
                  className="draw"
                  d="M0 60 C24 60, 32 60, 56 60"
                  stroke="#5ea8ff"
                  strokeWidth="2.5"
                  fill="none"
                  strokeLinecap="round"
                />
                <polygon points="50,55 56,60 50,65" fill="#5ea8ff" />
              </svg>

              <div className="node-card node-card--emerald wt-card" style={{ animationDelay: '320ms', flex: 1 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                  <span className="mono" style={{ fontSize: 11, color: 'var(--emerald)' }}>docs-site · NEW</span>
                  <span className="badge badge--merged">{pick({ zh: '自动注册 Workspace', en: 'Auto Workspace' })}</span>
                </div>
                <div style={{ fontWeight: 700, fontSize: 14.5, marginTop: 5 }}>
                  {pick({ zh: '同步接口文档', en: 'Sync API docs' })}
                </div>
                <div className="create-checks">
                  <div>✓ {pick({ zh: '口语目录名解析为真实路径', en: 'Resolves spoken dir name to path' })}</div>
                  <div>✓ {pick({ zh: '独立选模型/预设 · 不改全局默认', en: 'Per-session model/preset · global untouched' })}</div>
                  <div>✓ {pick({ zh: '带必填首消息直接开工（不留空行）', en: 'Starts with required first message immediately' })}</div>
                </div>
              </div>
            </div>

            <div className="term__line" style={{ animationDelay: '700ms', marginTop: 'auto', fontSize: 12, color: 'var(--muted)', textAlign: 'center' }}>
              <Sparkles size={12} style={{ verticalAlign: -2, marginRight: 6, color: 'var(--sky)' }} />
              {pick({
                zh: '说一句「在 docs 目录新开个会话写文档」，独立工作不串味',
                en: 'Just say "spin up a session in docs-site" — isolated from turn one',
              })}
            </div>
          </div>
        ) : (
          <div key={`fork-${cycle}`} style={{ display: 'flex', flexDirection: 'column', height: '100%', gap: 14 }}>
            <div className="call-strip mono" style={{ borderColor: 'rgba(52, 211, 153, 0.32)' }}>
              <GitBranch size={14} style={{ color: 'var(--emerald)', flexShrink: 0 }} />
              <span>
                session_create(forkFrom: <b style={{ color: 'var(--emerald)' }}>"self"</b>, title:{' '}
                <b style={{ color: 'var(--ice)' }}>"{pick({ zh: '探索 PKCE 方案', en: 'Explore PKCE' })}"</b>)
              </span>
            </div>

            {/* SVG Fork Track (adapted from promo-video ArchitectureScene) */}
            <div className="fork-canvas">
              <svg viewBox="0 0 520 132" width="100%" height="132" style={{ display: 'block' }}>
                {/* Main trunk */}
                <line x1="20" y1="36" x2="368" y2="36" stroke="#5ea8ff" strokeWidth="3.2" strokeLinecap="round" />
                <circle cx="52" cy="36" r="5.5" fill="#5ea8ff" />
                <circle cx="118" cy="36" r="5.5" fill="#5ea8ff" />
                <circle cx="192" cy="36" r="7" fill="#fafafa" stroke="#5ea8ff" strokeWidth="3" />
                <circle cx="348" cy="36" r="6" fill="#5ea8ff" />
                <text x="382" y="40" fill="#e4e4e7" fontSize="13" fontWeight="700">
                  {pick({ zh: '主线：鉴权重构', en: 'Main: Auth refactor' })}
                </text>

                {/* Fork point caption */}
                <text x="150" y="18" fill="#7ac2ff" fontSize="10.5" fontFamily="JetBrains Mono, monospace">
                  forkAtSeq · turn #3
                </text>

                {/* Animated fork branch */}
                <path
                  className="fork-path"
                  d="M 192 36 C 242 36, 242 98, 294 98 L 348 98"
                  fill="none"
                  stroke="#34d399"
                  strokeWidth="3.2"
                  strokeLinecap="round"
                />
                <circle className="fork-dot" cx="348" cy="98" r="6.5" fill="#34d399" />
                <text className="fork-dot" x="382" y="102" fill="#6ee7b7" fontSize="13" fontWeight="700">
                  {pick({ zh: '分叉：探索 PKCE', en: 'Fork: Try PKCE' })}
                </text>
              </svg>
            </div>

            <div className="fork-cards">
              <div className="fork-mini fork-mini--sky wt-card" style={{ animationDelay: '250ms' }}>
                <strong>{pick({ zh: '零重讲前情提要', en: 'Zero context recapping' })}</strong>
                <span>{pick({ zh: '自动带走当前回合历史与工作区/预设', en: 'Inherits history up to turn boundary, workspace & preset' })}</span>
              </div>
              <div className="fork-mini fork-mini--emerald wt-card" style={{ animationDelay: '450ms' }}>
                <strong>{pick({ zh: '并行试错互不污染', en: 'Parallel exploration, zero bleed' })}</strong>
                <span>{pick({ zh: '支线结论确认后再按需 session_send 回主线', en: 'Send back only verified conclusions via session_send' })}</span>
              </div>
            </div>
          </div>
        )}
      </DemoStage>
    </div>
  )
}
