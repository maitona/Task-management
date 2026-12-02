# めぐり まとめ通知サーバー（Cloudflare Workers + KV + ntfy）セットアップ手順

完全無料で運用でき、秘密情報（Worker URL・認証トークン・ntfy トピック名）を GitHub に一切載せずにまとめ通知を有効化するための手順です。

---

## 1. スマホに `ntfy` アプリを入れる（無料）
- **iPhone**: App Store で「**ntfy**」をインストール
- **Android**: Google Play で「**ntfy**」をインストール
- 起動して通知の許可を **ON** にします

## 2. Cloudflare Worker をデプロイする（PC / PowerShell）

1. [Cloudflare](https://dash.cloudflare.com/) で無料アカウントを作成します（初回のみ）。
2. このリポジトリの `worker` フォルダに移動し、設定テンプレートをコピーします：
   ```powershell
   cd worker
   copy wrangler.toml.example wrangler.toml
   ```
3. Cloudflare にログインします（ブラウザが開くので許可）：
   ```powershell
   npx wrangler login
   ```
4. Workers KV 名前空間を作成します：
   ```powershell
   npx wrangler kv namespace create MEGURI_KV
   ```
   表示された `id = "..."` の値を、`worker/wrangler.toml` の `YOUR_KV_NAMESPACE_ID` に貼り付けます。  
   （※`worker/wrangler.toml` は `.gitignore` 済みなので GitHub には上がりません）
5. 秘密の認証トークン（任意の長いランダム文字列）を Worker に登録します：
   ```powershell
   npx wrangler secret put AUTH_TOKEN
   ```
6. **（推奨・429エラー対策）** `ntfy.sh` の無料アカウントを作成して Access Token を発行し、Worker に登録します：
   - https://ntfy.sh/app → 左メニュー「Sign up（無料）」でアカウント作成 → **Account → Access tokens → Generate access token**（`tk_...` で始まる文字列をコピー）
   - 以下を実行して `tk_...` を登録（Cloudflare の共有IP制限による `429` エラーを防ぎます）：
     ```powershell
     npx wrangler secret put NTFY_TOKEN
     ```
7. Worker をデプロイします：
   ```powershell
   npx wrangler deploy
   ```
   完了時に表示される URL（例: `https://meguri-notify.<サブドメイン>.workers.dev`）を控えます。

## 3. 「めぐり」の設定画面から接続してテスト通知を送る

1. スマホの「めぐり」を開き、**「設定」タブ → まとめ通知** を開きます。
2. 通知を **ON** にし、通知時刻（15分刻み）を選びます。
3. 以下の3つを入力します：
   - **Cloudflare Worker URL**: 手順2-6で控えた URL
   - **秘密の認証トークン**: 手順2-5で設定した文字列
   - **ntfy ランダムトピック名**: 右の **「生成」ボタン** を押して自動生成
4. スマホの **ntfy アプリ** を開き、`＋` ボタンから手順3で生成した **ntfy トピック名** を購読（Subscribe）します。
5. 「めぐり」の設定画面に戻り、**「保存して同期」** → **「テスト通知」** をタップします。
6. スマホに「めぐり（テスト通知）」が届いたらセットアップ完了です！

以降はタスクを追加・編集・完了するたびに今後60日分のまとめ通知が自動で同期され、タスクのある日だけ設定時刻に1通届きます。
