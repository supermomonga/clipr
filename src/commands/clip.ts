import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createLogger } from '../logger.js'
import { selectHandler } from '../handlers/index.js'
import { renderTemplate } from '../templates/index.js'
import { createHandlerConfig } from '../config/index.js'
import type { ClipData, Logger, LogLevel } from '../types.js'

export interface ClipResult {
  /** レンダリング済み Markdown */
  content: string
  /** 拡張子なしファイル名 */
  filename: string
  /** 使用されたハンドラー名 */
  handlerName: string
  /** テンプレート適用前の生データ */
  clipData: ClipData
}

export interface ClipContentOptions {
  template?: string
  attachments?: string
  verbose?: boolean
  silent?: boolean
  logLevel?: string
  logger?: Logger
}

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

export async function clipContent(url: string, options?: ClipContentOptions): Promise<ClipResult> {
  const level = (options?.verbose ? 'debug' : (options?.logLevel ?? 'info')) as LogLevel
  const logger = options?.logger ?? createLogger({ level, silent: options?.silent ?? false })

  const baseCtx = {
    env: process.env as Record<string, string | undefined>,
    attachmentsDir: options?.attachments,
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
    templateName: options?.template,
    handlerName: handler.name,
    data: {
      ...clipData,
      url,
      clippedAt,
      handler: handler.name,
      metadata: clipData.metadata ?? {},
    },
  })

  const filename = clipData.filename ?? sanitizeFilename(clipData.title)

  return {
    content: rendered,
    filename,
    handlerName: handler.name,
    clipData,
  }
}

export async function clip(url: string, options: ClipOptions): Promise<void> {
  const level = (options.verbose ? 'debug' : (options.logLevel ?? 'info')) as LogLevel
  const logger = createLogger({ level, silent: options.silent ?? false })

  const result = await clipContent(url, {
    template: options.template,
    attachments: options.attachments,
    verbose: options.verbose,
    silent: options.silent,
    logLevel: options.logLevel,
    logger,
  })

  if (options.stdout) {
    process.stdout.write(result.content)
  } else {
    const filename = options.name ?? result.filename
    const dir = options.outputDir ?? '.'
    const filePath = join(dir, `${filename}.md`)
    await writeFile(filePath, result.content, 'utf-8')
    logger.info(`保存しました: ${filePath}`)
  }
}
