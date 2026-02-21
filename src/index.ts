#!/usr/bin/env bun
import { Command } from 'commander'
import { clip } from './commands/clip.js'
import { listHandlers } from './commands/list-handlers.js'
import { listTemplates } from './commands/list-templates.js'
import { testHandler } from './commands/test-handler.js'

const program = new Command()

program
  .name('clipr')
  .description('URLを入力としてWebページの内容をMarkdown形式で出力するCLIツール')
  .version('0.1.0')

program
  .command('clip <url>')
  .description('URLの内容を取得してMarkdownとして出力する')
  .option('--template <name>', '使用するテンプレート名')
  .option('--name <name>', '出力ファイル名（拡張子なし）。指定時はファイルに保存。未指定時はハンドラーが決定')
  .option('--output-dir <dir>', 'ファイル保存先ディレクトリ。未指定時はカレントディレクトリ')
  .option('--attachments <dir>', '添付ファイルの保存先ディレクトリ', '_attachments')
  .option('--stdout', 'ファイル保存せずstdoutに出力する')
  .option('--verbose', 'デバッグ情報をstderrに出力する')
  .option('--silent', 'ログ出力を全て抑制する')
  .option('--log-level <level>', 'ログレベル (debug, info, warn, error)', 'info')
  .action(async (url: string, options: { template?: string; name?: string; outputDir?: string; attachments: string; stdout?: boolean; verbose?: boolean; silent?: boolean; logLevel: string }) => {
    try {
      await clip(url, options)
    } catch (err) {
      process.stderr.write(`Error: ${(err as Error).message}\n`)
      process.exit(1)
    }
  })

// handler グループ
const handler = program
  .command('handler')
  .description('ハンドラー関連のコマンド')

handler
  .command('list')
  .description('利用可能なハンドラー一覧を表示する')
  .action(async () => {
    try {
      await listHandlers()
    } catch (err) {
      process.stderr.write(`Error: ${(err as Error).message}\n`)
      process.exit(1)
    }
  })

handler
  .command('test')
  .argument('<url>', 'テストするURL')
  .description('指定URLに対するハンドラー選択プロセスを表示する')
  .action(async (url: string) => {
    try {
      await testHandler(url)
    } catch (err) {
      process.stderr.write(`Error: ${(err as Error).message}\n`)
      process.exit(1)
    }
  })

// template グループ
const template = program
  .command('template')
  .description('テンプレート関連のコマンド')

template
  .command('list')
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
