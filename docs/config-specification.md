# clipr config - 設定値管理機能 仕様書

## 概要

`clipr config` サブコマンドにより、ハンドラーの認証情報やアプリケーション設定を TOML ファイルで管理する。環境変数も引き続きサポートし、最優先で適用される。

## コマンド体系

```
clipr config set <key> <value> [--scope <scope>]
clipr config show <key>
clipr config list [--scope <scope>]
clipr config remove <key> [--scope <scope>]
```

### `clipr config set <key> <value>`

指定されたキーに値を設定する。

- `--scope`: `local` | `user`（デフォルト: `user`）
- 引数なし（`clipr config set`）または `--help` 時: 全ハンドラーの設定可能な項目を一覧表示
- **configSchema に存在しないキーはエラーで拒否する**

```
$ clipr config set x-post.consumer_key "my-key"
Set x-post.consumer_key in user scope (~/.config/clipr/config.toml)

$ clipr config set github-repo.token "ghp_xxx" --scope local
Set github-repo.token in local scope (./.clipr/config.toml)
```

#### 引数なし実行時の出力

全ハンドラー（ビルトイン + カスタム）の configSchema を探索して一覧表示する。

```
$ clipr config set

Configurable keys:

[x-post] (envPrefix: X_API)
  consumer_key          OAuth 1.0a Consumer Key [required, secret]
  consumer_secret       OAuth 1.0a Consumer Secret [required, secret]
  access_token          OAuth 1.0a Access Token [required, secret]
  access_token_secret   OAuth 1.0a Access Token Secret [required, secret]
  bearer_token          Bearer Token [secret]

[x-post-experimental] (envPrefix: X_EXP_API)
  consumer_key          OAuth 1.0a Consumer Key [required, secret]
  consumer_secret       OAuth 1.0a Consumer Secret [required, secret]
  access_token          OAuth 1.0a Access Token [required, secret]
  access_token_secret   OAuth 1.0a Access Token Secret [required, secret]
  bearer_token          Bearer Token [secret]

[github-repo] (envPrefix: GITHUB)
  token                 GitHub Personal Access Token [secret]

Usage: clipr config set <handler>.<key> <value> [--scope <scope>]
```

### `clipr config show <key>`

指定されたキーの解決済みの値とソースを表示する。

```
$ clipr config show x-post.consumer_key
x-post.consumer_key = "abc1****" (source: user)

$ clipr config show x-post.bearer_token
x-post.bearer_token = "xyz7****" (source: env)

$ clipr config show x-post.nonexistent
Error: Unknown config key: x-post.nonexistent
```

- 機密値（`secret: true`）はマスクして表示
- ソース（`env` / `local` / `user`）を表示

### `clipr config list [--scope <scope>]`

#### --scope なし

全スコープをセクション別に表示する。

```
$ clipr config list

--- env ---
x-post.bearer_token = "xyz7****"

--- local (./.clipr/config.toml) ---
github-repo.token = "ghp_****"

--- user (~/.config/clipr/config.toml) ---
x-post.consumer_key = "abc1****"
x-post.consumer_secret = "def2****"
```

- 機密値はマスクして表示
- env セクションは configSchema に定義された環境変数のうち、実際に設定されているもののみ表示

#### --scope あり

指定されたスコープの TOML ファイルの中身のみ表示する。

```
$ clipr config list --scope=user

x-post.consumer_key = "abc1****"
x-post.consumer_secret = "def2****"

$ clipr config list --scope=env

x-post.bearer_token = "xyz7****"
```

### `clipr config remove <key>`

指定されたキーの設定値を削除する。

- `--scope`: `local` | `user`（デフォルト: `user`）
- 該当スコープの TOML ファイルからキーを削除

```
$ clipr config remove x-post.consumer_key
Removed x-post.consumer_key from user scope (~/.config/clipr/config.toml)
```

## スコープ

| スコープ | パス | 用途 |
|---------|------|------|
| `env` | 環境変数 | 最優先。CI/CD やシェル設定向け |
| `local` | `./.clipr/config.toml` | プロジェクト固有の設定 |
| `user` | `~/.config/clipr/config.toml` | ユーザー全体の設定 |

### 設定値の解決優先順位

```
env（環境変数） > local（プロジェクト） > user（ユーザー）
```

## TOML ファイル構造

```toml
# ~/.config/clipr/config.toml

[x-post]
consumer_key = "my-consumer-key"
consumer_secret = "my-consumer-secret"
access_token = "my-access-token"
access_token_secret = "my-access-token-secret"

[github-repo]
token = "ghp_xxxxxxxxxxxx"
```

CLI での指定はドット区切り（`x-post.consumer_key`）、TOML 内ではセクション + キー。

## 環境変数マッピング

環境変数名は `CLIPR_<envPrefix>_<KEY>` の形式で構築される。

| ハンドラー | envPrefix | config key | 環境変数 |
|-----------|-----------|------------|----------|
| x-post | `X_API` | `consumer_key` | `CLIPR_X_API_CONSUMER_KEY` |
| x-post | `X_API` | `bearer_token` | `CLIPR_X_API_BEARER_TOKEN` |
| x-post-experimental | `X_EXP_API` | `consumer_key` | `CLIPR_X_EXP_API_CONSUMER_KEY` |
| github-repo | `GITHUB` | `token` | `CLIPR_GITHUB_TOKEN` |

## 型定義

### ConfigItem

```typescript
interface ConfigItem {
  key: string                                    // 設定キー名
  description: string                            // 説明文
  required?: boolean                             // 必須かどうか（default: false）
  secret?: boolean                               // 機密値かどうか（default: false）
  type?: 'string' | 'number' | 'boolean'         // 値の型（default: 'string'）
  default?: string | number | boolean            // デフォルト値
}
```

### Handler 型の変更

```typescript
interface Handler {
  name: string
  priority?: number
  envPrefix?: string                             // 【新規】環境変数プレフィックス
  configSchema?: ConfigItem[]                    // 【新規】設定スキーマ
  status(ctx: ClipContext): Status               // 【変更】getter → 関数（ctx 引数）
  match(url: string): boolean
  fetch(url: string, ctx: ClipContext): Promise<ClipData>
}
```

**破壊的変更:**
- `status` が getter/プロパティから `status(ctx: ClipContext)` 関数に変更
- カスタムハンドラーの更新が必要

### ClipContext の変更

```typescript
interface ClipContext {
  env: Record<string, string | undefined>        // process.env（従来通り）
  attachmentsDir?: string
  logger: Logger
  config: HandlerConfig                          // 【新規】設定値アクセス
}

interface HandlerConfig {
  get(key: string): string | undefined           // 解決済みの値を返す（env > local > user）
}
```

## ビルトインハンドラーの configSchema

### x-post

```typescript
{
  name: 'x-post',
  envPrefix: 'X_API',
  configSchema: [
    { key: 'consumer_key', description: 'OAuth 1.0a Consumer Key', required: true, secret: true },
    { key: 'consumer_secret', description: 'OAuth 1.0a Consumer Secret', required: true, secret: true },
    { key: 'access_token', description: 'OAuth 1.0a Access Token', required: true, secret: true },
    { key: 'access_token_secret', description: 'OAuth 1.0a Access Token Secret', required: true, secret: true },
    { key: 'bearer_token', description: 'Bearer Token', secret: true },
  ],
}
```

### x-post-experimental

```typescript
{
  name: 'x-post-experimental',
  envPrefix: 'X_EXP_API',
  configSchema: [
    { key: 'consumer_key', description: 'OAuth 1.0a Consumer Key', required: true, secret: true },
    { key: 'consumer_secret', description: 'OAuth 1.0a Consumer Secret', required: true, secret: true },
    { key: 'access_token', description: 'OAuth 1.0a Access Token', required: true, secret: true },
    { key: 'access_token_secret', description: 'OAuth 1.0a Access Token Secret', required: true, secret: true },
    { key: 'bearer_token', description: 'Bearer Token', secret: true },
  ],
}
```

### github-repo

```typescript
{
  name: 'github-repo',
  envPrefix: 'GITHUB',
  configSchema: [
    { key: 'token', description: 'GitHub Personal Access Token', secret: true },
  ],
}
```

### note / generic

認証情報を使用しないため、`envPrefix` と `configSchema` は未定義。

## 設定値の解決ロジック

```typescript
// HandlerConfig.get(key) の内部処理

function resolveConfigValue(
  handlerName: string,
  envPrefix: string | undefined,
  key: string,
): string | undefined {
  // 1. 環境変数を最優先
  if (envPrefix) {
    const envKey = `CLIPR_${envPrefix}_${key.toUpperCase()}`
    const envValue = process.env[envKey]
    if (envValue !== undefined) return envValue
  }

  // 2. local スコープ (./.clipr/config.toml)
  const localValue = readToml('./.clipr/config.toml')?.[handlerName]?.[key]
  if (localValue !== undefined) return String(localValue)

  // 3. user スコープ (~/.config/clipr/config.toml)
  const userValue = readToml('~/.config/clipr/config.toml')?.[handlerName]?.[key]
  if (userValue !== undefined) return String(userValue)

  // 4. configSchema の default 値
  // ...

  return undefined
}
```

## TOML ライブラリ

Bun のネイティブ TOML サポートを優先使用する。シリアライズが未対応の場合は `smol-toml` をフォールバックとして使用する。

## グローバル設定（将来拡張）

ハンドラーに紐づかないグローバル設定（`default_template`, `output_dir`, `log_level` 等）は、コード内に `GLOBAL_CONFIG_SCHEMA: ConfigItem[]` として定数定義する。初回リリースではハンドラー設定のみを実装し、グローバル設定との CLI オプション統合は後回とする。

```typescript
// 将来の拡張イメージ
// src/config/schema.ts
export const GLOBAL_CONFIG_SCHEMA: ConfigItem[] = [
  { key: 'default_template', description: 'Default template name', type: 'string' },
  { key: 'output_dir', description: 'Default output directory', type: 'string' },
  { key: 'log_level', description: 'Log level (debug/info/warn/error)', type: 'string', default: 'info' },
]
```

## ファイル構成（新規追加）

```
src/
├── config/
│   ├── index.ts          # Config モジュールのエントリーポイント
│   ├── types.ts          # ConfigItem, HandlerConfig 等の型定義
│   ├── resolver.ts       # 設定値の解決ロジック（env > local > user）
│   ├── store.ts          # TOML ファイルの読み書き
│   └── schema.ts         # グローバル設定スキーマ（将来拡張用）
├── commands/
│   ├── config-set.ts     # config set サブコマンド
│   ├── config-show.ts    # config show サブコマンド
│   ├── config-list.ts    # config list サブコマンド
│   └── config-remove.ts  # config remove サブコマンド
```

## 機密値マスク

`secret: true` の設定値は `show` / `list` で表示する際にマスクする。

```
マスクルール: 先頭4文字を表示し、残りを **** に置換
例: "abc123def" → "abc1****"
    "gh"       → "****"（4文字未満は全マスク）
```

## カスタムハンドラーの config 対応

カスタムハンドラーは `configSchema` と `envPrefix` を定義することで config システムに参加できる。

```typescript
// ~/.config/clipr/handlers/my-site.ts
import type { Handler, ClipContext, ClipData } from 'clipr'

export default {
  name: 'my-site',
  envPrefix: 'MY_SITE',
  configSchema: [
    { key: 'api_key', description: 'My Site API Key', required: true, secret: true },
  ],

  status(ctx: ClipContext) {
    return {
      available: !!ctx.config.get('api_key'),
      reason: !ctx.config.get('api_key') ? 'api_key が未設定です' : undefined,
    }
  },

  match(url: string) {
    return url.startsWith('https://my-site.com/')
  },

  async fetch(url: string, ctx: ClipContext): Promise<ClipData> {
    const apiKey = ctx.config.get('api_key')
    // ...
    return { title: '...', content: '...' }
  },
} satisfies Handler
```

`configSchema` 未定義のカスタムハンドラーは `set` 引数なしの一覧には表示されないが、config 以外の機能は従来通り動作する。
