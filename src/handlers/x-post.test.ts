import { describe, it, expect, beforeEach, afterEach } from 'bun:test'
import type { Logger } from '../types.js'
import xPostHandler from './x-post.js'

const noopLogger: Logger = { debug() {}, info() {}, warn() {}, error() {}, child() { return noopLogger } }

const OAUTH_ENV_KEYS = [
  'CLIPR_X_API_CONSUMER_KEY',
  'CLIPR_X_API_CONSUMER_SECRET',
  'CLIPR_X_API_ACCESS_TOKEN',
  'CLIPR_X_API_ACCESS_TOKEN_SECRET',
] as const

describe('xPostHandler.match()', () => {
  it.each([
    'https://x.com/user/status/123456789',
    'https://twitter.com/user/status/123456789',
    'https://x.com/user/status/123456789?s=20',
  ])('マッチする: %s', (url) => {
    expect(xPostHandler.match(url)).toBe(true)
  })

  it.each([
    'https://x.com/user',
    'https://x.com/',
    'https://twitter.com/user',
    'https://example.com/user/status/123',
  ])('マッチしない: %s', (url) => {
    expect(xPostHandler.match(url)).toBe(false)
  })
})

describe('xPostHandler.status', () => {
  let savedBearer: string | undefined
  const savedOAuth: Record<string, string | undefined> = {}

  beforeEach(() => {
    savedBearer = process.env.CLIPR_X_API_BEARER_TOKEN
    for (const key of OAUTH_ENV_KEYS) {
      savedOAuth[key] = process.env[key]
    }
  })

  afterEach(() => {
    if (savedBearer !== undefined) process.env.CLIPR_X_API_BEARER_TOKEN = savedBearer
    else delete process.env.CLIPR_X_API_BEARER_TOKEN
    for (const key of OAUTH_ENV_KEYS) {
      if (savedOAuth[key] !== undefined) process.env[key] = savedOAuth[key]
      else delete process.env[key]
    }
  })

  it('Bearer Token のみ設定されていれば available: true', () => {
    process.env.CLIPR_X_API_BEARER_TOKEN = 'test-token'
    for (const key of OAUTH_ENV_KEYS) delete process.env[key]
    expect(xPostHandler.status?.available).toBe(true)
  })

  it('OAuth 4変数のみ設定されていれば available: true', () => {
    delete process.env.CLIPR_X_API_BEARER_TOKEN
    for (const key of OAUTH_ENV_KEYS) process.env[key] = 'test-value'
    expect(xPostHandler.status?.available).toBe(true)
  })

  it('すべて未設定なら available: false', () => {
    delete process.env.CLIPR_X_API_BEARER_TOKEN
    for (const key of OAUTH_ENV_KEYS) delete process.env[key]
    expect(xPostHandler.status?.available).toBe(false)
    expect(xPostHandler.status?.reason).toContain('CLIPR_X_API_BEARER_TOKEN')
    expect(xPostHandler.status?.reason).toContain('CLIPR_X_API_CONSUMER_KEY')
  })

  it('OAuth 変数が一部のみ設定されており Bearer も未設定なら available: false', () => {
    delete process.env.CLIPR_X_API_BEARER_TOKEN
    process.env.CLIPR_X_API_CONSUMER_KEY = 'key'
    delete process.env.CLIPR_X_API_CONSUMER_SECRET
    delete process.env.CLIPR_X_API_ACCESS_TOKEN
    delete process.env.CLIPR_X_API_ACCESS_TOKEN_SECRET
    expect(xPostHandler.status?.available).toBe(false)
  })
})

describe('xPostHandler.fetch()', () => {
  it('不正な URL はエラーを投げる', async () => {
    const ctx = { env: { CLIPR_X_API_BEARER_TOKEN: 'test-token' }, logger: noopLogger }
    await expect(xPostHandler.fetch('https://x.com/user', ctx)).rejects.toThrow('Invalid tweet URL')
  })

  it('認証情報未設定時はエラーを投げる', async () => {
    const ctx = { env: {}, logger: noopLogger }
    await expect(xPostHandler.fetch('https://x.com/user/status/123', ctx)).rejects.toThrow(
      'CLIPR_X_API_BEARER_TOKEN',
    )
    await expect(xPostHandler.fetch('https://x.com/user/status/123', ctx)).rejects.toThrow(
      'CLIPR_X_API_CONSUMER_KEY',
    )
  })
})

describe('xPostHandler.fetch() - リプライツリー統合テスト', () => {
  const hasCredentials = () => {
    const hasOAuth = OAUTH_ENV_KEYS.every((k) => !!process.env[k])
    const hasBearer = !!process.env.CLIPR_X_API_BEARER_TOKEN
    return hasOAuth || hasBearer
  }

  it('リプライチェーンのメインスレッドが正しく構築される', async () => {
    if (!hasCredentials()) {
      console.log('Skipping: X API credentials not configured')
      return
    }

    const ctx = { env: process.env as Record<string, string | undefined>, logger: noopLogger }
    const result = await xPostHandler.fetch('https://x.com/elonmusk/status/2025078689872949440', ctx)

    // メインスレッドが構築されている（リプライチェーンに属するツイートの場合）
    expect(result.content).toContain('## Main Thread')

    // metadata が指定ツイート基準である
    expect(result.metadata?.tweetId).toBe('2025078689872949440')
    expect(result.metadata?.authorUsername).toBeDefined()
    expect(result.metadata?.createdAt).toBeDefined()
  }, 30000)

  it('サブツリーの見出しが含まれる（search/recent の範囲内の場合）', async () => {
    if (!hasCredentials()) {
      console.log('Skipping: X API credentials not configured')
      return
    }

    const ctx = { env: process.env as Record<string, string | undefined>, logger: noopLogger }
    const result = await xPostHandler.fetch('https://x.com/elonmusk/status/2025078689872949440', ctx)

    // サブツリーが存在する場合は見出しが含まれる
    // Note: search/recent の7日制限により、古いツイートではサブツリーが取得できない場合がある
    if (result.content.includes('## Sub tree')) {
      expect(result.content).toMatch(/## Sub tree \d+/)
    }
  }, 30000)

  it('metadata が指定ツイート基準である', async () => {
    if (!hasCredentials()) {
      console.log('Skipping: X API credentials not configured')
      return
    }

    const ctx = { env: process.env as Record<string, string | undefined>, logger: noopLogger }
    const result = await xPostHandler.fetch('https://x.com/elonmusk/status/2025078689872949440', ctx)

    expect(result.metadata?.tweetId).toBe('2025078689872949440')
    expect(typeof result.metadata?.likeCount).toBe('number')
    expect(typeof result.metadata?.retweetCount).toBe('number')
    expect(typeof result.metadata?.replyCount).toBe('number')
    expect(typeof result.metadata?.quoteCount).toBe('number')
  }, 30000)
})
