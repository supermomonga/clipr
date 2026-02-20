import { describe, it, expect, mock, beforeEach, afterEach } from 'bun:test'
import xTweetHandler from './x-tweet.js'
import type { ClipContext } from '../types.js'

describe('x-tweet handler', () => {
  const originalEnv = process.env.CLIPR_X_BEARER_TOKEN

  beforeEach(() => {
    process.env.CLIPR_X_BEARER_TOKEN = originalEnv
  })

  afterEach(() => {
    if (originalEnv === undefined) {
      delete process.env.CLIPR_X_BEARER_TOKEN
    } else {
      process.env.CLIPR_X_BEARER_TOKEN = originalEnv
    }
  })

  describe('match()', () => {
    it('matches x.com/*/status/* URLs', () => {
      expect(xTweetHandler.match('https://x.com/username/status/1234567890')).toBe(true)
      expect(xTweetHandler.match('https://x.com/user_name/status/1234567890')).toBe(true)
    })

    it('matches twitter.com/*/status/* URLs', () => {
      expect(xTweetHandler.match('https://twitter.com/username/status/1234567890')).toBe(true)
    })

    it('does not match unrelated URLs', () => {
      expect(xTweetHandler.match('https://x.com/username')).toBe(false)
      expect(xTweetHandler.match('https://x.com/username/likes')).toBe(false)
      expect(xTweetHandler.match('https://twitter.com/username')).toBe(false)
      expect(xTweetHandler.match('https://example.com')).toBe(false)
    })
  })

  describe('status', () => {
    it('returns available=false when CLIPR_X_BEARER_TOKEN is not set', () => {
      delete process.env.CLIPR_X_BEARER_TOKEN
      expect(xTweetHandler.status?.available).toBe(false)
      expect(xTweetHandler.status?.reason).toBe('CLIPR_X_BEARER_TOKEN が設定されていません')
    })

    it('returns available=true when CLIPR_X_BEARER_TOKEN is set', () => {
      process.env.CLIPR_X_BEARER_TOKEN = 'test-token'
      expect(xTweetHandler.status?.available).toBe(true)
      expect(xTweetHandler.status?.reason).toBeUndefined()
    })
  })

  describe('fetch()', () => {
    it('throws an error when CLIPR_X_BEARER_TOKEN is not set', async () => {
      delete process.env.CLIPR_X_BEARER_TOKEN
      const ctx: ClipContext = { env: process.env as Record<string, string | undefined> }

      await expect(xTweetHandler.fetch('https://x.com/user/status/123', ctx)).rejects.toThrow(
        'CLIPR_X_BEARER_TOKEN が設定されていません'
      )
    })

    it('throws an error for invalid tweet URL', async () => {
      process.env.CLIPR_X_BEARER_TOKEN = 'test-token'
      const ctx: ClipContext = { env: process.env as Record<string, string | undefined> }

      await expect(xTweetHandler.fetch('https://x.com/user/notatweet', ctx)).rejects.toThrow(
        'Invalid tweet URL'
      )
    })
  })
})
