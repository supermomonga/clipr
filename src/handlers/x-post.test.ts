import { describe, it, expect, beforeEach, afterEach } from 'bun:test'
import xPostHandler from './x-post.js'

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
  let savedToken: string | undefined

  beforeEach(() => {
    savedToken = process.env.CLIPR_X_API_BEARER_TOKEN
  })

  afterEach(() => {
    if (savedToken !== undefined) process.env.CLIPR_X_API_BEARER_TOKEN = savedToken
    else delete process.env.CLIPR_X_API_BEARER_TOKEN
  })

  it('CLIPR_X_API_BEARER_TOKEN が設定されていれば available: true', () => {
    process.env.CLIPR_X_API_BEARER_TOKEN = 'test-token'
    expect(xPostHandler.status?.available).toBe(true)
  })

  it('CLIPR_X_API_BEARER_TOKEN が未設定なら available: false', () => {
    delete process.env.CLIPR_X_API_BEARER_TOKEN
    expect(xPostHandler.status?.available).toBe(false)
    expect(xPostHandler.status?.reason).toContain('CLIPR_X_API_BEARER_TOKEN')
  })
})

describe('xPostHandler.fetch()', () => {
  it('不正な URL はエラーを投げる', async () => {
    const ctx = { env: { CLIPR_X_API_BEARER_TOKEN: 'test-token' } }
    await expect(xPostHandler.fetch('https://x.com/user', ctx)).rejects.toThrow('Invalid tweet URL')
  })

  it('トークン未設定時はエラーを投げる', async () => {
    const ctx = { env: {} }
    await expect(xPostHandler.fetch('https://x.com/user/status/123', ctx)).rejects.toThrow(
      'CLIPR_X_API_BEARER_TOKEN',
    )
  })
})
