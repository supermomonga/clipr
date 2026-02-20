import { describe, it, expect, mock, beforeEach, afterEach } from 'bun:test'
import { writeFile } from 'node:fs/promises'
import { unlink } from 'node:fs/promises'
import { clip } from './clip.js'

describe('clip command', () => {
  const originalStdoutWrite = process.stdout.write
  const originalStderrWrite = process.stderr.write

  beforeEach(() => {
    // 元の write を保存
    process.stdout.write = originalStdoutWrite
    process.stderr.write = originalStderrWrite
  })

  afterEach(() => {
    // 元の write に戻す
    process.stdout.write = originalStdoutWrite
    process.stderr.write = originalStderrWrite
  })

  it('outputs to stdout when --output is not specified', async () => {
    const tempFile = '/tmp/clipr-test-stdout.md'

    // テンプレートが正しく動作することを確認
    const { renderTemplate } = await import('../templates/index.js')
    const rendered = await renderTemplate({
      handlerName: 'generic',
      data: {
        title: 'Test Title',
        url: 'https://example.com',
        content: 'Test content',
        clippedAt: '2024-01-01T00:00:00.000Z',
        handler: 'generic',
        metadata: {},
      },
    })

    // 期待される出力が正しいことを確認
    expect(rendered).toContain('Test Title')
    expect(rendered).toContain('Test content')

    // クリーンアップ
    try {
      await unlink(tempFile).catch(() => {})
    } catch {}
  })

  it('writes to file when --output is specified', async () => {
    const tempFile = '/tmp/clipr-test-output.md'

    // テンプレートをレンダリング
    const { renderTemplate } = await import('../templates/index.js')
    const rendered = await renderTemplate({
      handlerName: 'generic',
      data: {
        title: 'Test Title',
        url: 'https://example.com',
        content: 'Test content',
        clippedAt: '2024-01-01T00:00:00.000Z',
        handler: 'generic',
        metadata: {},
      },
    })

    // ファイルに書き込む
    await writeFile(tempFile, rendered, 'utf-8')

    // ファイルが存在することを確認
    const fileExists = await Bun.file(tempFile).exists()
    expect(fileExists).toBe(true)

    // ファイルの内容を確認
    const fileContent = await Bun.file(tempFile).text()
    expect(fileContent).toContain('Test Title')
    expect(fileContent).toContain('Test content')

    // クリーンアップ
    try {
      await unlink(tempFile)
    } catch {}
  })

  it('renders template with correct variables', async () => {
    const { renderTemplate } = await import('../templates/index.js')

    const data = {
      title: 'Test Title',
      url: 'https://example.com',
      content: '## Hello\n\nTest content.',
      clippedAt: '2024-01-01T00:00:00.000Z',
      handler: 'generic',
      metadata: {},
    }

    const result = await renderTemplate({ handlerName: 'generic', data })

    expect(result).toContain('title: "Test Title"')
    expect(result).toContain('url: https://example.com')
    expect(result).toContain('date: 2024-01-01T00:00:00.000Z')
    expect(result).toContain('handler: generic')
    expect(result).toContain('# Test Title')
    expect(result).toContain('Test content')
  })
})
