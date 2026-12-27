import { useEffect, useState } from 'react'
import { AlertTriangle, Check, ShieldAlert, X } from 'lucide-react'
import { DemoStage, type StageStep } from './DemoStage'
import { useStepper } from './useStepper'
import { useInView } from '../../components/common'
import { usePick } from '../../i18n'

const STEPS: StageStep[] = [
  { label: { zh: 'Naive 陷阱', en: 'Naive trap' }, tone: 'bad' },
  { label: { zh: '单向投递', en: 'One-way send' }, tone: 'good' },
  { label: { zh: '主动回报', en: 'Async reply' }, tone: 'good' },
]
const DURATIONS = [5800, 5200, 5200]

export function OneWayContractDemo() {
  const pick = usePick()
  const [ref, inView] = useInView<HTMLDivElement>({ threshold: 0.35 })
  const { step, auto, cycle, goTo, replay, duration } = useStepper(DURATIONS, inView)
  const [phase, setPhase] = useState(0)

  useEffect(() => {
    setPhase(0)
    const marks = step === 0 ? [900, 1900] : [500, 1600, 2500]
    const timers = marks.map((ms, i) => window.setTimeout(() => setPhase(i + 1), ms))
    return () => timers.forEach((t) => window.clearTimeout(t))
  }, [step, cycle])

  return (
    <div ref={ref}>
      <DemoStage
        title={pick({ zh: '投递契约 · 单向发完即结束', en: 'Delivery Contract · Fire-and-Forget' })}
        steps={STEPS}
        step={step}
        auto={auto}
        cycle={cycle}
        duration={duration}
        onStep={goTo}
        onReplay={replay}
      >
        {step === 0 ? (
          <div key={`trap-${cycle}`} style={{ display: 'flex', flexDirection: 'column', height: '100%', gap: 12 }}>
            <div className={`trap-box ${phase >= 1 ? 'is-alert' : ''}`}>
              <div className="trap-box__top">
                <span className="mono" style={{ color: '#fca5a5', fontWeight: 700 }}>
                  ✗ while (target.running) poll()
                </span>
                <span className="badge badge--conflict">
                  <ShieldAlert size={11} style={{ marginRight: 4, verticalAlign: -1 }} />
                  {pick({ zh: '卡死发起方回合', en: 'Deadlocks caller turn' })}
                </span>
              </div>
              <p className="trap-box__desc">
                {pick({
                  zh: '发起方占着回合空转轮询目标状态，用户不能继续干活，空烧工具轮次还容易超时中断。',
                  en: 'The caller blocks waiting on the target session — freezing your turn, burning tool loops, and timing out.',
                })}
              </p>
            </div>

            <div className={`trap-box ${phase >= 2 ? 'is-alert' : ''}`} style={{ animationDelay: '350ms' }}>
              <div className="trap-box__top">
                <span className="mono" style={{ color: '#fca5a5', fontWeight: 700 }}>
                  ✗ inject(target.fullHistory)
                </span>
                <span className="badge badge--conflict">
                  <AlertTriangle size={11} style={{ marginRight: 4, verticalAlign: -1 }} />
                  +48,200 tokens
                </span>
              </div>
              <p className="trap-box__desc">
                {pick({
                  zh: '把对方完整聊天记录和工具日志灌进当前会话，Token 账单瞬间翻倍，无关噪声直接带偏模型。',
                  en: 'Dumping another session’s full transcript explodes token bills and floods the model with unrelated noise.',
                })}
              </p>
            </div>

            <div className="trap-foot">
              {pick({
                zh: '跨会话必须克制边界：拒绝强耦合、拒绝隐式快照、拒绝同步死等。',
                en: 'Cross-session tooling must stay restrained: no tight coupling, no silent snapshots, no blocking waits.',
              })}
            </div>
          </div>
        ) : (
          <div key={`arc-${cycle}-${step}`} className="topo">
            {/* Top outbound arc band */}
            <div className="topo__arc-band">
              <svg className="topo__arc-svg" viewBox="0 0 540 58" preserveAspectRatio="none" aria-hidden="true">
                <defs>
                  <linearGradient id="st-arc-out" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor="#5ea8ff" />
                    <stop offset="100%" stopColor="#7ac2ff" />
                  </linearGradient>
                </defs>
                <path d="M 132 54 Q 270 -8 408 54" fill="none" stroke="rgba(122,194,255,0.22)" strokeWidth="2.2" strokeDasharray="5 5" />
                <path
                  className={step === 1 ? 'topo__draw' : ''}
                  d="M 132 54 Q 270 -8 408 54"
                  fill="none"
                  stroke="url(#st-arc-out)"
                  strokeWidth="3"
                  strokeLinecap="round"
                  style={step === 2 ? { opacity: 0.35 } : undefined}
                />
              </svg>
              <div className={`topo__pill topo__pill--top ${step === 1 ? 'is-live' : 'is-dim'}`}>
                <span className="mono">↗ session_send(reply: true)</span>
              </div>
            </div>

            {/* Middle Left & Right Session Nodes */}
            <div className="topo__nodes">
              <div className={`topo__node topo__node--sky ${step === 2 && phase >= 2 ? 'is-replied' : ''}`}>
                <div className="mono" style={{ fontSize: 10.5, color: 'var(--ice)' }}>api-server</div>
                <div style={{ fontWeight: 700, fontSize: 14, marginTop: 3 }}>
                  {pick({ zh: '发起会话', en: 'Caller session' })}
                </div>
                <div className="topo__status">
                  {step === 1 ? (
                    phase >= 2 ? (
                      <span style={{ color: 'var(--ice)' }}>
                        ✓ {pick({ zh: '已受理 · 本回合立刻结束', en: 'Accepted · turn ends now' })}
                      </span>
                    ) : (
                      <span style={{ color: 'var(--muted)' }}>
                        {pick({ zh: '整理正文并附回信地址…', en: 'Composing message + reply addr…' })}
                      </span>
                    )
                  ) : phase >= 2 ? (
                    <span style={{ color: 'var(--emerald)' }}>
                      ↙ {pick({ zh: '收到回信：文档构建已通过', en: 'Reply in: docs build green' })}
                    </span>
                  ) : (
                    <span style={{ color: 'var(--muted)' }}>
                      {pick({ zh: '已自由继续其他工作…', en: 'Free to continue other work…' })}
                    </span>
                  )}
                </div>
              </div>

              <div className="topo__node topo__node--emerald">
                <div className="mono" style={{ fontSize: 10.5, color: 'var(--emerald)' }}>docs-site</div>
                <div style={{ fontWeight: 700, fontSize: 14, marginTop: 3 }}>
                  {pick({ zh: '目标会话', en: 'Target session' })}
                </div>
                <div className="topo__status">
                  {step === 1 ? (
                    phase >= 2 ? (
                      <span style={{ color: 'var(--emerald)' }}>
                        ● {pick({ zh: '收到普通消息，独立执行中', en: 'Woken as normal turn, running' })}
                      </span>
                    ) : (
                      <span style={{ color: 'var(--dim)' }}>
                        ○ {pick({ zh: '保持自身独立上下文', en: 'Own clean context' })}
                      </span>
                    )
                  ) : (
                    <span style={{ color: 'var(--emerald)' }}>
                      ✓ {pick({ zh: '执行完毕 → 主动发回执', en: 'Done → calling session_send' })}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Bottom return arc band */}
            <div className="topo__arc-band">
              <svg className="topo__arc-svg" viewBox="0 0 540 58" preserveAspectRatio="none" aria-hidden="true">
                <defs>
                  <linearGradient id="st-arc-in" x1="1" y1="0" x2="0" y2="0">
                    <stop offset="0%" stopColor="#10b981" />
                    <stop offset="100%" stopColor="#34d399" />
                  </linearGradient>
                </defs>
                <path d="M 408 4 Q 270 66 132 4" fill="none" stroke="rgba(52,211,153,0.18)" strokeWidth="2.2" strokeDasharray="5 5" />
                {step === 2 && (
                  <path
                    className="topo__draw"
                    d="M 408 4 Q 270 66 132 4"
                    fill="none"
                    stroke="url(#st-arc-in)"
                    strokeWidth="3"
                    strokeLinecap="round"
                  />
                )}
              </svg>
              <div className={`topo__pill topo__pill--bot ${step === 2 ? 'is-live' : 'is-hidden'}`}>
                <span className="mono">↙ {pick({ zh: '完成后主动发回结果', en: 'Receiver sends result back' })}</span>
              </div>
            </div>

            {/* Guarantee strip */}
            <div className="topo__guarantees">
              <span className="g-pill g-pill--no">
                <X size={11} /> {pick({ zh: '绝不轮询', en: 'No polling' })}
              </span>
              <span className="g-pill g-pill--no">
                <X size={11} /> {pick({ zh: '绝不偷读', en: 'No peeking' })}
              </span>
              <span className="g-pill g-pill--ok">
                <Check size={11} /> {pick({ zh: '热/冷会话幂等准入', en: 'Hot & cold idempotent' })}
              </span>
            </div>
          </div>
        )}
      </DemoStage>
    </div>
  )
}
