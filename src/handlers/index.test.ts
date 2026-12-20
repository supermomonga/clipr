import { describe, it, expect } from 'bun:test'
import { selectHandler } from './index.js'
import { createLogger } from '../logger.js'

const baseCtx = {
  env: process.env as Record<string, string | undefined>,
  logger: createLogger({ level: 'error' as const, silent: true }),
}

describe('selectHandler()', () => {
  it('x.com の URL は x-post ハンドラーを選択する', async () => {
    const handler = await selectHandler('https://x.com/user/status/123456789', baseCtx)
    expect(handler.name).toBe('x-post')
  })

  it('twitter.com の URL は x-post ハンドラーを選択する', async () => {
    const handler = await selectHandler('https://twitter.com/user/status/987654321', baseCtx)
    expect(handler.name).toBe('x-post')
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
