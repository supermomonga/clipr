import { describe, it, expect, beforeEach, afterEach } from 'bun:test'
import xPostHandler from './x-post.js'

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
    const ctx = { env: { CLIPR_X_API_BEARER_TOKEN: 'test-token' } }
    await expect(xPostHandler.fetch('https://x.com/user', ctx)).rejects.toThrow('Invalid tweet URL')
  })

  it('認証情報未設定時はエラーを投げる', async () => {
    const ctx = { env: {} }
    await expect(xPostHandler.fetch('https://x.com/user/status/123', ctx)).rejects.toThrow(
      'CLIPR_X_API_BEARER_TOKEN',
    )
    await expect(xPostHandler.fetch('https://x.com/user/status/123', ctx)).rejects.toThrow(
      'CLIPR_X_API_CONSUMER_KEY',
    )
  })
})
