import { mkdir } from 'node:fs/promises'
import type { Handler, ClipContext, ClipData } from '../types.js'

interface TweetData {
  id: string
  text: string
  created_at: string
  author_id: string
  public_metrics: {
    retweet_count: number
    reply_count: number
    like_count: number
    quote_count: number
  }
  entities?: {
    urls?: Array<{ start: number; end: number; url: string; expanded_url: string; display_url: string }>
  }
  referenced_tweets?: Array<{ type: 'quoted' | 'retweeted' | 'replied_to'; id: string }>
  attachments?: {
    media_keys?: string[]
  }
}

interface UserData {
  id: string
  name: string
  username: string
}

interface MediaData {
  media_key: string
  type: 'photo' | 'video' | 'animated_gif'
  url?: string
  preview_image_url?: string
  alt_text?: string
}

interface TweetResponse {
  data: TweetData
  includes?: {
    users?: UserData[]
    media?: MediaData[]
    tweets?: TweetData[]
  }
}

function expandUrls(text: string, urls?: TweetData['entities']): string {
  if (!urls?.urls) return text
  let result = text
  for (const u of urls.urls) {
    result = result.replaceAll(u.url, u.expanded_url ?? u.display_url)
  }
  return result
}

function formatTweet(
  tweet: TweetData,
  author: UserData,
  includes?: TweetResponse['includes'],
  quoteDepth = 0,
): string {
  const prefix = quoteDepth > 0 ? '> '.repeat(quoteDepth) : ''
  const lines: string[] = []

  let text = expandUrls(tweet.text, tweet.entities)

  // 引用ポストの展開 URL を除去
  const quotedRef = tweet.referenced_tweets?.find((r) => r.type === 'quoted')
  if (quotedRef && tweet.entities?.urls) {
    for (const u of tweet.entities.urls) {
      if (u.expanded_url.includes(`/status/${quotedRef.id}`)) {
        text = text.replaceAll(u.expanded_url, '')
      }
    }
  }
  text = text.trim()

  lines.push(`${prefix}**${author.name}** (@${author.username})  ${tweet.created_at}`)
  lines.push(prefix)
  for (const line of text.split('\n')) {
    lines.push(prefix + line)
  }

  // メディア参照の挿入
  if (tweet.attachments?.media_keys && includes?.media) {
    for (const key of tweet.attachments.media_keys) {
      const media = includes.media.find((m) => m.media_key === key)
      if (media?.url) {
        lines.push(prefix)
        lines.push(`${prefix}![${media.alt_text ?? ''}](${media.url})`)
      }
    }
  }

  // 引用ポストの展開
  if (quotedRef && includes?.tweets) {
    const quotedTweet = includes.tweets.find((t) => t.id === quotedRef.id)
    if (quotedTweet) {
      const quotedAuthor = includes?.users?.find((u) => u.id === quotedTweet.author_id)
      if (quotedAuthor) {
        lines.push(prefix)
        lines.push(`${prefix}> 引用:`)
        lines.push(formatTweet(quotedTweet, quotedAuthor, includes, quoteDepth + 1))
      }
    }
  }

  return lines.join('\n')
}

const xPostHandler: Handler = {
  name: 'x-post',
  priority: 10,

  get status() {
    const token = process.env.CLIPR_X_API_BEARER_TOKEN
    return {
      available: !!token,
      ...(!token ? { reason: 'CLIPR_X_API_BEARER_TOKEN が未設定です' } : {}),
    }
  },

  match(url: string): boolean {
    return (
      /^https:\/\/x\.com\/[^/]+\/status\/\d+/.test(url) ||
      /^https:\/\/twitter\.com\/[^/]+\/status\/\d+/.test(url)
    )
  },

  async fetch(url: string, ctx: ClipContext): Promise<ClipData> {
    const tweetIdMatch = url.match(/\/status\/(\d+)/)
    if (!tweetIdMatch) throw new Error(`Invalid tweet URL: ${url}`)
    const tweetId = tweetIdMatch[1]

    const bearerToken = ctx.env.CLIPR_X_API_BEARER_TOKEN
    if (!bearerToken) throw new Error('CLIPR_X_API_BEARER_TOKEN が未設定です')

    const params = new URLSearchParams({
      'tweet.fields': 'created_at,public_metrics,entities,referenced_tweets,attachments',
      expansions: 'author_id,attachments.media_keys,referenced_tweets.id,referenced_tweets.id.author_id',
      'user.fields': 'name,username',
      'media.fields': 'url,preview_image_url,type,alt_text',
    })

    const response = await fetch(`https://api.x.com/2/tweets/${tweetId}?${params}`, {
      headers: { Authorization: `Bearer ${bearerToken}` },
    })

    if (!response.ok) {
      throw new Error(`X API エラー: ${response.status} ${response.statusText}`)
    }

    const json = (await response.json()) as TweetResponse
    if (!json.data) throw new Error('ツイートが見つかりませんでした')

    const tweet = json.data
    const author = json.includes?.users?.find((u) => u.id === tweet.author_id)
    if (!author) throw new Error('ツイート作成者の情報が取得できませんでした')

    // attachmentsDir 配下にサブディレクトリを作成
    const attachmentsDir = ctx.attachmentsDir ? `${ctx.attachmentsDir}/x-post-${tweetId}` : undefined
    if (attachmentsDir) {
      await mkdir(attachmentsDir, { recursive: true })
    }

    // メディアのダウンロード
    if (attachmentsDir && tweet.attachments?.media_keys && json.includes?.media) {
      for (let i = 0; i < tweet.attachments.media_keys.length; i++) {
        const key = tweet.attachments.media_keys[i]
        const media = json.includes.media.find((m) => m.media_key === key)
        if (media?.url) {
          try {
            const ext = media.url.split('.').at(-1)?.split('?')[0] ?? 'jpg'
            const localPath = `${attachmentsDir}/x-post-${tweetId}-${i + 1}.${ext}`
            const res = await globalThis.fetch(media.url)
            if (res.ok) {
              await Bun.write(localPath, await res.arrayBuffer())
            }
          } catch {
            // ダウンロード失敗は無視
          }
        }
      }
    }

    const content = formatTweet(tweet, author, json.includes)

    return {
      title: `${author.name} (@${author.username}) — ${tweet.created_at}`,
      content,
      filename: `x-post-${tweetId}`,
      metadata: {
        authorName: author.name,
        authorUsername: author.username,
        tweetId,
        createdAt: tweet.created_at,
        likeCount: tweet.public_metrics.like_count,
        retweetCount: tweet.public_metrics.retweet_count,
        replyCount: tweet.public_metrics.reply_count,
        quoteCount: tweet.public_metrics.quote_count,
      },
    }
  },
}

export default xPostHandler
