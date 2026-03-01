import { describe, it, expect, beforeAll, afterAll } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import noteHandler from './note.js'
import type { ClipContext, ClipData, Logger, HandlerConfig } from '../types.js'

const noopLogger: Logger = { debug() {}, info() {}, warn() {}, error() {}, child() { return noopLogger } }
const noopConfig: HandlerConfig = { get() { return undefined } }

const TEST_URL = 'https://note.com/preview/n0ec46c42e0ad?prev_access_key=e2137340b9e435046ae44f07d3fa885e'

describe('noteHandler.fetch() - テスト記事', () => {
  const tmpDir = mkdtempSync(join(tmpdir(), 'clipr-note-test-'))
  const attachmentsDir = join(tmpDir, '_attachments')
  let result: ClipData

  beforeAll(async () => {
    const ctx: ClipContext = { env: {}, attachmentsDir, logger: noopLogger, config: noopConfig }
    result = await noteHandler.fetch(TEST_URL, ctx)
  }, 180000)

  afterAll(() => {
    rmSync(tmpDir, { recursive: true, force: true })
  })

  it('タイトルが正しく抽出される', () => {
    expect(result.title).toContain('Markdownパーサー動作確認記事')
  })

  it('見出し（大）が H2 に変換される', () => {
    expect(result.content).toContain('## 見出し（大）のテスト')
  })

  it('見出し（小）が H3 に変換される', () => {
    expect(result.content).toContain('### 見出し（小）のテスト')
  })

  it('太字が正しく変換される', () => {
    expect(result.content).toContain('**太字（ボールド）**')
  })

  it('リンクが正しく変換される', () => {
    expect(result.content).toContain('[noteの公式サイト](https://note.com/)')
  })

  it('箇条書きリストが正しく変換される', () => {
    expect(result.content).toContain('- リスト項目1：りんご')
    expect(result.content).toContain('- リスト項目2：みかん')
    expect(result.content).toContain('- リスト項目3：ぶどう')
  })

  it('番号付きリストが正しく変換される', () => {
    expect(result.content).toContain('1. 最初のステップ')
    expect(result.content).toContain('2. 次のステップ')
    expect(result.content).toContain('3. 最後のステップ')
  })

  it('引用ブロックが正しく変換される', () => {
    expect(result.content).toContain('> これは引用ブロックのテストです')
  })

  it('引用（出典元あり）が出典元テキストを含む', () => {
    expect(result.content).toContain('これは出典元を示すテキストです')
  })

  it('取り消し線が正しく変換される', () => {
    expect(result.content).toContain('~~この部分には取り消し線が適用されています~~')
  })

  it('コードブロックが正しく変換される', () => {
    expect(result.content).toContain('```')
    expect(result.content).toContain('function hello()')
    expect(result.content).toContain('console.log("Hello, World!")')
  })

  it('区切り線が正しく変換される', () => {
    expect(result.content).toContain('* * *')
  })

  it('画像がダウンロードされローカルパスに変換される', () => {
    expect(result.content).toMatch(/!\[.*\]\(.*note-article-.*\)/)
  })

  it('アイキャッチ画像がダウンロードされる', () => {
    const files = Bun.spawnSync(['sh', '-c', `ls ${attachmentsDir}/note-eyecatch.*`]).stdout.toString()
    expect(files).toMatch(/note-eyecatch\./)
  })

  it('YouTube 埋め込みがサムネイル画像＋リンクに変換される', () => {
    expect(result.content).toContain('https://www.youtube.com/watch?v=dQw4w9WgXcQ')
    expect(result.content).toMatch(/!\[.*\]\(.*youtube-thumb-dQw4w9WgXcQ.*\)/)
  })

  it('X（Twitter）埋め込みが画像＋リンクに変換される', () => {
    const hasImage = result.content.match(/!\[.*Tweet.*\]\(.*x-post-.*\.png\)/)
    const hasBlockquote = result.content.includes('twitter.com/note_PR/status/')
    expect(hasImage || hasBlockquote).toBeTruthy()
  })

  it('添付ファイル（汎用）セクションが存在する', () => {
    expect(result.content).toContain('添付ファイル（汎用）の埋め込みテスト')
  })

  it('添付ファイル（音声）セクションが存在する', () => {
    expect(result.content).toContain('添付ファイル（音声）の埋め込みテスト')
    expect(result.content).toContain('カバー画像なし・ダウンロード不許可')
    expect(result.content).toContain('カバー画像なし・ダウンロード許可')
    expect(result.content).toContain('カバー画像ありの設定ファイル')
    expect(result.content).toContain('ファイル作者名設定あり')
  })

  it('汎用URL埋め込みセクションが存在する', () => {
    expect(result.content).toContain('汎用URLの埋め込みテスト')
  })

  it('目次セクションが存在する', () => {
    expect(result.content).toContain('目次のテスト')
  })

  it('有料エリアのテキストが抽出される', () => {
    expect(result.content).toContain('この下からは記事の有料部分です')
    expect(result.content).toContain('ここは有料部分のテキストです')
  })
})
