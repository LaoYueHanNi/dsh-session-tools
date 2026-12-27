import { useEffect, useState } from 'react'
import {
  ArrowLeftRight,
  ArrowRight,
  Check,
  Copy,
  ExternalLink,
  EyeOff,
  GitBranch,
  Globe,
  Layers,
  Play,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Terminal,
} from 'lucide-react'
import { CHANGELOG_RELEASES } from 'virtual:changelog'
import { InlineCodeText, sectionHeadingLabel } from '../changelog/ChangelogPage'
import {
  Backdrop,
  BilibiliIcon,
  CopyCommand,
  GithubIcon,
  Reveal,
  SiteFooter,
  SiteHeader,
  useInView,
} from '../components/common'
import {
  HERO,
  INSTALL,
  LATEST_RELEASE,
  PAIN_HEADER,
  PAINS,
  SOLUTION_BANNER,
  TOOLS_SECTION,
  TRUST,
  VIDEO,
} from '../config/copy'
import { assetUrl, pageUrl, SITE_META, TOOL_MATRIX, VIDEO_CHAPTERS } from '../config/site'
import { useLang, usePick } from '../i18n'
import { ForkCreateDemo } from './demos/ForkCreateDemo'
import { OneWayContractDemo } from './demos/OneWayContractDemo'
import { RelayDemo } from './demos/RelayDemo'

function PainIcon({ index, color }: { index: string; color: string }) {
  if (index === '01') return <ArrowLeftRight size={24} color={color} />
  if (index === '02') return <GitBranch size={24} color={color} />
  return <Send size={24} color={color} />
}

const TRUST_ICONS = [Send, EyeOff, ShieldCheck, Globe, SlidersHorizontal] as const

const CONFIG_SNIPPET = `- insert:
    - id: session-tools
      name: '${SITE_META.packageName}'
      config:
        hideInPresets: ['chat']   # 追加自己的预设 id，或用 [] 表示处处提供`

function TerminalInstallSection() {
  const pick = usePick()
  const [tab, setTab] = useState<'cli' | 'gui' | 'config'>('cli')
  const [ref, inView] = useInView<HTMLDivElement>({ threshold: 0.28 })
  const [typedLen, setTypedLen] = useState(0)
  const [copied, setCopied] = useState(false)

  const cmd = SITE_META.installCommand
  const doneTyping = typedLen >= cmd.length

  useEffect(() => {
    if (!inView || tab !== 'cli') return
    if (typedLen >= cmd.length) return
    const timer = window.setTimeout(() => {
      setTypedLen((n) => Math.min(cmd.length, n + 2))
    }, 28)
    return () => window.clearTimeout(timer)
  }, [inView, tab, typedLen, cmd.length])

  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      const ta = document.createElement('textarea')
      ta.value = text
      document.body.appendChild(ta)
      ta.select()
      document.execCommand('copy')
      ta.remove()
    }
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1800)
  }

  const successLines = [
    `✓ Installed ${SITE_META.packageName}@${SITE_META.version} into profile "web"`,
    `  ↳ ${SITE_META.toolCount} cross-session tools ready · local & SSH remote supported`,
    '  ↳ Reload dsh web and type /session-msg to hand off your first task',
  ]

  return (
    <section id="install" className="section">
      <div className="container">
        <Reveal>
          <div className="section__head">
            <span className="eyebrow">
              <span className="eyebrow__dot" style={{ background: 'var(--emerald)' }} />
              {pick(INSTALL.eyebrow)}
            </span>
            <h2 className="section__title">{pick(INSTALL.title)}</h2>
            <p className="section__desc">
              {pick(INSTALL.desc)} · {SITE_META.dshRequirement}
            </p>
          </div>
        </Reveal>

        <Reveal delay={80}>
          <div className="terminal" ref={ref}>
            <div className="terminal__bar">
              <span className="frame__dot" />
              <span className="frame__dot" />
              <span className="frame__dot" />
              <div className="terminal__tabs" role="tablist">
                {(['cli', 'gui', 'config'] as const).map((k) => (
                  <button
                    key={k}
                    role="tab"
                    aria-selected={tab === k}
                    className={tab === k ? 'is-active' : ''}
                    onClick={() => {
                      setTab(k)
                      setCopied(false)
                    }}
                  >
                    {pick(INSTALL.tabs[k])}
                  </button>
                ))}
              </div>
              <span className="frame__title" style={{ marginLeft: 'auto' }}>
                zsh — dsh-workspace
              </span>
            </div>

            {tab === 'cli' && (
              <>
                <div className="terminal__body">
                  <div className="terminal__cmd">
                    <span className="cmd__prompt">❯</span>
                    <span className="typed">
                      {cmd.slice(0, typedLen)}
                      {!doneTyping && <span className="terminal__cursor" />}
                    </span>
                  </div>
                  {doneTyping && (
                    <div className="terminal__out">
                      {successLines.map((line, i) => (
                        <div
                          key={line}
                          style={{
                            color: i === 0 ? 'var(--emerald)' : 'var(--muted)',
                            fontWeight: i === 0 ? 700 : 400,
                            animationDelay: `${i * 180}ms`,
                          }}
                        >
                          {line}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                <div className="terminal__actions">
                  <button className={`cmd__copy ${copied ? 'is-copied' : ''}`} onClick={() => copyText(cmd)}>
                    {copied ? <Check size={14} /> : <Copy size={14} />}
                    {copied ? pick(INSTALL.copied) : pick(INSTALL.copy)}
                  </button>
                </div>
              </>
            )}

            {tab === 'gui' && (
              <div className="terminal__body">
                <p className="terminal__text">{pick(INSTALL.gui)}</p>
                <div style={{ marginTop: 18 }}>
                  <CopyCommand command={SITE_META.packageName} />
                </div>
              </div>
            )}

            {tab === 'config' && (
              <>
                <div className="terminal__body">
                  <p className="terminal__text" style={{ marginTop: 0 }}>
                    {pick(INSTALL.configDesc)}
                  </p>
                  <pre className="terminal__code">{CONFIG_SNIPPET}</pre>
                </div>
                <div className="terminal__actions">
                  <button className={`cmd__copy ${copied ? 'is-copied' : ''}`} onClick={() => copyText(CONFIG_SNIPPET)}>
                    {copied ? <Check size={14} /> : <Copy size={14} />}
                    {copied ? pick(INSTALL.copied) : pick(INSTALL.copy)}
                  </button>
                </div>
              </>
            )}
          </div>
        </Reveal>

        <Reveal delay={160}>
          <div className="install-badges">
            {INSTALL.badges.map((b) => (
              <span key={b.en} className="install-badge">
                <b>✓</b> {pick(b)}
              </span>
            ))}
          </div>
        </Reveal>
      </div>
    </section>
  )
}

export function HomePage() {
  const { lang } = useLang()
  const pick = usePick()
  const heroShot = lang === 'zh' ? 'screenshots/hero_zh.jpg' : 'screenshots/hero.jpg'
  const videoHref = SITE_META.bilibiliVideoUrl.trim()
  const bvid = /BV[0-9A-Za-z]+/.exec(videoHref)?.[0] ?? null
  const latestRelease = CHANGELOG_RELEASES[0] ?? null
  const latestHighlights = latestRelease
    ? latestRelease.sections
        .flatMap((sec) => sec.items.map((item) => ({ heading: sec.heading, item })))
        .slice(0, 4)
    : []

  return (
    <>
      <Backdrop />
      <SiteHeader page="home" />

      <main>
        {/* ============ Hero ============ */}
        <section className="hero">
          <div className="container">
            <span className="eyebrow">
              <span className="eyebrow__dot" />
              {pick(HERO.eyebrow)} · v{SITE_META.version}
            </span>

            <div className="hero__icon">
              <img src={assetUrl('icon.svg')} alt={SITE_META.pluginName} />
            </div>

            <h1 className="hero__title">
              <span>{pick(HERO.line1)}</span>
              <span className="grad-text">{pick(HERO.line2)}</span>
            </h1>

            <div className="hero__rule" />
            <p className="hero__desc">{pick(HERO.desc)}</p>

            <div className="hero__cmd">
              <CopyCommand />
            </div>

            <div className="hero__ctas">
              <a className="btn btn--primary" href={pageUrl('showcase/')}>
                {pick(HERO.ctaShowcase)}
                <ArrowRight size={17} />
              </a>
              {videoHref && (
                <a className="btn btn--bili" href={videoHref} target="_blank" rel="noreferrer">
                  <BilibiliIcon size={17} />
                  {pick(VIDEO.watchOnBilibili)}
                </a>
              )}
              <a className="btn btn--ghost" href={SITE_META.repoUrl} target="_blank" rel="noreferrer">
                <GithubIcon size={16} />
                {pick(HERO.ctaGithub)}
              </a>
            </div>

            <div className="hero__stats">
              {HERO.stats.map((s) => (
                <div key={s.label.en} className="hero__stat">
                  <b className="grad-text">{s.value}</b>
                  <span>{pick(s.label)}</span>
                </div>
              ))}
            </div>

            <div className="hero__shot">
              <a
                href={pageUrl('showcase/')}
                className="frame frame--glow"
                style={{ display: 'block' }}
                aria-label={pick(HERO.ctaShowcase)}
              >
                <div className="frame__bar">
                  <span className="frame__dot" />
                  <span className="frame__dot" />
                  <span className="frame__dot" />
                  <span className="frame__title">DeepSeek Harness Web — {SITE_META.packageName}</span>
                </div>
                <img src={assetUrl(heroShot)} alt={pick(HERO.desc)} />
              </a>
            </div>
          </div>
        </section>

        {/* ============ 3 Pain Points + Interactive Demos ============ */}
        <section id="pains" className="section">
          <div className="container">
            <Reveal>
              <div className="section__head">
                <span className="eyebrow">
                  <span className="eyebrow__dot" style={{ background: 'var(--orange)' }} />
                  {pick(PAIN_HEADER.eyebrow)}
                </span>
                <h2 className="section__title">{pick(PAIN_HEADER.title)}</h2>
                <p className="section__desc">{pick(PAIN_HEADER.desc)}</p>
              </div>
            </Reveal>

            {PAINS.map((pain, idx) => {
              const Demo = idx === 0 ? RelayDemo : idx === 1 ? ForkCreateDemo : OneWayContractDemo
              return (
                <Reveal key={pain.index} delay={60}>
                  <div className={`pain ${idx === 1 ? 'pain--flip' : ''}`}>
                    <div className="pain__copy">
                      <div className="pain__meta">
                        <span
                          className="pain__icon"
                          style={{
                            background: `${pain.accent}18`,
                            border: `1px solid ${pain.accent}44`,
                          }}
                        >
                          <PainIcon index={pain.index} color={pain.accent} />
                        </span>
                        <span
                          className="pain__tag"
                          style={{
                            color: pain.accent,
                            background: `${pain.accent}16`,
                            border: `1px solid ${pain.accent}35`,
                          }}
                        >
                          {pick(pain.tag)}
                        </span>
                        <span className="pain__index">{pain.index}</span>
                      </div>

                      <h3 className="pain__title">{pick(pain.title)}</h3>
                      <p className="pain__desc">{pick(pain.desc)}</p>

                      <div className="pain__symptoms">
                        {pain.symptoms.map((sym) => (
                          <span key={sym.en} className="symptom">
                            {pick(sym)}
                          </span>
                        ))}
                      </div>

                      <div
                        className="pain__solution"
                        style={{ '--check': pain.solveAccent } as React.CSSProperties}
                      >
                        <h4 style={{ color: pain.solveAccent }}>{pick(pain.solutionTitle)}</h4>
                        <ul>
                          {pain.solutions.map((item) => (
                            <li key={item.en}>{pick(item)}</li>
                          ))}
                        </ul>
                      </div>
                    </div>

                    <Demo />
                  </div>
                </Reveal>
              )
            })}

            <Reveal>
              <div className="solution-banner">
                <div className="solution-banner__left">
                  <span className="solution-banner__label">{pick(SOLUTION_BANNER.label)}</span>
                  <span className="solution-banner__text">{pick(SOLUTION_BANNER.text)}</span>
                </div>
                <a className="solution-banner__tail" href={pageUrl('showcase/')}>
                  {pick(SOLUTION_BANNER.tail)} →
                </a>
              </div>
            </Reveal>
          </div>
        </section>

        {/* ============ 6-Tool Matrix ============ */}
        <section id="tools" className="section" style={{ paddingTop: 40 }}>
          <div className="container">
            <Reveal>
              <div className="section__head">
                <span className="eyebrow">
                  <span className="eyebrow__dot" style={{ background: 'var(--sky)' }} />
                  {pick(TOOLS_SECTION.eyebrow)}
                </span>
                <h2 className="section__title">{pick(TOOLS_SECTION.title)}</h2>
                <p className="section__desc">{pick(TOOLS_SECTION.desc)}</p>
              </div>
            </Reveal>

            <div className="tools-grid">
              {TOOL_MATRIX.map((tool, idx) => (
                <Reveal key={tool.name} delay={idx * 45}>
                  <div className={`tool-card tool-card--${tool.accent}`}>
                    <div className="tool-card__head">
                      <code className="tool-card__name">{tool.name}</code>
                      <span className="tool-card__role">{pick(tool.role)}</span>
                    </div>
                    <p>{pick(tool.desc)}</p>
                  </div>
                </Reveal>
              ))}
            </div>
          </div>
        </section>

        {/* ============ 60s Promo Video ============ */}
        <section id="video" className="section">
          <div className="container">
            <Reveal>
              <div className="section__head">
                <span className="eyebrow">
                  <span className="eyebrow__dot" style={{ background: '#fb7299' }} />
                  {pick(VIDEO.eyebrow)}
                </span>
                <h2 className="section__title">{pick(VIDEO.title)}</h2>
                <p className="section__desc">{pick(VIDEO.desc)}</p>
              </div>
            </Reveal>

            <Reveal delay={80}>
              <div className="video-wrap">
                {videoHref ? (
                  <a
                    className="bili-card is-ready"
                    href={videoHref}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <div className="bili-card__top">
                      <span className="bili-card__badge">
                        <BilibiliIcon size={14} />
                        {pick(VIDEO.badge)}
                      </span>
                      <span className="mono bili-card__dur">01:00</span>
                    </div>

                    <div className="bili-card__body">
                      <div className="bili-card__play" aria-hidden="true">
                        <Play size={26} fill="currentColor" style={{ marginLeft: 3 }} />
                      </div>
                      <h3>{pick(VIDEO.cardTitle)}</h3>
                      <p>{pick(VIDEO.cardSummary)}</p>
                    </div>

                    <div className="bili-card__foot">
                      <span className="bili-card__cta">
                        <Play size={14} fill="currentColor" />
                        {pick(VIDEO.watchFull)}
                      </span>
                      <span className="mono bili-card__host">
                        bilibili.com{bvid ? ` · ${bvid}` : ''}
                      </span>
                    </div>
                  </a>
                ) : (
                  <div className="bili-card is-pending">
                    <div className="bili-card__top">
                      <span className="bili-card__badge">
                        <BilibiliIcon size={14} />
                        {pick(VIDEO.badge)}
                      </span>
                      <span className="mono bili-card__dur">01:00</span>
                    </div>
                    <div className="bili-card__body">
                      <h3>{pick(VIDEO.cardTitle)}</h3>
                      <p>{pick(VIDEO.cardSummary)}</p>
                    </div>
                    <div className="bili-card__foot">
                      <span style={{ color: 'var(--muted)' }}>{pick(VIDEO.comingSoon)}</span>
                      <span className="mono bili-card__host">bilibili.com</span>
                    </div>
                  </div>
                )}

                <aside className="chapters">
                  <h4>{pick(VIDEO.chapters)}</h4>
                  {VIDEO_CHAPTERS.map((ch) => (
                    <div key={ch.code} className="chapter">
                      <time>{ch.time}</time>
                      <code>{ch.code}</code>
                      <span>{lang === 'zh' ? ch.zh : ch.en}</span>
                    </div>
                  ))}
                </aside>
              </div>
            </Reveal>
          </div>
        </section>

        {/* ============ Design Contract & Boundaries ============ */}
        <section id="trust" className="section">
          <div className="container">
            <Reveal>
              <div className="section__head">
                <span className="eyebrow">
                  <span className="eyebrow__dot" style={{ background: 'var(--teal)' }} />
                  {pick(TRUST.eyebrow)}
                </span>
                <h2 className="section__title">{pick(TRUST.title)}</h2>
              </div>
            </Reveal>

            <div className="trust-grid">
              {TRUST.items.map((item, idx) => {
                const Icon = TRUST_ICONS[idx] ?? Terminal
                return (
                  <Reveal key={item.title.en} delay={idx * 60}>
                    <div className="trust-card" style={{ height: '100%' }}>
                      <div className="trust-card__icon">
                        <Icon size={20} />
                      </div>
                      <h3>{pick(item.title)}</h3>
                      <p>{pick(item.desc)}</p>
                    </div>
                  </Reveal>
                )
              })}
            </div>
          </div>
        </section>

        {/* ============ Latest Release Digest (Auto-synced from CHANGELOG.md) ============ */}
        {latestRelease && (
          <section id="changelog" className="section" style={{ paddingTop: 40 }}>
            <div className="container">
              <Reveal>
                <div className="release-card">
                  <div className="release-card__head">
                    <div>
                      <span className="eyebrow" style={{ marginBottom: 14 }}>
                        <span className="eyebrow__dot" style={{ background: 'var(--sky)' }} />
                        {pick(LATEST_RELEASE.eyebrow)}
                      </span>
                      <div className="release-card__title-row">
                        <h2>{pick(LATEST_RELEASE.title)}</h2>
                        <span className="cl-badge-latest mono">v{latestRelease.version}</span>
                        {latestRelease.date && <time className="mono">{latestRelease.date}</time>}
                      </div>
                    </div>

                    <div className="release-card__actions">
                      <a className="btn btn--primary btn--sm" href={pageUrl('changelog/')}>
                        <Layers size={14} />
                        {pick(LATEST_RELEASE.viewAll)} ({CHANGELOG_RELEASES.length})
                        <ArrowRight size={15} />
                      </a>
                      <a
                        className="btn btn--ghost btn--sm"
                        href={`${SITE_META.releasesUrl}/tag/v${latestRelease.version}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        GitHub Release <ExternalLink size={13} />
                      </a>
                    </div>
                  </div>

                  <div className="release-card__grid">
                    {latestHighlights.map(({ heading, item }, i) => (
                      <div key={i} className="release-card__item">
                        <span className="release-card__cat">{sectionHeadingLabel(heading, lang)}</span>
                        {item.title && (
                          <strong>
                            <InlineCodeText text={item.title} />
                          </strong>
                        )}
                        <p>
                          <InlineCodeText text={item.body || item.subItems[0] || item.title} />
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              </Reveal>
            </div>
          </section>
        )}

        {/* ============ Terminal Install ============ */}
        <TerminalInstallSection />
      </main>

      <SiteFooter />
    </>
  )
}
