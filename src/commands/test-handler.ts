import { testHandlerSelection } from '../handlers/index.js'
import { createLogger } from '../logger.js'

export async function testHandler(url: string): Promise<void> {
  const baseCtx = {
    env: process.env as Record<string, string | undefined>,
    logger: createLogger({ level: 'error' as const, silent: true }),
  }
  const results = await testHandlerSelection(url, baseCtx)

  process.stdout.write(`URL: ${url}\n\n`)

  const header = ['', 'NAME', 'SCOPE', 'PRIORITY', 'AVAILABLE', 'MATCH']
  const rows = results.map((r) => {
    const marker = r.selected ? '◀' : ' '
    const priority = r.priority !== undefined ? String(r.priority) : '-'

    let available: string
    if (r.available) {
      available = '✓'
    } else {
      available = r.reason ? `✗ (${r.reason})` : '✗'
    }

    let match: string
    if (r.isFallback) {
      match = '(fallback)'
    } else if (r.matched === null) {
      match = '-'
    } else {
      match = r.matched ? '✓' : '✗'
    }

    return [marker, r.name, r.scope, priority, available, match]
  })

  const allRows = [header, ...rows]
  const widths = header.map((_, i) => Math.max(...allRows.map((r) => r[i].length)))

  for (const row of allRows) {
    const line = row.map((cell, i) => cell.padEnd(widths[i])).join('  ')
    process.stdout.write(line.trimEnd() + '\n')
  }

  const selected = results.find((r) => r.selected)
  if (selected) {
    process.stdout.write(`\nResult: ${selected.name}\n`)
  }
}
