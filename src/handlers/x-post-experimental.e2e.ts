import { describe, it, expect, afterAll } from 'bun:test'
import { mkdtemp, rm, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Logger } from '../types.js'
import { createHandlerConfig } from '../config/index.js'
import xPostExperimentalHandler from './x-post-experimental.js'

const noopLogger: Logger = { debug() {}, info() {}, warn() {}, error() {}, child() { return noopLogger } }
const config = createHandlerConfig('x-post-experimental', 'X_EXP_API', xPostExperimentalHandler.configSchema)
const ctx = { env: {}, logger: noopLogger, config }

// https://x.com/i/status/2023227666313486771
// SOU_BTC による引用ポスト（jacksonhinklle のポストを引用）
describe('xPostExperimentalHandler.fetch() — 引用ポスト (2023227666313486771)', () => {
  it('ポスト主の名前・usernameがtitleとcontentに含まれる', async () => {
    const result = await xPostExperimentalHandler.fetch('https://x.com/i/status/2023227666313486771', ctx)
    expect(result.title).toContain('SOU')
    expect(result.title).toContain('@SOU_BTC')
    expect(result.content).toContain('SOU')
    expect(result.content).toContain('@SOU_BTC')
  })

  it('ポスト本文が含まれる', async () => {
    const result = await xPostExperimentalHandler.fetch('https://x.com/i/status/2023227666313486771', ctx)
    expect(result.content).toContain('トランプ')
    expect(result.content).toContain('イラン')
  })

  it('引用先ポストの内容が含まれる', async () => {
    const result = await xPostExperimentalHandler.fetch('https://x.com/i/status/2023227666313486771', ctx)
    expect(result.content).toContain('@jacksonhinklle')
    expect(result.content).toContain('BREAKING')
  })

  it('metadataにlikeCount・retweetCountが含まれる', async () => {
    const result = await xPostExperimentalHandler.fetch('https://x.com/i/status/2023227666313486771', ctx)
    expect(typeof result.metadata?.likeCount).toBe('number')
    expect(typeof result.metadata?.retweetCount).toBe('number')
  })
})

// https://x.com/master_k1805/status/2025228184338436505
// ますたけ による X 記事リンクを含むポスト
describe('xPostExperimentalHandler.fetch() — X 記事ポスト (2025228184338436505)', () => {
  const ARTICLE_TIMEOUT = 60000

  it('ポスト主の名前・usernameがtitleとcontentに含まれる', async () => {
    const result = await xPostExperimentalHandler.fetch('https://x.com/master_k1805/status/2025228184338436505', ctx)
    expect(result.title).toContain('ますたけ')
    expect(result.title).toContain('@master_k1805')
    expect(result.content).toContain('ますたけ')
    expect(result.content).toContain('@master_k1805')
  }, ARTICLE_TIMEOUT)

  it('metadataにlikeCount・retweetCountが含まれる', async () => {
    const result = await xPostExperimentalHandler.fetch('https://x.com/master_k1805/status/2025228184338436505', ctx)
    expect(typeof result.metadata?.likeCount).toBe('number')
    expect(typeof result.metadata?.retweetCount).toBe('number')
  }, ARTICLE_TIMEOUT)

  it('metadataにtweetId・authorUsernameが正しく設定される', async () => {
    const result = await xPostExperimentalHandler.fetch('https://x.com/master_k1805/status/2025228184338436505', ctx)
    expect(result.metadata?.tweetId).toBe('2025228184338436505')
    expect(result.metadata?.authorUsername).toBe('master_k1805')
  }, ARTICLE_TIMEOUT)

  it('記事コンテンツが展開されている（タイトルまたは本文の一部を含む）', async () => {
    const result = await xPostExperimentalHandler.fetch('https://x.com/master_k1805/status/2025228184338436505', ctx)
    const hasArticleContent =
      result.content.includes('###') ||
      result.content.includes('---')
    expect(hasArticleContent).toBe(true)
  }, ARTICLE_TIMEOUT)

  it('記事URLがMarkdownリンクとして残り、プレーンテキストとしては残っていない', async () => {
    const result = await xPostExperimentalHandler.fetch('https://x.com/master_k1805/status/2025228184338436505', ctx)
    expect(result.content).toMatch(/###\s+\[.*\]\(.*\/i\/articles?\/\d+\)/)
    const withoutLinks = result.content.replace(/\[.*?\]\(.*?\)/g, '')
    expect(withoutLinks).not.toMatch(/https?:\/\/(?:x|twitter)\.com\/i\/articles?\/\d+/)
  }, ARTICLE_TIMEOUT)
})

// https://x.com/maskjiro/status/2025677270057460027
// maskjiro による画像を含む X 記事リンクを含むポスト
describe('xPostExperimentalHandler.fetch() — 画像付き記事ポスト (2025677270057460027)', () => {
  const ARTICLE_TIMEOUT = 120000
  let tempDir: string

  const setup = async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'clipr-test-article-img-'))
    const ctxWithAttachments = {
      env: {},
      logger: noopLogger,
      config,
      attachmentsDir: tempDir,
    }
    return xPostExperimentalHandler.fetch('https://x.com/maskjiro/status/2025677270057460027', ctxWithAttachments)
  }

  afterAll(async () => {
    if (tempDir) await rm(tempDir, { recursive: true, force: true })
  })

  it('記事内の画像がattachmentsDir配下に保存される（Playwright成功時）、またはフォールバック', async () => {
    const result = await setup()
    const subDirs = await readdir(tempDir)
    expect(subDirs.length).toBeGreaterThan(0)
    const subDir = join(tempDir, subDirs[0])
    const files = await readdir(subDir)
    const articleImageFiles = files.filter((f) => f.startsWith('x-article-'))
    const hasFallbackContent = result.content.includes('###') && !result.content.match(/!\[.*\]\(.*x-article-.*\)/)
    expect(articleImageFiles.length > 0 || hasFallbackContent).toBe(true)
  }, ARTICLE_TIMEOUT)

  it('contentに記事画像のローカルパスが含まれる（Playwright成功時）、またはフォールバックテキストが含まれる', async () => {
    const result = await setup()
    const hasArticleImages = !!result.content.match(/!\[.*\]\(.*x-article-.*\)/)
    const hasFallbackContent = result.content.includes('###')
    expect(hasArticleImages || hasFallbackContent).toBe(true)
  }, ARTICLE_TIMEOUT)
})
