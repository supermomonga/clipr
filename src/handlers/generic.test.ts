import { describe, it, expect, mock, beforeEach, afterEach, afterAll } from 'bun:test'
import * as playwrightModule from 'playwright'
import * as jsdomModule from 'jsdom'
import * as readabilityModule from '@mozilla/readability'
import type { ClipContext, Logger, HandlerConfig } from '../types.js'

// mock.module は名前空間の束縛も書き換えるため、モック前にコピーを取っておく
const actualPlaywright = { ...playwrightModule }
const actualJsdom = { ...jsdomModule }
const actualReadability = { ...readabilityModule }

const noopLogger: Logger = { debug() {}, info() {}, warn() {}, error() {}, child() { return noopLogger } }
const noopConfig: HandlerConfig = { get() { return undefined } }

describe('generic handler', () => {
  describe('match()', () => {
    it('matches all URLs (returns true)', async () => {
      const genericHandler = (await import('./generic.js')).default
      expect(genericHandler.match('https://example.com')).toBe(true)
      expect(genericHandler.match('http://example.com/path')).toBe(true)
      expect(genericHandler.match('https://any-url.com/anything')).toBe(true)
    })
  })

  describe('fetch()', () => {
    // mock.module はプロセス全体に残るため、他のテストファイルに漏れないよう実モジュールへ戻す
    afterAll(() => {
      mock.module('playwright', () => actualPlaywright)
      mock.module('jsdom', () => actualJsdom)
      mock.module('@mozilla/readability', () => actualReadability)
    })

    it('fetches content using Playwright', async () => {
      const mockContent = '<html><body><article><h1>Test Title</h1><p>Test content</p></article></body></html>'
      const mockPageTitle = 'Test Page Title'

      const mockPage = {
        goto: mock(() => Promise.resolve()),
        content: mock(() => Promise.resolve(mockContent)),
        title: mock(() => Promise.resolve(mockPageTitle)),
      }

      const mockBrowser = {
        newPage: mock(() => Promise.resolve(mockPage)),
        close: mock(() => Promise.resolve()),
      }

      // モジュールをモック
      mock.module('playwright', () => ({
        chromium: {
          launch: mock(() => Promise.resolve(mockBrowser)),
        },
      }))

      mock.module('jsdom', () => ({
        JSDOM: mock(() => ({
          window: {
            document: {
              body: {
                textContent: 'Test content',
              },
            },
          },
        })),
      }))

      mock.module('@mozilla/readability', () => ({
        Readability: mock(() => ({
          parse: mock(() => ({
            title: 'Article Title',
            textContent: 'Article content',
          })),
        })),
      }))

      // Re-import after mocking
      const genericHandler = (await import('./generic.js')).default
      const ctx: ClipContext = { env: {}, logger: noopLogger, config: noopConfig }

      const result = await genericHandler.fetch('https://example.com', ctx)

      expect(mockPage.goto).toHaveBeenCalledWith('https://example.com', { waitUntil: 'networkidle' })
      expect(mockPage.content).toHaveBeenCalled()
      expect(mockBrowser.close).toHaveBeenCalled()

      expect(result).toHaveProperty('title')
      expect(result).toHaveProperty('content')
      expect(result).toHaveProperty('metadata')
    })
  })
})
