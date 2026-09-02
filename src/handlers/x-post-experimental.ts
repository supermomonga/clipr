import { mkdir } from 'node:fs/promises'
import type { Handler, ClipContext, ClipData, Logger } from '../types.js'
import { TwitterOpenApi } from 'twitter-openapi-typescript'
import type { TweetApiUtilsData } from 'twitter-openapi-typescript'

type UrlEntity = { url: string; expandedUrl?: string; displayUrl: string }

function getUserIdentity(data: TweetApiUtilsData): { name: string; screenName: string } {
  const identity = data.user.core
  if (!identity) {
    throw new Error(`ツイート ${data.tweet.restId} の投稿者情報が取得できませんでした`)
  }
  return identity
}

const ARTICLE_URL_RE = /https?:\/\/(?:x|twitter)\.com\/i\/articles?\/(\d+)/g

function detectArticleUrls(text: string): { url: string; articleId: string }[] {
  const results: { url: string; articleId: string }[] = []
  const seen = new Set<string>()
  for (const m of text.matchAll(ARTICLE_URL_RE)) {
    if (!seen.has(m[1])) {
      seen.add(m[1])
      results.push({ url: m[0], articleId: m[1] })
    }
  }
  return results
}

async function downloadArticleImages(
  markdown: string,
  attachmentsDir: string,
  articleId: string,
  logger: Logger,
): Promise<string> {
  const imgRegex = /!\[([^\]]*)\]\(([^)]+)\)/g
  let result = markdown
  let index = 0
  for (const match of markdown.matchAll(imgRegex)) {
    const [full, alt, url] = match
    if (!url.startsWith('http')) continue
    index++
    try {
      const extMatch = url.split('?')[0].split('#')[0].split('.').at(-1)
      const ext = extMatch && /^[a-zA-Z0-9]+$/.test(extMatch) && extMatch.length <= 5 ? extMatch : 'jpg'
      const localPath = `${attachmentsDir}/x-article-${articleId}-${index}.${ext}`
      const res = await fetch(url)
      if (res.ok) {
        await Bun.write(localPath, await res.arrayBuffer())
        result = result.replace(full, `![${alt}](${localPath})`)
        logger.debug(`記事画像保存: ${localPath}`)
      }
    } catch {
      // ダウンロード失敗は無視
    }
  }
  return result
}

async function fetchArticleContent(
  articleUrl: string,
  logger: Logger,
  cookies?: { authToken: string; ct0: string },
  attachmentsDir?: string,
  articleId?: string,
): Promise<{ title: string; body: string } | null> {
  try {
    const { chromium } = await import('playwright')
    const { Readability } = await import('@mozilla/readability')
    const { JSDOM } = await import('jsdom')
    const TurndownService = (await import('turndown')).default

    logger.info(`記事を取得中: ${articleUrl}`)
    const browser = await chromium.launch({ headless: true })
    try {
      const contextOptions: Record<string, unknown> = {}
      if (cookies) {
        contextOptions.storageState = {
          cookies: [
            { name: 'auth_token', value: cookies.authToken, domain: '.x.com', path: '/' },
            { name: 'ct0', value: cookies.ct0, domain: '.x.com', path: '/' },
          ],
          origins: [],
        }
      }
      const context = await browser.newContext(contextOptions)
      const page = await context.newPage()
      await page.goto(articleUrl, { waitUntil: 'networkidle', timeout: 30000 })
      const html = await page.content()

      const dom = new JSDOM(html, { url: articleUrl })
      const reader = new Readability(dom.window.document)
      const article = reader.parse()

      if (article?.content) {
        const turndown = new TurndownService({ headingStyle: 'atx' })
        let body = turndown.turndown(article.content)
        if (attachmentsDir && articleId) {
          body = await downloadArticleImages(body, attachmentsDir, articleId, logger)
        }
        logger.debug(`記事取得完了: ${article.title}`)
        return { title: article.title ?? '', body }
      }
      logger.warn('記事本文の抽出に失敗しました')
    } finally {
      await browser.close()
    }
  } catch (e) {
    logger.warn(`記事取得失敗: ${e instanceof Error ? e.message : String(e)}`)
  }
  return null
}

function expandUrls(text: string, urls: UrlEntity[]): string {
  let result = text
  for (const u of urls) {
    result = result.replaceAll(u.url, u.expandedUrl ?? u.displayUrl)
  }
  return result
}

async function downloadMediaItem(
  m: { type: string; mediaUrlHttps: string; extAltText?: string; videoInfo?: { variants: Array<{ bitrate?: number; contentType: string; url: string }> } },
  tweetId: string,
  index: number,
  attachmentsDir: string,
): Promise<{ localPath: string; remoteUrl: string } | null> {
  try {
    let remoteUrl: string
    let ext: string

    if (m.type === 'photo') {
      remoteUrl = `${m.mediaUrlHttps}:orig`
      ext = m.mediaUrlHttps.split('.').at(-1)?.split('?')[0] ?? 'jpg'
    } else if (m.type === 'video' || m.type === 'animated_gif') {
      const mp4Variants = (m.videoInfo?.variants ?? []).filter((v) => v.contentType === 'video/mp4')
      if (mp4Variants.length === 0) return null
      const best = mp4Variants.reduce((a, b) => ((a.bitrate ?? 0) >= (b.bitrate ?? 0) ? a : b))
      remoteUrl = best.url
      ext = 'mp4'
    } else {
      return null
    }

    const localPath = `${attachmentsDir}/x-post-${tweetId}-${index}.${ext}`
    const res = await fetch(remoteUrl)
    if (res.ok) {
      await Bun.write(localPath, await res.arrayBuffer())
      return { localPath, remoteUrl }
    }
  } catch {
    // ダウンロード失敗は無視
  }
  return null
}

async function formatPost(
  data: TweetApiUtilsData,
  quoteDepth = 0,
  attachmentsDir?: string,
  articleContentMap?: Map<string, { title: string; body: string }>,
): Promise<string> {
  const legacy = data.tweet.legacy
  if (!legacy) return ''

  const tweetId = data.tweet.restId
  const { name, screenName: username } = getUserIdentity(data)
  const createdAt = legacy.createdAt

  // 添付メディアの t.co URL を除去対象として収集
  const mediaShortUrls = new Set((legacy.entities?.media ?? []).map((m) => m.url))

  // t.co URL を展開し、引用ポストの末尾リンクと添付メディア URL を除去
  let text = expandUrls(legacy.fullText, legacy.entities?.urls ?? [])
  if (legacy.quotedStatusPermalink) {
    text = text.replaceAll(legacy.quotedStatusPermalink.url, '')
  }
  for (const mediaUrl of mediaShortUrls) {
    text = text.replaceAll(mediaUrl, '')
  }

  // 記事URLを検出し、コンテンツがあればURLをテキストから除去
  const detectedArticles = detectArticleUrls(text)
  const matchedArticles: { url: string; title: string; body: string }[] = []
  if (articleContentMap) {
    for (const { url, articleId } of detectedArticles) {
      const content = articleContentMap.get(articleId)
      if (content) {
        text = text.replaceAll(url, '')
        matchedArticles.push({ url, ...content })
      }
    }
  }

  text = text.trim()

  const prefix = quoteDepth > 0 ? '> '.repeat(quoteDepth) : ''
  const lines: string[] = []

  lines.push(`${prefix}**${name}** (@${username})  ${createdAt}`)
  lines.push(prefix)
  for (const line of text.split('\n')) {
    lines.push(prefix + line)
  }

  // 添付メディアのダウンロードと挿入（全メディアタイプ対応）
  if (attachmentsDir) {
    const allMedia = legacy.extendedEntities?.media ?? []
    for (let i = 0; i < allMedia.length; i++) {
      const m = allMedia[i]
      const result = await downloadMediaItem(m, tweetId, i + 1, attachmentsDir)
      if (result) {
        lines.push(prefix)
        lines.push(`${prefix}[![${m.extAltText ?? ''}](${result.localPath})](${result.remoteUrl})`)
      }
    }
  }

  // 記事コンテンツの挿入
  for (const article of matchedArticles) {
    lines.push(prefix)
    lines.push(`${prefix}---`)
    lines.push(`${prefix}### [${article.title}](${article.url})`)
    lines.push(prefix)
    for (const line of article.body.split('\n')) {
      lines.push(prefix + line)
    }
    lines.push(`${prefix}---`)
  }

  if (data.quoted) {
    lines.push(prefix)
    lines.push(`${prefix}> 引用:`)
    lines.push(await formatPost(data.quoted, quoteDepth + 1, attachmentsDir, articleContentMap))
  }

  return lines.join('\n')
}

async function snapTweet(tweetId: string, username: string, attachmentsDir: string): Promise<string | null> {
  const tweetUrl = `https://x.com/${username}/status/${tweetId}`
  const localPath = `${attachmentsDir}/x-snap-${tweetId}.png`
  const result = Bun.spawnSync(
    ['npx', 'twitter-snap@latest', tweetUrl, '-o', `${attachmentsDir}/x-snap-{id}.png`, '--sessionType', 'guest'],
    { timeout: 60000 },
  )
  if (result.exitCode === 0) {
    return `![ツイート画像](${localPath})`
  }
  return null
}

// data.data 内のツイートから親チェーンをたどりメインスレッドを構築
function buildMainThread(allData: TweetApiUtilsData[], focalTweetId: string): TweetApiUtilsData[] {
  const dataMap = new Map<string, TweetApiUtilsData>()
  for (const d of allData) {
    dataMap.set(d.tweet.restId, d)
  }

  const focal = dataMap.get(focalTweetId)
  if (!focal) return []

  // focal から親チェーンをたどる
  const chain: TweetApiUtilsData[] = [focal]
  let current = focal
  while (true) {
    const parentId = current.tweet.legacy?.inReplyToStatusIdStr
    if (!parentId) break
    const parent = dataMap.get(parentId)
    if (!parent) break
    chain.push(parent)
    current = parent
  }

  // ルート → focal の時系列順に反転
  chain.reverse()

  return chain
}

// focal 以下の同一著者セルフリプライを収集
function collectAuthorSelfReplies(data: TweetApiUtilsData, authorScreenName: string): TweetApiUtilsData[] {
  const result: TweetApiUtilsData[] = []
  for (const reply of data.replies) {
    if (getUserIdentity(reply).screenName === authorScreenName) {
      result.push(reply)
      result.push(...collectAuthorSelfReplies(reply, authorScreenName))
    }
  }
  return result
}

// TweetApiUtilsData ツリーをフラット化
function flattenTweetTree(data: TweetApiUtilsData): TweetApiUtilsData[] {
  const result: TweetApiUtilsData[] = [data]
  for (const reply of data.replies) {
    result.push(...flattenTweetTree(reply))
  }
  return result
}

// サブツリーにメインスレッド参加者が含まれるかチェック
function hasMainThreadParticipant(data: TweetApiUtilsData, screenNames: Set<string>): boolean {
  if (screenNames.has(getUserIdentity(data).screenName)) return true
  return data.replies.some((r) => hasMainThreadParticipant(r, screenNames))
}

// focal.replies からサブツリーを収集・フィルタリング
function collectSubTrees(focal: TweetApiUtilsData, mainThreadScreenNames: Set<string>): TweetApiUtilsData[][] {
  const authorScreenName = getUserIdentity(focal).screenName
  const subTrees: TweetApiUtilsData[][] = []

  for (const reply of focal.replies) {
    // 同一著者のセルフリプライはメインスレッドに含まれるのでスキップ
    if (getUserIdentity(reply).screenName === authorScreenName) continue

    // メインスレッド参加者が含まれるサブツリーのみ
    if (hasMainThreadParticipant(reply, mainThreadScreenNames)) {
      subTrees.push(flattenTweetTree(reply))
    }
  }

  return subTrees
}

const xPostExperimentalHandler: Handler = {
  name: 'x-post-experimental',
  envPrefix: 'X_EXP_API',
  configSchema: [
    { key: 'ensure_unofficial_api', description: '非公式APIの使用を明示的に許可する', type: 'boolean' },
    { key: 'auth_token', description: 'Cookie auth_token（認証モード用）', secret: true },
    { key: 'ct0', description: 'Cookie ct0（認証モード用）', secret: true },
  ],

  status(ctx: ClipContext) {
    const available = ctx.config.get('ensure_unofficial_api') === 'true'
    return {
      available,
      ...(!available ? { reason: 'ensure_unofficial_api が未設定です。`clipr config set x-post-experimental ensure_unofficial_api true` で有効化してください' } : {}),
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

    ctx.logger.info('Twitter API クライアントを初期化中...')
    const api = new TwitterOpenApi()
    const authToken = ctx.config.get('auth_token')
    const ct0 = ctx.config.get('ct0')

    const client =
      authToken && ct0
        ? await api.getClientFromCookies({ auth_token: authToken, ct0 })
        : await api.getGuestClient()

    const isAuthenticated = !!(authToken && ct0)
    ctx.logger.debug(`認証モード: ${isAuthenticated ? 'Cookie認証' : 'ゲスト'}`)
    let focal: TweetApiUtilsData | undefined
    let allData: TweetApiUtilsData[] = []

    ctx.logger.info(`ツイート ${tweetId} を取得中...`)
    if (isAuthenticated) {
      const response = await client.getTweetApi().getTweetDetail({ focalTweetId: tweetId })
      allData = response.data.data
      ctx.logger.debug(`getTweetDetail: ${allData.length} 件のツイートを取得`)
      focal = allData.find((t) => t.tweet.restId === tweetId)
    } else {
      const response = await client.getDefaultApi().getTweetResultByRestId({ tweetId })
      focal = response.data ?? undefined
      if (focal) allData = [focal]
    }

    if (!focal) throw new Error('ツイートが見つかりませんでした')

    const focalLegacy = focal.tweet.legacy
    if (!focalLegacy) throw new Error('ツイートのデータが取得できませんでした')

    const { screenName: authorScreenName, name: authorName } = getUserIdentity(focal)
    ctx.logger.debug(`ツイート取得完了: @${authorScreenName}`)

    // attachmentsDir 配下に記事名サブディレクトリを作成
    const attachmentsDir = ctx.attachmentsDir ? `${ctx.attachmentsDir}/x-exp-${tweetId}-${authorScreenName}` : undefined
    if (attachmentsDir) {
      await mkdir(attachmentsDir, { recursive: true })
    }

    // 1. メインスレッド構築
    let mainThread: TweetApiUtilsData[]
    if (isAuthenticated) {
      ctx.logger.info('メインスレッドを構築中...')
      // 親チェーン（ルート → focal）
      mainThread = buildMainThread(allData, tweetId)
      // focal 以下の同一著者セルフリプライを追加
      const selfReplies = collectAuthorSelfReplies(focal, authorScreenName)
      mainThread.push(...selfReplies)
      ctx.logger.debug(`メインスレッド: ${mainThread.length} 件のツイート`)
    } else {
      mainThread = [focal]
    }

    // 2. サブツリー構築（認証モードのみ）
    let subTrees: TweetApiUtilsData[][] = []
    if (isAuthenticated) {
      ctx.logger.info('サブツリーを構築中...')
      const mainThreadScreenNames = new Set(mainThread.map((d) => getUserIdentity(d).screenName))
      subTrees = collectSubTrees(focal, mainThreadScreenNames)
      ctx.logger.debug(`サブツリー: ${subTrees.length} 件`)
    }

    // 3. 記事コンテンツの収集・取得
    ctx.logger.info('記事URLを検出中...')
    const articleContentMap = new Map<string, { title: string; body: string }>()
    const articleUrlsToFetch = new Map<string, string>() // articleId -> url

    // 全ツイートのテキストから記事URLを検出
    const allTweets = [...mainThread, ...subTrees.flat()]
    for (const t of allTweets) {
      const tLegacy = t.tweet.legacy
      if (!tLegacy) continue
      const expandedText = expandUrls(tLegacy.fullText, tLegacy.entities?.urls ?? [])
      for (const { url: articleUrl, articleId } of detectArticleUrls(expandedText)) {
        if (!articleUrlsToFetch.has(articleId)) {
          articleUrlsToFetch.set(articleId, articleUrl)
        }
      }
      // Tweet.article フィールドからも補完
      const article = t.tweet.article
      if (article?.articleResults?.result) {
        const articleResult = article.articleResults.result
        const artId = articleResult.restId ?? articleResult.id
        if (artId && !articleUrlsToFetch.has(artId)) {
          articleUrlsToFetch.set(artId, `https://x.com/i/article/${artId}`)
        }
      }
    }

    if (articleUrlsToFetch.size > 0) {
      ctx.logger.info(`${articleUrlsToFetch.size} 件の記事を取得中...`)
      const cookies = authToken && ct0 ? { authToken, ct0 } : undefined
      for (const [articleId, articleUrl] of articleUrlsToFetch) {
        const content = await fetchArticleContent(articleUrl, ctx.logger, cookies, attachmentsDir, articleId)
        if (content) {
          articleContentMap.set(articleId, content)
        } else {
          // フォールバック: Tweet.article の title + previewText を使用
          for (const t of allTweets) {
            const art = t.tweet.article?.articleResults?.result
            if (art && (art.restId === articleId || art.id === articleId)) {
              ctx.logger.info(`記事 ${articleId} のフォールバック: title + previewText を使用`)
              articleContentMap.set(articleId, { title: art.title, body: art.previewText })
              break
            }
          }
        }
      }
      ctx.logger.info(`記事取得完了: ${articleContentMap.size}/${articleUrlsToFetch.size} 件`)
    }

    // 4. コンテンツ組み立て
    const isSingleTweet = mainThread.length === 1 && subTrees.length === 0
    ctx.logger.info(`コンテンツを生成中...（${isSingleTweet ? '単一ツイート' : `スレッド: ${mainThread.length} 件 + サブツリー: ${subTrees.length} 件`}）`)
    let content: string

    if (isSingleTweet) {
      // 単一ツイート：見出しなし
      ctx.logger.info(`ツイート ${tweetId} をフォーマット中...`)
      content = await formatPost(focal, 0, attachmentsDir, articleContentMap)
      if (attachmentsDir) {
        ctx.logger.info(`スナップショットを取得中: ${tweetId}...`)
        const snap = await snapTweet(tweetId, authorScreenName, attachmentsDir)
        if (snap) {
          ctx.logger.debug(`スナップショット取得完了: ${tweetId}`)
          content += '\n\n---\n\n' + snap
        } else {
          ctx.logger.warn(`スナップショット取得失敗: ${tweetId}`)
        }
      }
    } else {
      const sections: string[] = []

      // Main Thread セクション
      ctx.logger.info('メインスレッドをフォーマット中...')
      const mainThreadLines: string[] = ['## Main Thread', '']
      for (let i = 0; i < mainThread.length; i++) {
        const t = mainThread[i]
        ctx.logger.debug(`ツイート ${i + 1}/${mainThread.length} をフォーマット中: ${t.tweet.restId}`)
        if (i > 0) mainThreadLines.push('', '---', '')
        mainThreadLines.push(await formatPost(mainThread[i], 0, attachmentsDir, articleContentMap))
      }
      if (attachmentsDir) {
        ctx.logger.info(`メインスレッドのスナップショットを取得中（${mainThread.length} 件）...`)
        const snaps: string[] = []
        for (let i = 0; i < mainThread.length; i++) {
          const t = mainThread[i]
          ctx.logger.info(`スナップショット ${i + 1}/${mainThread.length}: ${t.tweet.restId}`)
          const snap = await snapTweet(t.tweet.restId, getUserIdentity(t).screenName, attachmentsDir)
          if (snap) snaps.push(snap)
        }
        ctx.logger.info(`スナップショット取得完了: ${snaps.length}/${mainThread.length} 件成功`)
        if (snaps.length > 0) {
          mainThreadLines.push('', '---', '', ...snaps)
        }
      }
      sections.push(mainThreadLines.join('\n'))

      // Sub tree セクション
      for (let i = 0; i < subTrees.length; i++) {
        ctx.logger.info(`サブツリー ${i + 1}/${subTrees.length} をフォーマット中...`)
        const treeLines: string[] = [`## Sub tree ${i + 1}`, '']
        const flattened = subTrees[i]
        for (let j = 0; j < flattened.length; j++) {
          ctx.logger.debug(`ツイート ${j + 1}/${flattened.length} をフォーマット中: ${flattened[j].tweet.restId}`)
          if (j > 0) treeLines.push('', '---', '')
          treeLines.push(await formatPost(flattened[j], 0, attachmentsDir, articleContentMap))
        }
        if (attachmentsDir) {
          ctx.logger.info(`サブツリー ${i + 1} のスナップショットを取得中（${flattened.length} 件）...`)
          const snaps: string[] = []
          for (let k = 0; k < flattened.length; k++) {
            const t = flattened[k]
            ctx.logger.info(`スナップショット ${k + 1}/${flattened.length}: ${t.tweet.restId}`)
            const snap = await snapTweet(t.tweet.restId, getUserIdentity(t).screenName, attachmentsDir)
            if (snap) snaps.push(snap)
          }
          ctx.logger.info(`スナップショット取得完了: ${snaps.length}/${flattened.length} 件成功`)
          if (snaps.length > 0) {
            treeLines.push('', '---', '', ...snaps)
          }
        }
        sections.push(treeLines.join('\n'))
      }

      content = sections.join('\n\n')
    }

    return {
      title: `${authorName} (@${authorScreenName}) — ${focalLegacy.createdAt}`,
      content,
      filename: `x-exp-${tweetId}-${authorScreenName}`,
      metadata: {
        authorName,
        authorUsername: authorScreenName,
        tweetId,
        createdAt: focalLegacy.createdAt,
        likeCount: focalLegacy.favoriteCount,
        retweetCount: focalLegacy.retweetCount,
        replyCount: focalLegacy.replyCount,
        quoteCount: focalLegacy.quoteCount,
      },
    }
  },
}

export default xPostExperimentalHandler
