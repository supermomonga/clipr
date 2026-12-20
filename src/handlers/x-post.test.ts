import { describe, it, expect, afterEach } from 'bun:test'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Logger, ClipContext, HandlerConfig } from '../types.js'
import xPostHandler from './x-post.js'

const noopLogger: Logger = {
  debug() {},
  info() {},
  warn() {},
  error() {},
  child() {
    return noopLogger
  },
}
const noopConfig: HandlerConfig = { get() { return undefined } }

const originalFetch = globalThis.fetch
let fetchCalls: string[] = []

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function setFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  fetchCalls = []
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    fetchCalls.push(url)
    return handler(url, init)
  }) as unknown as typeof fetch
}

function createCtx(overrides: Partial<ClipContext> = {}): ClipContext {
  return {
    env: {},
    logger: noopLogger,
    config: noopConfig,
    ...overrides,
  }
}

function makeAuthor(overrides: Record<string, unknown> = {}) {
  return {
    type: 'profile',
    id: 'u1',
    name: 'Test User',
    screen_name: 'testuser',
    avatar_url: null,
    banner_url: null,
    description: '',
    location: '',
    url: 'https://x.com/testuser',
    protected: false,
    followers: 0,
    following: 0,
    statuses: 0,
    media_count: 0,
    likes: 0,
    joined: '',
    ...overrides,
  }
}

function makeStatus(overrides: Record<string, unknown> = {}) {
  return {
    type: 'status',
    id: '123',
    url: 'https://x.com/testuser/status/123',
    text: 'hello world',
    created_at: 'Mon Jan 01 00:00:00 +0000 2024',
    created_timestamp: 1704067200,
    likes: 10,
    reposts: 20,
    quotes: 30,
    replies: 0,
    author: makeAuthor(),
    media: {},
    ...overrides,
  }
}

function makeThreadResponse(
  status: Record<string, unknown>,
  thread: Array<Record<string, unknown>> | null = null,
) {
  return {
    code: 200,
    status,
    thread,
    author: status.author ?? null,
  }
}

afterEach(() => {
  globalThis.fetch = originalFetch
  fetchCalls = []
})

describe('xPostHandler.match()', () => {
  it.each([
    'https://x.com/user/status/123456789',
    'https://twitter.com/user/status/123456789',
    'https://x.com/user/status/123456789?s=20',
    'https://www.x.com/user/status/123456789',
    'https://mobile.twitter.com/user/status/123456789',
    'https://x.com/i/status/123456789',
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
  it('認証情報なしで available: true', () => {
    expect(xPostHandler.status!(createCtx()).available).toBe(true)
  })
})

describe('xPostHandler.fetch()', () => {
  it('不正な URL はエラーを投げる', async () => {
    await expect(
      xPostHandler.fetch('https://x.com/user', createCtx()),
    ).rejects.toThrow('Invalid tweet URL')
  })

  it('API エラーをそのままエラーとして扱う', async () => {
    setFetch(() => jsonResponse({ code: 404, status: null, thread: null, author: null }, 404))
    await expect(
      xPostHandler.fetch('https://x.com/user/status/999', createCtx()),
    ).rejects.toThrow('FxTwitter API エラー: 404')
  })

  it('tombstone のツイートは理由を含むエラーを投げる', async () => {
    setFetch(() =>
      jsonResponse(
        makeThreadResponse({
          type: 'tombstone',
          reason: 'deleted',
          message: 'This post was deleted',
        }),
      ),
    )
    await expect(
      xPostHandler.fetch('https://x.com/user/status/123', createCtx()),
    ).rejects.toThrow('This post was deleted')
  })

  it('単一ツイートを FxTwitter API v2 から取得して整形する', async () => {
    const status = makeStatus({
      id: '123',
      text: 'hello from fxtwitter',
      likes: 11,
      reposts: 22,
      quotes: 33,
      replies: 0,
    })
    setFetch((url) => {
      expect(url).toBe('https://api.fxtwitter.com/2/thread/123')
      return jsonResponse(makeThreadResponse(status))
    })

    const result = await xPostHandler.fetch('https://x.com/testuser/status/123', createCtx())

    expect(result.title).toBe('Test User (@testuser) — Mon Jan 01 00:00:00 +0000 2024')
    expect(result.filename).toBe('x-123-testuser')
    expect(result.content).toContain('**Test User** (@testuser)  Mon Jan 01 00:00:00 +0000 2024')
    expect(result.content).toContain('hello from fxtwitter')
    expect(result.metadata).toMatchObject({
      authorName: 'Test User',
      authorUsername: 'testuser',
      tweetId: '123',
      createdAt: 'Mon Jan 01 00:00:00 +0000 2024',
      likeCount: 11,
      retweetCount: 22,
      replyCount: 0,
      quoteCount: 33,
      mediaUrls: [],
    })
    expect(fetchCalls).toEqual(['https://api.fxtwitter.com/2/thread/123'])
  })

  it('スレッドの祖先とセルフリプライを Main Thread として出力する', async () => {
    const first = makeStatus({ id: '101', text: 'first tweet', replies: 0 })
    const second = makeStatus({
      id: '102',
      text: 'second tweet',
      replies: 0,
      replying_to: { status: '101', screen_name: 'testuser' },
    })
    setFetch(() => jsonResponse(makeThreadResponse(second, [first, second])))

    const result = await xPostHandler.fetch('https://x.com/testuser/status/102', createCtx())

    expect(result.content).toContain('## Main Thread')
    expect(result.content).toContain('first tweet')
    expect(result.content).toContain('second tweet')
    expect(result.metadata?.tweetId).toBe('102')
    expect(fetchCalls).toEqual(['https://api.fxtwitter.com/2/thread/102'])
  })

  it('メインスレッド参加者が含まれるサブツリーのみを出力する', async () => {
    const focal = makeStatus({ id: '100', text: 'root tweet', replies: 5 })
    const selfReply = makeStatus({
      id: '101',
      text: 'self follow-up',
      replies: 0,
      replying_to: { status: '100', screen_name: 'testuser' },
    })
    const question = makeStatus({
      id: '200',
      text: 'question from other',
      replies: 1,
      author: makeAuthor({ id: 'u2', name: 'Other User', screen_name: 'other' }),
      replying_to: { status: '100', screen_name: 'testuser' },
    })
    const answer = makeStatus({
      id: '201',
      text: 'answer from author',
      replies: 0,
      replying_to: { status: '200', screen_name: 'other' },
    })
    const nested = makeStatus({
      id: '202',
      text: 'nested reply',
      replies: 0,
      author: makeAuthor({ id: 'u3', name: 'Third User', screen_name: 'third' }),
      replying_to: { status: '201', screen_name: 'testuser' },
    })
    const unrelated = makeStatus({
      id: '203',
      text: 'unrelated reply',
      replies: 0,
      author: makeAuthor({ id: 'u4', name: 'Unrelated User', screen_name: 'unrelated' }),
      replying_to: { status: '100', screen_name: 'testuser' },
    })

    setFetch((url) => {
      if (url === 'https://api.fxtwitter.com/2/thread/100') {
        return jsonResponse(makeThreadResponse(focal, [focal, selfReply]))
      }
      if (url === 'https://api.fxtwitter.com/2/conversation/100') {
        return jsonResponse({
          code: 200,
          status: focal,
          thread: [focal],
          replies: [selfReply, question, answer, nested, unrelated],
          author: focal.author,
          cursor: { bottom: null },
        })
      }
      throw new Error(`unexpected fetch: ${url}`)
    })

    const result = await xPostHandler.fetch('https://x.com/testuser/status/100', createCtx())

    expect(result.content).toContain('## Main Thread')
    expect(result.content).toContain('self follow-up')
    expect(result.content.split('self follow-up').length - 1).toBe(1)
    expect(result.content).toContain('## Sub tree 1')
    expect(result.content).toContain('question from other')
    expect(result.content).toContain('answer from author')
    expect(result.content).toContain('nested reply')
    expect(result.content).not.toContain('unrelated reply')
    expect(fetchCalls).toEqual([
      'https://api.fxtwitter.com/2/thread/100',
      'https://api.fxtwitter.com/2/conversation/100',
    ])
  })

  it('返信の取得に失敗してもメインスレッドは出力する', async () => {
    const focal = makeStatus({ id: '100', text: 'root tweet', replies: 1 })
    setFetch((url) => {
      if (url === 'https://api.fxtwitter.com/2/thread/100') {
        return jsonResponse(makeThreadResponse(focal))
      }
      return jsonResponse({ code: 500, message: 'Internal Server Error' }, 500)
    })

    const result = await xPostHandler.fetch('https://x.com/testuser/status/100', createCtx())

    expect(result.content).toContain('root tweet')
    expect(result.content).not.toContain('## Sub tree')
  })

  it('引用ポストを引用ブロックとして出力する', async () => {
    const quoted = makeStatus({
      id: '200',
      text: 'quoted text',
      author: makeAuthor({ id: 'u2', name: 'Quoted User', screen_name: 'quoted' }),
    })
    const focal = makeStatus({ id: '123', text: 'quoting post', quote: quoted })
    setFetch(() => jsonResponse(makeThreadResponse(focal)))

    const result = await xPostHandler.fetch('https://x.com/testuser/status/123', createCtx())

    expect(result.content).toContain('> 引用:')
    expect(result.content).toContain('> **Quoted User** (@quoted)')
    expect(result.content).toContain('> quoted text')
  })

  it('引用ポストが tombstone の場合も出力する', async () => {
    const focal = makeStatus({
      id: '123',
      text: 'quoting deleted post',
      quote: {
        type: 'tombstone',
        reason: 'deleted',
        message: 'This post is unavailable',
      },
    })
    setFetch(() => jsonResponse(makeThreadResponse(focal)))

    const result = await xPostHandler.fetch('https://x.com/testuser/status/123', createCtx())

    expect(result.content).toContain('> 引用:')
    expect(result.content).toContain('This post is unavailable (deleted)')
  })

  it('添付ファイルをダウンロードしてローカルパスに置き換える', async () => {
    const tempDir = await mkdtemp(join(tmpdir(), 'clipr-x-post-test-'))
    try {
      const photoUrl = 'https://pbs.twimg.com/media/photo.jpg?name=orig'
      const videoUrl = 'https://video.twimg.com/video.mp4'
      const thumbnailUrl = 'https://pbs.twimg.com/media/thumb.jpg'
      const status = makeStatus({
        id: '123',
        media: {
          all: [
            {
              type: 'photo',
              url: photoUrl,
              width: 100,
              height: 100,
              altText: 'alt photo',
            },
            {
              type: 'video',
              url: videoUrl,
              thumbnail_url: thumbnailUrl,
              width: 100,
              height: 100,
              altText: 'alt video',
              formats: [
                {
                  container: 'mp4',
                  codec: 'h264',
                  bitrate: 100,
                  url: 'https://video.twimg.com/video-low.mp4',
                },
                {
                  container: 'mp4',
                  codec: 'h264',
                  bitrate: 200,
                  url: videoUrl,
                },
              ],
            },
          ],
        },
      })

      setFetch((url) => {
        if (url === 'https://api.fxtwitter.com/2/thread/123') {
          return jsonResponse(makeThreadResponse(status))
        }
        if (url === photoUrl || url === videoUrl || url === thumbnailUrl) {
          return new Response(new Uint8Array([1, 2, 3]), { status: 200 })
        }
        throw new Error(`unexpected fetch: ${url}`)
      })

      const result = await xPostHandler.fetch(
        'https://x.com/testuser/status/123',
        createCtx({ attachmentsDir: tempDir }),
      )

      const subDir = join(tempDir, 'x-123-testuser')
      expect(result.content).toContain(`![alt photo](${join(subDir, 'photo.jpg')})`)
      expect(result.content).toContain(
        `[![alt video](${join(subDir, 'thumb.jpg')})](${join(subDir, 'video.mp4')})`,
      )
      expect(result.metadata?.mediaUrls).toEqual([photoUrl, videoUrl])
      expect((await readdir(subDir)).sort()).toEqual(['photo.jpg', 'thumb.jpg', 'video.mp4'])
    } finally {
      await rm(tempDir, { recursive: true, force: true })
    }
  })

  it('attachmentsDir 未指定時はリモート URL のまま出力する', async () => {
    const photoUrl = 'https://pbs.twimg.com/media/photo.jpg?name=orig'
    const status = makeStatus({
      id: '123',
      media: {
        all: [{ type: 'photo', url: photoUrl, width: 100, height: 100, altText: 'alt photo' }],
      },
    })
    setFetch(() => jsonResponse(makeThreadResponse(status)))

    const result = await xPostHandler.fetch('https://x.com/testuser/status/123', createCtx())

    expect(result.content).toContain(`![alt photo](${photoUrl})`)
    expect(result.metadata?.mediaUrls).toEqual([photoUrl])
  })

  it('X 記事を FxTwitter API v2 のデータから Markdown に展開する', async () => {
    const status = makeStatus({
      id: '123',
      text: '',
      article: {
        id: 'art1',
        title: 'My Article',
        preview_text: 'preview text',
        content: {
          blocks: [
            { type: 'header-one', text: 'Heading' },
            {
              type: 'unstyled',
              text: 'bold link',
              inlineStyleRanges: [{ offset: 0, length: 4, style: 'Bold' }],
              entityRanges: [{ offset: 5, length: 4, key: 0 }],
            },
            { type: 'blockquote', text: 'quoted paragraph' },
            {
              type: 'atomic',
              text: ' ',
              entityRanges: [{ offset: 0, length: 1, key: 1 }],
            },
          ],
          entityMap: [
            { key: '0', value: { type: 'LINK', data: { url: 'https://example.com' } } },
            { key: '1', value: { type: 'MEDIA', data: { mediaItems: [{ mediaId: 'm1' }] } } },
          ],
        },
        media_entities: [
          {
            media_id: 'm1',
            media_info: {
              __typename: 'ApiImage',
              original_img_url: 'https://pbs.twimg.com/media/article.jpg',
              ext_alt_text: 'article image',
            },
          },
        ],
      },
    })
    setFetch(() => jsonResponse(makeThreadResponse(status)))

    const result = await xPostHandler.fetch('https://x.com/testuser/status/123', createCtx())

    expect(result.content).toContain('### [My Article](https://x.com/i/article/art1)')
    expect(result.content).toContain('# Heading')
    expect(result.content).toContain('**bold** [link](https://example.com)')
    expect(result.content).toContain('> quoted paragraph')
    expect(result.content).toContain('![article image](https://pbs.twimg.com/media/article.jpg)')
  })
})
