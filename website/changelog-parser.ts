export interface ChangelogItem {
  title: string
  body: string
  subItems: string[]
}

export interface ChangelogSection {
  heading: string
  items: ChangelogItem[]
}

export interface ChangelogRelease {
  version: string
  date: string
  summary: string
  sections: ChangelogSection[]
}

const RELEASE_RE = /^##\s+\[([^\]]+)\](?:\s*-\s*(\S+))?\s*$/
const SECTION_RE = /^###\s+(.+?)\s*$/
const TOP_ITEM_RE = /^-\s+(.+)$/
const SUB_ITEM_RE = /^\s{2,}-\s+(.+)$/
const BOLD_PREFIX_RE = /^\*\*(.+?)\*\*(?:[：:]\s*)?(.*)$/
const LINK_REF_RE = /^\[[^\]]+\]:\s+https?:\/\//

/**
 * 解析仓库根目录 Keep a Changelog 格式的 CHANGELOG.md。
 * 自动忽略空的 [Unreleased] 节与底部对比链接定义，保留每个已发布版本的日期、导语、分类与条目。
 */
export function parseChangelogMarkdown(markdown: string): ChangelogRelease[] {
  const releases: ChangelogRelease[] = []
  let currentRelease: ChangelogRelease | null = null
  let currentSection: ChangelogSection | null = null
  let currentItem: ChangelogItem | null = null

  const lines = markdown.split(/\r?\n/)

  for (const rawLine of lines) {
    const trimmed = rawLine.trim()

    if (LINK_REF_RE.test(trimmed)) {
      continue
    }

    const releaseMatch = RELEASE_RE.exec(trimmed)
    if (releaseMatch) {
      const version = (releaseMatch[1] ?? '').trim()
      const date = (releaseMatch[2] ?? '').trim()
      currentSection = null
      currentItem = null
      if (version.toLowerCase() === 'unreleased') {
        currentRelease = null
        continue
      }
      currentRelease = { version, date, summary: '', sections: [] }
      releases.push(currentRelease)
      continue
    }

    if (!currentRelease) continue

    const sectionMatch = SECTION_RE.exec(trimmed)
    if (sectionMatch) {
      currentSection = { heading: (sectionMatch[1] ?? '').trim(), items: [] }
      currentRelease.sections.push(currentSection)
      currentItem = null
      continue
    }

    const subMatch = SUB_ITEM_RE.exec(rawLine)
    if (subMatch && currentItem) {
      currentItem.subItems.push((subMatch[1] ?? '').trim())
      continue
    }

    const topMatch = TOP_ITEM_RE.exec(rawLine)
    if (topMatch) {
      if (!currentSection) {
        currentSection = { heading: '更新内容', items: [] }
        currentRelease.sections.push(currentSection)
      }
      const rawText = (topMatch[1] ?? '').trim()
      const boldMatch = BOLD_PREFIX_RE.exec(rawText)
      currentItem = boldMatch
        ? {
            title: (boldMatch[1] ?? '').trim(),
            body: (boldMatch[2] ?? '').trim(),
            subItems: [],
          }
        : { title: '', body: rawText, subItems: [] }
      currentSection.items.push(currentItem)
      continue
    }

    // 版本标题下方、首个 ### 之前的正文作为版本导语
    if (!currentSection && trimmed.length > 0) {
      currentRelease.summary = currentRelease.summary
        ? `${currentRelease.summary} ${trimmed}`
        : trimmed
    }
  }

  return releases.filter((r) => r.sections.some((s) => s.items.length > 0))
}
