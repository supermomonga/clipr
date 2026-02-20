import { writeFile } from 'node:fs/promises'
import { selectHandler } from '../handlers/index.js'
import { renderTemplate } from '../templates/index.js'
import type { ClipContext } from '../types.js'

interface ClipOptions {
  template?: string
  output?: string
  attachments?: string
  verbose?: boolean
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

  if (options.output) {
    await writeFile(options.output, rendered, 'utf-8')
    if (options.verbose) {
      process.stderr.write(`[clipr] 保存先: ${options.output}\n`)
    }
  } else {
    process.stdout.write(rendered)
  }
}
