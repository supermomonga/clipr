import { getAllHandlers } from '../handlers/index.js'
import { writeConfigValue, getScopeLabel } from '../config/index.js'
import type { ConfigScope } from '../config/index.js'
import type { Handler, ConfigItem } from '../types.js'

function findConfigItem(handlers: Array<Handler & { scope: string }>, dotKey: string): { handler: Handler; item: ConfigItem } | undefined {
  const dotIndex = dotKey.indexOf('.')
  if (dotIndex === -1) return undefined

  const handlerName = dotKey.slice(0, dotIndex)
  const configKey = dotKey.slice(dotIndex + 1)

  const handler = handlers.find((h) => h.name === handlerName)
  if (!handler?.configSchema) return undefined

  const item = handler.configSchema.find((s) => s.key === configKey)
  if (!item) return undefined

  return { handler, item }
}

async function showConfigurableKeys(): Promise<void> {
  const handlers = await getAllHandlers()
  const handlersWithSchema = handlers.filter((h) => h.configSchema && h.configSchema.length > 0)

  if (handlersWithSchema.length === 0) {
    process.stdout.write('設定可能な項目はありません。\n')
    return
  }

  process.stdout.write('\nConfigurable keys:\n')

  for (const h of handlersWithSchema) {
    const prefix = h.envPrefix ? ` (envPrefix: ${h.envPrefix})` : ''
    process.stdout.write(`\n[${h.name}]${prefix}\n`)

    const maxKeyLen = Math.max(...h.configSchema!.map((s) => s.key.length))
    for (const item of h.configSchema!) {
      const tags: string[] = []
      if (item.required) tags.push('required')
      if (item.secret) tags.push('secret')
      const tagStr = tags.length > 0 ? ` [${tags.join(', ')}]` : ''
      process.stdout.write(`  ${item.key.padEnd(maxKeyLen + 2)}${item.description}${tagStr}\n`)
    }
  }

  process.stdout.write('\nUsage: clipr config set <handler>.<key> <value> [--scope <scope>]\n')
}

export async function configSet(key: string | undefined, value: string | undefined, options: { scope: string }): Promise<void> {
  if (!key) {
    await showConfigurableKeys()
    return
  }

  if (!value) {
    process.stderr.write('Error: 値を指定してください。\nUsage: clipr config set <handler>.<key> <value>\n')
    process.exit(1)
  }

  const scope = options.scope as ConfigScope
  const handlers = await getAllHandlers()
  const found = findConfigItem(handlers, key)

  if (!found) {
    const dotIndex = key.indexOf('.')
    if (dotIndex === -1) {
      process.stderr.write(`Error: キー形式が不正です。<handler>.<key> の形式で指定してください。\n`)
    } else {
      const handlerName = key.slice(0, dotIndex)
      const configKey = key.slice(dotIndex + 1)
      const handler = handlers.find((h) => h.name === handlerName)
      if (!handler) {
        process.stderr.write(`Error: ハンドラー '${handlerName}' が見つかりません。\n`)
      } else if (!handler.configSchema) {
        process.stderr.write(`Error: ハンドラー '${handlerName}' に設定スキーマが定義されていません。\n`)
      } else {
        process.stderr.write(`Error: ハンドラー '${handlerName}' に設定キー '${configKey}' は定義されていません。\n`)
        process.stderr.write(`設定可能なキー: ${handler.configSchema.map((s) => s.key).join(', ')}\n`)
      }
    }
    process.exit(1)
  }

  const handlerName = key.slice(0, key.indexOf('.'))
  const configKey = key.slice(key.indexOf('.') + 1)

  writeConfigValue(scope, handlerName, configKey, value)
  process.stdout.write(`Set ${key} in ${getScopeLabel(scope)}\n`)
}
