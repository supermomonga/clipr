import { describe, it, expect } from 'bun:test'
import xTweetHandler from './x-tweet.js'

const ctx = { env: {} }

describe('xTweetHandler.match()', () => {
  it.each([
    'https://x.com/user/status/123456789',
    'https://twitter.com/user/status/123456789',
    'https://x.com/user/status/123456789?s=20',
  ])('マッチする: %s', (url) => {
    expect(xTweetHandler.match(url)).toBe(true)
  })

  it.each([
    'https://x.com/user',
    'https://x.com/',
    'https://twitter.com/user',
    'https://example.com/user/status/123',
  ])('マッチしない: %s', (url) => {
    expect(xTweetHandler.match(url)).toBe(false)
  })
})

describe('xTweetHandler.status', () => {
  it('認証なしでも available: true（ゲストクライアント対応）', () => {
    expect(xTweetHandler.status?.available).toBe(true)
  })
})

// https://x.com/i/status/2023227666313486771
// SOU_BTC による引用ポスト（jacksonhinklle のポストを引用）
describe('xTweetHandler.fetch() — 引用ポスト (2023227666313486771)', () => {
  it('ポスト主の名前・usernameがtitleとcontentに含まれる', async () => {
    const result = await xTweetHandler.fetch('https://x.com/i/status/2023227666313486771', ctx)
    expect(result.title).toContain('SOU')
    expect(result.title).toContain('@SOU_BTC')
    expect(result.content).toContain('SOU')
    expect(result.content).toContain('@SOU_BTC')
  })

  it('ポスト本文が含まれる', async () => {
    const result = await xTweetHandler.fetch('https://x.com/i/status/2023227666313486771', ctx)
    expect(result.content).toContain('トランプ')
    expect(result.content).toContain('イラン')
  })

  it('引用先ポストの内容が含まれる', async () => {
    const result = await xTweetHandler.fetch('https://x.com/i/status/2023227666313486771', ctx)
    expect(result.content).toContain('@jacksonhinklle')
    expect(result.content).toContain('BREAKING')
  })

  it('metadataにlikeCount・retweetCountが含まれる', async () => {
    const result = await xTweetHandler.fetch('https://x.com/i/status/2023227666313486771', ctx)
    expect(typeof result.metadata?.likeCount).toBe('number')
    expect(typeof result.metadata?.retweetCount).toBe('number')
  })
})
