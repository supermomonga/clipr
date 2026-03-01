import { describe, it, expect, beforeEach, afterEach } from 'bun:test'
import { selectHandler } from './index.js'
import { createLogger } from '../logger.js'

const OAUTH_ENV_KEYS = [
  'CLIPR_X_API_CONSUMER_KEY',
  'CLIPR_X_API_CONSUMER_SECRET',
  'CLIPR_X_API_ACCESS_TOKEN',
  'CLIPR_X_API_ACCESS_TOKEN_SECRET',
] as const

const X_EXP_ENV_KEY = 'CLIPR_X_EXP_API_ENSURE_UNOFFICIAL_API'

const baseCtx = {
  env: process.env as Record<string, string | undefined>,
  logger: createLogger({ level: 'error' as const, silent: true }),
}

describe('selectHandler()', () => {
  let savedApiToken: string | undefined
  let savedExpEnv: string | undefined
  const savedOAuth: Record<string, string | undefined> = {}

  beforeEach(() => {
    savedApiToken = process.env.CLIPR_X_API_BEARER_TOKEN
    savedExpEnv = process.env[X_EXP_ENV_KEY]
    for (const key of OAUTH_ENV_KEYS) {
      savedOAuth[key] = process.env[key]
    }
    // x-post を有効化するためにトークンを設定
    process.env.CLIPR_X_API_BEARER_TOKEN = 'test-token'
  })

  afterEach(() => {
    if (savedApiToken !== undefined) process.env.CLIPR_X_API_BEARER_TOKEN = savedApiToken
    else delete process.env.CLIPR_X_API_BEARER_TOKEN
    if (savedExpEnv !== undefined) process.env[X_EXP_ENV_KEY] = savedExpEnv
    else delete process.env[X_EXP_ENV_KEY]
    for (const key of OAUTH_ENV_KEYS) {
      if (savedOAuth[key] !== undefined) process.env[key] = savedOAuth[key]
      else delete process.env[key]
    }
  })

  it('x.com の URL は x-post ハンドラーを選択する（公式API利用可能時）', async () => {
    const handler = await selectHandler('https://x.com/user/status/123456789', baseCtx)
    expect(handler.name).toBe('x-post')
  })

  it('twitter.com の URL は x-post ハンドラーを選択する（公式API利用可能時）', async () => {
    const handler = await selectHandler('https://twitter.com/user/status/987654321', baseCtx)
    expect(handler.name).toBe('x-post')
  })

  it('x-post が利用不可の場合、x-post-experimental にフォールバックする', async () => {
    delete process.env.CLIPR_X_API_BEARER_TOKEN
    for (const key of OAUTH_ENV_KEYS) delete process.env[key]
    // x-post-experimental を有効化
    process.env[X_EXP_ENV_KEY] = 'true'
    const handler = await selectHandler('https://x.com/user/status/123456789', baseCtx)
    expect(handler.name).toBe('x-post-experimental')
  })

  it('note.com の URL は note ハンドラーを選択する', async () => {
    const handler = await selectHandler('https://note.com/user/n/article123', baseCtx)
    expect(handler.name).toBe('note')
  })

  it('GitHub リポジトリ URL は github-repo ハンドラーを選択する', async () => {
    const handler = await selectHandler('https://github.com/user/repo', baseCtx)
    expect(handler.name).toBe('github-repo')
  })

  it('未知の URL は generic ハンドラーを選択する', async () => {
    const handler = await selectHandler('https://example.com/some/page', baseCtx)
    expect(handler.name).toBe('generic')
  })
})
