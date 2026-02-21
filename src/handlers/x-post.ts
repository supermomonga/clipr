import { mkdir } from 'node:fs/promises'
import { createHmac, randomBytes } from 'node:crypto'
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

interface OAuthCredentials {
  consumerKey: string
  consumerSecret: string
  accessToken: string
  accessTokenSecret: string
}

const OAUTH_ENV_KEYS = [
  'CLIPR_X_API_CONSUMER_KEY',
  'CLIPR_X_API_CONSUMER_SECRET',
  'CLIPR_X_API_ACCESS_TOKEN',
  'CLIPR_X_API_ACCESS_TOKEN_SECRET',
] as const

function getOAuthCredentials(env: Record<string, string | undefined>): OAuthCredentials | null {
  const values = OAUTH_ENV_KEYS.map((k) => env[k])
  if (values.some((v) => !v)) return null
  return {
    consumerKey: values[0]!,
    consumerSecret: values[1]!,
    accessToken: values[2]!,
    accessTokenSecret: values[3]!,
  }
}

function percentEncode(str: string): string {
  return encodeURIComponent(str).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
}

function generateNonce(): string {
  return randomBytes(16).toString('hex')
}

function buildOAuthHeader(method: string, url: string, params: Record<string, string>, creds: OAuthCredentials): string {
  const oauthParams: Record<string, string> = {
    oauth_consumer_key: creds.consumerKey,
    oauth_nonce: generateNonce(),
    oauth_signature_method: 'HMAC-SHA1',
    oauth_timestamp: Math.floor(Date.now() / 1000).toString(),
    oauth_token: creds.accessToken,
    oauth_version: '1.0',
  }

  // 全パラメータを結合してソート
  const allParams = { ...params, ...oauthParams }
  const sortedKeys = Object.keys(allParams).sort()
  const paramString = sortedKeys.map((k) => `${percentEncode(k)}=${percentEncode(allParams[k])}`).join('&')

  // 署名ベース文字列
  const baseString = `${method.toUpperCase()}&${percentEncode(url)}&${percentEncode(paramString)}`

  // 署名キー
  const signingKey = `${percentEncode(creds.consumerSecret)}&${percentEncode(creds.accessTokenSecret)}`

  // HMAC-SHA1 署名
  const signature = createHmac('sha1', signingKey).update(baseString).digest('base64')
  oauthParams.oauth_signature = signature

  // Authorization ヘッダー組み立て
  const headerParts = Object.keys(oauthParams)
    .sort()
    .map((k) => `${percentEncode(k)}="${percentEncode(oauthParams[k])}"`)
  return `OAuth ${headerParts.join(', ')}`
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
    const hasOAuth = OAUTH_ENV_KEYS.every((k) => !!process.env[k])
    const hasBearer = !!process.env.CLIPR_X_API_BEARER_TOKEN
    const available = hasOAuth || hasBearer
    return {
      available,
      ...(!available ? { reason: 'CLIPR_X_API_BEARER_TOKEN または OAuth 1.0a 環境変数（CLIPR_X_API_CONSUMER_KEY, CLIPR_X_API_CONSUMER_SECRET, CLIPR_X_API_ACCESS_TOKEN, CLIPR_X_API_ACCESS_TOKEN_SECRET）が未設定です' } : {}),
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

    const oauthCreds = getOAuthCredentials(ctx.env)
    const bearerToken = ctx.env.CLIPR_X_API_BEARER_TOKEN
    if (!oauthCreds && !bearerToken) {
      throw new Error('CLIPR_X_API_BEARER_TOKEN または OAuth 1.0a 環境変数（CLIPR_X_API_CONSUMER_KEY, CLIPR_X_API_CONSUMER_SECRET, CLIPR_X_API_ACCESS_TOKEN, CLIPR_X_API_ACCESS_TOKEN_SECRET）が未設定です')
    }

    const queryParams: Record<string, string> = {
      'tweet.fields': 'created_at,public_metrics,entities,referenced_tweets,attachments',
      expansions: 'author_id,attachments.media_keys,referenced_tweets.id,referenced_tweets.id.author_id',
      'user.fields': 'name,username',
      'media.fields': 'url,preview_image_url,type,alt_text',
    }
    const params = new URLSearchParams(queryParams)

    const apiUrl = `https://api.x.com/2/tweets/${tweetId}`
    let authHeader: string
    if (oauthCreds) {
      authHeader = buildOAuthHeader('GET', apiUrl, queryParams, oauthCreds)
    } else {
      authHeader = `Bearer ${bearerToken}`
    }

    const response = await fetch(`${apiUrl}?${params}`, {
      headers: { Authorization: authHeader },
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
