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

export interface ConfigItem {
  key: string
  description: string
  required?: boolean
  secret?: boolean
  type?: 'string' | 'number' | 'boolean'
  default?: string | number | boolean
}

export interface HandlerConfig {
  get(key: string): string | undefined
}

export interface ClipContext {
  env: Record<string, string | undefined>
  attachmentsDir?: string
  logger: Logger
  config: HandlerConfig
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
  envPrefix?: string
  configSchema?: ConfigItem[]
  status?(ctx: ClipContext): Status
  match(url: string): boolean
  fetch(url: string, ctx: ClipContext): Promise<ClipData>
}
