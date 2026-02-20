import type { Handler, ClipContext, ClipData } from '../types.js'

const xTweetHandler: Handler = {
  name: 'x-tweet',

  get status() {
    const token = process.env.CLIPR_X_BEARER_TOKEN
    return {
      available: !!token,
      reason: !token ? 'CLIPR_X_BEARER_TOKEN が設定されていません' : undefined,
    }
  },

  match(url: string): boolean {
    return (
      /^https:\/\/x\.com\/[^/]+\/status\/\d+/.test(url) ||
      /^https:\/\/twitter\.com\/[^/]+\/status\/\d+/.test(url)
    )
  },

  async fetch(url: string, ctx: ClipContext): Promise<ClipData> {
    const token = ctx.env.CLIPR_X_BEARER_TOKEN
    if (!token) throw new Error('CLIPR_X_BEARER_TOKEN が設定されていません')

    const tweetIdMatch = url.match(/\/status\/(\d+)/)
    if (!tweetIdMatch) throw new Error(`Invalid tweet URL: ${url}`)
    const tweetId = tweetIdMatch[1]

    const response = await fetch(
      `https://api.twitter.com/2/tweets/${tweetId}?expansions=author_id,attachments.media_keys&tweet.fields=created_at,public_metrics,text&user.fields=name,username&media.fields=url`,
      {
        headers: { Authorization: `Bearer ${token}` },
      }
    )

    if (!response.ok) {
      throw new Error(`X API error: ${response.status} ${response.statusText}`)
    }

    const data = await response.json() as {
      data: {
        id: string
        text: string
        created_at: string
        public_metrics: {
          like_count: number
          retweet_count: number
          reply_count: number
        }
        author_id: string
      }
      includes?: {
        users?: Array<{ id: string; name: string; username: string }>
        media?: Array<{ url?: string }>
      }
    }

    const tweet = data.data
    const author = data.includes?.users?.find((u) => u.id === tweet.author_id)
    const mediaUrls = (data.includes?.media ?? [])
      .map((m) => m.url)
      .filter((u): u is string => !!u)

    return {
      title: `${author?.name ?? ''} (@${author?.username ?? ''}) — ${tweet.created_at}`,
      content: tweet.text,
      metadata: {
        authorName: author?.name ?? '',
        authorUsername: author?.username ?? '',
        tweetId: tweet.id,
        createdAt: tweet.created_at,
        likeCount: tweet.public_metrics.like_count,
        retweetCount: tweet.public_metrics.retweet_count,
        replyCount: tweet.public_metrics.reply_count,
        mediaUrls,
      },
    }
  },
}

export default xTweetHandler
