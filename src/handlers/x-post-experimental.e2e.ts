import { describe, it, expect, afterAll } from 'bun:test'
import { mkdtemp, rm, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Logger } from '../types.js'
import { createHandlerConfig } from '../config/index.js'
import xPostExperimentalHandler from './x-post-experimental.js'

const noopLogger: Logger = { debug() {}, info() {}, warn() {}, error() {}, child() { return noopLogger } }
const config = createHandlerConfig('x-post-experimental', 'X_EXP_API', xPostExperimentalHandler.configSchema)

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
