import { describe, it, expect, mock, beforeEach, afterEach } from 'bun:test'

describe('templates index', () => {
  beforeEach(() => {
    // モジュールキャッシュをクリアして他のテストの影響を受けないようにする
    if (import.meta.resolve('./index.js')) {
      // Bun のキャッシュは明示的にクリアできないため、テスト内で import を遅延させる
    }
  })

  afterEach(() => {
    // クリーンアップ
  })

  const baseData = {
    title: 'Test Title',
    url: 'https://example.com',
    content: '## Hello\n\nThis is test content.',
    clippedAt: '2024-01-01T00:00:00.000Z',
    handler: 'generic',
    metadata: {},
  }

  it('renders generic template when templateName is not specified', async () => {
    // このテスト内でのみ import
    const { renderTemplate } = await import('./index.js')
    const result = await renderTemplate({ handlerName: 'generic', data: baseData })

    // generic テンプレートのフロントマター
    expect(result).toContain('title: "Test Title"')
    expect(result).toContain('url: https://example.com')
    expect(result).toContain('date: 2024-01-01T00:00:00.000Z')
    expect(result).toContain('handler: generic')
    // 本文
    expect(result).toContain('# Test Title')
    expect(result).toContain('This is test content.')
  })

  it('renders x-post template', async () => {
    const { renderTemplate } = await import('./index.js')

    const tweetData = {
      ...baseData,
      handler: 'x-post',
      content: 'This is a test tweet from official API!',
      metadata: {
        authorName: 'Test User',
        authorUsername: 'testuser',
        tweetId: '1234567890',
        createdAt: '2024-01-01T00:00:00.000Z',
        likeCount: 200,
        retweetCount: 100,
        replyCount: 20,
        quoteCount: 5,
      },
    }

    const result = await renderTemplate({ handlerName: 'x-post', data: tweetData })

    expect(result).toContain('Test User')
    expect(result).toContain('@testuser')
    expect(result).toContain('This is a test tweet from official API!')
    expect(result).toContain('likes: 200')
    expect(result).toContain('retweets: 100')
  })

  it('renders x-post-experimental template', async () => {
    const { renderTemplate } = await import('./index.js')

    const tweetData = {
      ...baseData,
      handler: 'x-post-experimental',
      content: 'This is a test tweet!',
      metadata: {
        authorName: 'Test User',
        authorUsername: 'testuser',
        tweetId: '1234567890',
        createdAt: '2024-01-01T00:00:00.000Z',
        likeCount: 100,
        retweetCount: 50,
        replyCount: 10,
        mediaUrls: [],
      },
    }

    const result = await renderTemplate({ handlerName: 'x-post-experimental', data: tweetData })

    expect(result).toContain('Test User')
    expect(result).toContain('@testuser')
    expect(result).toContain('This is a test tweet!')
    expect(result).toContain('likes: 100')
    expect(result).toContain('retweets: 50')
  })

  it('renders github-repo template', async () => {
    const { renderTemplate } = await import('./index.js')

    const repoData = {
      ...baseData,
      handler: 'github-repo',
      content: '# README\n\nRepo readme content.',
      metadata: {
        fullName: 'owner/repo',
        description: 'A test repository',
        stars: 100,
        forks: 50,
        language: 'TypeScript',
        topics: ['cli', 'web-clipper'],
        license: 'MIT',
      },
    }

    const result = await renderTemplate({ handlerName: 'github-repo', data: repoData })

    expect(result).toContain('owner/repo')
    expect(result).toContain('A test repository')
    expect(result).toContain('stars: 100')
    expect(result).toContain('forks: 50')
    expect(result).toContain('language: TypeScript')
    expect(result).toContain('license: MIT')
  })

  it('throws an error when a non-existent template name is specified', async () => {
    const { renderTemplate } = await import('./index.js')

    await expect(
      renderTemplate({ templateName: 'nonexistent', handlerName: 'generic', data: baseData })
    ).rejects.toThrow('テンプレート "nonexistent" が見つかりません')
  })

  it('renders handlebars variables correctly in generic template', async () => {
    const { renderTemplate } = await import('./index.js')
    const result = await renderTemplate({ handlerName: 'generic', data: baseData })

    // フロントマターの変数
    expect(result).toContain('title: "Test Title"')
    expect(result).toContain('url: https://example.com')
    expect(result).toContain('date: 2024-01-01T00:00:00.000Z')
    expect(result).toContain('handler: generic')

    // 本文の変数
    expect(result).toContain('# Test Title')
  })

  it('formats topics array correctly in github-repo template', async () => {
    const { renderTemplate } = await import('./index.js')

    const repoData = {
      ...baseData,
      handler: 'github-repo',
      content: '',
      metadata: {
        fullName: 'owner/repo',
        description: '',
        stars: 0,
        forks: 0,
        language: '',
        topics: ['a', 'b', 'c'],
        license: '',
      },
    }

    const result = await renderTemplate({ handlerName: 'github-repo', data: repoData })

    expect(result).toContain('topics: ["a", "b", "c"]')
  })

  it('handles empty topics array in github-repo template', async () => {
    const { renderTemplate } = await import('./index.js')

    const repoData = {
      ...baseData,
      handler: 'github-repo',
      content: '',
      metadata: {
        fullName: 'owner/repo',
        description: '',
        stars: 0,
        forks: 0,
        language: '',
        topics: [],
        license: '',
      },
    }

    const result = await renderTemplate({ handlerName: 'github-repo', data: repoData })

    expect(result).toContain('topics: []')
  })
})
