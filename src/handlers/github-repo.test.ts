import { describe, it, expect, mock } from 'bun:test'
import githubRepoHandler from './github-repo.js'
import type { ClipContext } from '../types.js'

describe('github-repo handler', () => {
  describe('match()', () => {
    it('matches https://github.com/owner/repo', () => {
      expect(githubRepoHandler.match('https://github.com/owner/repo')).toBe(true)
    })

    it('matches https://github.com/owner/repo/ with trailing slash', () => {
      expect(githubRepoHandler.match('https://github.com/owner/repo/')).toBe(true)
    })

    it('does not match repo sub-pages', () => {
      expect(githubRepoHandler.match('https://github.com/owner/repo/issues/1')).toBe(false)
      expect(githubRepoHandler.match('https://github.com/owner/repo/tree/main')).toBe(false)
      expect(githubRepoHandler.match('https://github.com/owner/repo/blob/main/README.md')).toBe(
        false
      )
    })

    it('does not match owner-only URLs', () => {
      expect(githubRepoHandler.match('https://github.com/owner')).toBe(false)
      expect(githubRepoHandler.match('https://github.com/owner/')).toBe(false)
    })

    it('does not match non-github URLs', () => {
      expect(githubRepoHandler.match('https://example.com/owner/repo')).toBe(false)
    })
  })

  describe('status.available', () => {
    it('is always true', () => {
      expect(githubRepoHandler.status?.available).toBe(true)
    })
  })

  describe('fetch()', () => {
    it('fetches repo data from GitHub API', async () => {
      const mockRepoResponse = {
        full_name: 'owner/repo',
        description: 'Test repo description',
        stargazers_count: 100,
        forks_count: 50,
        open_issues_count: 10,
        language: 'TypeScript',
        topics: ['cli', 'web-clipper'],
        license: { name: 'MIT' },
        default_branch: 'main',
        created_at: '2024-01-01T00:00:00Z',
        updated_at: '2024-01-15T00:00:00Z',
        homepage: 'https://example.com',
        owner: { login: 'owner' },
        name: 'repo',
      }

      const mockFetch = mock(async (url: string, options: RequestInit) => {
        if (url.includes('/repos/owner/repo')) {
          return {
            ok: true,
            json: async () => mockRepoResponse,
            text: async () => '# README\n\nThis is a test readme.',
          } as Response
        }
        return { ok: false } as Response
      })

      const originalFetch = global.fetch
      global.fetch = mockFetch as unknown as typeof fetch

      try {
        const ctx: ClipContext = { env: {} }
        const result = await githubRepoHandler.fetch('https://github.com/owner/repo', ctx)

        expect(result.title).toBe('owner/repo')
        expect(result.content).toBe('# README\n\nThis is a test readme.')
        expect(result.metadata).toEqual({
          owner: 'owner',
          repo: 'repo',
          fullName: 'owner/repo',
          description: 'Test repo description',
          stars: 100,
          forks: 50,
          openIssues: 10,
          language: 'TypeScript',
          topics: ['cli', 'web-clipper'],
          license: 'MIT',
          defaultBranch: 'main',
          createdAt: '2024-01-01T00:00:00Z',
          updatedAt: '2024-01-15T00:00:00Z',
          homepage: 'https://example.com',
        })
      } finally {
        global.fetch = originalFetch
      }
    })

    it('handles missing README gracefully', async () => {
      const mockRepoResponse = {
        full_name: 'owner/repo',
        description: null,
        stargazers_count: 0,
        forks_count: 0,
        open_issues_count: 0,
        language: null,
        topics: [],
        license: null,
        default_branch: 'main',
        created_at: '2024-01-01T00:00:00Z',
        updated_at: '2024-01-01T00:00:00Z',
        homepage: null,
        owner: { login: 'owner' },
        name: 'repo',
      }

      const mockFetch = mock(async (url: string) => {
        if (url.includes('/readme')) {
          return { ok: false } as Response
        }
        return {
          ok: true,
          json: async () => mockRepoResponse,
        } as Response
      })

      const originalFetch = global.fetch
      global.fetch = mockFetch as unknown as typeof fetch

      try {
        const ctx: ClipContext = { env: {} }
        const result = await githubRepoHandler.fetch('https://github.com/owner/repo', ctx)

        expect(result.content).toBe('')
      } finally {
        global.fetch = originalFetch
      }
    })

    it('includes Authorization header when CLIPR_GITHUB_TOKEN is set', async () => {
      const mockFetch = mock(async (_url: string, options: RequestInit) => {
        expect(options.headers).toHaveProperty('Authorization', 'Bearer test-token')
        return {
          ok: true,
          json: async () => ({
            full_name: 'owner/repo',
            description: null,
            stargazers_count: 0,
            forks_count: 0,
            open_issues_count: 0,
            language: null,
            topics: [],
            license: null,
            default_branch: 'main',
            created_at: '2024-01-01T00:00:00Z',
            updated_at: '2024-01-01T00:00:00Z',
            homepage: null,
            owner: { login: 'owner' },
            name: 'repo',
          }),
          text: async () => '',
        } as Response
      })

      const originalFetch = global.fetch
      global.fetch = mockFetch as unknown as typeof fetch

      try {
        const ctx: ClipContext = { env: { CLIPR_GITHUB_TOKEN: 'test-token' } }
        await githubRepoHandler.fetch('https://github.com/owner/repo', ctx)
      } finally {
        global.fetch = originalFetch
      }
    })
  })
})
