import { getAllHandlers } from '../handlers/index.js'
import { createHandlerConfig } from '../config/index.js'
import { createLogger } from '../logger.js'

export async function listHandlers(): Promise<void> {
  const handlers = await getAllHandlers()
  const baseCtx = {
    env: process.env as Record<string, string | undefined>,
    logger: createLogger({ level: 'error' as const, silent: true }),
  }

  const header = ['NAME', 'SCOPE', 'PRIORITY', 'STATUS', 'REASON']
  const rows = handlers.map((h) => {
    const ctx = {
      ...baseCtx,
      config: createHandlerConfig(h.name, h.envPrefix, h.configSchema),
    }
    const status = h.status ? h.status(ctx) : undefined
    const statusStr = status === undefined || status.available ? 'available' : 'unavailable'
    const reason = status?.reason ?? ''
    const priority = h.priority !== undefined ? String(h.priority) : '-'
    return [h.name, (h as { scope: string }).scope, priority, statusStr, reason]
  })

  const allRows = [header, ...rows]
  const widths = header.map((_, i) => Math.max(...allRows.map((r) => r[i].length)))

  for (const row of allRows) {
    const line = row.map((cell, i) => cell.padEnd(widths[i])).join('  ')
    process.stdout.write(line.trimEnd() + '\n')
  }
}
