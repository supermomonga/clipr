import { describe, it, expect, beforeAll, afterAll } from 'bun:test'
import { mkdtempSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import noteHandler from './note.js'
import type { ClipContext, ClipData, Logger, HandlerConfig } from '../types.js'

const noopLogger: Logger = { debug() {}, info() {}, warn() {}, error() {}, child() { return noopLogger } }
const noopConfig: HandlerConfig = { get() { return undefined } }

const TEST_URL = 'https://note.com/preview/n0ec46c42e0ad?prev_access_key=e2137340b9e435046ae44f07d3fa885e'

describe('content post-processing', () => {
  const normalize = (content: string) => {
    let s = content
    s = s.split('\n').map((line) => line.trimEnd()).join('\n')
    s = s.replace(/^(\s*[-*+])\s{2,}/gm, '$1 ')
    s = s.replace(/^(\s*\d+\.)\s{2,}/gm, '$1 ')
    let prev: string
    do {
      prev = s
      s = s
        .replace(/^([ \t]*[-*+] [^\n]*)\n\n(?=[ \t]*[-*+] )/gm, '$1\n')
        .replace(/^([ \t]*\d+\. [^\n]*)\n\n(?=[ \t]*\d+\. )/gm, '$1\n')
    } while (s !== prev)
    return s
  }

  it('リスト記法直後の余分な空白を1つに正規化する', () => {
    expect(normalize('-   item')).toBe('- item')
    expect(normalize('*   item')).toBe('* item')
    expect(normalize('+   item')).toBe('+ item')
    expect(normalize('1.   item')).toBe('1. item')
    expect(normalize('10.   item')).toBe('10. item')
  })

  it('インデントされたネストリストも正規化する', () => {
    expect(normalize('    -   nested')).toBe('    - nested')
    expect(normalize('  1.   nested')).toBe('  1. nested')
  })

  it('通常の行はそのまま', () => {
    expect(normalize('- item')).toBe('- item')
    expect(normalize('1. item')).toBe('1. item')
    expect(normalize('normal text')).toBe('normal text')
  })

  it('行末の trailing whitespace を除去する', () => {
    expect(normalize('line1   \nline2  \nline3')).toBe('line1\nline2\nline3')
  })

  it('行頭のインデントは保持する', () => {
    expect(normalize('  indented   ')).toBe('  indented')
  })

  it('連続するリストアイテム間の空白行を除去する', () => {
    const input = '- item1\n\n- item2\n\n- item3'
    expect(normalize(input)).toBe('- item1\n- item2\n- item3')
  })

  it('Turndown が出力する \\n    \\n（空白付き空行）も除去する', () => {
    // Turndown は loose list を "-   item\n    \n-   item" と出力する
    const input = '-   item1\n    \n-   item2\n    \n-   item3'
    expect(normalize(input)).toBe('- item1\n- item2\n- item3')
  })

  it('番号付きリストの空白行も除去する', () => {
    const input = '1. item1\n\n2. item2\n\n3. item3'
    expect(normalize(input)).toBe('1. item1\n2. item2\n3. item3')
  })

  it('リストと段落の間の空白行は保持する', () => {
    const input = 'paragraph\n\n- item1\n\n- item2'
    expect(normalize(input)).toBe('paragraph\n\n- item1\n- item2')
  })
})

describe('noteHandler.match()', () => {
  it.each([
    'https://note.com/uki_profit/n/na31ed1225e20',
    'https://note.com/uki_profit',
    'https://note.com/',
    'https://note.com/preview/n0ec46c42e0ad?prev_access_key=e2137340b9e435046ae44f07d3fa885e',
  ])('マッチする: %s', (url) => {
    expect(noteHandler.match(url)).toBe(true)
  })

  it.each([
    'http://note.com/user/n/article',
    'https://www.note.com/user',
    'https://not-note.com/',
    'https://example.com/',
  ])('マッチしない: %s', (url) => {
    expect(noteHandler.match(url)).toBe(false)
  })
})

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
    // 出典元ありの引用には出典元テキストが含まれるべき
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
    // twitter-snap が利用可能な環境でのみ画像変換される
    // 変換された場合はローカル画像、失敗時は blockquote が残る
    const hasImage = result.content.match(/!\[.*Tweet.*\]\(.*x-post-.*\.png\)/)
    const hasBlockquote = result.content.includes('twitter.com/note_PR/status/')
    expect(hasImage || hasBlockquote).toBeTruthy()
  })

  it('添付ファイル（汎用）セクションが存在する', () => {
    // 現状では埋め込みコンテンツは処理されないが、セクションの存在を確認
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
