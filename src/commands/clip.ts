import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createLogger } from '../logger.js'
import { selectHandler } from '../handlers/index.js'
import { renderTemplate } from '../templates/index.js'
import { createHandlerConfig } from '../config/index.js'
import type { LogLevel } from '../types.js'

interface ClipOptions {
  template?: string
  name?: string
  outputDir?: string
  attachments: string
  stdout?: boolean
  verbose?: boolean
  silent?: boolean
  logLevel?: string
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
  const level = (options.verbose ? 'debug' : (options.logLevel ?? 'info')) as LogLevel
  const logger = createLogger({ level, silent: options.silent ?? false })

  const baseCtx = {
    env: process.env as Record<string, string | undefined>,
    attachmentsDir: options.attachments,
    logger,
  }

  logger.debug(`URL: ${url}`)

  const handler = await selectHandler(url, baseCtx)

  logger.debug(`ハンドラー: ${handler.name}`)

  const ctx = {
    ...baseCtx,
    logger: logger.child(handler.name),
    config: createHandlerConfig(handler.name, handler.envPrefix, handler.configSchema),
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

  if (options.stdout) {
    process.stdout.write(rendered)
  } else {
    const filename = options.name ?? clipData.filename ?? sanitizeFilename(clipData.title)
    const dir = options.outputDir ?? '.'
    const filePath = join(dir, `${filename}.md`)
    await writeFile(filePath, rendered, 'utf-8')
    logger.info(`保存しました: ${filePath}`)
  }
}
