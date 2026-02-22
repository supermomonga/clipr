import { getAllHandlers } from '../handlers/index.js'
import { removeConfigValue, getScopeLabel } from '../config/index.js'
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

export async function configRemove(key: string, options: { scope: string }): Promise<void> {
  const scope = options.scope as ConfigScope
  const handlers = await getAllHandlers()
  const found = findConfigItem(handlers, key)

  if (!found) {
    process.stderr.write(`Error: Unknown config key: ${key}\n`)
    process.exit(1)
  }

  const handlerName = key.slice(0, key.indexOf('.'))
  const configKey = key.slice(key.indexOf('.') + 1)

  const removed = removeConfigValue(scope, handlerName, configKey)
  if (removed) {
    process.stdout.write(`Removed ${key} from ${getScopeLabel(scope)}\n`)
  } else {
    process.stdout.write(`${key} is not set in ${getScopeLabel(scope)}\n`)
  }
}
