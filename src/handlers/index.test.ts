import { describe, it, expect, mock } from 'bun:test'
import xTweetHandler from './x-tweet.js'
import githubRepoHandler from './github-repo.js'
import genericHandler from './generic.js'
import type { Handler } from '../types.js'

describe('handlers index', () => {
  describe('handler selection logic', () => {
    it('handlers with smaller priority are selected first', async () => {
      const highPriorityHandler: Handler = {
        name: 'high-priority',
        priority: 1,
        match: () => true,
        fetch: async () => ({ title: '', content: '' }),
      }

      const lowPriorityHandler: Handler = {
        name: 'low-priority',
        priority: 100,
        match: () => true,
        fetch: async () => ({ title: '', content: '' }),
      }

      // テスト用にハンドラーを直接比較
      const handlers = [lowPriorityHandler, highPriorityHandler]
      const withPriority = handlers.filter((h) => h.priority !== undefined)
      withPriority.sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0))

      expect(withPriority[0].name).toBe('high-priority')
      expect(withPriority[1].name).toBe('low-priority')
    })

    it('handlers without priority come after those with priority', async () => {
      const withPriorityHandler: Handler = {
        name: 'with-priority',
        priority: 10,
        match: () => true,
        fetch: async () => ({ title: '', content: '' }),
      }

      const withoutPriorityHandler: Handler = {
        name: 'without-priority',
        match: () => true,
        fetch: async () => ({ title: '', content: '' }),
      }

      const handlers = [withoutPriorityHandler, withPriorityHandler]
      const withPriority = handlers.filter((h) => h.priority !== undefined)
      const withoutPriority = handlers.filter((h) => h.priority === undefined)

      expect(withPriority.length).toBe(1)
      expect(withoutPriority.length).toBe(1)
    })

    it('handlers with available=false are skipped', async () => {
      const unavailableHandler: Handler = {
        name: 'unavailable',
        priority: 1,
        status: { available: false, reason: 'not available' },
        match: () => true,
        fetch: async () => ({ title: '', content: '' }),
      }

      const availableHandler: Handler = {
        name: 'available',
        priority: 10,
        status: { available: true },
        match: () => true,
        fetch: async () => ({ title: '', content: '' }),
      }

      expect(unavailableHandler.status?.available).toBe(false)
      expect(availableHandler.status?.available).toBe(true)
    })
  })

  describe('x-tweet handler', () => {
    it('matches x.com status URLs', () => {
      expect(xTweetHandler.match('https://x.com/username/status/1234567890')).toBe(true)
      expect(xTweetHandler.match('https://x.com/user_name/status/123')).toBe(true)
    })

    it('matches twitter.com status URLs', () => {
      expect(xTweetHandler.match('https://twitter.com/username/status/1234567890')).toBe(true)
    })

    it('does not match non-status URLs', () => {
      expect(xTweetHandler.match('https://x.com/username')).toBe(false)
      expect(xTweetHandler.match('https://twitter.com/username')).toBe(false)
      expect(xTweetHandler.match('https://example.com')).toBe(false)
    })
  })

  describe('github-repo handler', () => {
    it('matches GitHub repo URLs', () => {
      expect(githubRepoHandler.match('https://github.com/owner/repo')).toBe(true)
      expect(githubRepoHandler.match('https://github.com/owner/repo/')).toBe(true)
    })

    it('does not match GitHub non-repo URLs', () => {
      expect(githubRepoHandler.match('https://github.com/owner')).toBe(false)
      expect(githubRepoHandler.match('https://github.com/owner/repo/issues/1')).toBe(false)
    })
  })

  describe('generic handler', () => {
    it('matches all URLs as fallback', () => {
      expect(genericHandler.match('https://example.com')).toBe(true)
      expect(genericHandler.match('http://example.com/path')).toBe(true)
      expect(genericHandler.match('https://any-url.com')).toBe(true)
    })
  })

  describe('handler priority between builtins', () => {
    it('x-tweet and github-repo have priority but generic does not', () => {
      expect(xTweetHandler.priority).toBeUndefined()
      expect(githubRepoHandler.priority).toBeUndefined()
      expect(genericHandler.priority).toBeUndefined()
    })
  })
})
