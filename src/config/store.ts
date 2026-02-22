import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { homedir } from 'node:os'
import { parse, stringify } from 'smol-toml'

export type ConfigScope = 'local' | 'user'

function getConfigPath(scope: ConfigScope): string {
  if (scope === 'local') {
    return resolve(process.cwd(), '.clipr', 'config.toml')
  }
  return resolve(homedir(), '.config', 'clipr', 'config.toml')
}

export function readConfigFile(scope: ConfigScope): Record<string, Record<string, unknown>> {
  const path = getConfigPath(scope)
  try {
    const content = readFileSync(path, 'utf-8')
    const parsed = parse(content)
    const result: Record<string, Record<string, unknown>> = {}
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
        result[key] = value as Record<string, unknown>
      }
    }
    return result
  } catch {
    return {}
  }
}

export function writeConfigValue(scope: ConfigScope, section: string, key: string, value: string): void {
  const path = getConfigPath(scope)
  let data: Record<string, unknown> = {}
  try {
    const content = readFileSync(path, 'utf-8')
    data = parse(content)
  } catch {
    // ファイルが存在しない場合は空から開始
  }

  if (!data[section] || typeof data[section] !== 'object' || Array.isArray(data[section])) {
    data[section] = {}
  }
  ;(data[section] as Record<string, unknown>)[key] = value

  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, stringify(data), 'utf-8')
}

export function removeConfigValue(scope: ConfigScope, section: string, key: string): boolean {
  const path = getConfigPath(scope)
  let data: Record<string, unknown>
  try {
    const content = readFileSync(path, 'utf-8')
    data = parse(content)
  } catch {
    return false
  }

  const sectionData = data[section]
  if (!sectionData || typeof sectionData !== 'object' || Array.isArray(sectionData)) {
    return false
  }

  const record = sectionData as Record<string, unknown>
  if (!(key in record)) {
    return false
  }

  delete record[key]

  // セクションが空になったら削除
  if (Object.keys(record).length === 0) {
    delete data[section]
  }

  writeFileSync(path, stringify(data), 'utf-8')
  return true
}

export function getScopePath(scope: ConfigScope): string {
  return getConfigPath(scope)
}

export function getScopeLabel(scope: ConfigScope): string {
  const path = getConfigPath(scope)
  if (scope === 'local') {
    return `local (${path})`
  }
  return `user (${path})`
}
