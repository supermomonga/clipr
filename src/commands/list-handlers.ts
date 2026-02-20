import { getAllHandlers } from '../handlers/index.js'

export async function listHandlers(): Promise<void> {
  const handlers = await getAllHandlers()

  const header = ['NAME', 'SCOPE', 'PRIORITY', 'STATUS', 'REASON']
  const rows = handlers.map((h) => {
    const status = h.status === undefined || h.status.available ? 'available' : 'unavailable'
    const reason = h.status?.reason ?? ''
    const priority = h.priority !== undefined ? String(h.priority) : '-'
    return [h.name, (h as { scope: string }).scope, priority, status, reason]
  })

  const allRows = [header, ...rows]
  const widths = header.map((_, i) => Math.max(...allRows.map((r) => r[i].length)))

  for (const row of allRows) {
    const line = row.map((cell, i) => cell.padEnd(widths[i])).join('  ')
    process.stdout.write(line.trimEnd() + '\n')
  }
}
