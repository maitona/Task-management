# めぐり まとめ通知サーバー（Cloudflare Workers + KV + Web Push）セットアップ手順

完全無料・追加アプリ不要・共有 IP 制限なしで、**「めぐり」本体から iPhone / Android へ直接プッシュ通知**を送るためのセットアップ手順です。

---

## 構成のしくみ

1. 「めぐり」でタスクを編集・完了すると、今後60日分の「日付 → まとめ通知文」と通知時刻が Cloudflare Workers KV へ自動保存されます。
2. Cloudflare Worker の Cron Trigger（15分おき）が日本時間（JST）で設定時刻と照合し、タスクがある日だけ登録済み端末へ Web Push（RFC 8291 / 8292）で1通送信します。
3. 秘密情報（`AUTH_TOKEN`・`VAPID_JWK`・`wrangler.toml` の KV ID）は一切 GitHub に上げずに運用できます。

---

## 1. Cloudflare Worker をデプロイする（PC）

### 前提
- [Cloudflare](https://dash.cloudflare.com/) の無料アカウント（初回のみ作成）
- Node.js がインストールされた PC（Windows コマンドプロンプト / PowerShell / macOS ターミナル）

### 手順

1. このリポジトリの `worker` フォルダへ移動し、設定テンプレートをコピーします：
   ```bat
   cd worker
   copy wrangler.toml.example wrangler.toml
   ```
   *(macOS / Linux の場合は `cp wrangler.toml.example wrangler.toml`)*

2. Cloudflare にログインします（ブラウザが開くので許可）：
   ```bat
   npx wrangler login
   ```

3. Workers KV 名前空間を作成します：
   ```bat
   npx wrangler kv namespace create MEGURI_KV
   ```
   出力された `id = "..."` を、`worker/wrangler.toml` の `YOUR_KV_NAMESPACE_ID` に貼り付けます。  
   *(※ `worker/wrangler.toml` は `.gitignore` 済みなので GitHub には上がりません)*

4. Worker をデプロイします（初回のみ `workers.dev` サブドメイン登録の確認が出るので、好きな小文字英数字を入力）：
   ```bat
   npx wrangler deploy
   ```
   完了時に表示される URL（例: `https://meguri-notify.<サブドメイン>.workers.dev`）を控えます。

5. 認証トークン（任意の秘密文字列）と Web Push 用の VAPID 鍵をシークレット登録します：
   ```bat
   npx wrangler secret put AUTH_TOKEN
   node generate-vapid.mjs | npx wrangler secret put VAPID_JWK
   ```
   - `AUTH_TOKEN`: 任意の秘密文字列（英数字16〜32文字程度）を入力して Enter（画面には表示されません）
   - `VAPID_JWK`: 上記のコマンド1行で自動生成＆登録されます

---

## 2. スマホの「めぐり」で通知を有効化する

> **iPhone をご利用の場合**: Web Push は Safari の通常タブではなく、**ホーム画面に追加した「めぐり」アプリ（iOS 16.4 以降）** から開いたときのみ利用できます。

1. ホーム画面の「めぐり」を開き、**「設定」タブ → まとめ通知** を開きます。
2. 通知を **ON** にし、通知時刻（15分刻み）を選びます。
3. 以下の2つを入力します：
   - **Cloudflare Worker URL**: 手順1-4で控えた URL
   - **秘密の認証トークン（AUTH_TOKEN）**: 手順1-5で決めた文字列
4. **「この端末で通知を有効化」** をタップし、OS の通知許可ダイアログで **「許可」** を選びます。
5. **「テスト通知」** をタップし、「めぐり」アイコンから通知が届けば完了です！

---

## トラブルシューティング

- **初回デプロイ直後に接続エラーになる**: 新規 `workers.dev` サブドメインの DNS 反映に 1〜3 分かかることがあります。少し待ってから再試行してください。
- **`401 Unauthorized` が出る**: アプリに入力した認証トークンと `AUTH_TOKEN` が一致していません。`npx wrangler secret put AUTH_TOKEN` で再登録して合わせてください。
- **端末を買い替えた／複数端末で受け取りたい**: 新しい端末の「めぐり」で同じ Worker URL・認証トークンを入力し、「この端末で通知を有効化」を押すだけで追加登録されます（古い無効端末は送信時に自動削除されます）。
- **アプリ更新後に最新画面が出ない**: スマホのアプリ履歴から「めぐり」をスワイプ終了し、1〜2回開き直してください。
