# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## プロジェクト概要

`clipr` は URL を入力として Web ページの内容を Markdown 形式で出力する Web Clipper CLI ツール。Bun（TypeScript）で実装し、シングルバイナリとして配布する。

仕様書: `docs/specification.md`

## ランタイム

- **Bun**（`mise.toml` で管理）
- `mise use bun@latest` でセットアップ

## コマンド

```sh
# 開発・実行
bun run src/index.ts clip <url>
bun run src/index.ts handler list
bun run src/index.ts handler test <url>
bun run src/index.ts template list

# ビルド（シングルバイナリ生成）
bun build --compile --target=bun src/index.ts --outfile clipr

# テスト
bun test

# 型チェック
bun tsc --noEmit
```

## アーキテクチャ

```
src/
├── index.ts              # CLI エントリーポイント（Commander.js）
├── types.ts              # 共通型定義（Handler, ClipData, ClipContext）
├── commands/
│   ├── clip.ts           # clip サブコマンド（メイン機能）
│   ├── list-handlers.ts  # handler list サブコマンド
│   ├── test-handler.ts   # handler test サブコマンド
│   └── list-templates.ts # template list サブコマンド
├── handlers/
│   ├── index.ts          # ハンドラー探索・選択ロジック
│   ├── generic.ts        # 汎用ハンドラー（Playwright + Readability）
│   ├── x-tweet.ts        # X（Twitter）ハンドラー
│   └── github-repo.ts    # GitHub リポジトリハンドラー
└── templates/
    ├── index.ts          # テンプレート探索・レンダリングロジック
    └── defaults/         # 各ハンドラーのデフォルトテンプレート（.hbs）
```

## 主要な依存ライブラリ

| ライブラリ | 用途 |
|---|---|
| `commander` | CLI フレームワーク |
| `playwright` | ヘッドレスブラウザ（汎用ハンドラー） |
| `@mozilla/readability` | 本文抽出（汎用ハンドラー） |
| `handlebars` | テンプレートエンジン（`.hbs`） |

## ハンドラーシステム

ハンドラーは以下の優先順位で選択される（スコープ間の順序は固定、スコープ内は `priority` 値で制御）：

1. ローカルカスタム（`./.clipr/handlers/`）
2. グローバルカスタム（`~/.config/clipr/handlers/`）
3. ビルトイン（`x-tweet`, `github-repo`）
4. デフォルトフォールバック（`default.ts` → 組み込み `generic`）

`status.available === false` のハンドラーは選択候補から除外される。専用ハンドラーの失敗時はフォールバックせず exit code 1 で終了する。

### カスタムハンドラーのインターフェース

```typescript
import type { ClipContext, ClipData, Handler } from '@supermomonga/clipr'

export default {
  name: 'my-handler',
  priority: 10,
  get status() { return { available: !!process.env.MY_TOKEN } },
  match(url: string): boolean { return url.startsWith('https://example.com/') },
  async fetch(url: string, ctx: ClipContext): Promise<ClipData> {
    return { title: '...', content: '...', metadata: {} }
  },
} satisfies Handler
```

## テンプレートシステム

Handlebars（`.hbs`）を使用。テンプレート変数：`title`, `url`, `content`, `clippedAt`, `handler`, `metadata`。

テンプレート探索順（`--template <name>` 指定時）：
1. `./.clipr/templates/<name>.hbs`
2. `~/.config/clipr/templates/<name>.hbs`
3. 見つからなければエラー

未指定時はハンドラー名でフォールバック → ハンドラー内蔵のデフォルトテンプレート。

## 環境変数

| 変数 | 用途 | 必須 |
|---|---|---|
| `CLIPR_X_API_BEARER_TOKEN` | X API v2 Bearer Token | `x-post` ハンドラー（OAuth 未設定時に必須） |
| `CLIPR_X_API_CONSUMER_KEY` | OAuth 1.0a Consumer Key | `x-post` ハンドラー（OAuth 使用時に必須） |
| `CLIPR_X_API_CONSUMER_SECRET` | OAuth 1.0a Consumer Secret | `x-post` ハンドラー（OAuth 使用時に必須） |
| `CLIPR_X_API_ACCESS_TOKEN` | OAuth 1.0a Access Token | `x-post` ハンドラー（OAuth 使用時に必須） |
| `CLIPR_X_API_ACCESS_TOKEN_SECRET` | OAuth 1.0a Access Token Secret | `x-post` ハンドラー（OAuth 使用時に必須） |
| `CLIPR_GITHUB_TOKEN` | GitHub PAT | `github-repo` ハンドラーで任意（レートリミット緩和） |

認証方式の優先順位: OAuth 1.0a 環境変数が4つ全てセットされていれば OAuth 1.0a を使用、なければ Bearer Token にフォールバック。

`.env` の自動読み込みは行わない。
