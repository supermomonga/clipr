import type { Handler, ClipContext, ClipData } from '../types.js'

const genericHandler: Handler = {
  name: 'generic',

  match(_url: string): boolean {
    return true // フォールバックハンドラーなので常にtrue
  },

  async fetch(url: string, _ctx: ClipContext): Promise<ClipData> {
    const { chromium } = await import('playwright')
    const { Readability } = await import('@mozilla/readability')
    const { JSDOM } = await import('jsdom')

    const browser = await chromium.launch({ headless: true })
    try {
      const page = await browser.newPage()
      await page.goto(url, { waitUntil: 'networkidle' })
      const html = await page.content()
      const title = await page.title()

      const dom = new JSDOM(html, { url })
      const reader = new Readability(dom.window.document)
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
