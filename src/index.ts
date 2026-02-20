#!/usr/bin/env bun
import { Command } from 'commander'
import { clip } from './commands/clip.js'
import { listHandlers } from './commands/list-handlers.js'
import { listTemplates } from './commands/list-templates.js'

const program = new Command()

program
  .name('clipr')
  .description('URLを入力としてWebページの内容をMarkdown形式で出力するCLIツール')
  .version('0.1.0')

program
  .command('clip <url>')
  .description('URLの内容を取得してMarkdownとして出力する')
  .option('--template <name>', '使用するテンプレート名')
  .option('--output <path>', '出力先ファイルパス')
  .option('--attachments <dir>', '添付ファイルの保存先ディレクトリ', '_attachments')
  .option('--verbose', 'デバッグ情報をstderrに出力する')
  .action(async (url: string, options: { template?: string; output?: string; attachments: string; verbose?: boolean }) => {
    try {
      await clip(url, options)
    } catch (err) {
      process.stderr.write(`Error: ${(err as Error).message}\n`)
      process.exit(1)
    }
  })

program
  .command('list-handlers')
  .description('利用可能なハンドラー一覧を表示する')
  .action(async () => {
    try {
      await listHandlers()
    } catch (err) {
      process.stderr.write(`Error: ${(err as Error).message}\n`)
      process.exit(1)
    }
  })

program
  .command('list-templates')
  .description('利用可能なテンプレート一覧を表示する')
  .action(async () => {
    try {
      await listTemplates()
    } catch (err) {
      process.stderr.write(`Error: ${(err as Error).message}\n`)
      process.exit(1)
    }
  })

program.parse()
