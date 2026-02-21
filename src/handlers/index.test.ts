import { describe, it, expect, beforeEach, afterEach } from 'bun:test'
import { selectHandler } from './index.js'

describe('selectHandler()', () => {
  let savedApiToken: string | undefined

  beforeEach(() => {
    savedApiToken = process.env.CLIPR_X_API_BEARER_TOKEN
    // x-post を有効化するためにトークンを設定
    process.env.CLIPR_X_API_BEARER_TOKEN = 'test-token'
  })

  afterEach(() => {
    if (savedApiToken !== undefined) process.env.CLIPR_X_API_BEARER_TOKEN = savedApiToken
    else delete process.env.CLIPR_X_API_BEARER_TOKEN
  })

  it('x.com の URL は x-post ハンドラーを選択する（公式API利用可能時）', async () => {
    const handler = await selectHandler('https://x.com/user/status/123456789')
    expect(handler.name).toBe('x-post')
  })

  it('twitter.com の URL は x-post ハンドラーを選択する（公式API利用可能時）', async () => {
    const handler = await selectHandler('https://twitter.com/user/status/987654321')
    expect(handler.name).toBe('x-post')
  })

  it('x-post が利用不可の場合、x-post-experimental にフォールバックする', async () => {
    delete process.env.CLIPR_X_API_BEARER_TOKEN
    const handler = await selectHandler('https://x.com/user/status/123456789')
    expect(handler.name).toBe('x-post-experimental')
  })

  it('note.com の URL は note ハンドラーを選択する', async () => {
    const handler = await selectHandler('https://note.com/user/n/article123')
    expect(handler.name).toBe('note')
  })

  it('GitHub リポジトリ URL は github-repo ハンドラーを選択する', async () => {
    const handler = await selectHandler('https://github.com/user/repo')
    expect(handler.name).toBe('github-repo')
  })

  it('未知の URL は generic ハンドラーを選択する', async () => {
    const handler = await selectHandler('https://example.com/some/page')
    expect(handler.name).toBe('generic')
  })
})
