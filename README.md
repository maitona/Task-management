# めぐり（周期タスク管理 PWA）

「3日に1回」「1週間に2回」「1か月に1回」といった周期タスクをカレンダーへ自動で均等配置し、タスクのある日だけ指定時刻に1通のまとめ通知を送る、自分専用のスマホ向けルーティン管理 PWA アプリです（iPhone / Android 両対応・完全無料運用）。

- **公開アプリ URL（GitHub Pages）**: https://maitona.github.io/Task-management/

---

## 主な機能

- **自動均等配置カレンダー ＆ 横スワイプ月移動**: 「N日／N週間／Nか月にM回」の頻度から間隔を自動計算して月カレンダーへ配置（月末開始の2月丸め・うるう年・3月復元対応）。左右スワイプや横スクロールで前後の月にスムーズに移動可能
- **単発予定（1回限りの予定）の追加**: 周期タスクだけでなく単発の予定も登録可能。カレンダーで選択中の日付を初期値にして追加でき、未実施時の「翌日以降に繰り越す / その日で消える」も設定可能
- **ジャンル別／組み合わせ／全体色分け表示**: カレンダー上部のトグルボタンで単体・複数・全体表示をワンタップ切替
- **今日のリスト ＆ 期限切れ繰り越し**: 当日予定＋未実施繰り越しタスクを一覧表示し、連続未実施回数（「前回未実施」「2回連続で未実施」など）を自動カウント。「完了済みを表示」トグル・**予定外タスクの当日完了**にも対応
- **ワンタップ操作 ＆ ドラッグ＆ドロップ**: カレンダータップでボトムシート（完了／編集／日付移動／削除）を表示。長押しドラッグ＆ドロップでも日付移動でき、「この回だけ移動／次回以降もずらす（過去記録保持）」を選択可能
- **片手親指操作 UI**: プルダウンを一切使わず、`＋ / －` ボタンとトグルボタン中心で構成
- **端末内保存 ＆ JSON バックアップ**: IndexedDB（Dexie.js）にローカル保存し、JSON ファイルの書き出し／読み込みでバックアップ・端末間移行が可能
- **タスクごとのプッシュ通知（Web Push）**: Cloudflare Workers + Workers KV + Web Push（RFC 8291 / 8292）により、追加アプリ不要で「めぐり」本体からプッシュ通知を配信。全体のまとめ通知時刻に加え、タスク・予定ごとに **「共通時刻 / 個別時刻（15分刻み）/ 通知OFF」** を設定可能

---

## スマホへのインストール方法（PWA）

公開 URL（https://maitona.github.io/Task-management/ ）をスマホで開き、ホーム画面に追加するとアドレスバーなしのアプリ（`standalone` モード）として使えます。

- **iPhone（Safari）**: 共有ボタン →「ホーム画面に追加」
- **Android（Chrome）**: 右上メニュー →「ホーム画面に追加」（または「アプリをインストール」）

> **更新が反映されないとき**: タスク一覧から「めぐり」をスワイプして完全終了し、1〜2回開き直すと最新版に切り替わります。

---

## 開発環境のセットアップ（ローカル実行）

### 前提条件
- **Node.js**（v20.19 以上 または v22.12 以上推奨）
- **Git**

### 手順
```bash
# 1. リポジトリを取得
git clone https://github.com/maitona/Task-management.git
cd Task-management

# 2. 依存パッケージをインストール
npm install

# 3. 開発サーバーを起動
npm run dev
```

### 主な npm スクリプト
| コマンド | 用途 |
|---|---|
| `npm run dev` | ローカル開発サーバーを起動 |
| `npm test` | Vitest 単体テストを実行（配置・履歴・繰り越し・DB・Web Push 暗号化など） |
| `npm run typecheck` | TypeScript 型チェック（`tsc -b`） |
| `npm run build` | 型チェック＋本番用 PWA ビルド（`dist/` に出力） |
| `npm run preview` | ビルド済み `dist/` のローカルプレビュー |

---

## デプロイ構成

### 1. フロントエンド（GitHub Pages）
- `main` ブランチへ push すると [`.github/workflows/deploy.yml`](./.github/workflows/deploy.yml) が自動実行され、`npm test` → `npm run build` → GitHub Pages 公開まで行います。
- 自分のフォークで公開する場合は、GitHub リポジトリの **Settings → Pages → Build and deployment → Source** を **「GitHub Actions」** に設定し、[`vite.config.ts`](./vite.config.ts) の `BASE_PATH` と [`src/sw.ts`](./src/sw.ts) のデフォルト URL をリポジトリ名に合わせて変更してください。

### 2. プッシュ通知サーバー（Cloudflare Workers + KV + Web Push）
- 通知機能は任意です（未設定でもタスク管理アプリとして全機能を利用できます）。
- 初めての方でも迷わず設定できる手順書（コマンド出力例・書き換え例・スマホ設定・個別時刻の使い方・2回目以降の更新手順つき）は **[`worker/README.md`](./worker/README.md)** を参照してください。

---

## セキュリティとプライバシー

- **タスクデータは端末内（IndexedDB）のみ**に保存され、GitHub リポジトリには含まれません。
- **秘密情報（Worker URL・認証トークン `AUTH_TOKEN`・VAPID 秘密鍵 `VAPID_JWK`・KV Namespace ID）はソースコードに一切含めず**、Cloudflare Worker Secrets・gitignored な `worker/wrangler.toml`・アプリ内設定（IndexedDB）のみで管理しています。

---

## ディレクトリ構成

```text
.
├── .github/workflows/deploy.yml   # GitHub Pages 自動テスト＆デプロイ
├── docs/design.md                 # 設計書・確定仕様・開発ロードマップ
├── public/                        # PWA アイコン類
├── src/
│   ├── components/                # UI コンポーネント（今日／カレンダー／設定／シート類）
│   ├── db/                        # IndexedDB（Dexie.js）永続化 ＆ JSON バックアップ
│   ├── logic/                     # UI 非依存の配置・履歴・繰り越し・通知生成ロジック（＋テスト）
│   ├── services/                  # Worker 同期・Web Push 購読クライアント（＋テスト）
│   ├── store/                     # React データコンテキスト（自動同期連携）
│   ├── types/                     # ドメイン型定義
│   ├── utils/                     # 日付・時刻・PWA 判定ユーティリティ
│   └── sw.ts                      # カスタム Service Worker（キャッシュ＋Web Push 受信）
└── worker/
    ├── index.mjs                  # Cloudflare Worker 本体（API ＆ 15分 Cron 照合）
    ├── webpush.mjs                # Web Crypto API による RFC 8291/8292 Web Push 実装
    ├── generate-vapid.mjs         # VAPID 鍵（JWK）生成スクリプト
    ├── wrangler.toml.example      # Wrangler 設定テンプレート（本番用 wrangler.toml は gitignore）
    └── README.md                  # Cloudflare Workers 通知サーバー構築手順
```

---

## 関連ドキュメント
- 設計書・確定仕様・開発ステップ: [`docs/design.md`](./docs/design.md)
- まとめ通知サーバー（Cloudflare Workers + Web Push）セットアップ手順: [`worker/README.md`](./worker/README.md)
- 原案仕様書: `周期タスク管理アプリ 仕様書.pdf`
