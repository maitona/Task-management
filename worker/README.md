# めぐり まとめ通知サーバー（Cloudflare Workers + KV + Web Push）セットアップ手順

完全無料・追加アプリ不要（ntfy 不要）・IP 制限なしで、**「めぐり」本体から iPhone / Android へ直接プッシュ通知**を送るためのセットアップ手順です。

---

## 1. Cloudflare Worker をデプロイする（PC / コマンドプロンプト）

1. [Cloudflare](https://dash.cloudflare.com/) で無料アカウントを作成します（初回のみ）。
2. `worker` フォルダに移動し、設定テンプレートをコピーします：
   ```bat
   cd worker
   copy wrangler.toml.example wrangler.toml
   ```
3. Cloudflare にログインします：
   ```bat
   npx wrangler login
   ```
4. Workers KV 名前空間を作成します：
   ```bat
   npx wrangler kv namespace create MEGURI_KV
   ```
   表示された `id = "..."` を `worker/wrangler.toml` の `YOUR_KV_NAMESPACE_ID` に貼り付けます。  
   （※`worker/wrangler.toml` は `.gitignore` 済みなので GitHub には上がりません）
5. Worker をデプロイします：
   ```bat
   npx wrangler deploy
   ```
   表示される URL（例: `https://meguri-notify.<サブドメイン>.workers.dev`）を控えます。
6. 認証トークン（任意の秘密文字列）と Web Push 用の VAPID 鍵を登録します：
   ```bat
   npx wrangler secret put AUTH_TOKEN
   node generate-vapid.mjs | npx wrangler secret put VAPID_JWK
   ```

## 2. スマホの「めぐり」で通知を有効化する

1. スマホのホーム画面から「めぐり」を開き、**「設定」タブ → まとめ通知** を開きます。
2. 通知を **ON** にし、希望の通知時刻（15分刻み）を選びます。
3. **Cloudflare Worker URL** と **秘密の認証トークン（AUTH_TOKEN）** を入力します。
4. **「この端末で通知を有効化」** ボタンをタップし、スマホの通知許可ダイアログで **「許可」** を押します。
5. **「テスト通知」** をタップし、「めぐり」アイコンからテスト通知が届けば完了です！

以降はタスクを追加・編集・完了するたびに今後60日分のまとめ通知が自動で同期され、タスクのある日だけ設定時刻に1通届きます。
