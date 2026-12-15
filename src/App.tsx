import { useCallback, useEffect, useState } from 'react';
import {
  Bookmark,
  BookOpenCheck,
  Cloud,
  Dices,
  LineChart,
  RefreshCw,
  SearchCheck,
} from 'lucide-react';
import { BasketAndRulesView } from './components/BasketAndRulesView';
import {
  HistoryCheckerView,
  type CheckerExternalPayload,
} from './components/HistoryCheckerView';
import { LatestDrawHero } from './components/LatestDrawHero';
import { PurchaseJournalView } from './components/PurchaseJournalView';
import {
  SmartPickerView,
  type CheckerSendInput,
  type JournalQuickLogItem,
  type TicketSaveInput,
} from './components/SmartPickerView';
import { TrendStatsView } from './components/TrendStatsView';
import { fetchDraws } from './lib/api';
import { formatTimeAgo, GAME_CONFIGS } from './lib/games';
import {
  computeEntryCost,
  guessNextIssue,
  loadJournalEntries,
  loadMonthlyBudget,
  saveJournalEntries,
  saveMonthlyBudget,
  type JournalEntry,
} from './lib/journal';
import type { DataSource, DrawRecord, GameType, SavedTicket } from './types/lottery';

type TabId = 'picker' | 'trends' | 'checker' | 'journal' | 'basket';

const STORAGE_KEY = 'caice_lab_saved_tickets_v1';

const WELFARE_GAMES: GameType[] = ['ssq', 'fc3d', 'kl8'];
const SPORTS_GAMES: GameType[] = ['dlt', 'pl3', 'pl5'];

function loadSavedTickets(): SavedTicket[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

const SOURCE_LABELS: Record<DataSource, { text: string; dot: string }> = {
  live: { text: '官方实时同步', dot: 'bg-emerald-500' },
  'edge-cache': { text: '边缘缓存', dot: 'bg-emerald-500' },
  'kv-cache': { text: 'KV 缓存', dot: 'bg-emerald-500' },
  snapshot: { text: '本地快照', dot: 'bg-amber-500' },
};

const EMPTY_DRAWS: Record<GameType, DrawRecord[]> = {
  ssq: [],
  dlt: [],
  fc3d: [],
  kl8: [],
  pl3: [],
  pl5: [],
};

const EMPTY_META: Record<
  GameType,
  { source: DataSource; updatedAt: string; colo?: string }
> = {
  ssq: { source: 'snapshot', updatedAt: '' },
  dlt: { source: 'snapshot', updatedAt: '' },
  fc3d: { source: 'snapshot', updatedAt: '' },
  kl8: { source: 'snapshot', updatedAt: '' },
  pl3: { source: 'snapshot', updatedAt: '' },
  pl5: { source: 'snapshot', updatedAt: '' },
};

export default function App() {
  const [game, setGame] = useState<GameType>('ssq');
  const [activeTab, setActiveTab] = useState<TabId>('picker');

  const [drawsByGame, setDrawsByGame] =
    useState<Record<GameType, DrawRecord[]>>(EMPTY_DRAWS);
  const [metaByGame, setMetaByGame] = useState(EMPTY_META);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const [savedTickets, setSavedTickets] = useState<SavedTicket[]>(() =>
    loadSavedTickets()
  );
  const [journalEntries, setJournalEntries] = useState<JournalEntry[]>(() =>
    loadJournalEntries()
  );
  const [monthlyBudget, setMonthlyBudget] = useState<number>(() =>
    loadMonthlyBudget()
  );
  const [checkerPayload, setCheckerPayload] =
    useState<CheckerExternalPayload | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(savedTickets));
    } catch {
      // Ignore quota errors
    }
  }, [savedTickets]);

  useEffect(() => {
    saveJournalEntries(journalEntries);
  }, [journalEntries]);

  useEffect(() => {
    saveMonthlyBudget(monthlyBudget);
  }, [monthlyBudget]);

  const loadGameData = useCallback(async (targetGame: GameType, forceRefresh = false) => {
    if (forceRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);

    try {
      const payload = await fetchDraws(targetGame, { limit: 200, refresh: forceRefresh });
      setDrawsByGame((prev) => ({ ...prev, [targetGame]: payload.draws }));
      setMetaByGame((prev) => ({
        ...prev,
        [targetGame]: {
          source: payload.source,
          updatedAt: payload.updatedAt,
          colo: payload.colo,
        },
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载开奖数据失败');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (drawsByGame[game].length === 0) {
      void loadGameData(game, false);
    } else {
      setLoading(false);
    }
  }, [game, drawsByGame, loadGameData]);

  // Auto-load draws for any other games referenced inside the Purchase Journal
  useEffect(() => {
    if (activeTab !== 'journal' || journalEntries.length === 0) return;
    const neededGames = Array.from(new Set(journalEntries.map((e) => e.game))).filter(
      (g) => drawsByGame[g].length === 0
    );
    for (const g of neededGames) {
      void loadGameData(g, false);
    }
  }, [activeTab, journalEntries, drawsByGame, loadGameData]);

  const currentDraws = drawsByGame[game];
  const currentMeta = metaByGame[game];
  const cfg = GAME_CONFIGS[game];
  const basketCountForGame = savedTickets.filter((t) => t.game === game).length;

  const normalizeTicketInput = (input: TicketSaveInput): SavedTicket => {
    const isOrderedDirect =
      GAME_CONFIGS[game].category === 'digits' && (input.digitMode ?? 'direct') === 'direct';
    return {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      game,
      front: isOrderedDirect
        ? [...input.front]
        : [...input.front].sort((a, b) => a - b),
      back: [...input.back].sort((a, b) => a - b),
      danFront: input.danFront ? [...input.danFront].sort((a, b) => a - b) : undefined,
      danBack: input.danBack ? [...input.danBack].sort((a, b) => a - b) : undefined,
      positions: input.positions,
      digitMode: input.digitMode,
      kl8Play: input.kl8Play,
      strategy: input.strategy,
      createdAt: new Date().toISOString(),
    };
  };

  const handleSaveTicket = (input: TicketSaveInput) => {
    const ticket = normalizeTicketInput(input);
    setSavedTickets((prev) => [ticket, ...prev].slice(0, 150));
  };

  const handleSaveBatch = (items: TicketSaveInput[]) => {
    const batch = items.map((item) => normalizeTicketInput(item));
    setSavedTickets((prev) => [...batch, ...prev].slice(0, 150));
  };

  const handleDeleteTicket = (id: string) => {
    setSavedTickets((prev) => prev.filter((t) => t.id !== id));
  };

  const handleClearGameTickets = () => {
    setSavedTickets((prev) => prev.filter((t) => t.game !== game));
  };

  const handleSendToChecker = (payload: CheckerSendInput) => {
    setCheckerPayload({ ...payload, nonce: Date.now() });
    setActiveTab('checker');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleAddJournalEntry = (entry: JournalEntry) => {
    setJournalEntries((prev) => [entry, ...prev].slice(0, 500));
  };

  const handleQuickLogFromPicker = (items: JournalQuickLogItem[]) => {
    const today = new Date().toISOString().slice(0, 10);
    const nowIso = new Date().toISOString();
    const targetIssue = guessNextIssue(currentDraws[0]?.issue) || currentDraws[0]?.issue || '';
    const newEntries: JournalEntry[] = items.map((item, idx) => {
      const calc = computeEntryCost({
        game,
        front: item.front,
        back: item.back,
        danFront: item.danFront,
        danBack: item.danBack,
        positions: item.positions,
        digitMode: item.digitMode,
        kl8Play: item.kl8Play,
        multiplier: 1,
      });
      return {
        id: `j-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        game,
        issue: targetIssue,
        purchaseDate: today,
        front: [...item.front],
        back: [...item.back],
        danFront: item.danFront ? [...item.danFront] : undefined,
        danBack: item.danBack ? [...item.danBack] : undefined,
        positions: item.positions,
        digitMode: item.digitMode,
        kl8Play: item.kl8Play,
        multiplier: 1,
        betCount: calc.betCount,
        cost: calc.cost,
        methodTag: item.methodTag,
        note: item.note,
        createdAt: nowIso,
      };
    });
    setJournalEntries((prev) => [...newEntries, ...prev].slice(0, 500));
  };

  const handleDeleteJournalEntry = (id: string) => {
    setJournalEntries((prev) => prev.filter((e) => e.id !== id));
  };

  const handleImportJournalEntries = (imported: JournalEntry[]) => {
    setJournalEntries((prev) => {
      const existingIds = new Set(prev.map((e) => e.id));
      const fresh = imported.filter((e) => e && e.id && !existingIds.has(e.id));
      return [...fresh, ...prev].slice(0, 500);
    });
  };

  const sourceBadge = SOURCE_LABELS[currentMeta.source];

  const renderGameButton = (g: GameType) => {
    const itemCfg = GAME_CONFIGS[g];
    const active = game === g;
    return (
      <button
        key={g}
        type="button"
        onClick={() => {
          setGame(g);
          setCheckerPayload(null);
        }}
        className={`rounded-lg px-2.5 sm:px-3 py-1.5 text-xs font-bold transition whitespace-nowrap cursor-pointer ${
          active
            ? 'bg-white text-[#14171F] shadow-xs'
            : 'text-[#5A6270] hover:text-[#14171F]'
        }`}
      >
        {itemCfg.shortName}
        <span
          className={`hidden xl:inline ml-1 font-num text-[10px] font-normal ${
            active ? 'text-[#D92D20]' : 'text-[#8B92A0]'
          }`}
        >
          {itemCfg.badge}
        </span>
      </button>
    );
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F7F6F2] text-[#14171F]">
      {/* Sticky Top Header */}
      <header className="sticky top-0 z-40 border-b border-[#E6E4DD] bg-[#F7F6F2]/92 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2.5 px-4 sm:px-6 py-2.5">
          {/* Brand */}
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#14171F] shadow-xs shrink-0">
              <div className="relative flex items-center">
                <span className="h-3 w-3 rounded-full bg-[#D92D20]" />
                <span className="-ml-1 h-2.5 w-2.5 rounded-full bg-[#1D5FD6] ring-2 ring-[#14171F]" />
              </div>
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <span className="text-sm sm:text-base font-bold tracking-tight text-[#14171F]">
                  彩策 Lab
                </span>
                <span className="hidden sm:inline-flex items-center gap-1 rounded-md bg-[#ECEAE3] px-1.5 py-0.5 text-[10px] font-medium text-[#565E6D]">
                  <Cloud className="h-2.5 w-2.5 text-[#F38020]" />
                  CF Pages
                </span>
              </div>
              <p className="hidden md:block text-[10px] text-[#6E7685] leading-none mt-0.5">
                六大彩种 · 情绪选号 · 走势 · 复盘账本
              </p>
            </div>
          </div>

          {/* Center: Grouped 6-Game Switcher */}
          <div className="order-3 lg:order-2 w-full lg:w-auto overflow-x-auto pb-0.5 lg:pb-0">
            <div className="inline-flex items-center gap-1.5 rounded-xl bg-[#EAE8E1] p-1 border border-[#DFDDD4]">
              <div className="inline-flex items-center gap-0.5">
                <span className="px-1.5 text-[10px] font-bold text-[#B42318] select-none">
                  福彩
                </span>
                {WELFARE_GAMES.map(renderGameButton)}
              </div>
              <span className="h-4 w-px bg-[#D3CFC4]" aria-hidden="true" />
              <div className="inline-flex items-center gap-0.5">
                <span className="px-1.5 text-[10px] font-bold text-[#1849A9] select-none">
                  体彩
                </span>
                {SPORTS_GAMES.map(renderGameButton)}
              </div>
            </div>
          </div>

          {/* Right: Live Data Sync Status & Refresh */}
          <div className="order-2 lg:order-3 flex items-center gap-2">
            <div className="hidden xl:flex items-center gap-1.5 rounded-xl border border-[#E2DFD6] bg-white px-2.5 py-1.5 text-xs text-[#565E6D]">
              <span className={`h-2 w-2 rounded-full ${sourceBadge.dot}`} />
              <span>{sourceBadge.text}</span>
              {currentMeta.updatedAt && (
                <span className="font-num text-[11px] text-[#8A92A0]">
                  · {formatTimeAgo(currentMeta.updatedAt)}
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={() => void loadGameData(game, true)}
              disabled={refreshing}
              title="强制从官方接口刷新最新开奖数据"
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E2DFD6] bg-white px-3 py-1.5 text-xs font-medium text-[#14171F] transition hover:border-[#14171F] disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">同步开奖</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 sm:px-6 py-5 sm:py-6 space-y-5">
        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800 flex items-center justify-between">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => void loadGameData(game, true)}
              className="underline font-semibold cursor-pointer"
            >
              重试
            </button>
          </div>
        )}

        {/* Latest Draw Hero */}
        <LatestDrawHero
          game={game}
          latestDraw={currentDraws[0]}
          onQuickCheckLatest={() => {
            setActiveTab('checker');
          }}
        />

        {/* Workspace Navigation Tabs (Clean 5-Tab Layout) */}
        <nav
          aria-label="主功能切换"
          className="flex flex-wrap items-center gap-1.5 border-b border-[#E4E1D8]"
        >
          {(
            [
              { id: 'picker', label: '智能选号', icon: Dices },
              { id: 'trends', label: '走势统计', icon: LineChart },
              { id: 'checker', label: '历史核对', icon: SearchCheck },
              {
                id: 'journal',
                label: '复盘账本',
                icon: BookOpenCheck,
                badge: journalEntries.length,
                badgeTone: 'blue' as const,
              },
              {
                id: 'basket',
                label: '号篮与规则',
                icon: Bookmark,
                badge: basketCountForGame,
                badgeTone: 'red' as const,
              },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`relative inline-flex items-center gap-1.5 whitespace-nowrap rounded-t-xl px-3.5 sm:px-4 py-2.5 text-xs sm:text-sm font-semibold transition cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#14171F]/20 ${
                  active
                    ? 'bg-white text-[#14171F] border border-b-white border-[#E4E1D8] -mb-px'
                    : 'text-[#646C7B] hover:text-[#14171F] hover:bg-white/60 border border-transparent'
                }`}
              >
                <Icon className={`h-4 w-4 ${active ? 'text-[#D92D20]' : 'text-[#848C9B]'}`} />
                {tab.label}
                {'badge' in tab && tab.badge > 0 && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 font-num text-[10px] font-bold text-white leading-none ${
                      tab.badgeTone === 'blue' ? 'bg-[#1D5FD6]' : 'bg-[#D92D20]'
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Active View */}
        {activeTab !== 'journal' && currentDraws.length === 0 ? (
          <div className="rounded-2xl border border-[#E6E4DD] bg-white p-12 text-center text-sm text-[#757E8F]">
            {loading ? `正在加载 ${cfg.name} 近 200 期开奖数据…` : `正在准备 ${cfg.name} 数据…`}
          </div>
        ) : (
          <div className="pt-1">
            {activeTab === 'picker' && (
              <SmartPickerView
                key={`picker-${game}`}
                game={game}
                draws={currentDraws}
                onSaveTicket={handleSaveTicket}
                onSaveBatch={handleSaveBatch}
                onSendToChecker={handleSendToChecker}
                onLogToJournal={handleQuickLogFromPicker}
                onOpenJournal={() => {
                  setActiveTab('journal');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              />
            )}

            {activeTab === 'trends' && (
              <TrendStatsView key={`trends-${game}`} game={game} draws={currentDraws} />
            )}

            {activeTab === 'checker' && (
              <HistoryCheckerView
                key={`checker-${game}`}
                game={game}
                draws={currentDraws}
                savedTickets={savedTickets}
                initialPayload={checkerPayload}
              />
            )}

            {activeTab === 'journal' && (
              <PurchaseJournalView
                currentGame={game}
                drawsByGame={drawsByGame}
                entries={journalEntries}
                monthlyBudget={monthlyBudget}
                savedTickets={savedTickets}
                onAddEntry={handleAddJournalEntry}
                onDeleteEntry={handleDeleteJournalEntry}
                onImportEntries={handleImportJournalEntries}
                onUpdateBudget={setMonthlyBudget}
                onRefreshGame={(targetGame) => void loadGameData(targetGame, true)}
              />
            )}

            {activeTab === 'basket' && (
              <BasketAndRulesView
                game={game}
                draws={currentDraws}
                savedTickets={savedTickets}
                dataSource={currentMeta.source}
                edgeColo={currentMeta.colo}
                onDeleteTicket={handleDeleteTicket}
                onClearGameTickets={handleClearGameTickets}
                onSendToChecker={handleSendToChecker}
              />
            )}
          </div>
        )}
      </main>

      {/* Footer */}
      <footer className="mt-10 border-t border-[#E6E4DD] bg-white/70">
        <div className="mx-auto flex max-w-7xl flex-col sm:flex-row items-center justify-between gap-2 px-4 sm:px-6 py-4 text-xs text-[#757E8F]">
          <p>
            彩策 Lab · 仅供彩票数据分析、走势研究与理性复盘参考；开奖为独立随机事件，请理性购彩、禁止未成年人购彩。
          </p>
          <p className="font-num text-[11px] text-[#8B92A0]">
            Cloudflare Pages + Functions · {cfg.shortName}近 {currentDraws.length} 期样本
          </p>
        </div>
      </footer>
    </div>
  );
}
