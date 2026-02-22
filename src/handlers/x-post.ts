import { mkdir } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { basename, join } from 'node:path'
import { createHmac, randomBytes } from 'node:crypto'
import type { Handler, ClipContext, ClipData } from '../types.js'

// --- 型定義 ---

interface TweetData {
  id: string
  text: string
  created_at: string
  author_id: string
  conversation_id?: string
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

interface Includes {
  users?: UserData[]
  media?: MediaData[]
  tweets?: TweetData[]
}

interface TweetResponse {
  data: TweetData
  includes?: Includes
}

interface SearchResponse {
  data?: TweetData[]
  includes?: Includes
  meta?: {
    next_token?: string
    result_count?: number
  }
}

interface TweetNode {
  tweet: TweetData
  author: UserData
  children: TweetNode[]
}

interface OAuthCredentials {
  consumerKey: string
  consumerSecret: string
  accessToken: string
  accessTokenSecret: string
}

// --- 定数 ---

const TWEET_FIELDS = 'created_at,public_metrics,entities,referenced_tweets,attachments,conversation_id'
const EXPANSIONS = 'author_id,attachments.media_keys,referenced_tweets.id,referenced_tweets.id.author_id'
const USER_FIELDS = 'name,username'
const MEDIA_FIELDS = 'url,preview_image_url,type,alt_text'
const MAX_CHAIN_LENGTH = 100

const OAUTH_CONFIG_KEYS = ['consumer_key', 'consumer_secret', 'access_token', 'access_token_secret'] as const

// --- OAuth ユーティリティ ---

function getOAuthCredentials(ctx: ClipContext): OAuthCredentials | null {
  const values = OAUTH_CONFIG_KEYS.map((k) => ctx.config.get(k))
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

// --- 認証・API ヘルパー ---

function getAuthHeader(
  method: string,
  apiUrl: string,
  params: Record<string, string>,
  oauthCreds: OAuthCredentials | null,
  bearerToken: string | undefined,
): string {
  if (oauthCreds) {
    return buildOAuthHeader(method, apiUrl, params, oauthCreds)
  }
  return `Bearer ${bearerToken}`
}

async function fetchTweet(
  tweetId: string,
  oauthCreds: OAuthCredentials | null,
  bearerToken: string | undefined,
): Promise<TweetResponse> {
  const queryParams: Record<string, string> = {
    'tweet.fields': TWEET_FIELDS,
    expansions: EXPANSIONS,
    'user.fields': USER_FIELDS,
    'media.fields': MEDIA_FIELDS,
  }
  const params = new URLSearchParams(queryParams)
  const apiUrl = `https://api.x.com/2/tweets/${tweetId}`
  const authHeader = getAuthHeader('GET', apiUrl, queryParams, oauthCreds, bearerToken)

  const response = await globalThis.fetch(`${apiUrl}?${params}`, {
    headers: { Authorization: authHeader },
  })

  if (!response.ok) {
    throw new Error(`X API エラー: ${response.status} ${response.statusText}`)
  }

  const json = (await response.json()) as TweetResponse
  if (!json.data) throw new Error('ツイートが見つかりませんでした')

  return json
}

async function searchConversationTweets(
  conversationId: string,
  oauthCreds: OAuthCredentials | null,
  bearerToken: string | undefined,
): Promise<{ tweets: TweetData[]; includes: Includes }> {
  const allTweets: TweetData[] = []
  const accumulatedIncludes: Includes = {}
  let nextToken: string | undefined

  do {
    const queryParams: Record<string, string> = {
      query: `conversation_id:${conversationId}`,
      'tweet.fields': TWEET_FIELDS,
      expansions: EXPANSIONS,
      'user.fields': USER_FIELDS,
      'media.fields': MEDIA_FIELDS,
      max_results: '100',
    }
    if (nextToken) queryParams.next_token = nextToken

    const params = new URLSearchParams(queryParams)
    const apiUrl = 'https://api.x.com/2/tweets/search/recent'
    const authHeader = getAuthHeader('GET', apiUrl, queryParams, oauthCreds, bearerToken)

    const response = await globalThis.fetch(`${apiUrl}?${params}`, {
      headers: { Authorization: authHeader },
    })

    if (!response.ok) {
      throw new Error(`X API 検索エラー: ${response.status} ${response.statusText}`)
    }

    const json = (await response.json()) as SearchResponse
    if (json.data) allTweets.push(...json.data)
    mergeIncludes(accumulatedIncludes, json.includes)
    nextToken = json.meta?.next_token
  } while (nextToken)

  return { tweets: allTweets, includes: accumulatedIncludes }
}

// --- メディアダウンロード ---

async function downloadMedia(
  media: MediaData,
  attachmentsDir: string,
): Promise<string | null> {
  const url = media.url ?? media.preview_image_url
  if (!url) return null
  try {
    const originalName = basename(new URL(url).pathname) || 'attachment.jpg'
    let filename = originalName
    let i = 1
    while (existsSync(join(attachmentsDir, filename))) {
      const dotIdx = originalName.lastIndexOf('.')
      if (dotIdx > 0) {
        filename = `${originalName.slice(0, dotIdx)}-${i}${originalName.slice(dotIdx)}`
      } else {
        filename = `${originalName}-${i}`
      }
      i++
    }
    const res = await globalThis.fetch(url)
    if (!res.ok) return null
    await Bun.write(join(attachmentsDir, filename), await res.arrayBuffer())
    return join(attachmentsDir, filename)
  } catch {
    return null
  }
}

// --- データユーティリティ ---

function mergeIncludes(accumulated: Includes, newIncludes?: Includes): void {
  if (!newIncludes) return
  if (newIncludes.users) {
    const existing = new Set(accumulated.users?.map((u) => u.id))
    for (const user of newIncludes.users) {
      if (!existing.has(user.id)) {
        accumulated.users = accumulated.users ?? []
        accumulated.users.push(user)
        existing.add(user.id)
      }
    }
  }
  if (newIncludes.media) {
    const existing = new Set(accumulated.media?.map((m) => m.media_key))
    for (const media of newIncludes.media) {
      if (!existing.has(media.media_key)) {
        accumulated.media = accumulated.media ?? []
        accumulated.media.push(media)
        existing.add(media.media_key)
      }
    }
  }
  if (newIncludes.tweets) {
    const existing = new Set(accumulated.tweets?.map((t) => t.id))
    for (const tweet of newIncludes.tweets) {
      if (!existing.has(tweet.id)) {
        accumulated.tweets = accumulated.tweets ?? []
        accumulated.tweets.push(tweet)
        existing.add(tweet.id)
      }
    }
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
  includes?: Includes,
  quoteDepth = 0,
  mediaPathMap?: Map<string, string>,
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
      if (media) {
        const src = mediaPathMap?.get(key) ?? media.url ?? media.preview_image_url
        if (src) {
          lines.push(prefix)
          lines.push(`${prefix}![${media.alt_text ?? ''}](${src})`)
        }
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
        lines.push(formatTweet(quotedTweet, quotedAuthor, includes, quoteDepth + 1, mediaPathMap))
      }
    }
  }

  return lines.join('\n')
}

// --- スレッド・ツリー構築 ---

async function traceMainThread(
  startTweetId: string,
  oauthCreds: OAuthCredentials | null,
  bearerToken: string | undefined,
): Promise<{ tweets: TweetData[]; includes: Includes }> {
  const chain: TweetData[] = []
  const accumulatedIncludes: Includes = {}
  const visited = new Set<string>()

  const startResponse = await fetchTweet(startTweetId, oauthCreds, bearerToken)
  chain.push(startResponse.data)
  mergeIncludes(accumulatedIncludes, startResponse.includes)
  visited.add(startTweetId)

  let currentTweet = startResponse.data
  while (chain.length < MAX_CHAIN_LENGTH) {
    const repliedToRef = currentTweet.referenced_tweets?.find((r) => r.type === 'replied_to')
    if (!repliedToRef || visited.has(repliedToRef.id)) break

    visited.add(repliedToRef.id)
    try {
      const parentResponse = await fetchTweet(repliedToRef.id, oauthCreds, bearerToken)
      chain.push(parentResponse.data)
      mergeIncludes(accumulatedIncludes, parentResponse.includes)
      currentTweet = parentResponse.data
    } catch {
      break // 親ツイートが取得できない場合はここで停止
    }
  }

  // ルート → 指定ツイートの時系列順に反転
  chain.reverse()

  return { tweets: chain, includes: accumulatedIncludes }
}

function buildReplyTree(
  tweets: TweetData[],
  specifiedTweetId: string,
  includes: Includes,
): TweetNode[] {
  // 親ツイートID → 子ツイート配列のマップを構築
  const childrenMap = new Map<string, TweetData[]>()
  for (const t of tweets) {
    const repliedTo = t.referenced_tweets?.find((r) => r.type === 'replied_to')
    if (repliedTo) {
      const children = childrenMap.get(repliedTo.id) ?? []
      children.push(t)
      childrenMap.set(repliedTo.id, children)
    }
  }

  // 指定ツイートへの直接リプライをルートとする
  const directReplies = childrenMap.get(specifiedTweetId) ?? []

  function buildNode(tweet: TweetData): TweetNode {
    const author = includes.users?.find((u) => u.id === tweet.author_id) ?? {
      id: tweet.author_id,
      name: 'Unknown',
      username: 'unknown',
    }
    const children = (childrenMap.get(tweet.id) ?? [])
      .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
      .map(buildNode)
    return { tweet, author, children }
  }

  return directReplies
    .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
    .map(buildNode)
}

function filterSubTrees(subTrees: TweetNode[], mainThreadAuthorIds: Set<string>): TweetNode[] {
  function hasMainThreadAuthor(node: TweetNode): boolean {
    if (mainThreadAuthorIds.has(node.tweet.author_id)) return true
    return node.children.some(hasMainThreadAuthor)
  }
  return subTrees.filter(hasMainThreadAuthor)
}

function flattenTree(node: TweetNode): TweetNode[] {
  const result: TweetNode[] = [node]
  for (const child of node.children) {
    result.push(...flattenTree(child))
  }
  return result
}

// --- ハンドラー ---

const xPostHandler: Handler = {
  name: 'x-post',
  priority: 10,
  envPrefix: 'X_API',
  configSchema: [
    { key: 'consumer_key', description: 'OAuth 1.0a Consumer Key', required: true, secret: true },
    { key: 'consumer_secret', description: 'OAuth 1.0a Consumer Secret', required: true, secret: true },
    { key: 'access_token', description: 'OAuth 1.0a Access Token', required: true, secret: true },
    { key: 'access_token_secret', description: 'OAuth 1.0a Access Token Secret', required: true, secret: true },
    { key: 'bearer_token', description: 'Bearer Token', secret: true },
  ],

  status(ctx: ClipContext) {
    const hasOAuth = OAUTH_CONFIG_KEYS.every((k) => !!ctx.config.get(k))
    const hasBearer = !!ctx.config.get('bearer_token')
    const available = hasOAuth || hasBearer
    return {
      available,
      ...(!available ? { reason: 'bearer_token または OAuth 1.0a 設定（consumer_key, consumer_secret, access_token, access_token_secret）が未設定です' } : {}),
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

    const oauthCreds = getOAuthCredentials(ctx)
    const bearerToken = ctx.config.get('bearer_token')
    if (!oauthCreds && !bearerToken) {
      throw new Error('bearer_token または OAuth 1.0a 設定（consumer_key, consumer_secret, access_token, access_token_secret）が未設定です')
    }

    // 1. メインスレッド構築
    ctx.logger.info('メインスレッドを構築中...')
    const { tweets: mainThreadTweets, includes: allIncludes } = await traceMainThread(tweetId, oauthCreds, bearerToken)

    // 指定ツイートの取得
    const specifiedTweet = mainThreadTweets.find((t) => t.id === tweetId)!
    const specifiedAuthor = allIncludes.users?.find((u) => u.id === specifiedTweet.author_id)
    if (!specifiedAuthor) throw new Error('ツイート作成者の情報が取得できませんでした')

    // 2. メインスレッド参加者の author_id セット
    const mainThreadAuthorIds = new Set(mainThreadTweets.map((t) => t.author_id))

    // 3. 会話ツイート検索 & サブツリー構築
    let subTrees: TweetNode[] = []
    const conversationId = specifiedTweet.conversation_id ?? tweetId
    try {
      ctx.logger.info('会話ツイートを検索中...')
      const { tweets: conversationTweets, includes: convIncludes } = await searchConversationTweets(
        conversationId,
        oauthCreds,
        bearerToken,
      )
      mergeIncludes(allIncludes, convIncludes)

      // メインスレッドのツイートを除外
      const mainThreadIds = new Set(mainThreadTweets.map((t) => t.id))
      const nonMainTweets = conversationTweets.filter((t) => !mainThreadIds.has(t.id))

      // 4. サブツリー構築 & フィルタリング
      const allSubTrees = buildReplyTree(nonMainTweets, tweetId, allIncludes)
      subTrees = filterSubTrees(allSubTrees, mainThreadAuthorIds)
    } catch {
      // 検索失敗時はメインスレッドのみで続行
    }

    // 5. メディアダウンロード（全ツイートのメディアを一括ダウンロード）
    const attachmentsDir = ctx.attachmentsDir ? `${ctx.attachmentsDir}/x-${tweetId}-${specifiedAuthor.username}` : undefined
    const mediaPathMap = new Map<string, string>() // media_key → local path
    if (attachmentsDir) {
      await mkdir(attachmentsDir, { recursive: true })
      if (allIncludes.media) {
        ctx.logger.info('メディアをダウンロード中...')
        for (const media of allIncludes.media) {
          const localPath = await downloadMedia(media, attachmentsDir)
          if (localPath) {
            ctx.logger.debug(`メディアダウンロード完了: ${localPath}`)
            mediaPathMap.set(media.media_key, localPath)
          }
        }
      }
    }

    // 6. コンテンツ組み立て
    ctx.logger.info('コンテンツを生成中...')
    const isSingleTweet = mainThreadTweets.length === 1 && subTrees.length === 0
    let content: string

    if (isSingleTweet) {
      // 従来と同じ出力（見出しなし）
      content = formatTweet(specifiedTweet, specifiedAuthor, allIncludes, 0, mediaPathMap)
    } else {
      const sections: string[] = []

      // Main Thread セクション
      const mainThreadLines: string[] = ['## Main Thread', '']
      for (let i = 0; i < mainThreadTweets.length; i++) {
        const t = mainThreadTweets[i]
        const a = allIncludes.users?.find((u) => u.id === t.author_id)
        if (!a) continue
        if (i > 0) mainThreadLines.push('', '---', '')
        mainThreadLines.push(formatTweet(t, a, allIncludes, 0, mediaPathMap))
      }
      sections.push(mainThreadLines.join('\n'))

      // Sub tree セクション
      for (let i = 0; i < subTrees.length; i++) {
        const treeLines: string[] = [`## Sub tree ${i + 1}`, '']
        const flattened = flattenTree(subTrees[i])
        for (let j = 0; j < flattened.length; j++) {
          const node = flattened[j]
          if (j > 0) treeLines.push('', '---', '')
          treeLines.push(formatTweet(node.tweet, node.author, allIncludes, 0, mediaPathMap))
        }
        sections.push(treeLines.join('\n'))
      }

      content = sections.join('\n\n')
    }

    return {
      title: `${specifiedAuthor.name} (@${specifiedAuthor.username}) — ${specifiedTweet.created_at}`,
      content,
      filename: `x-${tweetId}-${specifiedAuthor.username}`,
      metadata: {
        authorName: specifiedAuthor.name,
        authorUsername: specifiedAuthor.username,
        tweetId,
        createdAt: specifiedTweet.created_at,
        likeCount: specifiedTweet.public_metrics.like_count,
        retweetCount: specifiedTweet.public_metrics.retweet_count,
        replyCount: specifiedTweet.public_metrics.reply_count,
        quoteCount: specifiedTweet.public_metrics.quote_count,
        mediaUrls: specifiedTweet.attachments?.media_keys
          ?.map((key) => allIncludes.media?.find((m) => m.media_key === key)?.url)
          .filter(Boolean) ?? [],
      },
    }
  },
}

export default xPostHandler
