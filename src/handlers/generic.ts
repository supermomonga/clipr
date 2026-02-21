import type { Handler, ClipContext, ClipData } from '../types.js'

const genericHandler: Handler = {
  name: 'generic',

  match(_url: string): boolean {
    return true // フォールバックハンドラーなので常にtrue
  },

  async fetch(url: string, ctx: ClipContext): Promise<ClipData> {
    const { chromium } = await import('playwright')
    const { Readability } = await import('@mozilla/readability')
    const { JSDOM } = await import('jsdom')

    ctx.logger.info('ブラウザを起動中...')
    const browser = await chromium.launch({ headless: true })
    try {
      const page = await browser.newPage()
      ctx.logger.info('ページを読み込み中...')
      await page.goto(url, { waitUntil: 'networkidle' })
      const html = await page.content()
      const title = await page.title()

      const dom = new JSDOM(html, { url })
      const reader = new Readability(dom.window.document)
      ctx.logger.info('本文を抽出中...')
      const article = reader.parse()

      return {
        title: article?.title ?? title,
        content: article?.textContent ?? '',
        metadata: {},
      }
    } finally {
      await browser.close()
    }
  },
}

export default genericHandler
