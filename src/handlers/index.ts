import { readdir } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { homedir } from 'node:os'
import type { Handler } from '../types.js'
import xPostHandler from './x-post.js'
import xPostExperimentalHandler from './x-post-experimental.js'
import githubRepoHandler from './github-repo.js'
import noteHandler from './note.js'
import genericHandler from './generic.js'

const BUILTIN_HANDLERS: Handler[] = [xPostHandler, xPostExperimentalHandler, githubRepoHandler, noteHandler]

async function loadHandlersFromDir(dir: string): Promise<Handler[]> {
  try {
    const entries = await readdir(dir)
    const handlers: Handler[] = []
    for (const entry of entries) {
      if (!entry.match(/\.(ts|js)$/)) continue
      if (entry === 'default.ts' || entry === 'default.js') continue
      try {
        const mod = await import(join(dir, entry))
        if (mod.default && typeof mod.default === 'object') {
          handlers.push(mod.default as Handler)
        }
      } catch {
        // 読み込み失敗は無視
      }
    }
    return handlers
  } catch {
    return []
  }
}

async function loadDefaultHandlerFromDir(dir: string): Promise<Handler | null> {
  for (const filename of ['default.ts', 'default.js']) {
    try {
      const mod = await import(join(dir, filename))
      if (mod.default && typeof mod.default === 'object') {
        return mod.default as Handler
      }
    } catch {
      // 存在しない場合は無視
    }
  }
  return null
}

function sortByPriority(handlers: Handler[]): Handler[] {
  const withPriority = handlers.filter((h) => h.priority !== undefined)
  const withoutPriority = handlers.filter((h) => h.priority === undefined)
  withPriority.sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0))
  return [...withPriority, ...withoutPriority]
}

function isAvailable(handler: Handler): boolean {
  if (handler.status === undefined) return true
  return handler.status.available
}

export async function selectHandler(url: string): Promise<Handler> {
  const localDir = resolve(process.cwd(), '.clipr', 'handlers')
  const globalDir = resolve(homedir(), '.config', 'clipr', 'handlers')

  // 1. ローカルカスタムハンドラー
  const localHandlers = sortByPriority(await loadHandlersFromDir(localDir))
  for (const h of localHandlers) {
    if (isAvailable(h) && h.match(url)) return h
  }

  // 2. グローバルカスタムハンドラー
  const globalHandlers = sortByPriority(await loadHandlersFromDir(globalDir))
  for (const h of globalHandlers) {
    if (isAvailable(h) && h.match(url)) return h
  }

  // 3. ビルトインハンドラー
  for (const h of BUILTIN_HANDLERS) {
    if (isAvailable(h) && h.match(url)) return h
  }

  // 4. デフォルトフォールバック
  const localDefault = await loadDefaultHandlerFromDir(localDir)
  if (localDefault && isAvailable(localDefault)) return localDefault

  const globalDefault = await loadDefaultHandlerFromDir(globalDir)
  if (globalDefault && isAvailable(globalDefault)) return globalDefault

  return genericHandler
}

export async function getAllHandlers(): Promise<Array<Handler & { scope: string }>> {
  const localDir = resolve(process.cwd(), '.clipr', 'handlers')
  const globalDir = resolve(homedir(), '.config', 'clipr', 'handlers')

  const localHandlers = (await loadHandlersFromDir(localDir)).map((h) => ({ ...h, scope: 'local' }))
  const globalHandlers = (await loadHandlersFromDir(globalDir)).map((h) => ({ ...h, scope: 'global' }))
  const builtinHandlers = BUILTIN_HANDLERS.map((h) => ({ ...h, scope: 'builtin' }))
  const genericWithScope = { ...genericHandler, scope: 'builtin' }

  return [...localHandlers, ...globalHandlers, ...builtinHandlers, genericWithScope]
}
