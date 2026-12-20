import { describe, it, expect, mock, beforeEach, afterEach } from 'bun:test'

describe('list-handlers command', () => {
  const mockStdoutWrite = mock(() => true)

  beforeEach(() => {
    mockStdoutWrite.mockClear()
    process.stdout.write = mockStdoutWrite as unknown as typeof process.stdout.write
  })

  afterEach(() => {
    mockStdoutWrite.mockClear()
  })

  it('outputs header row with NAME, SCOPE, PRIORITY, STATUS, REASON', async () => {
    // import 文の前にモジュールをクリアしてから再度読み込む
    const { listHandlers } = await import('./list-handlers.js')
    await listHandlers()

    const calls = mockStdoutWrite.mock.calls as unknown as string[][]
    const firstCall = calls[0]?.[0]

    expect(firstCall).toContain('NAME')
    expect(firstCall).toContain('SCOPE')
    expect(firstCall).toContain('PRIORITY')
    expect(firstCall).toContain('STATUS')
    expect(firstCall).toContain('REASON')
  })

  it('displays builtin scope for builtin handlers', async () => {
    const { listHandlers } = await import('./list-handlers.js')
    await listHandlers()

    const calls = mockStdoutWrite.mock.calls as unknown as string[][]
    const output = calls.map((c) => c[0]).join('\n')

    expect(output).toContain('builtin')
  })

  it('displays "-" for handlers without priority', async () => {
    const { listHandlers } = await import('./list-handlers.js')
    await listHandlers()

    const calls = mockStdoutWrite.mock.calls as unknown as string[][]
    const output = calls.map((c) => c[0]).join('\n')

    expect(output).toContain('-')
  })

  it('displays available status for available handlers', async () => {
    const { listHandlers } = await import('./list-handlers.js')
    await listHandlers()

    const calls = mockStdoutWrite.mock.calls as unknown as string[][]
    const output = calls.map((c) => c[0]).join('\n')

    expect(output).toContain('available')
  })

  it('displays handler names in the list', async () => {
    const { listHandlers } = await import('./list-handlers.js')
    await listHandlers()

    const calls = mockStdoutWrite.mock.calls as unknown as string[][]
    const output = calls.map((c) => c[0]).join('\n')

    expect(output).toContain('generic')
    expect(output).toContain('github-repo')
    expect(output).toContain('x-post')
    expect(output).not.toContain('x-post-experimental')
  })
})
