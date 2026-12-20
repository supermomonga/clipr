import { mkdir } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { basename, join } from 'node:path'
import type { Handler, ClipContext, ClipData } from '../types.js'

// --- 定数 ---

const FX_API_BASE = 'https://api.fxtwitter.com'
const STATUS_URL_RE = /^https?:\/\/(?:(?:www|mobile)\.)?(?:x|twitter)\.com\/[^/]+\/status\/(\d+)/i
const MAX_CONVERSATION_PAGES = 3

// --- FxTwitter API v2 型定義 ---

interface FxAuthor {
  type?: string
  id: string
  name: string
  screen_name: string
  avatar_url?: string | null
  banner_url?: string | null
  description?: string
}

interface FxVideoFormat {
  container?: string
  codec?: string
  bitrate?: number
  url?: string
  size?: number
  width?: number
  height?: number
}

interface FxMediaItem {
  id?: string
  type?: string
  format?: string
  url?: string
  width?: number
  height?: number
  altText?: string
  thumbnail_url?: string | null
  transcode_url?: string | null
  duration?: number
  filesize?: number
  formats?: FxVideoFormat[] | { webp?: string; jpeg?: string }
}

interface FxMedia {
  external?: {
    type?: string
    url: string
    thumbnail_url?: string
    width?: number
    height?: number
  }
  photos?: FxMediaItem[]
  videos?: FxMediaItem[]
  all?: FxMediaItem[]
  mosaic?: FxMediaItem
  broadcast?: Record<string, unknown>
}

interface FxPoll {
  choices?: Array<{ label: string; count: number; percentage: number }>
  total_votes?: number
  ends_at?: string
  time_left_en?: string
}

interface ArticleBlock {
  key?: string
  type?: string
  text?: string
  entityRanges?: Array<{ key: number | string; length: number; offset: number }>
  inlineStyleRanges?: Array<{ length: number; offset: number; style: string }>
  data?: Record<string, unknown>
}

interface ArticleEntity {
  type?: string
  data?: Record<string, unknown>
}

interface ArticleContent {
  blocks?: ArticleBlock[]
  entityMap?: Array<{ key?: string | number; value?: ArticleEntity }> | Record<string, ArticleEntity>
}

interface ArticleMediaEntity {
  id?: string
  media_key?: string
  media_id?: string
  media_info?: {
    __typename?: string
    original_img_url?: string
    original_img_height?: number
    original_img_width?: number
    media_url?: string
    media_url_https?: string
    ext_alt_text?: string | null
    video_info?: {
      variants?: Array<{ bitrate?: number; content_type?: string; url: string }>
    }
  }
}

interface FxArticle {
  id: string
  title?: string
  preview_text?: string
  created_at?: string
  modified_at?: string
  cover_media?: ArticleMediaEntity
  content?: ArticleContent
  media_entities?: ArticleMediaEntity[]
}

interface FxReplyingTo {
  screen_name?: string
  status?: string
  url?: string
  profile_url?: string
}

interface FxStatus {
  type: 'status'
  id: string
  url: string
  text: string
  created_at: string
  created_timestamp: number
  likes: number
  reposts: number
  quotes: number
  replies: number
  author: FxAuthor
  media?: FxMedia | null
  quote?: FxStatus | FxTombstone | null
  poll?: FxPoll | null
  article?: FxArticle | null
  raw_text?: {
    text?: string
    display_text_range?: [number, number]
    facets?: Array<Record<string, unknown>>
  }
  lang?: string | null
  possibly_sensitive?: boolean
  replying_to?: FxReplyingTo | null
  source?: string | null
  embed_card?: string
  provider?: string
  views?: number | null
  bookmarks?: number | null
  is_note_tweet?: boolean
  community_note?: { text?: string } | null
}

interface FxTombstone {
  type: 'tombstone'
  provider?: string
  reason?: 'deleted' | 'suspended' | 'private' | 'blocked' | 'unavailable' | string
  message?: string
  id?: string
  url?: string
  author?: FxAuthor
}

interface FxThreadResponse {
  code: number
  message?: string
  status: FxStatus | FxTombstone | null
  thread: Array<FxStatus | FxTombstone> | null
  author: FxAuthor | null
}

interface FxConversationResponse extends FxThreadResponse {
  replies: Array<FxStatus | FxTombstone> | null
  cursor?: { bottom?: string | null } | null
}

// --- 正規化メディア ---

type MediaKind = 'photo' | 'video' | 'gif' | 'link'

interface NormalizedMedia {
  kind: MediaKind
  url: string
  thumbnailUrl?: string
  alt: string
  ext: string
}

interface RenderContext {
  clipCtx: ClipContext
  attachmentsDir?: string
  mediaCache: Map<string, string | null>
  attachmentIndex: number
}

// --- 型ガード・ユーティリティ ---

function isStatus(value: FxStatus | FxTombstone | null | undefined): value is FxStatus {
  return !!value && typeof value === 'object' && (value as { type?: string }).type === 'status'
}

function isTombstone(value: FxStatus | FxTombstone | null | undefined): value is FxTombstone {
  return !!value && typeof value === 'object' && (value as { type?: string }).type === 'tombstone'
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function imageExtension(url: string, format?: string): string {
  if (format) {
    const fromFormat = (format.includes('/') ? format.split('/').pop() : format)?.toLowerCase()
    if (fromFormat && /^[a-z0-9]+$/.test(fromFormat)) {
      return fromFormat === 'jpeg' ? 'jpg' : fromFormat
    }
  }
  try {
    const ext = new URL(url).pathname.split('.').pop()?.toLowerCase()
    if (ext && /^[a-z0-9]{1,5}$/.test(ext)) return ext
  } catch {
    // URL として解釈できない場合はフォールバック
  }
  return 'jpg'
}

function pickVideoUrl(item: FxMediaItem): string | undefined {
  const formats = Array.isArray(item.formats) ? item.formats : []
  const mp4s = formats.filter((f) => f.url && f.container === 'mp4')
  if (mp4s.length > 0) {
    const h264 = mp4s.filter((f) => !f.codec || f.codec === 'h264')
    const candidates = h264.length > 0 ? h264 : mp4s
    return candidates.reduce((best, current) =>
      (current.bitrate ?? 0) > (best.bitrate ?? 0) ? current : best,
    ).url
  }
  return item.url
}

function normalizeMedia(media: FxMedia | null | undefined): NormalizedMedia[] {
  if (!media) return []

  const result: NormalizedMedia[] = []
  const add = (item: NormalizedMedia) => {
    if (!item.url) return
    if (!result.some((existing) => existing.url === item.url)) result.push(item)
  }

  if (Array.isArray(media.all) && media.all.length > 0) {
    for (const item of media.all) {
      if (!item) continue
      if (item.type === 'photo') {
        if (item.url) {
          add({
            kind: 'photo',
            url: item.url,
            alt: item.altText ?? '',
            ext: imageExtension(item.url, item.format),
          })
        }
      } else if (item.type === 'video' || item.type === 'gif') {
        const url = pickVideoUrl(item)
        if (url) {
          add({
            kind: item.type === 'gif' ? 'gif' : 'video',
            url,
            thumbnailUrl: item.thumbnail_url ?? undefined,
            alt: item.altText ?? '',
            ext: 'mp4',
          })
        }
      } else if (item.type === 'mosaic_photo') {
        const formats = item.formats
        const url =
          formats && !Array.isArray(formats)
            ? (formats.jpeg ?? formats.webp ?? item.url)
            : item.url
        if (url) {
          add({
            kind: 'photo',
            url,
            alt: item.altText ?? '',
            ext: imageExtension(url),
          })
        }
      } else if (item.url) {
        add({
          kind: item.type?.includes('video') ? 'video' : 'photo',
          url: item.url,
          thumbnailUrl: item.thumbnail_url ?? undefined,
          alt: item.altText ?? '',
          ext: item.type?.includes('video') ? 'mp4' : imageExtension(item.url, item.format),
        })
      }
    }
  }

  if (result.length === 0) {
    for (const photo of media.photos ?? []) {
      if (!photo?.url) continue
      add({
        kind: 'photo',
        url: photo.url,
        alt: photo.altText ?? '',
        ext: imageExtension(photo.url, photo.format),
      })
    }
    for (const video of media.videos ?? []) {
      const url = pickVideoUrl(video)
      if (!url) continue
      add({
        kind: video.type === 'gif' ? 'gif' : 'video',
        url,
        thumbnailUrl: video.thumbnail_url ?? undefined,
        alt: video.altText ?? '',
        ext: 'mp4',
      })
    }
  }

  if (result.length === 0 && media.mosaic) {
    const formats = media.mosaic.formats
    const url =
      formats && !Array.isArray(formats)
        ? (formats.jpeg ?? formats.webp ?? media.mosaic.url)
        : media.mosaic.url
    if (url) {
      add({
        kind: 'photo',
        url,
        alt: media.mosaic.altText ?? '',
        ext: imageExtension(url),
      })
    }
  }

  if (result.length === 0 && media.external?.url) {
    add({
      kind: 'link',
      url: media.external.url,
      thumbnailUrl: media.external.thumbnail_url,
      alt: '',
      ext: 'mp4',
    })
  }

  return result
}

function normalizeArticleMediaEntity(
  entity: ArticleMediaEntity,
  fallbackAlt?: string,
): NormalizedMedia | null {
  const info = entity.media_info
  if (!info) return null

  const alt = info.ext_alt_text ?? fallbackAlt ?? ''

  if (info.__typename === 'ApiVideo' || info.__typename === 'ApiGif') {
    const mp4s = (info.video_info?.variants ?? []).filter(
      (v) => v.url && v.content_type === 'video/mp4',
    )
    const best =
      mp4s.length > 0
        ? mp4s.reduce((a, b) => ((b.bitrate ?? 0) > (a.bitrate ?? 0) ? b : a))
        : undefined
    const url = best?.url ?? info.media_url_https ?? info.media_url
    if (!url) return null
    return {
      kind: info.__typename === 'ApiGif' ? 'gif' : 'video',
      url,
      thumbnailUrl: info.media_url_https ?? info.media_url ?? undefined,
      alt,
      ext: 'mp4',
    }
  }

  const url = info.original_img_url ?? info.media_url_https ?? info.media_url
  if (!url) return null
  return {
    kind: 'photo',
    url,
    alt,
    ext: imageExtension(url),
  }
}

function sanitizeAlt(alt: string): string {
  return alt.replace(/[[\]\r\n]/g, ' ').trim()
}

// --- API 呼び出し ---

async function fetchJson<T>(url: string): Promise<T> {
  let response: Response
  try {
    response = await globalThis.fetch(url, {
      headers: { Accept: 'application/json' },
    })
  } catch (error) {
    throw new Error(`FxTwitter API リクエストエラー: ${errorMessage(error)}`)
  }

  let data: unknown
  try {
    data = await response.json()
  } catch {
    throw new Error(`FxTwitter API エラー: ${response.status} ${response.statusText}`)
  }

  const payload = (data && typeof data === 'object' ? data : {}) as {
    code?: number
    message?: string
  }
  if (!response.ok || (typeof payload.code === 'number' && payload.code !== 200)) {
    const code = payload.code ?? response.status
    const message = payload.message ?? response.statusText
    throw new Error(`FxTwitter API エラー: ${code} ${message}`.trim())
  }

  return data as T
}

async function fetchThread(tweetId: string): Promise<FxThreadResponse> {
  return fetchJson<FxThreadResponse>(`${FX_API_BASE}/2/thread/${tweetId}`)
}

async function fetchConversationReplies(tweetId: string): Promise<FxStatus[]> {
  const collected = new Map<string, FxStatus>()
  let cursor: string | undefined

  for (let page = 0; page < MAX_CONVERSATION_PAGES; page++) {
    const params = new URLSearchParams()
    if (cursor) params.set('cursor', cursor)
    const query = params.size > 0 ? `?${params.toString()}` : ''
    const json = await fetchJson<FxConversationResponse>(
      `${FX_API_BASE}/2/conversation/${tweetId}${query}`,
    )

    for (const reply of json.replies ?? []) {
      if (isStatus(reply)) collected.set(reply.id, reply)
    }

    cursor = json.cursor?.bottom ?? undefined
    if (!cursor) break
  }

  return [...collected.values()]
}

// --- 添付ファイルダウンロード ---

async function downloadAttachment(
  url: string,
  ext: string,
  renderCtx: RenderContext,
): Promise<string | null> {
  const dir = renderCtx.attachmentsDir
  if (!dir) return null

  try {
    const urlPath = new URL(url).pathname
    const base = basename(urlPath)
    const originalName = /\.[A-Za-z0-9]{1,5}$/.test(base)
      ? base
      : `attachment-${++renderCtx.attachmentIndex}.${ext}`

    let filename = originalName
    let suffix = 1
    while (existsSync(join(dir, filename))) {
      const dotIndex = originalName.lastIndexOf('.')
      filename =
        dotIndex > 0
          ? `${originalName.slice(0, dotIndex)}-${suffix}${originalName.slice(dotIndex)}`
          : `${originalName}-${suffix}`
      suffix++
    }

    const response = await globalThis.fetch(url)
    if (!response.ok) return null

    await Bun.write(join(dir, filename), await response.arrayBuffer())
    renderCtx.clipCtx.logger.debug(`添付ファイルを保存: ${join(dir, filename)}`)
    return join(dir, filename)
  } catch (error) {
    renderCtx.clipCtx.logger.debug(`添付ファイルのダウンロードに失敗: ${errorMessage(error)}`)
    return null
  }
}

async function resolveMediaSrc(
  url: string,
  ext: string,
  renderCtx: RenderContext,
): Promise<string> {
  if (!renderCtx.attachmentsDir) return url
  if (renderCtx.mediaCache.has(url)) {
    return renderCtx.mediaCache.get(url) ?? url
  }
  const localPath = await downloadAttachment(url, ext, renderCtx)
  renderCtx.mediaCache.set(url, localPath)
  return localPath ?? url
}

async function renderMedia(media: NormalizedMedia, renderCtx: RenderContext): Promise<string> {
  const alt = sanitizeAlt(media.alt)

  if (media.kind === 'photo') {
    const src = await resolveMediaSrc(media.url, media.ext, renderCtx)
    return `![${alt}](${src})`
  }

  if (media.kind === 'video' || media.kind === 'gif') {
    const videoSrc = await resolveMediaSrc(media.url, media.ext, renderCtx)
    if (media.thumbnailUrl) {
      const thumbnailSrc = await resolveMediaSrc(
        media.thumbnailUrl,
        imageExtension(media.thumbnailUrl),
        renderCtx,
      )
      return `[![${alt}](${thumbnailSrc})](${videoSrc})`
    }
    return `[${alt || (media.kind === 'gif' ? 'GIF' : '動画')}](${videoSrc})`
  }

  if (media.thumbnailUrl) {
    return `[![${alt}](${media.thumbnailUrl})](${media.url})`
  }
  return `[${alt || media.url}](${media.url})`
}

// --- X 記事 (Draft.js) の Markdown 変換 ---

function getArticleEntityMap(content: ArticleContent | undefined): Map<string, ArticleEntity> {
  const map = new Map<string, ArticleEntity>()
  const entityMap = content?.entityMap
  if (!entityMap) return map

  if (Array.isArray(entityMap)) {
    for (const entry of entityMap) {
      if (!entry || entry.key === undefined) continue
      if (entry.value) map.set(String(entry.key), entry.value)
    }
  } else {
    for (const [key, value] of Object.entries(entityMap)) {
      if (value) map.set(String(key), value)
    }
  }

  return map
}

function renderInlineBlockText(block: ArticleBlock, entityMap: Map<string, ArticleEntity>): string {
  const text = block.text ?? ''
  if (!text) return ''

  const styles = (block.inlineStyleRanges ?? []).filter((r) => r && r.length > 0)
  const entities = (block.entityRanges ?? []).filter((r) => r && r.length > 0)

  const boundaries = new Set<number>([0, text.length])
  const addBoundary = (value: number) => {
    boundaries.add(Math.max(0, Math.min(text.length, value)))
  }
  for (const range of styles) {
    addBoundary(range.offset)
    addBoundary(range.offset + range.length)
  }
  for (const range of entities) {
    addBoundary(range.offset)
    addBoundary(range.offset + range.length)
  }

  const points = [...boundaries].sort((a, b) => a - b)
  let output = ''

  for (let i = 0; i < points.length - 1; i++) {
    const start = points[i]
    const end = points[i + 1]
    if (start === end) continue

    let segment = text.slice(start, end)
    if (!segment) continue

    const activeStyles = new Set(
      styles
        .filter((range) => range.offset <= start && range.offset + range.length >= end)
        .map((range) => range.style),
    )
    if (activeStyles.has('Bold')) segment = `**${segment}**`
    if (activeStyles.has('Italic')) segment = `*${segment}*`
    if (activeStyles.has('Strikethrough')) segment = `~~${segment}~~`
    if (activeStyles.has('Code')) segment = `\`${segment}\``

    const entityRange = entities.find(
      (range) => range.offset <= start && range.offset + range.length >= end,
    )
    if (entityRange) {
      const entity = entityMap.get(String(entityRange.key))
      if (entity?.type === 'LINK') {
        const url = typeof entity.data?.url === 'string' ? entity.data.url : undefined
        if (url && segment !== url) {
          segment = `[${segment}](${url})`
        }
      }
    }

    output += segment
  }

  return output
}

function getAtomicMediaEntities(
  block: ArticleBlock,
  entityMap: Map<string, ArticleEntity>,
  article: FxArticle,
): ArticleMediaEntity[] {
  const entities: ArticleMediaEntity[] = []

  for (const range of block.entityRanges ?? []) {
    const entity = entityMap.get(String(range.key))
    if (entity?.type !== 'MEDIA') continue

    const data = entity.data as
      | { mediaItems?: Array<{ mediaId?: string; localMediaId?: string }> }
      | undefined
    for (const item of data?.mediaItems ?? []) {
      const mediaId = item.mediaId
      if (!mediaId) continue
      const found = article.media_entities?.find(
        (m) => m.media_id === mediaId || m.id === mediaId,
      )
      if (found) entities.push(found)
    }
  }

  return entities
}

async function renderArticleBlock(
  block: ArticleBlock,
  entityMap: Map<string, ArticleEntity>,
  article: FxArticle,
  renderCtx: RenderContext,
): Promise<string> {
  const type = block.type ?? 'unstyled'

  if (type === 'atomic') {
    const mediaEntities = getAtomicMediaEntities(block, entityMap, article)
    const renderedMedia: string[] = []
    for (const entity of mediaEntities) {
      const media = normalizeArticleMediaEntity(entity)
      if (media) renderedMedia.push(await renderMedia(media, renderCtx))
    }
    if (renderedMedia.length > 0) return renderedMedia.join('\n\n')

    const fallback = renderInlineBlockText(block, entityMap).trim()
    return fallback && fallback !== ' ' ? fallback : ''
  }

  if (type === 'code-block') {
    return `\`\`\`\n${block.text ?? ''}\n\`\`\``
  }

  const text = renderInlineBlockText(block, entityMap)
  if (!text) return ''

  switch (type) {
    case 'header-one':
      return `# ${text}`
    case 'header-two':
      return `## ${text}`
    case 'header-three':
      return `### ${text}`
    case 'header-four':
      return `#### ${text}`
    case 'header-five':
      return `##### ${text}`
    case 'header-six':
      return `###### ${text}`
    case 'blockquote':
      return text
        .split('\n')
        .map((line) => `> ${line}`)
        .join('\n')
    case 'unordered-list-item':
      return `- ${text}`
    case 'ordered-list-item':
      return `1. ${text}`
    default:
      return text
  }
}

async function renderArticle(article: FxArticle, renderCtx: RenderContext): Promise<string> {
  const articleUrl = `https://x.com/i/article/${article.id}`
  const title = article.title?.trim() || 'X Article'
  const lines: string[] = [`### [${sanitizeAlt(title)}](${articleUrl})`]

  const coverMediaId = article.cover_media?.media_id
  const coverReferencedInContent = coverMediaId
    ? article.media_entities?.some((m) => m.media_id === coverMediaId)
    : false
  const cover = article.cover_media
    ? normalizeArticleMediaEntity(article.cover_media)
    : null
  if (cover && !coverReferencedInContent) {
    lines.push('', await renderMedia(cover, renderCtx))
  }

  const entityMap = getArticleEntityMap(article.content)
  const bodyParts: string[] = []
  for (const block of article.content?.blocks ?? []) {
    const rendered = await renderArticleBlock(block, entityMap, article, renderCtx)
    if (rendered.trim()) bodyParts.push(rendered)
  }

  let body = bodyParts.join('\n\n').trim()
  if (!body && article.preview_text?.trim()) {
    body = article.preview_text.trim()
  }
  if (body) {
    lines.push('', body)
  }

  return lines.join('\n')
}

// --- 投稿の Markdown 変換 ---

async function formatStatus(
  status: FxStatus,
  renderCtx: RenderContext,
  quoteDepth = 0,
): Promise<string> {
  const prefix = quoteDepth > 0 ? '> '.repeat(quoteDepth) : ''
  const lines: string[] = []

  lines.push(
    `${prefix}**${status.author.name}** (@${status.author.screen_name})  ${status.created_at}`,
  )
  lines.push(prefix)

  const text = (status.text ?? '').trim()
  if (text) {
    for (const line of text.split('\n')) {
      lines.push(prefix + line)
    }
  }

  for (const media of normalizeMedia(status.media)) {
    const rendered = await renderMedia(media, renderCtx)
    if (!rendered) continue
    lines.push(prefix)
    for (const line of rendered.split('\n')) {
      lines.push(prefix + line)
    }
  }

  if (status.poll?.choices && status.poll.choices.length > 0) {
    lines.push(prefix)
    lines.push(`${prefix}**Poll** (${status.poll.total_votes ?? 0} votes)`)
    for (const choice of status.poll.choices) {
      lines.push(`${prefix}- ${choice.label} (${choice.percentage}%, ${choice.count})`)
    }
  }

  if (status.article && (status.article.content || status.article.title || status.article.preview_text)) {
    const articleMarkdown = await renderArticle(status.article, renderCtx)
    if (articleMarkdown) {
      lines.push(prefix)
      lines.push(`${prefix}---`)
      lines.push(prefix)
      for (const line of articleMarkdown.split('\n')) {
        lines.push(prefix + line)
      }
    }
  }

  if (status.quote) {
    lines.push(prefix)
    lines.push(`${prefix}> 引用:`)
    if (isStatus(status.quote)) {
      lines.push(await formatStatus(status.quote, renderCtx, quoteDepth + 1))
    } else if (isTombstone(status.quote)) {
      const reason = status.quote.reason ? ` (${status.quote.reason})` : ''
      const message = status.quote.message || '引用ポストは利用できません'
      lines.push(`${prefix}> ${message}${reason}`)
    }
  }

  return lines.join('\n')
}

// --- スレッド・返信ツリー ---

function buildSubTrees(replies: FxStatus[], mainThread: FxStatus[]): FxStatus[][] {
  const mainThreadIds = new Set(mainThread.map((status) => status.id))
  const mainThreadAuthorIds = new Set(
    mainThread.map((status) => status.author?.id).filter((id): id is string => !!id),
  )
  const mainThreadAuthorNames = new Set(
    mainThread
      .map((status) => status.author?.screen_name)
      .filter((name): name is string => !!name),
  )

  const nonMainReplies = replies.filter((reply) => !mainThreadIds.has(reply.id))
  const childrenByParent = new Map<string, FxStatus[]>()
  for (const reply of nonMainReplies) {
    const parentId = reply.replying_to?.status
    if (!parentId) continue
    const children = childrenByParent.get(parentId) ?? []
    children.push(reply)
    childrenByParent.set(parentId, children)
  }

  const byCreatedAt = (a: FxStatus, b: FxStatus) =>
    (a.created_timestamp ?? 0) - (b.created_timestamp ?? 0)
  for (const children of childrenByParent.values()) {
    children.sort(byCreatedAt)
  }

  const hasMainThreadAuthor = (status: FxStatus, seen: Set<string>): boolean => {
    if (seen.has(status.id)) return false
    seen.add(status.id)
    if (
      mainThreadAuthorIds.has(status.author?.id) ||
      mainThreadAuthorNames.has(status.author?.screen_name)
    ) {
      return true
    }
    return (childrenByParent.get(status.id) ?? []).some((child) =>
      hasMainThreadAuthor(child, seen),
    )
  }

  const flatten = (status: FxStatus, seen: Set<string>): FxStatus[] => {
    if (seen.has(status.id)) return []
    seen.add(status.id)
    const result = [status]
    for (const child of childrenByParent.get(status.id) ?? []) {
      result.push(...flatten(child, seen))
    }
    return result
  }

  const roots: FxStatus[] = []
  const addedRoots = new Set<string>()
  for (const threadStatus of mainThread) {
    for (const child of childrenByParent.get(threadStatus.id) ?? []) {
      if (addedRoots.has(child.id)) continue
      addedRoots.add(child.id)
      roots.push(child)
    }
  }

  const subTrees: FxStatus[][] = []
  for (const root of roots) {
    if (!hasMainThreadAuthor(root, new Set())) continue
    const flattened = flatten(root, new Set())
    if (flattened.length > 0) subTrees.push(flattened)
  }
  return subTrees
}

function collectMediaUrls(status: FxStatus): string[] {
  return normalizeMedia(status.media).map((media) => media.url)
}

// --- ハンドラー ---

const xPostHandler: Handler = {
  name: 'x-post',
  priority: 10,

  status() {
    return { available: true }
  },

  match(url: string): boolean {
    return STATUS_URL_RE.test(url)
  },

  async fetch(url: string, ctx: ClipContext): Promise<ClipData> {
    const tweetIdMatch = url.match(/\/status\/(\d+)/)
    if (!tweetIdMatch) throw new Error(`Invalid tweet URL: ${url}`)
    const tweetId = tweetIdMatch[1]

    ctx.logger.info(`FxTwitter API からツイート ${tweetId} を取得中...`)
    const threadResponse = await fetchThread(tweetId)
    const specifiedTweet = threadResponse.status
    if (!specifiedTweet) {
      throw new Error('ツイートが見つかりませんでした')
    }
    if (isTombstone(specifiedTweet)) {
      const reason = specifiedTweet.reason ? ` (${specifiedTweet.reason})` : ''
      const message = specifiedTweet.message || 'ツイートを取得できません'
      throw new Error(`${message}${reason}`)
    }
    if (!isStatus(specifiedTweet)) {
      throw new Error('ツイートのデータが取得できませんでした')
    }

    const author = specifiedTweet.author
    if (!author) throw new Error('ツイート作成者の情報が取得できませんでした')

    ctx.logger.debug(`ツイート取得完了: @${author.screen_name}`)

    const threadStatuses = (threadResponse.thread ?? []).filter(isStatus)
    const mainThread: FxStatus[] = []
    const seenThreadIds = new Set<string>()
    for (const status of [...threadStatuses, specifiedTweet]) {
      if (seenThreadIds.has(status.id)) continue
      seenThreadIds.add(status.id)
      mainThread.push(status)
    }

    let subTrees: FxStatus[][] = []
    const hasReplies =
      (specifiedTweet.replies ?? 0) > 0 ||
      mainThread.some((status) => (status.replies ?? 0) > 0)
    if (hasReplies) {
      try {
        ctx.logger.info('返信を取得中...')
        const replies = await fetchConversationReplies(tweetId)
        subTrees = buildSubTrees(replies, mainThread)
        ctx.logger.debug(`サブツリー: ${subTrees.length} 件`)
      } catch (error) {
        ctx.logger.warn(`返信の取得に失敗したためメインスレッドのみで続行します: ${errorMessage(error)}`)
      }
    }

    const attachmentsDir = ctx.attachmentsDir
      ? `${ctx.attachmentsDir}/x-${tweetId}-${author.screen_name}`
      : undefined
    if (attachmentsDir) {
      await mkdir(attachmentsDir, { recursive: true })
    }

    const renderCtx: RenderContext = {
      clipCtx: ctx,
      attachmentsDir,
      mediaCache: new Map(),
      attachmentIndex: 0,
    }

    ctx.logger.info('コンテンツを生成中...')
    const isSingleTweet = mainThread.length === 1 && subTrees.length === 0
    let content: string

    if (isSingleTweet) {
      content = await formatStatus(specifiedTweet, renderCtx)
    } else {
      const sections: string[] = []

      const mainThreadLines: string[] = ['## Main Thread', '']
      for (let i = 0; i < mainThread.length; i++) {
        if (i > 0) mainThreadLines.push('', '---', '')
        mainThreadLines.push(await formatStatus(mainThread[i], renderCtx))
      }
      sections.push(mainThreadLines.join('\n'))

      for (let i = 0; i < subTrees.length; i++) {
        const treeLines: string[] = [`## Sub tree ${i + 1}`, '']
        const flattened = subTrees[i]
        for (let j = 0; j < flattened.length; j++) {
          if (j > 0) treeLines.push('', '---', '')
          treeLines.push(await formatStatus(flattened[j], renderCtx))
        }
        sections.push(treeLines.join('\n'))
      }

      content = sections.join('\n\n')
    }

    return {
      title: `${author.name} (@${author.screen_name}) — ${specifiedTweet.created_at}`,
      content,
      filename: `x-${tweetId}-${author.screen_name}`,
      metadata: {
        authorName: author.name,
        authorUsername: author.screen_name,
        tweetId: specifiedTweet.id || tweetId,
        createdAt: specifiedTweet.created_at,
        likeCount: specifiedTweet.likes,
        retweetCount: specifiedTweet.reposts,
        replyCount: specifiedTweet.replies,
        quoteCount: specifiedTweet.quotes,
        mediaUrls: collectMediaUrls(specifiedTweet),
        ...(specifiedTweet.views !== undefined && specifiedTweet.views !== null
          ? { viewCount: specifiedTweet.views }
          : {}),
        ...(specifiedTweet.bookmarks !== undefined && specifiedTweet.bookmarks !== null
          ? { bookmarkCount: specifiedTweet.bookmarks }
          : {}),
      },
    }
  },
}

export default xPostHandler
