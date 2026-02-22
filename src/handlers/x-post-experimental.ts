import { mkdir } from 'node:fs/promises'
import type { Handler, ClipContext, ClipData } from '../types.js'
import { TwitterOpenApi } from 'twitter-openapi-typescript'
import type { TweetApiUtilsData } from 'twitter-openapi-typescript'

type UrlEntity = { url: string; expandedUrl?: string; displayUrl: string }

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

async function formatPost(data: TweetApiUtilsData, quoteDepth = 0, attachmentsDir?: string): Promise<string> {
  const legacy = data.tweet.legacy
  if (!legacy) return ''

  const tweetId = data.tweet.restId
  const userLegacy = data.user.legacy
  const name = userLegacy.name
  const username = userLegacy.screenName
  const createdAt = legacy.createdAt

  // 添付メディアの t.co URL を除去対象として収集
  const mediaShortUrls = new Set((legacy.entities.media ?? []).map((m) => m.url))

  // t.co URL を展開し、引用ポストの末尾リンクと添付メディア URL を除去
  let text = expandUrls(legacy.fullText, legacy.entities.urls as UrlEntity[])
  if (legacy.quotedStatusPermalink) {
    text = text.replaceAll(legacy.quotedStatusPermalink.url, '')
  }
  for (const mediaUrl of mediaShortUrls) {
    text = text.replaceAll(mediaUrl, '')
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

  if (data.quoted) {
    lines.push(prefix)
    lines.push(`${prefix}> 引用:`)
    lines.push(await formatPost(data.quoted, quoteDepth + 1, attachmentsDir))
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
    if (reply.user.legacy.screenName === authorScreenName) {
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
  if (screenNames.has(data.user.legacy.screenName)) return true
  return data.replies.some((r) => hasMainThreadParticipant(r, screenNames))
}

// focal.replies からサブツリーを収集・フィルタリング
function collectSubTrees(focal: TweetApiUtilsData, mainThreadScreenNames: Set<string>): TweetApiUtilsData[][] {
  const authorScreenName = focal.user.legacy.screenName
  const subTrees: TweetApiUtilsData[][] = []

  for (const reply of focal.replies) {
    // 同一著者のセルフリプライはメインスレッドに含まれるのでスキップ
    if (reply.user.legacy.screenName === authorScreenName) continue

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
    return { available: ctx.config.get('ensure_unofficial_api') === 'true' }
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

    const authorScreenName = focal.user.legacy.screenName
    const authorName = focal.user.legacy.name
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
      const mainThreadScreenNames = new Set(mainThread.map((d) => d.user.legacy.screenName))
      subTrees = collectSubTrees(focal, mainThreadScreenNames)
      ctx.logger.debug(`サブツリー: ${subTrees.length} 件`)
    }

    // 3. コンテンツ組み立て
    const isSingleTweet = mainThread.length === 1 && subTrees.length === 0
    ctx.logger.info(`コンテンツを生成中...（${isSingleTweet ? '単一ツイート' : `スレッド: ${mainThread.length} 件 + サブツリー: ${subTrees.length} 件`}）`)
    let content: string

    if (isSingleTweet) {
      // 単一ツイート：見出しなし
      ctx.logger.info(`ツイート ${tweetId} をフォーマット中...`)
      content = await formatPost(focal, 0, attachmentsDir)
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
        mainThreadLines.push(await formatPost(mainThread[i], 0, attachmentsDir))
      }
      if (attachmentsDir) {
        ctx.logger.info(`メインスレッドのスナップショットを取得中（${mainThread.length} 件）...`)
        const snaps: string[] = []
        for (let i = 0; i < mainThread.length; i++) {
          const t = mainThread[i]
          ctx.logger.info(`スナップショット ${i + 1}/${mainThread.length}: ${t.tweet.restId}`)
          const snap = await snapTweet(t.tweet.restId, t.user.legacy.screenName, attachmentsDir)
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
          treeLines.push(await formatPost(flattened[j], 0, attachmentsDir))
        }
        if (attachmentsDir) {
          ctx.logger.info(`サブツリー ${i + 1} のスナップショットを取得中（${flattened.length} 件）...`)
          const snaps: string[] = []
          for (let k = 0; k < flattened.length; k++) {
            const t = flattened[k]
            ctx.logger.info(`スナップショット ${k + 1}/${flattened.length}: ${t.tweet.restId}`)
            const snap = await snapTweet(t.tweet.restId, t.user.legacy.screenName, attachmentsDir)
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
