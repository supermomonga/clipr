# clipr — Web Clipper CLI 仕様書

## 概要

`clipr` は、URLを与えると内容を取得して Markdown 形式で出力する汎用 Web Clipper CLI ツール。
Bun で実装し、シングルバイナリとして配布する。

ノート管理ツール（Obsidian など）への取り込みや、スクリプトとの組み合わせを主なユースケースとして想定する。

---

## 機能一覧

- URL を入力として Markdown を出力する
- 汎用ウェブサイトに対応（Playwright + Readability.js）
- 専用サイト向けビルトインハンドラーを同梱
  - X（Twitter）ツイート
  - GitHub リポジトリ
- Handlebars テンプレートで出力形式をカスタマイズ可能
- カスタムハンドラー（プラグイン）機構
- デフォルトでファイル保存（`--stdout` で stdout 出力に切替可能）

---

## インストール

GitHub Releases から各プラットフォーム向けのシングルバイナリをダウンロードして使用する。

```sh
# macOS (Apple Silicon)
curl -fsSL https://github.com/supermomonga/clipr/releases/latest/download/clipr-macos-arm64 -o /usr/local/bin/clipr
chmod +x /usr/local/bin/clipr
```

ビルドは `bun build --compile` で行う（詳細は開発者向けドキュメント参照）。

---

## CLI リファレンス

### コマンド構造

```
clipr <subcommand> [arguments] [options]
```

### サブコマンド一覧

| サブコマンド | 説明 |
|---|---|
| `clip <url>` | URL の内容を取得して Markdown を出力する（メインコマンド） |
| `handler list` | 利用可能なハンドラー一覧を表示する |
| `handler test <url>` | 指定URLに対するハンドラー選択プロセスを表示する |
| `template list` | 利用可能なテンプレート一覧を表示する |

---

### `clipr clip <url>`

URL を取得して Markdown として出力する。

#### 使い方

```sh
clipr clip <url> [options]
```

#### オプション

| オプション | 型 | デフォルト | 説明 |
|---|---|---|---|
| `--template <name>` | string | — | 使用するテンプレート名を指定する |
| `--name <name>` | string | — | 出力ファイル名（拡張子なし）。未指定時はハンドラーが決定（さらにフォールバックとしてタイトルから自動生成） |
| `--output-dir <dir>` | string | `.` | ファイル保存先ディレクトリ。未指定時はカレントディレクトリ |
| `--attachments <dir>` | string | — | 添付ファイル（画像・動画など）の保存先ディレクトリ。指定した場合、`ctx.attachmentsDir` 経由でハンドラーに渡される |
| `--stdout` | flag | false | ファイル保存せず stdout に出力する |
| `--verbose` | flag | false | デバッグ情報を stderr に出力する |

#### 使用例

```sh
# デフォルト: カレントディレクトリにファイル保存（ファイル名はハンドラーが決定）
clipr clip https://github.com/supermomonga/clipr

# ファイル名を指定して保存（カレントディレクトリに note.md として保存）
clipr clip https://github.com/supermomonga/clipr --name note

# 保存先ディレクトリを指定（ファイル名はハンドラーが決定）
clipr clip https://github.com/supermomonga/clipr --output-dir ~/notes

# ファイル名と保存先ディレクトリを両方指定
clipr clip https://github.com/supermomonga/clipr --name note --output-dir ~/notes

# stdout に出力（パイプやリダイレクト向け）
clipr clip https://github.com/supermomonga/clipr --stdout

# テンプレート指定
clipr clip https://github.com/supermomonga/clipr --template obsidian

# テンプレート指定 + 保存先指定
clipr clip https://x.com/user/status/123456789 --template obsidian --name tweet --output-dir ~/notes

# 添付ファイルをダウンロードして保存
clipr clip https://x.com/user/status/123456789 --name tweet --attachments ./_attachments
```

---

### `clipr handler list`

登録されているすべてのハンドラーを一覧表示する。各ハンドラーの `status` も合わせて出力する。

#### 出力例

```
NAME          SCOPE    PRIORITY  STATUS     REASON
my-site       local    1         available
internal      local    -         available
x-tweet       builtin  -         unavailable  CLIPR_X_BEARER_TOKEN が設定されていません
github-repo   builtin  -         available
generic       builtin  -         available
```

- `PRIORITY` 列: priority 未指定の場合は `-` と表示
- `STATUS` 列: `available` または `unavailable`
- `REASON` 列: `status.reason` が設定されている場合のみ表示

---

## テンプレートシステム

### テンプレートエンジン

**Handlebars** を使用する。

### テンプレートファイルの拡張子

`.hbs`

### テンプレートの探索・優先順位

テンプレートは以下の優先順位で解決される。

1. `--template <name>` が指定されている場合
   1. `./.clipr/templates/<name>.hbs`
   2. `~/.config/clipr/templates/<name>.hbs`
   3. 見つからない場合はエラー終了
2. `--template` が未指定の場合
   1. `./.clipr/templates/<handler-name>.hbs`
   2. `~/.config/clipr/templates/<handler-name>.hbs`
   3. ハンドラー内蔵のデフォルトテンプレート

### テンプレート変数

テンプレート内では以下の変数が利用できる。

| 変数 | 型 | 説明 |
|---|---|---|
| `title` | string | ページ・コンテンツのタイトル |
| `url` | string | 取得元 URL |
| `content` | string | 本文（Markdown 形式） |
| `clippedAt` | string | 取得日時（ISO 8601 形式） |
| `handler` | string | 使用されたハンドラー名 |
| `metadata` | object | ハンドラー固有のメタデータ（後述） |

### テンプレート例（Obsidian 用）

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

### GitHub リポジトリ用テンプレート例

```hbs
---
title: "{{metadata.fullName}}"
url: {{url}}
stars: {{metadata.stars}}
language: {{metadata.language}}
date: {{clippedAt}}
---

# {{metadata.fullName}}

> {{metadata.description}}

{{content}}
```

---

## ハンドラーシステム

### ハンドラーとは

各 URL に対して「どのように情報を取得するか」を定義するモジュール。
URL が与えられた際、マッチするハンドラーが選ばれて実行される。

### ハンドラーの選択ロジック

1. カスタムハンドラー（ローカル: `./.clipr/handlers/`）の中から `match` が `true` のものを使用
   - `priority` 指定ありのものを先に評価（数値が小さいほど高優先）
   - `priority` 未指定（`nil`）のものはその後に評価（順序不定）
2. カスタムハンドラー（グローバル: `~/.config/clipr/handlers/`）の中から `match` が `true` のものを使用（同上）
3. ビルトインハンドラー（X, GitHub など）の中から `match` が `true` のものを使用
4. 該当なし → デフォルトハンドラーを使用:
   1. `./.clipr/handlers/default.ts`（または `default.js`）が存在すればそれを使用
   2. `~/.config/clipr/handlers/default.ts`（または `default.js`）が存在すればそれを使用
   3. 組み込み汎用ハンドラー（Playwright + Readability.js）を使用

複数のハンドラーがマッチする場合は、上記の優先順位で最初にマッチしたものを使用する。
`status.available` が `false` のハンドラーは選択候補から除外され、次の候補へスキップする。

#### priority の仕様

- `priority` は **スコープ内でのみ有効**。スコープ間（ローカル → グローバル → ビルトイン）の優先順位は `priority` に関わらず固定。
- `priority` を省略したハンドラー（`nil`）は、同スコープ内で `priority` 指定ありのものより必ず後に評価される。
- 同じ `priority` 値を持つハンドラーが複数ある場合、評価順序は保証されない。
- デフォルトハンドラー（`default.ts`/`default.js`）は `priority` を設定しても無視される（常にフォールバック扱い）。

### エラーハンドリング

- 専用ハンドラー（ビルトイン・カスタム）の処理が失敗した場合: **エラーメッセージを stderr に出力して exit code 1** で終了する（汎用ハンドラーへのフォールバックは行わない）
- URL が専用ハンドラーにマッチしない場合: 汎用ハンドラーで処理する

---

## ビルトインハンドラー

### 汎用ハンドラー（`generic`）

あらゆるウェブサイトに対応するフォールバックハンドラー。

- **処理方式**: Playwright（Chromium）でページをレンダリング後、Mozilla Readability.js で本文を抽出
- **テンプレート変数 `metadata`**: なし（空オブジェクト）
- **上書き可能**: `./.clipr/handlers/default.ts`（ローカル優先）または `~/.config/clipr/handlers/default.ts` を配置することで差し替え可能

#### 環境変数

なし

---

### X（Twitter）ツイートハンドラー（`x-post`）

X のツイート URL からツイート内容を X API v2 で取得する。

#### マッチ条件

- `https://x.com/*/status/*`
- `https://twitter.com/*/status/*`

#### 認証方式

OAuth 1.0a（ユーザー認証）と Bearer Token（App-only 認証）の2方式に対応。OAuth 1.0a の4環境変数が全てセットされていれば OAuth 1.0a を優先使用し、なければ Bearer Token にフォールバックする。OAuth 1.0a ではフォロー中の非公開アカウント（鍵アカ）のツイートも取得可能。

#### 必要な環境変数

| 環境変数 | 説明 |
|---|---|
| `CLIPR_X_API_BEARER_TOKEN` | X API v2 の Bearer Token（App-only 認証） |
| `CLIPR_X_API_CONSUMER_KEY` | OAuth 1.0a Consumer Key |
| `CLIPR_X_API_CONSUMER_SECRET` | OAuth 1.0a Consumer Secret |
| `CLIPR_X_API_ACCESS_TOKEN` | OAuth 1.0a Access Token |
| `CLIPR_X_API_ACCESS_TOKEN_SECRET` | OAuth 1.0a Access Token Secret |

OAuth 4変数または Bearer Token のいずれかが設定されていれば `status.available` は `true`。すべて未設定の場合はスキップされる。

#### `metadata` の内容

| キー | 型 | 説明 |
|---|---|---|
| `metadata.authorName` | string | 投稿者の表示名 |
| `metadata.authorUsername` | string | 投稿者の @ユーザー名 |
| `metadata.tweetId` | string | ツイート ID |
| `metadata.createdAt` | string | 投稿日時（ISO 8601） |
| `metadata.likeCount` | number | いいね数 |
| `metadata.retweetCount` | number | リツイート数 |
| `metadata.replyCount` | number | リプライ数 |
| `metadata.mediaUrls` | string[] | 添付メディアの URL 一覧 |

#### デフォルトテンプレート

```hbs
---
title: "{{metadata.authorName}} (@{{metadata.authorUsername}}) — {{clippedAt}}"
url: {{url}}
author: "{{metadata.authorName}}"
username: "{{metadata.authorUsername}}"
date: {{metadata.createdAt}}
likes: {{metadata.likeCount}}
retweets: {{metadata.retweetCount}}
---

{{content}}
```

---

### GitHub リポジトリハンドラー（`github-repo`）

GitHub リポジトリ URL から GitHub API を使ってメタデータと README を取得する。

#### マッチ条件

- `https://github.com/<owner>/<repo>`（PATH が 2 セグメントで終わるもの）

Issue・PR・ファイルなどの URL はマッチしない。

#### 必要な環境変数

| 環境変数 | 説明 |
|---|---|
| `CLIPR_GITHUB_TOKEN` | GitHub Personal Access Token（任意。未指定時は Rate Limit が低い） |

`CLIPR_GITHUB_TOKEN` は任意のため、未設定でも `status.available` は `true`。ただし `status.reason` に Rate Limit の注意を表示することを推奨。

#### `metadata` の内容

| キー | 型 | 説明 |
|---|---|---|
| `metadata.owner` | string | リポジトリオーナー名 |
| `metadata.repo` | string | リポジトリ名 |
| `metadata.fullName` | string | `owner/repo` 形式 |
| `metadata.description` | string | リポジトリの説明文 |
| `metadata.stars` | number | スター数 |
| `metadata.forks` | number | フォーク数 |
| `metadata.openIssues` | number | オープン Issue 数 |
| `metadata.language` | string | 主要プログラミング言語 |
| `metadata.topics` | string[] | トピック一覧 |
| `metadata.license` | string | ライセンス名 |
| `metadata.defaultBranch` | string | デフォルトブランチ名 |
| `metadata.createdAt` | string | 作成日時（ISO 8601） |
| `metadata.updatedAt` | string | 最終更新日時（ISO 8601） |
| `metadata.homepage` | string | ホームページ URL |

`content` には README の内容（Markdown）が入る。

#### デフォルトテンプレート

```hbs
---
title: "{{metadata.fullName}}"
url: {{url}}
stars: {{metadata.stars}}
forks: {{metadata.forks}}
language: {{metadata.language}}
topics: [{{#each metadata.topics}}"{{this}}"{{#unless @last}}, {{/unless}}{{/each}}]
license: {{metadata.license}}
date: {{clippedAt}}
---

# {{metadata.fullName}}

> {{metadata.description}}

{{content}}
```

---

## カスタムハンドラー（プラグイン）

### ファイルの配置場所

以下のディレクトリに `.ts` または `.js` ファイルを置くことで自動的にロードされる。

| ディレクトリ | スコープ |
|---|---|
| `./.clipr/handlers/` | プロジェクトローカル（優先） |
| `~/.config/clipr/handlers/` | グローバル |

探索は再帰的には行わない（ディレクトリ直下のみ）。

#### デフォルトハンドラーの上書き

ファイル名を `default.ts`（または `default.js`）にすることで、組み込みの汎用ハンドラーを差し替えられる。

- `match` 関数の定義は不要（定義しても無視される）
- `priority` を設定しても無視される（常にフォールバックとして評価）
- ローカル（`./.clipr/handlers/default.ts`）がグローバルより優先

```typescript
import type { ClipContext, ClipData, Handler } from 'clipr'

export default {
  name: 'my-default',

  // match は不要（定義しても無視される）

  async fetch(url: string, ctx: ClipContext): Promise<ClipData> {
    // 独自のフォールバック処理
    return {
      title: 'Fallback',
      content: `URL: ${url}`,
      metadata: {},
    }
  },
} satisfies Handler
```

### インターフェース

`Handler` オブジェクトを `default export` する。

```typescript
import type { ClipContext, ClipData, Handler } from 'clipr'

export default {
  name: 'my-site',

  priority: 10,

  // 環境変数の有無などで利用可否を動的に判定する（ゲッターとして定義可能）
  get status() {
    const token = process.env.MY_SITE_TOKEN
    return {
      available: !!token,
      reason: !token ? 'MY_SITE_TOKEN が設定されていません' : undefined,
    }
  },

  // URL がこのハンドラーで処理すべきかを判定する
  match(url: string): boolean {
    return url.startsWith('https://example.com/')
  },

  // 実際の取得処理
  async fetch(url: string, ctx: ClipContext): Promise<ClipData> {
    const res = await globalThis.fetch(url)
    const html = await res.text()

    return {
      title: 'Example Page',
      content: '## Hello\n\nThis is the content.',
      metadata: {
        customField: 'value',
      },
    }
  },
} satisfies Handler
```

### 添付ファイルのダウンロード

添付ファイルのダウンロードは**ハンドラーの任意の責務**である。

- ハンドラーは `ctx.attachmentsDir` が `undefined` でない場合にのみ、添付ファイルをダウンロードする
- `ctx.attachmentsDir` が指定されていない場合、ハンドラーはダウンロードを行わず Markdown 内の URL はリモートのまま返す
- ダウンロードしたファイルは `ctx.attachmentsDir` に保存し、Markdown 内の該当 URL をローカルパス（CWD からの相対パス）に書き換えて返す

#### ファイル命名規則

1. URL からオリジナルのファイル名を使用する（例: `hero.png`）
2. 同名ファイルがすでに存在する場合は `-1`, `-2` ... のサフィックスを付与して衝突を回避する（例: `hero-1.png`）
3. URL にファイル名が含まれない場合や判断できない場合は `attachment-<n>.<ext>` 形式にフォールバックする

#### 添付ファイルを扱うハンドラーの実装例

```typescript
import type { ClipContext, ClipData, Handler } from 'clipr'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join, basename } from 'node:path'

async function downloadAttachment(url: string, dir: string): Promise<string> {
  const originalName = basename(new URL(url).pathname) || 'attachment'
  let filename = originalName
  let i = 1
  while (existsSync(join(dir, filename))) {
    const [base, ...extParts] = originalName.split('.')
    filename = extParts.length ? `${base}-${i}.${extParts.join('.')}` : `${base}-${i}`
    i++
  }
  const res = await globalThis.fetch(url)
  const buf = await res.arrayBuffer()
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, filename), Buffer.from(buf))
  return join(dir, filename) // CWD からの相対パス
}

export default {
  name: 'my-site',
  match(url: string) { return url.startsWith('https://example.com/') },
  async fetch(url: string, ctx: ClipContext): Promise<ClipData> {
    let content = '![photo](https://example.com/img/photo.png)'

    if (ctx.attachmentsDir) {
      const localPath = await downloadAttachment('https://example.com/img/photo.png', ctx.attachmentsDir)
      content = content.replace('https://example.com/img/photo.png', localPath)
    }

    return { title: 'Example', content, metadata: {} }
  },
} satisfies Handler
```

---

### 型定義

```typescript
interface Handler {
  /** ハンドラーの識別名。テンプレート探索にも使われる */
  name: string

  /**
   * スコープ内での評価優先順位（小さいほど高優先）。
   * 省略時は priority 指定ありのものより後に評価される（順序不定）。
   * default.ts/default.js では無視される。
   */
  priority?: number

  /**
   * ハンドラーの利用可否。省略時は常に available とみなす。
   * ゲッターとして定義することで process.env などを動的に参照できる。
   * available=false のハンドラーは match の結果に関わらず選択候補から除外される。
   */
  status?: Status

  /** URL がこのハンドラーの処理対象かを判定する */
  match(url: string): boolean

  /** コンテンツを取得して ClipData を返す */
  fetch(url: string, ctx: ClipContext): Promise<ClipData>
}

interface Status {
  /** ハンドラーが利用可能かどうか */
  available: boolean

  /** 利用不可の場合の理由（available=true のときは省略可） */
  reason?: string
}

interface ClipContext {
  /** 環境変数（process.env の内容） */
  env: Record<string, string | undefined>

  /**
   * 添付ファイルの保存先ディレクトリ（`--attachments <dir>` で指定されたパス）。
   * 未指定時は undefined。ハンドラーはこの値が存在する場合のみ添付ファイルをダウンロードする。
   */
  attachmentsDir?: string
}

interface ClipData {
  /** タイトル */
  title: string

  /** 本文（Markdown 形式） */
  content: string

  /** ハンドラー固有のメタデータ */
  metadata?: Record<string, unknown>

  /**
   * ハンドラーが推奨するファイル名（拡張子なし）。
   * `--name` が未指定の場合にデフォルトのファイル名として使用される。
   * 未設定の場合は title を元に自動生成される。
   */
  filename?: string
}
```

---

## 設定・ディレクトリ構造

```
~/.config/clipr/
├── templates/         # グローバルテンプレート置き場
│   ├── obsidian.hbs
│   └── simple.hbs
└── handlers/          # グローバルカスタムハンドラー置き場
    └── my-site.ts

./.clipr/              # プロジェクトローカル（优先される）
├── templates/
│   └── project.hbs
└── handlers/
    └── internal-wiki.ts
```

---

## 認証情報（環境変数）

すべての API キーは環境変数で管理する。`.env` ファイルからの自動読み込みは行わない。

| 環境変数 | 用途 |
|---|---|
| `CLIPR_X_API_BEARER_TOKEN` | X API v2 Bearer Token（App-only 認証） |
| `CLIPR_X_API_CONSUMER_KEY` | OAuth 1.0a Consumer Key |
| `CLIPR_X_API_CONSUMER_SECRET` | OAuth 1.0a Consumer Secret |
| `CLIPR_X_API_ACCESS_TOKEN` | OAuth 1.0a Access Token |
| `CLIPR_X_API_ACCESS_TOKEN_SECRET` | OAuth 1.0a Access Token Secret |
| `CLIPR_GITHUB_TOKEN` | GitHub Personal Access Token |

カスタムハンドラーは `ctx.env` 経由で任意の環境変数にアクセスできる。

---

## アーキテクチャ

```
src/
├── index.ts              # CLI エントリーポイント（Commander.js）
├── commands/
│   ├── clip.ts           # clip サブコマンド
│   ├── list-handlers.ts  # handler list サブコマンド
│   ├── test-handler.ts   # handler test サブコマンド
│   └── list-templates.ts # template list サブコマンド
├── handlers/
│   ├── index.ts          # ハンドラー探索・選択ロジック
│   ├── generic.ts        # 汎用ハンドラー（Playwright + Readability）
│   ├── x-tweet.ts        # X ツイートハンドラー
│   └── github-repo.ts    # GitHub リポジトリハンドラー
├── templates/
│   ├── index.ts          # テンプレート探索・レンダリングロジック
│   └── defaults/         # 各ハンドラーのデフォルトテンプレート
│       ├── generic.hbs
│       ├── x-tweet.hbs
│       └── github-repo.hbs
└── types.ts              # 共通型定義（Handler, ClipData, ClipContext など）
```

### 依存ライブラリ（予定）

| ライブラリ | 用途 |
|---|---|
| `commander` | CLI フレームワーク |
| `playwright` | ヘッドレスブラウザ（汎用ハンドラー） |
| `@mozilla/readability` | 本文抽出（汎用ハンドラー） |
| `handlebars` | テンプレートエンジン |

---

## 配布・ビルド

`bun build --compile` でシングルバイナリを生成し、GitHub Actions で各プラットフォーム向けにビルドして GitHub Releases に公開する。

対象プラットフォーム（予定）:

| ターゲット | バイナリ名 |
|---|---|
| macOS (Apple Silicon) | `clipr-macos-arm64` |
| macOS (Intel) | `clipr-macos-x64` |
| Linux (x64) | `clipr-linux-x64` |
| Windows (x64) | `clipr-windows-x64.exe` |

---

## 将来的な拡張（スコープ外）

- `clipr template list` / `clipr handler list` コマンドの実装
- GitHub Issue / Pull Request ハンドラー
- stdin からの URL 読み込み（パイプ対応）
- 設定ファイル（`~/.config/clipr/config.toml`）のサポート
- テンプレート内での条件分岐の高度な活用例集
