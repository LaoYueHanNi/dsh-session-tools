/**
 * Tests for scripts/release-notes.mjs and the repository CHANGELOG.md.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { extractReleaseNotes } from '../scripts/release-notes.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

const sample = [
  '# 更新日志',
  '',
  '## [Unreleased]',
  '',
  '## [0.2.0-rc.1] - 2026-12-30',
  '',
  '### 新增功能',
  '- 预发布特性',
  '',
  '## [0.1.3] - 2026-12-26',
  '',
  '### 问题修复',
  '- 修复 A',
  '',
  '## [0.1.0] - 2026-11-21',
  '',
  '### 新增功能',
  '- 初始版本',
  '',
  '[0.2.0-rc.1]: https://github.com/org/repo/compare/v0.1.3...v0.2.0-rc.1',
  '[0.1.3]: https://github.com/org/repo/compare/v0.1.0...v0.1.3',
  '[0.1.0]: https://github.com/org/repo/releases/tag/v0.1.0',
].join('\n')

// Extracts a middle section cleanly and appends its compare link
assert.equal(
  extractReleaseNotes(sample, '0.1.3'),
  '### 问题修复\n- 修复 A\n\n**完整变更对比**: https://github.com/org/repo/compare/v0.1.0...v0.1.3',
)

// Accepts leading `v` prefix and pre-release versions
const rc = extractReleaseNotes(sample, 'v0.2.0-rc.1')
assert.ok(rc !== null && rc.includes('预发布特性'))
assert.ok(rc.includes('v0.1.3...v0.2.0-rc.1'))

// Strips trailing reference link definitions from the oldest section
assert.equal(
  extractReleaseNotes(sample, '0.1.0'),
  '### 新增功能\n- 初始版本\n\n**完整变更对比**: https://github.com/org/repo/releases/tag/v0.1.0',
)

// Returns null when version is missing, blank, or section is empty
assert.equal(extractReleaseNotes(sample, '9.9.9'), null)
assert.equal(extractReleaseNotes(sample, 'Unreleased'), null)
assert.equal(extractReleaseNotes(sample, '   '), null)

// Parses the repository's real CHANGELOG.md for every shipped version
const real = readFileSync(join(repoRoot, 'CHANGELOG.md'), 'utf8')
const v013 = extractReleaseNotes(real, 'v0.1.3')
assert.ok(v013 !== null && v013.includes('右侧 Sidebar「会话消息 / Session messages」标签页'))
assert.ok(v013.includes('https://github.com/LaoYueHanNi/dsh-session-tools/compare/v0.1.2...v0.1.3'))

const v012 = extractReleaseNotes(real, '0.1.2')
assert.ok(v012 !== null && v012.includes('engines.dsh'))
assert.ok(v012.includes('https://github.com/LaoYueHanNi/dsh-session-tools/compare/v0.1.1...v0.1.2'))

const v011 = extractReleaseNotes(real, '0.1.1')
assert.ok(v011 !== null && v011.includes('交接卡片'))
assert.ok(v011.includes('https://github.com/LaoYueHanNi/dsh-session-tools/compare/v0.1.0...v0.1.1'))

const v010 = extractReleaseNotes(real, 'v0.1.0')
assert.ok(v010 !== null && v010.includes('首个公开发布版本'))
assert.ok(v010.includes('https://github.com/LaoYueHanNi/dsh-session-tools/releases/tag/v0.1.0'))
assert.ok(!v010.includes('[Unreleased]:'))
assert.ok(!v010.includes('[0.1.3]:'))

console.log('release notes: all assertions passed')
