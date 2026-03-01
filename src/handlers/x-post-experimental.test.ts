import { describe, it, expect } from 'bun:test'
import type { Logger } from '../types.js'
import { createHandlerConfig } from '../config/index.js'
import xPostExperimentalHandler from './x-post-experimental.js'

const noopLogger: Logger = { debug() {}, info() {}, warn() {}, error() {}, child() { return noopLogger } }
const config = createHandlerConfig('x-post-experimental', 'X_EXP_API', xPostExperimentalHandler.configSchema)
const ctx = { env: {}, logger: noopLogger, config }

describe('xPostExperimentalHandler.match()', () => {
  it.each([
    'https://x.com/user/status/123456789',
    'https://twitter.com/user/status/123456789',
    'https://x.com/user/status/123456789?s=20',
  ])('マッチする: %s', (url) => {
    expect(xPostExperimentalHandler.match(url)).toBe(true)
  })

  it.each([
    'https://x.com/user',
    'https://x.com/',
    'https://twitter.com/user',
    'https://example.com/user/status/123',
  ])('マッチしない: %s', (url) => {
    expect(xPostExperimentalHandler.match(url)).toBe(false)
  })
})

describe('xPostExperimentalHandler.status', () => {
  it('ensure_unofficial_api 未設定では available: false', () => {
    expect(xPostExperimentalHandler.status!(ctx).available).toBe(false)
  })

  it('ensure_unofficial_api=true で available: true', () => {
    const envKey = 'CLIPR_X_EXP_API_ENSURE_UNOFFICIAL_API'
    process.env[envKey] = 'true'
    try {
      const enabledConfig = createHandlerConfig('x-post-experimental', 'X_EXP_API', xPostExperimentalHandler.configSchema)
      const enabledCtx = { env: {}, logger: noopLogger, config: enabledConfig }
      expect(xPostExperimentalHandler.status!(enabledCtx).available).toBe(true)
    } finally {
      delete process.env[envKey]
    }
  })
})
