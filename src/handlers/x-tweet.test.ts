import { describe, it, expect } from 'bun:test'
import xTweetHandler from './x-tweet.js'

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
  it('CLIPR_X_BEARER_TOKEN が未設定なら available: false', () => {
    const original = process.env.CLIPR_X_BEARER_TOKEN
    try {
      delete process.env.CLIPR_X_BEARER_TOKEN
      expect(xTweetHandler.status.available).toBe(false)
    } finally {
      if (original !== undefined) process.env.CLIPR_X_BEARER_TOKEN = original
    }
  })

  it('CLIPR_X_BEARER_TOKEN が設定されていれば available: true', () => {
    const original = process.env.CLIPR_X_BEARER_TOKEN
    try {
      process.env.CLIPR_X_BEARER_TOKEN = 'test-token'
      expect(xTweetHandler.status.available).toBe(true)
    } finally {
      if (original !== undefined) process.env.CLIPR_X_BEARER_TOKEN = original
      else delete process.env.CLIPR_X_BEARER_TOKEN
    }
  })
})
