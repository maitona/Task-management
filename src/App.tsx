import { useState } from 'react';
import { CalendarDays, CheckCircle2, Settings, Smartphone } from 'lucide-react';
import { formatJapaneseDate, isStandaloneDisplayMode } from './utils/pwa';

type TabKey = 'today' | 'calendar' | 'settings';

const TABS: { key: TabKey; label: string; icon: typeof CheckCircle2 }[] = [
  { key: 'today', label: '今日', icon: CheckCircle2 },
  { key: 'calendar', label: 'カレンダー', icon: CalendarDays },
  { key: 'settings', label: '設定', icon: Settings },
];

function detectStandalone(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return isStandaloneDisplayMode(window.matchMedia?.bind(window), nav.standalone);
}

export function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('today');
  const todayLabel = formatJapaneseDate(new Date());
  const standalone = detectStandalone();

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col bg-[#f7f6f2] text-[#1c2422]">
      <header className="safe-top sticky top-0 z-10 border-b border-teal-950/8 bg-[#f7f6f2]/95 px-5 pb-3 backdrop-blur">
        <div className="flex items-baseline justify-between">
          <div className="flex items-center gap-2">
            <img
              src="./favicon.svg"
              alt="めぐり"
              className="h-7 w-7 rounded-lg shadow-xs"
            />
            <h1 className="text-xl font-bold tracking-tight text-teal-950">めぐり</h1>
          </div>
          <span className="text-sm font-medium text-[#5c6b66]">{todayLabel}</span>
        </div>
      </header>

      <main className="flex-1 px-4 pt-5 pb-28">
        <section className="rounded-2xl border border-teal-900/10 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-50 px-3 py-1 text-xs font-semibold text-teal-800">
              <Smartphone className="h-3.5 w-3.5" />
              {standalone ? 'ホーム画面アプリ（standalone）' : 'ブラウザ表示中'}
            </span>
            <span className="text-xs font-medium text-[#5c6b66]">Step 1</span>
          </div>

          {activeTab === 'today' && (
            <div className="mt-4 space-y-3">
              <h2 className="text-lg font-bold text-teal-950">今日のリスト</h2>
              <p className="text-sm leading-relaxed text-[#5c6b66]">
                「めぐり」の PWA ベースが完成しました。次のステップで周期タスクの自動配置・保存機能を追加していきます。
              </p>
              <div className="rounded-xl bg-[#f7f6f2] p-3.5 text-xs leading-relaxed text-[#4b5a55]">
                {standalone ? (
                  <p className="font-medium text-teal-800">
                    standalone モードでの起動を確認できました。アドレスバーなしでアプリのように表示されています。
                  </p>
                ) : (
                  <p>
                    スマホからホーム画面へ追加して起動すると、このバッジが「ホーム画面アプリ（standalone）」に切り替わります。
                  </p>
                )}
              </div>
            </div>
          )}

          {activeTab === 'calendar' && (
            <div className="mt-4 space-y-3">
              <h2 className="text-lg font-bold text-teal-950">カレンダー</h2>
              <p className="text-sm leading-relaxed text-[#5c6b66]">
                Step 5 で月カレンダー表示とジャンル切替トグルを実装予定です。
              </p>
            </div>
          )}

          {activeTab === 'settings' && (
            <div className="mt-4 space-y-3">
              <h2 className="text-lg font-bold text-teal-950">設定</h2>
              <p className="text-sm leading-relaxed text-[#5c6b66]">
                Step 4 でジャンル管理・既定ルール・バックアップ、Step 9 でまとめ通知の設定を実装予定です。
              </p>
            </div>
          )}
        </section>
      </main>

      <nav
        aria-label="メインナビゲーション"
        className="safe-bottom fixed inset-x-0 bottom-0 z-20 border-t border-teal-950/10 bg-white/95 backdrop-blur"
      >
        <div className="mx-auto grid max-w-md grid-cols-3 px-2 pt-2">
          {TABS.map(({ key, label, icon: Icon }) => {
            const isActive = activeTab === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setActiveTab(key)}
                aria-current={isActive ? 'page' : undefined}
                className={`flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl text-xs font-semibold transition-colors ${
                  isActive
                    ? 'bg-teal-50 text-teal-800'
                    : 'text-[#5c6b66] active:bg-teal-950/5'
                }`}
              >
                <Icon className="h-5 w-5" strokeWidth={isActive ? 2.4 : 2} />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

export default App;
