# クラウド無料デプロイ手順（Render / Docker対応）

**SOUL MEMORY TCG** は単一の Node.js サーバーでフロントエンド静的配信とリアルタイム PvP 用 WebSocket（`/ws`）を同時提供するため、**Render の無料 Web Service** や **Fly.io / Railway** へ簡単にデプロイして常設 HTTPS / WSS URL を発行できます。

---

## 方法1：Render で無料公開する（おすすめ・クレジットカード不要）

リポジトリ直下に設定済みの [`render.yaml`](./render.yaml) があるため、数クリックで公開できます。

### 手順
1. **GitHub にリポジトリをプッシュ**
   ```bash
   git init
   git add .
   git commit -m "Initial commit: SOUL MEMORY TCG"
   git branch -M main
   git remote add origin https://github.com/<あなたのユーザー名>/soul-memory-card-game.git
   git push -u origin main
   ```

2. **Render にサインアップ / ログイン**
   - [https://render.com](https://render.com) にアクセスし、GitHub アカウントでログインします。

3. **Blueprint（`render.yaml`）から作成**
   - ダッシュボード右上の **「New +」→「Blueprint」** をクリック。
   - 先ほどプッシュした `soul-memory-card-game` リポジトリを選択します。
   - `render.yaml` が自動検出され、以下の設定が読み込まれます：
     - **Plan**: `Free`
     - **Build Command**: `npm ci && npm run build`
     - **Start Command**: `npm run start`
     - **Health Check Path**: `/api/health`
     - **Environment**: `NODE_ENV=production`（`PORT` は Render が自動注入・サーバーは `0.0.0.0` に自動バインド）
   - **「Apply」** を押すとビルドとデプロイが開始されます（初回 2〜3 分）。

   > **手動で Web Service を作る場合**：
   > 「New +」→「Web Service」でリポジトリを選び、Build Command に `npm ci && npm run build`、Start Command に `npm run start`、Health Check Path に `/api/health`、Env Vars に `NODE_ENV=production` と `NPM_CONFIG_PRODUCTION=false` を設定してください。

4. **常設 URL でプレイ！**
   - デプロイ完了後、`https://soul-memory-card-game.onrender.com` のような常設 HTTPS URL が発行されます。
   - オンライン PvP の WebSocket は自動的に `wss://<ドメイン>/ws` で接続されます。
   - サーバー側 20秒間隔の `ping/pong` キープアライブ、クライアント自動再接続、および **60秒間の対戦スロット保持＆状態再同期** を搭載しているため、モバイル回線やプロキシ環境でも安定して対戦できます。

> **Render 無料プランの補足**：
> 15分間アクセスがないとスリープ状態に入り、次の初回アクセス時に起動まで 30〜50 秒ほどかかる場合があります。起動後は通常どおり快適にプレイ可能です。

---

## 方法2：Docker でデプロイ（Fly.io / Railway / 自社サーバー）

付属の [`Dockerfile`](./Dockerfile) を使って任意のコンテナ環境にデプロイできます。

### ローカルでの Docker 動作確認
```bash
docker build -t soul-memory-tcg .
docker run -p 3001:3001 soul-memory-tcg
```
ブラウザで `http://localhost:3001` を開くと起動確認できます（ヘルスチェック: `http://localhost:3001/api/health`）。

### Railway / Fly.io
- **Railway**: 新規プロジェクト → GitHub リポジトリを選択するだけで `Dockerfile` を自動検出し、HTTPS/WSS URL を発行します。
- **Fly.io**: `fly launch` → `fly deploy` で `Dockerfile` を使って即座にデプロイできます（`internal_port = 3001`）。
