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

  // 添付画像のダウンロードと挿入
  if (attachmentsDir) {
    const photos = (legacy.extendedEntities?.media ?? []).filter((m) => m.type === 'photo')
    for (let i = 0; i < photos.length; i++) {
      const m = photos[i]
      const ext = m.mediaUrlHttps.split('.').at(-1)?.split('?')[0] ?? 'jpg'
      const localPath = `${attachmentsDir}/x-post-${tweetId}-${i + 1}.${ext}`
      try {
        const remoteUrl = `${m.mediaUrlHttps}:orig`
        const res = await fetch(remoteUrl)
        if (res.ok) {
          await Bun.write(localPath, await res.arrayBuffer())
          lines.push(prefix)
          lines.push(`${prefix}[![${m.extAltText ?? ''}](${localPath})](${remoteUrl})`)
        }
      } catch {
        // ダウンロード失敗は無視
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

function collectAuthorThread(data: TweetApiUtilsData, authorScreenName: string): TweetApiUtilsData[] {
  const result: TweetApiUtilsData[] = []
  for (const reply of data.replies) {
    if (reply.user.legacy.screenName === authorScreenName) {
      result.push(reply)
      result.push(...collectAuthorThread(reply, authorScreenName))
    }
  }
  return result
}

const xPostExperimentalHandler: Handler = {
  name: 'x-post-experimental',

  get status() {
    return { available: true }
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

    const api = new TwitterOpenApi()
    const authToken = ctx.env.CLIPR_X_AUTH_TOKEN
    const ct0 = ctx.env.CLIPR_X_CT0

    const client =
      authToken && ct0
        ? await api.getClientFromCookies({ auth_token: authToken, ct0 })
        : await api.getGuestClient()

    const isAuthenticated = !!(authToken && ct0)
    let focal: TweetApiUtilsData | undefined

    if (isAuthenticated) {
      const response = await client.getTweetApi().getTweetDetail({ focalTweetId: tweetId })
      focal = response.data.data.find((t) => t.tweet.restId === tweetId)
    } else {
      const response = await client.getDefaultApi().getTweetResultByRestId({ tweetId })
      focal = response.data ?? undefined
    }

    if (!focal) throw new Error('ツイートが見つかりませんでした')

    const focalLegacy = focal.tweet.legacy
    if (!focalLegacy) throw new Error('ツイートのデータが取得できませんでした')

    const authorScreenName = focal.user.legacy.screenName
    const authorName = focal.user.legacy.name

    // attachmentsDir 配下に記事名サブディレクトリを作成
    const attachmentsDir = ctx.attachmentsDir ? `${ctx.attachmentsDir}/x-post-experimental-${tweetId}` : undefined
    if (attachmentsDir) {
      await mkdir(attachmentsDir, { recursive: true })
    }

    // メインポストのフォーマット（添付画像含む）
    const sections: string[] = [await formatPost(focal, 0, attachmentsDir)]

    // ポスト主による自己リプライスレッドを追加
    const authorThread = collectAuthorThread(focal, authorScreenName)
    for (const threadPost of authorThread) {
      sections.push('\n---\n')
      sections.push(await formatPost(threadPost, 0, attachmentsDir))
    }

    // twitter-snap でスナップショット画像を生成
    if (attachmentsDir) {
      const localPath = `${attachmentsDir}/x-post-${tweetId}.png`
      const result = Bun.spawnSync(
        ['npx', 'twitter-snap@latest', url, '-o', `${attachmentsDir}/x-post-{id}.png`, '--sessionType', 'guest'],
        { timeout: 60000 },
      )
      if (result.exitCode === 0) {
        sections.push('\n---\n')
        sections.push(`![ツイート画像](${localPath})`)
      }
    }

    return {
      title: `${authorName} (@${authorScreenName}) — ${focalLegacy.createdAt}`,
      content: sections.join('\n'),
      filename: `x-post-experimental-${tweetId}`,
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
