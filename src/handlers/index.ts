import { readdir } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { homedir } from 'node:os'
import type { Handler, ClipContext } from '../types.js'
import { createHandlerConfig } from '../config/index.js'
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

function createContextForHandler(handler: Handler, baseCtx: Omit<ClipContext, 'config'>): ClipContext {
  return {
    ...baseCtx,
    config: createHandlerConfig(handler.name, handler.envPrefix, handler.configSchema),
  }
}

function isAvailable(handler: Handler, baseCtx: Omit<ClipContext, 'config'>): boolean {
  if (!handler.status) return true
  const ctx = createContextForHandler(handler, baseCtx)
  return handler.status(ctx).available
}

function getStatus(handler: Handler, baseCtx: Omit<ClipContext, 'config'>) {
  if (!handler.status) return undefined
  const ctx = createContextForHandler(handler, baseCtx)
  return handler.status(ctx)
}

export async function selectHandler(url: string, baseCtx: Omit<ClipContext, 'config'>): Promise<Handler> {
  const localDir = resolve(process.cwd(), '.clipr', 'handlers')
  const globalDir = resolve(homedir(), '.config', 'clipr', 'handlers')

  // 1. ローカルカスタムハンドラー
  const localHandlers = sortByPriority(await loadHandlersFromDir(localDir))
  for (const h of localHandlers) {
    if (isAvailable(h, baseCtx) && h.match(url)) return h
  }

  // 2. グローバルカスタムハンドラー
  const globalHandlers = sortByPriority(await loadHandlersFromDir(globalDir))
  for (const h of globalHandlers) {
    if (isAvailable(h, baseCtx) && h.match(url)) return h
  }

  // 3. ビルトインハンドラー
  for (const h of BUILTIN_HANDLERS) {
    if (isAvailable(h, baseCtx) && h.match(url)) return h
  }

  // 4. デフォルトフォールバック
  const localDefault = await loadDefaultHandlerFromDir(localDir)
  if (localDefault && isAvailable(localDefault, baseCtx)) return localDefault

  const globalDefault = await loadDefaultHandlerFromDir(globalDir)
  if (globalDefault && isAvailable(globalDefault, baseCtx)) return globalDefault

  return genericHandler
}

export interface HandlerTestResult {
  name: string
  scope: string
  priority?: number
  available: boolean
  reason?: string
  matched: boolean | null // null = チェックされなかった（unavailable or fallback）
  selected: boolean
  isFallback: boolean
}

export async function testHandlerSelection(url: string, baseCtx: Omit<ClipContext, 'config'>): Promise<HandlerTestResult[]> {
  const localDir = resolve(process.cwd(), '.clipr', 'handlers')
  const globalDir = resolve(homedir(), '.config', 'clipr', 'handlers')

  const results: HandlerTestResult[] = []
  let selectedFound = false

  function testGroup(handlers: Handler[], scope: string) {
    for (const h of handlers) {
      const available = isAvailable(h, baseCtx)
      const status = getStatus(h, baseCtx)
      const matched = available ? h.match(url) : null
      const selected = !selectedFound && available && matched === true
      if (selected) selectedFound = true
      results.push({
        name: h.name,
        scope,
        priority: h.priority,
        available,
        reason: status?.reason,
        matched,
        selected,
        isFallback: false,
      })
    }
  }

  // 1. ローカルカスタムハンドラー
  testGroup(sortByPriority(await loadHandlersFromDir(localDir)), 'local')

  // 2. グローバルカスタムハンドラー
  testGroup(sortByPriority(await loadHandlersFromDir(globalDir)), 'global')

  // 3. ビルトインハンドラー
  testGroup(BUILTIN_HANDLERS, 'builtin')

  // 4. デフォルトフォールバック
  const localDefault = await loadDefaultHandlerFromDir(localDir)
  if (localDefault) {
    const available = isAvailable(localDefault, baseCtx)
    const status = getStatus(localDefault, baseCtx)
    const selected = !selectedFound && available
    if (selected) selectedFound = true
    results.push({
      name: localDefault.name,
      scope: 'local',
      priority: localDefault.priority,
      available,
      reason: status?.reason,
      matched: null,
      selected,
      isFallback: true,
    })
  }

  const globalDefault = await loadDefaultHandlerFromDir(globalDir)
  if (globalDefault) {
    const available = isAvailable(globalDefault, baseCtx)
    const status = getStatus(globalDefault, baseCtx)
    const selected = !selectedFound && available
    if (selected) selectedFound = true
    results.push({
      name: globalDefault.name,
      scope: 'global',
      priority: globalDefault.priority,
      available,
      reason: status?.reason,
      matched: null,
      selected,
      isFallback: true,
    })
  }

  // generic フォールバック（常に表示）
  results.push({
    name: genericHandler.name,
    scope: 'builtin',
    priority: genericHandler.priority,
    available: true,
    reason: undefined,
    matched: null,
    selected: !selectedFound,
    isFallback: true,
  })

  return results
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
