import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { selectHandler } from '../handlers/index.js'
import { renderTemplate } from '../templates/index.js'
import type { ClipContext } from '../types.js'

interface ClipOptions {
  template?: string
  name?: string
  outputDir?: string
  attachments: string
  verbose?: boolean
}

function sanitizeFilename(title: string): string {
  return title
    .trim()
    .replace(/[\\/:"*?<>|]/g, '')
    .replace(/\s+/g, '-')
    .slice(0, 200)
    || 'untitled'
}

export async function clip(url: string, options: ClipOptions): Promise<void> {
  const ctx: ClipContext = {
    env: process.env as Record<string, string | undefined>,
    attachmentsDir: options.attachments,
  }

  if (options.verbose) {
    process.stderr.write(`[clipr] URL: ${url}\n`)
  }

  const handler = await selectHandler(url)

  if (options.verbose) {
    process.stderr.write(`[clipr] ハンドラー: ${handler.name}\n`)
  }

  const clipData = await handler.fetch(url, ctx)
  const clippedAt = new Date().toISOString()

  const rendered = await renderTemplate({
    templateName: options.template,
    handlerName: handler.name,
    data: {
      ...clipData,
      url,
      clippedAt,
      handler: handler.name,
      metadata: clipData.metadata ?? {},
    },
  })

  const fileMode = options.name !== undefined || options.outputDir !== undefined
  if (fileMode) {
    const filename = options.name ?? clipData.filename ?? sanitizeFilename(clipData.title)
    const dir = options.outputDir ?? '.'
    const filePath = join(dir, `${filename}.md`)
    await writeFile(filePath, rendered, 'utf-8')
    if (options.verbose) {
      process.stderr.write(`[clipr] 保存先: ${filePath}\n`)
    }
  } else {
    process.stdout.write(rendered)
  }
}
