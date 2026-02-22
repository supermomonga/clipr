import { getAllHandlers } from '../handlers/index.js'
import { readConfigFile, maskValue, resolveConfigValue } from '../config/index.js'
import type { ConfigScope } from '../config/index.js'
import type { Handler, ConfigItem } from '../types.js'

function isSecret(handlers: Array<Handler & { scope: string }>, handlerName: string, key: string): boolean {
  const handler = handlers.find((h) => h.name === handlerName)
  if (!handler?.configSchema) return false
  const item = handler.configSchema.find((s) => s.key === key)
  return item?.secret ?? false
}

function formatValue(value: string, secret: boolean): string {
  return secret ? maskValue(value) : value
}

function listEnvScope(handlers: Array<Handler & { scope: string }>): void {
  process.stdout.write('--- env ---\n')
  let found = false
  for (const h of handlers) {
    if (!h.envPrefix || !h.configSchema) continue
    for (const item of h.configSchema) {
      const envKey = `CLIPR_${h.envPrefix}_${item.key.toUpperCase()}`
      const value = process.env[envKey]
      if (value !== undefined) {
        const displayValue = formatValue(value, item.secret ?? false)
        process.stdout.write(`${h.name}.${item.key} = "${displayValue}"\n`)
        found = true
      }
    }
  }
  if (!found) {
    process.stdout.write('(none)\n')
  }
}

function listFileScope(scope: ConfigScope, handlers: Array<Handler & { scope: string }>): void {
  const label = scope === 'local' ? `local (./.clipr/config.toml)` : `user (~/.config/clipr/config.toml)`
  process.stdout.write(`--- ${label} ---\n`)

  const data = readConfigFile(scope)
  let found = false
  for (const [section, entries] of Object.entries(data)) {
    for (const [key, value] of Object.entries(entries)) {
      const secret = isSecret(handlers, section, key)
      const displayValue = formatValue(String(value), secret)
      process.stdout.write(`${section}.${key} = "${displayValue}"\n`)
      found = true
    }
  }
  if (!found) {
    process.stdout.write('(none)\n')
  }
}

export async function configList(options: { scope?: string }): Promise<void> {
  const handlers = await getAllHandlers()

  if (options.scope) {
    const scope = options.scope as ConfigScope | 'env'
    if (scope === 'env') {
      listEnvScope(handlers)
    } else if (scope === 'local' || scope === 'user') {
      listFileScope(scope, handlers)
    } else {
      process.stderr.write(`Error: 不正なスコープ '${scope}'。env, local, user のいずれかを指定してください。\n`)
      process.exit(1)
    }
    return
  }

  // 全スコープをセクション別に表示
  listEnvScope(handlers)
  process.stdout.write('\n')
  listFileScope('local', handlers)
  process.stdout.write('\n')
  listFileScope('user', handlers)
}
