import { readFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { homedir } from 'node:os'
import Handlebars from 'handlebars'
import type { ClipData } from '../types.js'

interface RenderOptions {
  templateName?: string
  handlerName: string
  data: ClipData & { url: string; clippedAt: string; handler: string }
}

async function readTemplateFile(path: string): Promise<string | null> {
  try {
    return await readFile(path, 'utf-8')
  } catch {
    return null
  }
}

export async function renderTemplate(opts: RenderOptions): Promise<string> {
  const { templateName, handlerName, data } = opts
  const localDir = resolve(process.cwd(), '.clipr', 'templates')
  const globalDir = resolve(homedir(), '.config', 'clipr', 'templates')

  let templateSource: string | null = null

  if (templateName) {
    // --template 指定時
    templateSource =
      (await readTemplateFile(join(localDir, `${templateName}.hbs`))) ??
      (await readTemplateFile(join(globalDir, `${templateName}.hbs`)))

    if (!templateSource) {
      throw new Error(`テンプレート "${templateName}" が見つかりません`)
    }
  } else {
    // --template 未指定: ハンドラー名でフォールバック
    templateSource =
      (await readTemplateFile(join(localDir, `${handlerName}.hbs`))) ??
      (await readTemplateFile(join(globalDir, `${handlerName}.hbs`)))

    if (!templateSource) {
      // ビルトインデフォルトテンプレート
      const builtinPath = new URL(`./defaults/${handlerName}.hbs`, import.meta.url)
      templateSource = await readTemplateFile(builtinPath.pathname)
    }

    if (!templateSource) {
      // genericテンプレートにフォールバック
      const genericPath = new URL('./defaults/generic.hbs', import.meta.url)
      templateSource = await readTemplateFile(genericPath.pathname)
    }

    if (!templateSource) {
      throw new Error('デフォルトテンプレートが見つかりません')
    }
  }

  const template = Handlebars.compile(templateSource)
  return template(data)
}
