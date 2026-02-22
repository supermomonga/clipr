#!/usr/bin/env bun
import { Command } from 'commander'
import { clip } from './commands/clip.js'
import { listHandlers } from './commands/list-handlers.js'
import { listTemplates } from './commands/list-templates.js'
import { testHandler } from './commands/test-handler.js'
import { configSet } from './commands/config-set.js'
import { configShow } from './commands/config-show.js'
import { configList } from './commands/config-list.js'
import { configRemove } from './commands/config-remove.js'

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

// config グループ
const config = program
  .command('config')
  .description('設定値の管理')

config
  .command('set')
  .argument('[key]', '設定キー（<handler>.<key> 形式）')
  .argument('[value]', '設定する値')
  .option('--scope <scope>', '設定のスコープ (local, user)', 'user')
  .description('設定値を設定する。引数なしで設定可能な項目を一覧表示')
  .action(async (key: string | undefined, value: string | undefined, options: { scope: string }) => {
    try {
      await configSet(key, value, options)
    } catch (err) {
      process.stderr.write(`Error: ${(err as Error).message}\n`)
      process.exit(1)
    }
  })

config
  .command('show')
  .argument('<key>', '表示する設定キー（<handler>.<key> 形式）')
  .description('指定した設定キーの解決済みの値を表示する')
  .action(async (key: string) => {
    try {
      await configShow(key)
    } catch (err) {
      process.stderr.write(`Error: ${(err as Error).message}\n`)
      process.exit(1)
    }
  })

config
  .command('list')
  .option('--scope <scope>', '表示するスコープ (env, local, user)')
  .description('設定値の一覧を表示する')
  .action(async (options: { scope?: string }) => {
    try {
      await configList(options)
    } catch (err) {
      process.stderr.write(`Error: ${(err as Error).message}\n`)
      process.exit(1)
    }
  })

config
  .command('remove')
  .argument('<key>', '削除する設定キー（<handler>.<key> 形式）')
  .option('--scope <scope>', '設定のスコープ (local, user)', 'user')
  .description('設定値を削除する')
  .action(async (key: string, options: { scope: string }) => {
    try {
      await configRemove(key, options)
    } catch (err) {
      process.stderr.write(`Error: ${(err as Error).message}\n`)
      process.exit(1)
    }
  })

program.parse()
