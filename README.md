# clipr

URL を入力として Web ページの内容を Markdown 形式で出力する Web Clipper CLI ツール。
Bun（TypeScript）で実装し、シングルバイナリとして配布します。

Obsidian などのノート管理ツールへの取り込みや、シェルスクリプトとの組み合わせを主なユースケースとして想定しています。

## 機能

- URL を入力して Markdown を出力
- 汎用 Web サイト対応（Playwright + Readability.js によるヘッドレスブラウザレンダリング）
- ビルトインハンドラー同梱
  - **X（Twitter）ツイート** — FxTwitter API v2 でツイート内容を取得（API キー不要）
  - **GitHub リポジトリ** — GitHub API でメタデータと README を取得
- Handlebars テンプレートで出力形式をカスタマイズ可能
- カスタムハンドラー（プラグイン）機構
- `--output` オプションでファイルへ直接保存

## インストール

### bunx で直接実行（推奨）

GitHub Packages で公開されているため、`bunx` で直接実行できます。

```sh
# 1. .npmrc に認証設定を追加（初回のみ）
echo "@supermomonga:registry=https://npm.pkg.github.com" >> ~/.npmrc
echo "//npm.pkg.github.com/:_authToken=YOUR_GITHUB_TOKEN" >> ~/.npmrc
```

`YOUR_GITHUB_TOKEN` には `read:packages` スコープを持つ GitHub Personal Access Token を設定してください。
GitHub Packages の npm レジストリは、パブリックパッケージでも取得時に認証が必要です。

```sh
# 2. bunx で実行
bunx @supermomonga/clipr clip https://github.com/supermomonga/clipr
```

### バイナリのダウンロード

GitHub Releases から対応プラットフォームのバイナリをダウンロードしてください。

```sh
# macOS (Apple Silicon)
curl -fsSL https://github.com/supermomonga/clipr/releases/latest/download/clipr-macos-arm64 -o /usr/local/bin/clipr
chmod +x /usr/local/bin/clipr

# macOS (Intel)
curl -fsSL https://github.com/supermomonga/clipr/releases/latest/download/clipr-macos-x64 -o /usr/local/bin/clipr
chmod +x /usr/local/bin/clipr

# Linux (x64)
curl -fsSL https://github.com/supermomonga/clipr/releases/latest/download/clipr-linux-x64 -o /usr/local/bin/clipr
chmod +x /usr/local/bin/clipr
```

## 使い方

```sh
# Web ページを Markdown で出力（stdout）
clipr clip https://github.com/supermomonga/clipr

# ファイルに保存
clipr clip https://github.com/supermomonga/clipr --output note.md

# テンプレートを指定して出力
clipr clip https://github.com/supermomonga/clipr --template obsidian

# テンプレート指定 + ファイル保存
clipr clip https://x.com/user/status/123456789 --template obsidian --output tweet.md

# 利用可能なハンドラーを確認
clipr list-handlers

# 利用可能なテンプレートを確認
clipr list-templates
```

## CLI リファレンス

### `clipr clip <url>`

URL のコンテンツを取得して Markdown として出力します。

| オプション | 型 | 説明 |
|---|---|---|
| `--template <name>` | string | 使用するテンプレート名 |
| `--output <path>` | string | 出力先ファイルパス（未指定時は stdout） |
| `--verbose` | flag | デバッグ情報を stderr に出力 |

### `clipr list-handlers`

登録されているすべてのハンドラーを一覧表示します。

```
NAME          SCOPE    PRIORITY  STATUS     REASON
my-site       local    1         available
x-post        builtin  10        available
github-repo   builtin  -         available
generic       builtin  -         available
```

### `clipr list-templates`

利用可能なテンプレートを一覧表示します。

## 環境変数

| 変数 | 用途 | 必須 |
|---|---|---|
| `CLIPR_GITHUB_TOKEN` | GitHub Personal Access Token | `github-repo` ハンドラーで任意（Rate Limit 緩和） |

`x-post` ハンドラーは FxTwitter API v2 を使用するため、API キーや環境変数は不要です。

`.env` ファイルの自動読み込みは行いません。

## テンプレートシステム

Handlebars（`.hbs`）形式のテンプレートで出力をカスタマイズできます。

### テンプレートの探索順

`--template <name>` を指定した場合:
1. `./.clipr/templates/<name>.hbs`
2. `~/.config/clipr/templates/<name>.hbs`
3. 見つからなければエラー

未指定の場合はハンドラー名でフォールバック → ハンドラー内蔵のデフォルトテンプレート。

### テンプレート変数

| 変数 | 型 | 説明 |
|---|---|---|
| `title` | string | ページ・コンテンツのタイトル |
| `url` | string | 取得元 URL |
| `content` | string | 本文（Markdown 形式） |
| `clippedAt` | string | 取得日時（ISO 8601） |
| `handler` | string | 使用されたハンドラー名 |
| `metadata` | object | ハンドラー固有のメタデータ |

### テンプレート例（Obsidian 用）

`~/.config/clipr/templates/obsidian.hbs`:

```hbs
---
title: "{{title}}"
url: {{url}}
date: {{clippedAt}}
handler: {{handler}}
---

# {{title}}

{{content}}
```

## ハンドラーシステム

### ビルトインハンドラー

#### 汎用ハンドラー（`generic`）

Playwright（Chromium）でページをレンダリングし、Mozilla Readability.js で本文を抽出します。
専用ハンドラーがマッチしない URL に対してフォールバックとして使用されます。

#### X（Twitter）ツイートハンドラー（`x-post`）

FxTwitter API v2（`https://api.fxtwitter.com/2/...`）でツイート内容を取得します。API キーなどの認証情報は不要です。

- マッチ条件: `https://x.com/*/status/*`, `https://twitter.com/*/status/*`
- スレッド（祖先・セルフリプライ）、引用ポスト、返信サブツリー、X 記事、メディア、投票を取得可能
- `metadata`: `authorName`, `authorUsername`, `tweetId`, `createdAt`, `likeCount`, `retweetCount`, `replyCount`, `quoteCount`, `mediaUrls`

#### GitHub リポジトリハンドラー（`github-repo`）

GitHub API でリポジトリのメタデータと README を取得します。

- マッチ条件: `https://github.com/<owner>/<repo>`（Issue・PR・ファイル URL はマッチしない）
- `metadata`: `owner`, `repo`, `fullName`, `description`, `stars`, `forks`, `language`, `topics`, `license` など

### カスタムハンドラー

以下のディレクトリに `.ts` または `.js` ファイルを置くと自動でロードされます。

| ディレクトリ | スコープ |
|---|---|
| `./.clipr/handlers/` | プロジェクトローカル（優先） |
| `~/.config/clipr/handlers/` | グローバル |

```typescript
import type { ClipContext, ClipData, Handler } from '@supermomonga/clipr'

export default {
  name: 'my-site',

  priority: 10,

  get status() {
    const token = process.env.MY_SITE_TOKEN
    return {
      available: !!token,
      reason: !token ? 'MY_SITE_TOKEN が設定されていません' : undefined,
    }
  },

  match(url: string): boolean {
    return url.startsWith('https://example.com/')
  },

  async fetch(url: string, ctx: ClipContext): Promise<ClipData> {
    return {
      title: 'Example Page',
      content: '## Hello\n\nThis is the content.',
      metadata: { customField: 'value' },
    }
  },
} satisfies Handler
```

#### デフォルトハンドラーの上書き

ファイル名を `default.ts`（または `default.js`）にすることで、組み込みの汎用ハンドラーを差し替えられます。

```typescript
import type { ClipContext, ClipData, Handler } from '@supermomonga/clipr'

export default {
  name: 'my-default',

  async fetch(url: string, ctx: ClipContext): Promise<ClipData> {
    return {
      title: 'Fallback',
      content: `URL: ${url}`,
      metadata: {},
    }
  },
} satisfies Handler
```

#### ハンドラーの優先順位

1. ローカルカスタム（`./.clipr/handlers/`）— `priority` 値順
2. グローバルカスタム（`~/.config/clipr/handlers/`）— `priority` 値順
3. ビルトイン（`x-post`, `github-repo`, `note`）
4. デフォルトフォールバック（`default.ts` → 組み込み `generic`）

`status.available === false` のハンドラーは選択から除外されます。専用ハンドラーの処理失敗時はフォールバックせず exit code 1 で終了します。

## ディレクトリ構造

```
~/.config/clipr/
├── templates/         # グローバルテンプレート
│   ├── obsidian.hbs
│   └── simple.hbs
└── handlers/          # グローバルカスタムハンドラー
    └── my-site.ts

./.clipr/              # プロジェクトローカル（優先）
├── templates/
│   └── project.hbs
└── handlers/
    └── internal-wiki.ts
```

## 開発者向け

### セットアップ

```sh
mise use bun@latest   # または brew install bun
bun install
npx playwright install chromium
```

### コマンド

```sh
# 開発・実行
bun run src/index.ts clip <url>

# テスト
bun test

# 型チェック
bun tsc --noEmit

# シングルバイナリのビルド
bun run build
```

Playwright が提供する Electron・WebDriver BiDi 向けの任意モジュールは、
clipr の Chromium 実行では使用しないためビルド対象から除外しています。

### 対応プラットフォーム（ビルドターゲット）

| ターゲット | バイナリ名 |
|---|---|
| macOS (Apple Silicon) | `clipr-macos-arm64` |
| macOS (Intel) | `clipr-macos-x64` |
| Linux (x64) | `clipr-linux-x64` |
| Windows (x64) | `clipr-windows-x64.exe` |

## ライセンス

MIT
