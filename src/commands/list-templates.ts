import { readdir } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)

async function listTemplatesFromDir(dir: string, scope: string): Promise<void> {
  try {
    const entries = await readdir(dir)
    for (const entry of entries) {
      if (!entry.endsWith('.hbs')) continue
      const name = entry.replace(/\.hbs$/, '')
      process.stdout.write(`${name.padEnd(30)}  ${scope}\n`)
    }
  } catch {
    // ディレクトリが存在しない場合は無視
  }
}

export async function listTemplates(): Promise<void> {
  const localDir = resolve(process.cwd(), '.clipr', 'templates')
  const globalDir = resolve(homedir(), '.config', 'clipr', 'templates')
  const builtinDir = resolve(__dirname, '..', 'templates', 'defaults')

  process.stdout.write('NAME                            SCOPE\n')

  await listTemplatesFromDir(localDir, 'local')
  await listTemplatesFromDir(globalDir, 'global')
  await listTemplatesFromDir(builtinDir, 'builtin')
}
