export interface Status {
  available: boolean
  reason?: string
}

export type LogLevel = 'debug' | 'info' | 'warn' | 'error'

export interface Logger {
  debug(message: string): void
  info(message: string): void
  warn(message: string): void
  error(message: string): void
  child(prefix: string): Logger
}

export interface ClipContext {
  env: Record<string, string | undefined>
  attachmentsDir?: string
  logger: Logger
}

export interface ClipData {
  title: string
  content: string
  metadata?: Record<string, unknown>
  /** ハンドラーが推奨するファイル名（拡張子なし）。--name 未指定時のデフォルトとして使われる */
  filename?: string
}

export interface Handler {
  name: string
  priority?: number
  status?: Status
  match(url: string): boolean
  fetch(url: string, ctx: ClipContext): Promise<ClipData>
}
