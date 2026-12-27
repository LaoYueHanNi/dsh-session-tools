import { useEffect, useState } from 'react'
import { ArrowUpRight, CheckCircle2, FolderOpen, Inbox, MessageSquare, Send } from 'lucide-react'
import { DemoStage, type StageStep } from './DemoStage'
import { useStepper } from './useStepper'
import { useInView } from '../../components/common'
import { usePick } from '../../i18n'

const STEPS: StageStep[] = [
  { label: { zh: '没装插件', en: 'Without' }, tone: 'bad' },
  { label: { zh: '/ 选会话', en: '/ Menu' }, tone: 'good' },
  { label: { zh: '回执与追踪', en: 'Track' }, tone: 'good' },
]
const DURATIONS = [5800, 5400, 5400]

const SESSIONS = [
  { name: 'api-server', sub: { zh: '重构 OAuth2', en: 'Refactor OAuth2' }, color: '#5ea8ff' },
  { name: 'docs-site', sub: { zh: '同步接口文档', en: 'Sync API docs' }, color: '#34d399' },
  { name: 'web-client', sub: { zh: '联调登录态', en: 'Wire auth UI' }, color: '#a78bfa' },
]

const RELAY_LOG = [
  { zh: '后端改完 tokenScope → 复制字段定义切去 docs-site', en: 'Auth fields updated → copy diff & switch to docs-site' },
  { zh: '重述一遍上下文，粘贴发给文档会话', en: 'Re-explain context & paste into docs session' },
  { zh: '再切去 web-client 粘贴同样变更通知前端', en: 'Switch again to web-client & paste the same notes' },
  { zh: '切回 api-server，思路全断还得翻记录盯进度', en: 'Back to api-server — flow broken, checking tabs manually' },
]

const TYPED_INSTR = {
  zh: '把新的 tokenScope 字段同步到文档，改完回我',
  en: 'Sync new tokenScope fields to docs and reply when done',
}

export function RelayDemo() {
  const pick = usePick()
  const [ref, inView] = useInView<HTMLDivElement>({ threshold: 0.35 })
  const { step, auto, cycle, goTo, replay, duration } = useStepper(DURATIONS, inView)
  const [tick, setTick] = useState(0)

  useEffect(() => {
    setTick(0)
    const id = window.setInterval(() => setTick((t) => t + 1), step === 0 ? 700 : 120)
    return () => window.clearInterval(id)
  }, [step, cycle])

  const activeHop = tick % SESSIONS.length
  const hopCount = tick + 1

  // Step 1 phase: 0..16 open slash menu & select target, 17+ insert chip & type instruction
  const menuOpen = step === 1 && tick < 18
  const chipInserted = step === 1 && tick >= 18
  const fullInstr = pick(TYPED_INSTR)
  const typedLen = chipInserted ? Math.min(fullInstr.length, (tick - 18) * 2) : 0
  const typedText = fullInstr.slice(0, typedLen)

  // Step 2: incoming card expands after tick >= 18
  const incomingExpanded = step === 2 && tick >= 18

  return (
    <div ref={ref}>
      <DemoStage
        title={pick({ zh: 'DSH Web · 跨会话派活', en: 'DSH Web · Cross-Session Dispatch' })}
        steps={STEPS}
        step={step}
        auto={auto}
        cycle={cycle}
        duration={duration}
        onStep={goTo}
        onReplay={replay}
      >
        {step === 0 ? (
          <div key={`bad-${cycle}`} style={{ display: 'flex', flexDirection: 'column', height: '100%', gap: 14 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
              {SESSIONS.map((s, i) => {
                const on = i === activeHop
                return (
                  <div
                    key={s.name}
                    style={{
                      padding: '12px 10px',
                      borderRadius: 12,
                      textAlign: 'center',
                      border: `1.5px solid ${on ? s.color : 'rgba(255,255,255,0.1)'}`,
                      background: on ? `${s.color}16` : 'rgba(255,255,255,0.02)',
                      transform: on ? 'translateY(-3px)' : 'none',
                      transition: 'all 0.3s',
                      boxShadow: on ? `0 10px 26px ${s.color}22` : 'none',
                    }}
                  >
                    <div className="mono" style={{ fontWeight: 700, fontSize: 13, color: on ? s.color : 'var(--text-2)' }}>
                      {s.name}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--dim)', marginTop: 2 }}>{pick(s.sub)}</div>
                  </div>
                )
              })}
            </div>

            {/* Ping-pong copy-paste track */}
            <div className="relay-track">
              <div className="relay-track__line" />
              <span className="relay-track__pill mono">⌘C / ⌘V {pick({ zh: '切窗口传话', en: 'copy-paste relay' })}</span>
            </div>

            <div style={{ display: 'grid', gap: 7 }}>
              {RELAY_LOG.map((row, i) => (
                <div
                  key={row.en}
                  className="term__line"
                  style={{
                    animationDelay: `${250 + i * 620}ms`,
                    fontSize: 12.5,
                    padding: '7px 11px',
                    borderRadius: 8,
                    background: 'rgba(251, 146, 60, 0.06)',
                    border: '1px solid rgba(251, 146, 60, 0.18)',
                    color: 'var(--text-2)',
                  }}
                >
                  <span style={{ color: 'var(--orange)', marginRight: 8 }}>⇄</span>
                  {pick(row)}
                </div>
              ))}
            </div>

            <div style={{ marginTop: 'auto', display: 'flex', alignItems: 'baseline', gap: 10 }}>
              <span className="mono" style={{ fontSize: 30, fontWeight: 800, color: 'var(--orange)' }}>
                ×{hopCount}
              </span>
              <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>
                {pick({ zh: '次切窗复制粘贴 · 主线心流反复中断', en: 'manual tab switches · main focus broken' })}
              </span>
            </div>
          </div>
        ) : step === 1 ? (
          <div className="mock" key={`slash-${cycle}`}>
            <div className="mock__chat">
              <div className="mock__bubble" style={{ marginLeft: 'auto', borderColor: 'rgba(94,168,255,0.3)', background: 'rgba(94,168,255,0.1)' }}>
                {pick({ zh: '把 OAuth2 响应字段加上 tokenScope 与 refreshTtl', en: 'Add tokenScope and refreshTtl to OAuth2 response' })}
              </div>
              <div className="mock__bubble">
                {pick({ zh: '✓ 已更新 auth/token.ts 并通过全部单元测试。', en: '✓ Updated auth/token.ts and all unit tests pass.' })}
              </div>

              {menuOpen && (
                <div className="slash-pop">
                  <div className="slash-pop__head">
                    <span className="mono" style={{ color: 'var(--sky)', fontWeight: 700 }}>/session-msg</span>
                    <span>{pick({ zh: '选择目标会话（按工作区分组）', en: 'Pick target session (grouped by workspace)' })}</span>
                  </div>
                  <div className="slash-pop__group">
                    <FolderOpen size={11} /> docs-site
                  </div>
                  <div className={`slash-pop__row ${tick >= 8 ? 'is-active' : ''}`}>
                    <MessageSquare size={12} style={{ color: 'var(--sky)' }} />
                    <span className="grow">{pick({ zh: '同步接口文档', en: 'Sync API docs' })}</span>
                    <span className="slash-badge">
                      <span className="live-dot" style={{ width: 5, height: 5, marginRight: 4 }} />
                      {pick({ zh: '运行中', en: 'Running' })}
                    </span>
                  </div>
                  <div className="slash-pop__group">
                    <FolderOpen size={11} /> web-client
                  </div>
                  <div className="slash-pop__row">
                    <MessageSquare size={12} style={{ color: 'var(--dim)' }} />
                    <span className="grow">{pick({ zh: '联调登录态页面', en: 'Wire auth client UI' })}</span>
                    <span className="mono" style={{ fontSize: 10.5, color: 'var(--faint)' }}>4m</span>
                  </div>
                </div>
              )}

              {chipInserted && (
                <div className="serialize-hint">
                  <span className="mono" style={{ color: 'var(--teal)' }}>[目标会话：s_docs_8f2a]</span>
                  <span>
                    {pick({
                      zh: '纯文本标记，刻意不走 @ 快照引用，零后台偷读',
                      en: 'Plain bracket marker — never triggers silent @ snapshot read',
                    })}
                  </span>
                </div>
              )}
            </div>

            <div className="mock__composer" style={{ height: 'auto', minHeight: 54, padding: '8px 10px', flexWrap: 'wrap' }}>
              {menuOpen ? (
                <span className="mono" style={{ color: 'var(--sky)', fontWeight: 700 }}>
                  /session-msg<span className="caret" style={{ marginLeft: 2, verticalAlign: -2 }} />
                </span>
              ) : (
                <>
                  <span className="session-chip">
                    <Send size={11} />
                    {pick({ zh: '同步接口文档', en: 'Sync API docs' })}
                  </span>
                  <span style={{ color: 'var(--text)', fontSize: 12.5 }}>
                    {typedText}
                    {typedLen < fullInstr.length && <span className="caret" style={{ marginLeft: 2, verticalAlign: -2 }} />}
                  </span>
                </>
              )}
            </div>
          </div>
        ) : (
          <div key={`track-${cycle}`} className="track-split">
            {/* Left: Chat receipt cards */}
            <div className="track-chat">
              <div className="track-bubble-user">
                <span className="session-chip session-chip--inline">
                  <Send size={10} /> {pick({ zh: '同步接口文档', en: 'Sync API docs' })}
                </span>{' '}
                {pick({ zh: '把 tokenScope 同步到文档，改完回我', en: 'Sync tokenScope to docs & reply' })}
              </div>

              <div className="handoff-card handoff-card--out">
                <div className="handoff-card__row">
                  <span className="handoff-pill handoff-pill--sky">
                    <Send size={11} /> {pick({ zh: '发送到', en: 'Sent to' })}
                  </span>
                  <strong style={{ fontSize: 12.5 }}>{pick({ zh: '同步接口文档', en: 'Sync API docs' })}</strong>
                  <ArrowUpRight size={13} style={{ marginLeft: 'auto', color: 'var(--sky)' }} />
                </div>
                <div className="mono" style={{ fontSize: 11, color: 'var(--dim)', marginTop: 4 }}>
                  persisted · reply: true
                </div>
              </div>

              <div className={`handoff-card handoff-card--in ${incomingExpanded ? 'is-open' : ''}`}>
                <div className="handoff-card__row">
                  <span className="handoff-pill handoff-pill--emerald">
                    <Inbox size={11} /> {pick({ zh: '接收自', en: 'Received from' })}
                  </span>
                  <strong style={{ fontSize: 12.5 }}>{pick({ zh: '同步接口文档', en: 'Sync API docs' })}</strong>
                  <span style={{ marginLeft: 'auto', fontSize: 11, color: 'var(--emerald)' }}>
                    {incomingExpanded ? pick({ zh: '收起', en: 'Hide' }) : pick({ zh: '展开', en: 'Expand' })}
                  </span>
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--text-2)', marginTop: 6, lineHeight: 1.5 }}>
                  {incomingExpanded
                    ? pick({
                        zh: 'OpenAPI schema 与鉴权示例已同步更新，docs 构建验证通过，无断链。',
                        en: 'OpenAPI schema and auth examples updated; docs build passed with zero broken links.',
                      })
                    : pick({
                        zh: 'OpenAPI schema 与鉴权示例已同步更新…',
                        en: 'OpenAPI schema and auth examples updated…',
                      })}
                </div>
              </div>
            </div>

            {/* Right: Sidebar "Session messages" tab */}
            <div className="track-side">
              <div className="track-side__head">
                <MessageSquare size={12} style={{ color: 'var(--sky)' }} />
                <span>{pick({ zh: '会话消息', en: 'Session messages' })}</span>
              </div>
              <div className="track-side__tabs">
                <span className="is-on">{pick({ zh: '全部 3', en: 'All 3' })}</span>
                <span>{pick({ zh: '发出 2', en: 'Sent 2' })}</span>
                <span>{pick({ zh: '收到 1', en: 'Recv 1' })}</span>
              </div>
              <div className="track-side__list">
                <div className="track-side__item is-in">
                  <div className="track-side__row">
                    <span className="mini-tag mini-tag--emerald">{pick({ zh: '收到', en: 'In' })}</span>
                    <strong>{pick({ zh: '同步接口文档', en: 'Sync API docs' })}</strong>
                  </div>
                  <p>{pick({ zh: 'OpenAPI 已更新并通过构建', en: 'OpenAPI updated & build green' })}</p>
                </div>
                <div className="track-side__item">
                  <div className="track-side__row">
                    <span className="mini-tag mini-tag--sky">{pick({ zh: '发出', en: 'Out' })}</span>
                    <strong>{pick({ zh: '同步接口文档', en: 'Sync API docs' })}</strong>
                    <span className="live-dot" style={{ marginLeft: 'auto', marginRight: 0, width: 5, height: 5 }} />
                  </div>
                  <p>{pick({ zh: '同步 tokenScope 与 refreshTtl', en: 'Sync tokenScope & refreshTtl' })}</p>
                </div>
                <div className="track-side__item">
                  <div className="track-side__row">
                    <span className="mini-tag mini-tag--teal">{pick({ zh: '分叉', en: 'Fork' })}</span>
                    <strong>{pick({ zh: '探索 PKCE 方案', en: 'Explore PKCE' })}</strong>
                    <CheckCircle2 size={11} style={{ marginLeft: 'auto', color: 'var(--dim)' }} />
                  </div>
                  <p>{pick({ zh: '从当前回合分叉验证无状态流', en: 'Forked to evaluate stateless flow' })}</p>
                </div>
              </div>
            </div>
          </div>
        )}
      </DemoStage>
    </div>
  )
}
