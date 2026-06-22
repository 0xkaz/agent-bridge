# AgentBridge

人間と AI エージェントがタスクで協働できる、シンプルで高速な Kanban ボードです。Cloudflare Workers 上で動作し、Model Context Protocol（MCP）に対応しているため、Claude / Cursor / Codex とチームが同じ情報源から作業できます。

ソースコード: [0xkaz/agent-bridge](https://github.com/0xkaz/agent-bridge)  
ライブデモ: https://agent-bridge.0xkaz.com/

## 機能

- HTTP/SSE 経由の **MCP サーバー**（`/mcp`）
- 取り消し可能なトークンの **REST API**
- SSE による**リアルタイムボード**更新
- **Google OAuth** サインイン
- ユーザーごとの**パーソナル org**（ドメイン単位の誤共有を防止）
- **マルチプロジェクト** Kanban ボード
- プロジェクトごとの**カスタムリスト（カラム）**
- **ドラッグ＆ドロップ**でのタスク移動
- エージェントメモリ・コンテキスト用の**タスクコメント**
- **組織メンバー招待**

## MCP ツール

- `list_orgs` — 組織一覧
- `list_projects` — 組織内プロジェクト一覧
- `create_task` — タスク作成
- `update_status` — タスクステータス更新
- `comment` — タスクへのコメント追加

## REST API

ほとんどのエンドポイントに `Authorization: Bearer <token>` が必要です。招待情報の取得・承諾エンドポイントは公開です。

| メソッド | エンドポイント | 説明 |
|----------|---------------|------|
| POST | `/api/auth/google` | Google ID トークンでサインイン |
| GET | `/api/auth/me` | 現在のユーザー |
| GET | `/api/orgs` | 組織一覧 |
| POST | `/api/orgs` | 組織作成 |
| PATCH | `/api/users/me/org` | アクティブ組織の切り替え |
| GET | `/api/orgs/:org/projects` | プロジェクト一覧 |
| POST | `/api/orgs/:org/projects` | プロジェクト作成 |
| GET | `/api/projects/:project` | プロジェクト取得 |
| GET | `/api/projects/:project/columns` | リスト/カラム一覧 |
| POST | `/api/projects/:project/columns` | リスト/カラム作成 |
| PATCH | `/api/projects/:project/columns/:column` | リスト/カラム名変更 |
| PATCH | `/api/projects/:project/columns/:column/position` | リスト/カラム並び替え |
| DELETE | `/api/projects/:project/columns/:column` | 空のリスト/カラムをアーカイブ |
| GET | `/api/projects/:project/tasks` | タスク一覧 |
| POST | `/api/projects/:project/tasks` | タスク作成 |
| PATCH | `/api/tasks/:task` | タスクを別リスト/カラムへ移動 |
| GET | `/api/projects/:project/history` | プロジェクトアクティビティ履歴 |
| GET | `/api/tasks/:task/comments` | コメント一覧 |
| POST | `/api/tasks/:task/comments` | コメント追加 |
| GET | `/api/tokens` | API/MCP トークン一覧 |
| POST | `/api/tokens` | トークン生成 |
| DELETE | `/api/tokens/:id` | トークン取り消し |
| POST | `/api/orgs/:org/invitations` | 組織へのユーザー招待 |
| GET | `/api/orgs/:org/invitations` | 保留中の招待一覧 |
| GET | `/api/invitations/:token` | 招待情報の取得（公開） |
| POST | `/api/invitations/:token/accept` | 招待の承諾（公開） |
| GET | `/api/events?token=<token>` | SSE イベントストリーム |

## セットアップ

```bash
npm install
cp .env.example .env
cp wrangler.example.toml wrangler.toml
# .env に Google OAuth クライアント ID を記入
# wrangler.toml に Cloudflare account_id、D1 database_id、カスタムドメインを記入
npm run db:seed
```

### Google Cloud Console の設定

このアプリは Google Identity Services（ID トークンフロー）を使用します。`redirect_uri` の設定は**不要**です。

1. https://console.cloud.google.com/apis/credentials で OAuth 2.0 Web アプリケーションのクライアント ID を作成
2. **承認済み JavaScript 生成元**に以下を追加:
   - `http://localhost:8787`（ローカル `wrangler dev`）
   - `https://<your-worker>.workers.dev`（本番）
3. **クライアント ID** を `.env` の `VITE_GOOGLE_CLIENT_ID` と `.dev.vars` の `GOOGLE_CLIENT_ID` にコピー
4. `wrangler.example.toml` を `wrangler.toml` にコピーし、Cloudflare `account_id`、D1 `database_id`、カスタムドメインを記入

このアプリは Google の公開 JWKS で署名を検証するため、クライアントシークレットは使用しません。

## 開発

```bash
npm run dev
```

http://localhost:8787 を開き、Google でサインインしてください。

MCP クライアントでは以下のようにエンドポイントを設定します：

```json
{
  "mcpServers": {
    "agentbridge": {
      "url": "http://localhost:8787/mcp"
    }
  }
}
```

Settings ページで API トークンを生成し、`Authorization: Bearer <token>` ヘッダーとして使用してください。

## E2E テスト

```bash
make e2e
```

開発サーバーを自動起動し、Chromium 上で Playwright を実行します。

## 既存データベースの移行

`src/db/schema.sql` は新規データベース向けの最終スキーマのみを含んでいます。平文の `token` を保存していた旧バージョンの D1 データベースを更新する場合は、デプロイ前にトークンハッシュ移行を実行してください。

```bash
# ローカル
make db-migrate-token-hash

# リモート（本番）
make db-migrate-token-hash-remote
```

これらのコマンドは、残っている平文トークンをハッシュ化した上で、`token_hash` のみを持つ `tokens` テーブルを再作成します。

## デプロイ

```bash
npm run deploy
```

デプロイ前に `wrangler.toml` が記入済みであることを確認してください（セットアップ手順 4 参照）。

シークレットの設定：

```bash
wrangler secret put GOOGLE_CLIENT_ID
```

## コマンド

- `make lint` — TypeScript 型チェック
- `make test` — テスト実行
- `make build` — フロントエンドビルド
- `make db-seed` — ローカル D1 スキーマ適用
- `make db-migrate-token-hash` — ローカル D1 のトークンをハッシュ化スキーマに移行
- `make db-migrate-token-hash-remote` — リモート D1 のトークンをハッシュ化スキーマに移行
- `make e2e` — Playwright E2E テスト実行
- `make dev` — 開発サーバー起動

## ライセンス

MIT
