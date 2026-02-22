import { getAllHandlers } from '../handlers/index.js'
import { resolveConfigValue, maskValue } from '../config/index.js'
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

export async function configShow(key: string): Promise<void> {
  const handlers = await getAllHandlers()
  const found = findConfigItem(handlers, key)

  if (!found) {
    process.stderr.write(`Error: Unknown config key: ${key}\n`)
    process.exit(1)
  }

  const { handler, item } = found
  const configKey = key.slice(key.indexOf('.') + 1)
  const resolved = resolveConfigValue(handler.name, handler.envPrefix, configKey, handler.configSchema)

  if (!resolved) {
    process.stdout.write(`${key} = (not set)\n`)
    return
  }

  const displayValue = item.secret ? maskValue(resolved.value) : resolved.value
  process.stdout.write(`${key} = "${displayValue}" (source: ${resolved.source})\n`)
}
