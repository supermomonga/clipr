import type { Logger, LogLevel } from './types.js'

const LOG_LEVELS: Record<LogLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
}

export function createLogger(options: { level: LogLevel; silent: boolean; prefix?: string }): Logger {
  const threshold = LOG_LEVELS[options.level]
  const tag = options.prefix ? `[clipr|${options.prefix}]` : '[clipr]'

  function log(level: LogLevel, message: string): void {
    if (options.silent) return
    if (LOG_LEVELS[level] < threshold) return
    process.stderr.write(`${tag} ${message}\n`)
  }

  return {
    debug: (message: string) => log('debug', message),
    info: (message: string) => log('info', message),
    warn: (message: string) => log('warn', message),
    error: (message: string) => log('error', message),
    child: (prefix: string) => createLogger({ ...options, prefix }),
  }
}
