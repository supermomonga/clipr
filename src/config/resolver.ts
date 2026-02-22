import type { HandlerConfig, ConfigItem } from '../types.js'
import { readConfigFile } from './store.js'

export type ConfigSource = 'env' | 'local' | 'user' | 'default'

export interface ResolvedValue {
  value: string
  source: ConfigSource
}

export function resolveConfigValue(
  handlerName: string,
  envPrefix: string | undefined,
  key: string,
  schema?: ConfigItem[],
): ResolvedValue | undefined {
  // 1. 環境変数を最優先
  if (envPrefix) {
    const envKey = `CLIPR_${envPrefix}_${key.toUpperCase()}`
    const envValue = process.env[envKey]
    if (envValue !== undefined) {
      return { value: envValue, source: 'env' }
    }
  }

  // 2. local スコープ
  const localData = readConfigFile('local')
  const localValue = localData[handlerName]?.[key]
  if (localValue !== undefined) {
    return { value: String(localValue), source: 'local' }
  }

  // 3. user スコープ
  const userData = readConfigFile('user')
  const userValue = userData[handlerName]?.[key]
  if (userValue !== undefined) {
    return { value: String(userValue), source: 'user' }
  }

  // 4. configSchema の default 値
  if (schema) {
    const item = schema.find((s) => s.key === key)
    if (item?.default !== undefined) {
      return { value: String(item.default), source: 'default' }
    }
  }

  return undefined
}

export function createHandlerConfig(
  handlerName: string,
  envPrefix?: string,
  schema?: ConfigItem[],
): HandlerConfig {
  return {
    get(key: string): string | undefined {
      return resolveConfigValue(handlerName, envPrefix, key, schema)?.value
    },
  }
}

export function maskValue(value: string): string {
  if (value.length <= 4) return '****'
  return value.slice(0, 4) + '****'
}
