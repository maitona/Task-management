# めぐり（Task-management）

「何日に何回」という周期タスクをカレンダーへ自動で均等配置し、タスクのある日は指定時刻に1通のまとめ通知を送る、自分専用のスマホ向けルーティン管理 PWA アプリ（iPhone / Android 両対応）。

## アプリ URL（GitHub Pages）
- https://maitona.github.io/Task-management/

> iPhone（Safari）または Android（Chrome）で開き、「ホーム画面に追加」するとアプリ（`standalone` 表示）として利用できます。

## ドキュメント
- 設計書・確定仕様・開発ステップ: [`docs/design.md`](./docs/design.md)
- まとめ通知サーバー（Cloudflare Workers + Web Push）セットアップ手順: [`worker/README.md`](./worker/README.md)
- 原案仕様書: `周期タスク管理アプリ 仕様書.pdf`
