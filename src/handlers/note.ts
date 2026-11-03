import { mkdir } from 'node:fs/promises'
import { basename } from 'node:path'
import type { Handler, ClipContext, ClipData } from '../types.js'

// note.com は SSR 時点で class="" / data-class="twitter-tweet" を返すため両方を対象にする
const TWEET_BLOCKQUOTE_SELECTOR = 'blockquote.twitter-tweet, blockquote[data-class~="twitter-tweet"]'

export function replaceTweetEmbeds(
  doc: Document,
  snapTweet: (tweetUrl: string, tweetId: string) => Element | null,
): void {
  for (const blockquote of [...doc.querySelectorAll(TWEET_BLOCKQUOTE_SELECTOR)]) {
    let snapshot: Element | null = null
    for (const a of blockquote.querySelectorAll('a')) {
      const match = a.getAttribute('href')?.match(/^(https?:\/\/(?:x|twitter)\.com\/[^/]+\/status\/(\d+))/)
      if (match) {
        snapshot = snapTweet(match[1], match[2])
        break
      }
    }

    if (snapshot) {
      blockquote.replaceWith(snapshot)
    } else {
      // Readability はリンク密度の高い div を削除するため、削除対象にならない形に整える
      // - ラッパー div から出すため blockquote を figure の外に移動する
      // - 連続する br を含む p は div に変換されるため br の位置で段落に分割する
      blockquote.closest('figure')?.replaceWith(blockquote)
      for (const p of blockquote.querySelectorAll('p')) {
        p.outerHTML = p.innerHTML
          .split(/(?:<br\s*\/?>\s*)+/)
          .map((paragraph) => `<p>${paragraph}</p>`)
          .join('')
      }
    }
  }
}

const noteHandler: Handler = {
  name: 'note',

  match(url: string): boolean {
    return /^https:\/\/note\.com\//.test(url)
  },

  async fetch(url: string, ctx: ClipContext): Promise<ClipData> {
    const { chromium } = await import('playwright')
    const { Readability } = await import('@mozilla/readability')
    const { JSDOM, VirtualConsole } = await import('jsdom')
    const TurndownService = (await import('turndown')).default

    ctx.logger.info('ブラウザを起動中...')
    const browser = await chromium.launch({ headless: true })
    try {
      const page = await browser.newPage()
      ctx.logger.info('ページを読み込み中...')
      await page.goto(url, { waitUntil: 'networkidle' })

      const html = await page.content()
      const title = await page.title()

      const metadata = await page.evaluate(() => {
        // JSON-LD の BlogPosting から author / datePublished を取得
        let blogPosting: Record<string, unknown> | null = null
        for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
          try {
            const data = JSON.parse(script.textContent ?? '') as Record<string, unknown>
            const nodes: unknown[] = Array.isArray(data['@graph']) ? (data['@graph'] as unknown[]) : [data]
            const found = nodes.find((n) => (n as Record<string, unknown>)['@type'] === 'BlogPosting')
            if (found) { blogPosting = found as Record<string, unknown>; break }
          } catch { /* ignore */ }
        }
        const authorInfo = blogPosting?.author as Record<string, unknown> | undefined
        return {
          author: (authorInfo?.name as string) ?? undefined,
          publishedAt: (blogPosting?.datePublished as string) ?? undefined,
          description: document.querySelector('meta[name="description"]')?.getAttribute('content') ?? undefined,
          thumbnail: document.querySelector('meta[property="og:image"]')?.getAttribute('content') ?? undefined,
        }
      })

      // VirtualConsole で JSDOM の CSS パースエラーを抑制
      const virtualConsole = new VirtualConsole()
      const dom = new JSDOM(html, { url, virtualConsole })
      const doc = dom.window.document

      // Readability は src を絶対 URL に解決する。
      // ローカルパスを DOM に設定した後、解決後 URL → ローカルパス のマッピングを記録し、
      // Turndown 後に文字列置換でローカルパスに戻す。
      const resolvedToLocal = new Map<string, string>()

      const setLocalSrc = (el: Element, localPath: string) => {
        el.setAttribute('src', localPath)
        el.removeAttribute('srcset')
        const resolved = new URL(localPath, url).href
        resolvedToLocal.set(resolved, localPath)
      }

      if (ctx.attachmentsDir) {
        await mkdir(ctx.attachmentsDir, { recursive: true })

        // 0. アイキャッチ画像を note-eyecatch.[ext] としてダウンロード（本文には挿入しない）
        if (metadata.thumbnail) {
          try {
            const ext = basename(new URL(metadata.thumbnail).pathname).split('.').at(-1) ?? 'jpg'
            const res = await fetch(metadata.thumbnail)
            if (res.ok) {
              await Bun.write(`${ctx.attachmentsDir}/note-eyecatch.${ext}`, await res.arrayBuffer())
            }
          } catch {
            // 失敗は無視
          }
        }
        // アイキャッチ要素を DOM から除去（本文画像ループ・Readability の対象から除外）
        for (const fig of [...doc.querySelectorAll('figure.o-noteEyecatch')]) {
          fig.remove()
        }

        // 1. note.com ホスティング画像をダウンロードして src をローカルパスに置換
        ctx.logger.info('画像をダウンロード中...')
        for (const img of [...doc.querySelectorAll('img')]) {
          const src = img.getAttribute('src')
          if (!src?.includes('assets.st-note.com')) continue

          try {
            // 親 <a> が同ドメインを指していれば高解像度版を優先
            const parent = img.parentElement
            const downloadUrl =
              parent?.tagName === 'A' && parent.getAttribute('href')?.includes('assets.st-note.com')
                ? parent.getAttribute('href')!
                : src

            const filename = `note-article-${basename(new URL(downloadUrl).pathname)}`
            const localPath = `${ctx.attachmentsDir}/${filename}`

            const res = await fetch(downloadUrl)
            if (res.ok) {
              await Bun.write(localPath, await res.arrayBuffer())
              setLocalSrc(img, localPath)
              // 同ドメインのリンクラッパーを解除
              if (parent?.tagName === 'A' && parent.getAttribute('href')?.includes('assets.st-note.com')) {
                parent.replaceWith(img)
              }
            }
          } catch {
            // ダウンロード失敗は無視
          }
        }

        // 2. YouTube 埋め込みをサムネイル画像＋リンクに置換
        ctx.logger.info('YouTube サムネイルを取得中...')
        for (const iframe of [...doc.querySelectorAll('iframe[src*="youtube.com/embed"]')]) {
          try {
            const iframeSrc = iframe.getAttribute('src')!
            const videoId = new URL(iframeSrc).pathname.split('/').at(-1)?.split('?')[0]
            if (!videoId) continue

            const watchUrl = `https://www.youtube.com/watch?v=${videoId}`
            const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(watchUrl)}&format=json`
            const oembedRes = await fetch(oembedUrl)
            if (!oembedRes.ok) continue

            const oembed = (await oembedRes.json()) as { thumbnail_url: string; title: string }
            const thumbExt = basename(new URL(oembed.thumbnail_url).pathname).split('.').at(-1) ?? 'jpg'
            const localPath = `${ctx.attachmentsDir}/youtube-thumb-${videoId}.${thumbExt}`

            const thumbRes = await fetch(oembed.thumbnail_url)
            if (!thumbRes.ok) continue
            await Bun.write(localPath, await thumbRes.arrayBuffer())

            // <a href="watchUrl"><img src="localPath" alt="title"></a> に置換
            const anchor = doc.createElement('a')
            anchor.setAttribute('href', watchUrl)
            const img = doc.createElement('img')
            img.setAttribute('alt', oembed.title)
            setLocalSrc(img, localPath)
            anchor.appendChild(img)

            // iframe を包む wrapper div ごと置換（なければ iframe 単体を置換）
            const wrapper = iframe.closest('div[style]') ?? iframe
            wrapper.replaceWith(anchor)
          } catch {
            // 失敗は無視
          }
        }

        // 3. Twitter 埋め込みレンダー済み要素（iframe版）を削除
        for (const div of [...doc.querySelectorAll('div.twitter-tweet-rendered')]) {
          div.remove()
        }
      }

      // 4. Twitter 埋め込みを twitter-snap 画像に置換（attachmentsDir 未指定や失敗時は本文とリンクを残す）
      ctx.logger.info('Twitter 埋め込みを処理中...')
      const attachmentsDir = ctx.attachmentsDir
      replaceTweetEmbeds(doc, (tweetUrl, tweetId) => {
        if (!attachmentsDir) return null

        const localPath = `${attachmentsDir}/x-post-${tweetId}.png`
        try {
          const result = Bun.spawnSync(
            ['npx', 'twitter-snap@latest', tweetUrl, '-o', `${attachmentsDir}/x-post-{id}.png`, '--sessionType', 'guest'],
            { timeout: 60000 },
          )
          if (result.exitCode !== 0) return null
        } catch {
          // npx が見つからない場合など
          return null
        }

        const anchor = doc.createElement('a')
        anchor.setAttribute('href', tweetUrl)
        const img = doc.createElement('img')
        img.setAttribute('alt', `Tweet: ${tweetUrl}`)
        setLocalSrc(img, localPath)
        anchor.appendChild(img)
        return anchor
      })

      // Readability で本文抽出（加工済み DOM を使う）
      ctx.logger.info('本文を抽出中...')
      const reader = new Readability(doc)
      const article = reader.parse()

      // HTML → Markdown 変換
      ctx.logger.info('Markdown に変換中...')
      const turndown = new TurndownService({
        headingStyle: 'atx',
        bulletListMarker: '-',
        codeBlockStyle: 'fenced',
      })
      // note.com のコードブロック: Readability が <pre> を <div data-name="preCode"> に変換するため
      // Turndown が code block として認識しない。カスタムルールで対応する。
      turndown.addRule('noteCodeBlock', {
        filter: (node) => node.nodeName === 'DIV' && node.getAttribute('data-name') === 'preCode',
        replacement: (_content, node) => {
          const text = (node as HTMLElement).textContent ?? ''
          return `\n\n\`\`\`\n${text}\n\`\`\`\n\n`
        },
      })
      // 取り消し線: <s> タグを ~~ 記法に変換
      turndown.addRule('strikethrough', {
        filter: ['s', 'del', 'strike' as keyof HTMLElementTagNameMap],
        replacement: (content) => `~~${content}~~`,
      })
      let content = article?.content ? turndown.turndown(article.content) : ''

      // Readability が絶対 URL 化したローカルパスを元に戻す
      for (const [resolved, local] of resolvedToLocal) {
        content = content.replaceAll(resolved, local)
      }

      // trailing whitespace を先に除去して空白行を \n\n に正規化
      content = content.split('\n').map((line) => line.trimEnd()).join('\n')

      // リスト記法直後の余分な空白を正規化: "-   " / "1.   " → "- " / "1. "
      content = content.replace(/^(\s*[-*+])\s{2,}/gm, '$1 ')
      content = content.replace(/^(\s*\d+\.)\s{2,}/gm, '$1 ')

      // 連続するリストアイテム間の余分な空白行を除去（loose list → tight list）
      // 3件以上連続する場合も全て処理できるよう do-while でループ
      let prev: string
      do {
        prev = content
        content = content
          .replace(/^([ \t]*[-*+] [^\n]*)\n\n(?=[ \t]*[-*+] )/gm, '$1\n')
          .replace(/^([ \t]*\d+\. [^\n]*)\n\n(?=[ \t]*\d+\. )/gm, '$1\n')
      } while (content !== prev)

      return {
        title: article?.title ?? title,
        content,
        metadata,
      }
    } finally {
      await browser.close()
    }
  },
}

export default noteHandler
