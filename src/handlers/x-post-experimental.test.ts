import { describe, it, expect } from 'bun:test'
import type { Logger, HandlerConfig } from '../types.js'
import { createHandlerConfig } from '../config/index.js'
import xPostExperimentalHandler from './x-post-experimental.js'

const noopLogger: Logger = { debug() {}, info() {}, warn() {}, error() {}, child() { return noopLogger } }
const config = createHandlerConfig('x-post-experimental', 'X_EXP_API', xPostExperimentalHandler.configSchema)
const ctx = { env: {}, logger: noopLogger, config }

describe('xPostExperimentalHandler.match()', () => {
  it.each([
    'https://x.com/user/status/123456789',
    'https://twitter.com/user/status/123456789',
    'https://x.com/user/status/123456789?s=20',
  ])('マッチする: %s', (url) => {
    expect(xPostExperimentalHandler.match(url)).toBe(true)
  })

  it.each([
    'https://x.com/user',
    'https://x.com/',
    'https://twitter.com/user',
    'https://example.com/user/status/123',
  ])('マッチしない: %s', (url) => {
    expect(xPostExperimentalHandler.match(url)).toBe(false)
  })
})

describe('xPostExperimentalHandler.status', () => {
  it('認証なしでも available: true（ゲストクライアント対応）', () => {
    expect(xPostExperimentalHandler.status!(ctx).available).toBe(true)
  })
})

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
