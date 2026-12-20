import { describe, it, expect, afterAll } from 'bun:test'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Logger, HandlerConfig } from '../types.js'
import xPostHandler from './x-post.js'

const noopLogger: Logger = {
  debug() {},
  info() {},
  warn() {},
  error() {},
  child() {
    return noopLogger
  },
}
const noopConfig: HandlerConfig = { get() { return undefined } }
const ctx = { env: {}, logger: noopLogger, config: noopConfig }

describe('xPostHandler.fetch() — 単一ポスト (20)', () => {
  it('ポスト主・本文・metadata が取得できる', async () => {
    const result = await xPostHandler.fetch('https://x.com/jack/status/20', ctx)
    expect(result.title).toContain('jack')
    expect(result.title).toContain('@jack')
    expect(result.content).toContain('just setting up my twttr')
    expect(result.metadata?.tweetId).toBe('20')
    expect(typeof result.metadata?.likeCount).toBe('number')
    expect(typeof result.metadata?.retweetCount).toBe('number')
  }, 30000)
})

// https://x.com/i/status/2023227666313486771
// SOU_BTC による引用ポスト（jacksonhinkle のポストを引用）
describe('xPostHandler.fetch() — 引用ポスト (2023227666313486771)', () => {
  it('ポスト主の名前・username が title と content に含まれる', async () => {
    const result = await xPostHandler.fetch('https://x.com/i/status/2023227666313486771', ctx)
    expect(result.title).toContain('SOU')
    expect(result.title).toContain('@SOU_BTC')
    expect(result.content).toContain('SOU')
    expect(result.content).toContain('@SOU_BTC')
  }, 30000)

  it('ポスト本文が含まれる', async () => {
    const result = await xPostHandler.fetch('https://x.com/i/status/2023227666313486771', ctx)
    expect(result.content).toContain('トランプ')
    expect(result.content).toContain('イラン')
  }, 30000)

  it('引用先ポストの内容が含まれる', async () => {
    const result = await xPostHandler.fetch('https://x.com/i/status/2023227666313486771', ctx)
    expect(result.content).toContain('@jacksonhinkle')
    expect(result.content).toContain('BREAKING')
  }, 30000)
})

// https://x.com/master_k1805/status/2025228184338436505
// ますたけ による X 記事リンクを含むポスト
describe('xPostHandler.fetch() — X 記事ポスト (2025228184338436505)', () => {
  it('記事コンテンツが展開されている', async () => {
    const result = await xPostHandler.fetch(
      'https://x.com/master_k1805/status/2025228184338436505',
      ctx,
    )
    expect(result.metadata?.tweetId).toBe('2025228184338436505')
    expect(result.metadata?.authorUsername).toBe('master_k1805')
    expect(result.content).toContain('### [インデックス運用が増えることについて')
    expect(result.content).toContain('https://x.com/i/article/')
  }, 30000)
})

// https://x.com/maskjiro/status/2025677270057460027
// maskjiro による画像を含む X 記事リンクを含むポスト
describe('xPostHandler.fetch() — 画像付き記事ポスト (2025677270057460027)', () => {
  let tempDir: string

  afterAll(async () => {
    if (tempDir) await rm(tempDir, { recursive: true, force: true })
  })

  it('記事内の画像が attachmentsDir 配下に保存される', async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'clipr-test-article-img-'))
    const result = await xPostHandler.fetch(
      'https://x.com/maskjiro/status/2025677270057460027',
      { ...ctx, attachmentsDir: tempDir },
    )
    const subDirs = await readdir(tempDir)
    expect(subDirs.length).toBeGreaterThan(0)
    const files = await readdir(join(tempDir, subDirs[0]))
    expect(files.length).toBeGreaterThan(0)
    expect(result.content).toContain(`/${subDirs[0]}/`)
  }, 60000)
})
