import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  BookOpenCheck,
  CheckCircle2,
  Cloud,
  Dices,
  Info,
  LineChart,
  PenLine,
  RefreshCw,
  SearchCheck,
  X,
} from 'lucide-react';
import { BasketAndRulesView } from './components/BasketAndRulesView';
import {
  HistoryCheckerView,
  type CheckerExternalPayload,
} from './components/HistoryCheckerView';
import { LatestDrawHero } from './components/LatestDrawHero';
import { ManualDrawModal } from './components/ManualDrawModal';
import { PurchaseJournalView } from './components/PurchaseJournalView';
import {
  SmartPickerView,
  type CheckerSendInput,
  type JournalQuickLogItem,
  type TicketSaveInput,
} from './components/SmartPickerView';
import { TrendStatsView } from './components/TrendStatsView';
import { fetchDraws } from './lib/api';
import {
  formatTimeAgo,
  GAME_CONFIGS,
  GAME_LIST,
  isLatestDrawBehindSchedule,
} from './lib/games';
import {
  computeEntryCost,
  guessNextIssue,
  loadJournalEntries,
  loadMonthlyBudget,
  saveJournalEntries,
  saveMonthlyBudget,
  type JournalEntry,
} from './lib/journal';
import {
  loadManualDraws,
  mergeDrawsWithManual,
  saveManualDraws,
  type ManualDrawsMap,
} from './lib/manualDraws';
import type {
  DataSource,
  DrawRecord,
  GameType,
  SavedTicket,
  UpstreamProvider,
} from './types/lottery';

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

interface GameMeta {
  source: DataSource;
  upstream?: UpstreamProvider;
  updatedAt: string;
  colo?: string;
}

function getSourceBadge(meta: GameMeta): { text: string; dot: string } {
  if (meta.source === 'live') {
    return {
      text: meta.upstream === 'official' ? '官方实时' : '乐彩网实时',
      dot: 'bg-emerald-500',
    };
  }
  if (meta.source === 'edge-cache') {
    return {
      text: meta.upstream === '17500' ? '乐彩网缓存' : '边缘缓存',
      dot: 'bg-emerald-500',
    };
  }
  if (meta.source === 'kv-cache') {
    return { text: 'KV 缓存', dot: 'bg-emerald-500' };
  }
  return {
    text: meta.upstream === '17500' ? '乐彩网快照' : '本地快照',
    dot: 'bg-amber-500',
  };
}

const EMPTY_DRAWS: Record<GameType, DrawRecord[]> = {
  ssq: [],
  dlt: [],
  fc3d: [],
  kl8: [],
  pl3: [],
  pl5: [],
};

const EMPTY_META: Record<GameType, GameMeta> = {
  ssq: { source: 'snapshot', updatedAt: '' },
  dlt: { source: 'snapshot', updatedAt: '' },
  fc3d: { source: 'snapshot', updatedAt: '' },
  kl8: { source: 'snapshot', updatedAt: '' },
  pl3: { source: 'snapshot', updatedAt: '' },
  pl5: { source: 'snapshot', updatedAt: '' },
};

interface SyncBanner {
  tone: 'success' | 'info' | 'warn';
  message: string;
  showManualLink?: boolean;
}

export default function App() {
  const [game, setGame] = useState<GameType>('ssq');
  const [activeTab, setActiveTab] = useState<TabId>('picker');

  const [rawDrawsByGame, setRawDrawsByGame] =
    useState<Record<GameType, DrawRecord[]>>(EMPTY_DRAWS);
  const [manualDraws, setManualDraws] = useState<ManualDrawsMap>(() => loadManualDraws());
  const [metaByGame, setMetaByGame] = useState<Record<GameType, GameMeta>>(EMPTY_META);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [refreshingAll, setRefreshingAll] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [syncBanner, setSyncBanner] = useState<SyncBanner | null>(null);
  const [manualModalOpen, setManualModalOpen] = useState<boolean>(false);

  const rawDrawsRef = useRef(rawDrawsByGame);
  rawDrawsRef.current = rawDrawsByGame;
  const autoCheckedStaleRef = useRef<Set<GameType>>(new Set());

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

  useEffect(() => {
    saveManualDraws(manualDraws);
  }, [manualDraws]);

  // Derived draws combining upstream draws + user manual insurance overrides
  const drawsByGame = useMemo<Record<GameType, DrawRecord[]>>(
    () => ({
      ssq: mergeDrawsWithManual(rawDrawsByGame.ssq, manualDraws.ssq),
      dlt: mergeDrawsWithManual(rawDrawsByGame.dlt, manualDraws.dlt),
      fc3d: mergeDrawsWithManual(rawDrawsByGame.fc3d, manualDraws.fc3d),
      kl8: mergeDrawsWithManual(rawDrawsByGame.kl8, manualDraws.kl8),
      pl3: mergeDrawsWithManual(rawDrawsByGame.pl3, manualDraws.pl3),
      pl5: mergeDrawsWithManual(rawDrawsByGame.pl5, manualDraws.pl5),
    }),
    [rawDrawsByGame, manualDraws]
  );

  const loadGameData = useCallback(
    async (
      targetGame: GameType,
      forceRefresh = false,
      options: { showFeedback?: boolean } = {}
    ) => {
      const showFeedback = options.showFeedback ?? forceRefresh;
      const prevLatestIssue = rawDrawsRef.current[targetGame]?.[0]?.issue ?? '';

      if (forceRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);

      try {
        const payload = await fetchDraws(targetGame, { limit: 200, refresh: forceRefresh });
        setRawDrawsByGame((prev) => ({ ...prev, [targetGame]: payload.draws }));
        setMetaByGame((prev) => ({
          ...prev,
          [targetGame]: {
            source: payload.source,
            upstream: payload.upstream,
            updatedAt: payload.updatedAt,
            colo: payload.colo,
          },
        }));

        const latest = payload.draws[0];
        const gameCfg = GAME_CONFIGS[targetGame];

        // If past 22:00 BJT on a draw day and initial non-forced load returned cached/snapshot
        // data that is still missing today's draw, auto-trigger one forced live fetch from 乐彩网.
        if (
          !forceRefresh &&
          payload.source !== 'live' &&
          latest &&
          isLatestDrawBehindSchedule(targetGame, latest.date) &&
          !autoCheckedStaleRef.current.has(targetGame)
        ) {
          autoCheckedStaleRef.current.add(targetGame);
          void loadGameData(targetGame, true, { showFeedback: false });
          return;
        }

        if (showFeedback && latest) {
          const upstreamLabel =
            payload.upstream === '17500'
              ? '乐彩网'
              : payload.upstream === 'official'
                ? '官方接口'
                : '本地快照';

          if (payload.source === 'snapshot') {
            setSyncBanner({
              tone: 'warn',
              message: `实时接口暂未响应，已载入${gameCfg.shortName}本地快照（最新第 ${latest.issue} 期 · ${latest.date}）。如已开奖可点「手动补录」立即核对。`,
              showManualLink: true,
            });
          } else if (prevLatestIssue && latest.issue !== prevLatestIssue) {
            setSyncBanner({
              tone: 'success',
              message: `已从${upstreamLabel}更新${gameCfg.shortName}至最新第 ${latest.issue} 期（${latest.date}）！`,
            });
          } else {
            const behind = isLatestDrawBehindSchedule(targetGame, latest.date);
            setSyncBanner({
              tone: behind ? 'info' : 'success',
              message: behind
                ? `已直连${upstreamLabel}：${gameCfg.shortName}上游目前最新为第 ${latest.issue} 期（${latest.date}），今日新期尚未发布，可稍后再刷或点「手动补录」。`
                : `已从${upstreamLabel}核验：${gameCfg.shortName}当前已是最新第 ${latest.issue} 期（${latest.date}）。`,
              showManualLink: behind,
            });
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : '加载开奖数据失败';
        setError(msg);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    []
  );

  const handleRefreshAllGames = useCallback(async () => {
    setRefreshingAll(true);
    setError(null);
    let liveCount = 0;
    let updatedGames: string[] = [];

    try {
      for (const g of GAME_LIST) {
        const prevIssue = rawDrawsRef.current[g]?.[0]?.issue ?? '';
        try {
          const payload = await fetchDraws(g, { limit: 200, refresh: true });
          setRawDrawsByGame((prev) => ({ ...prev, [g]: payload.draws }));
          setMetaByGame((prev) => ({
            ...prev,
            [g]: {
              source: payload.source,
              upstream: payload.upstream,
              updatedAt: payload.updatedAt,
              colo: payload.colo,
            },
          }));
          if (payload.source === 'live') liveCount++;
          const nextIssue = payload.draws[0]?.issue ?? '';
          if (prevIssue && nextIssue && nextIssue !== prevIssue) {
            updatedGames.push(`${GAME_CONFIGS[g].shortName}(${nextIssue})`);
          }
        } catch {
          // Continue refreshing remaining games
        }
      }

      if (updatedGames.length > 0) {
        setSyncBanner({
          tone: 'success',
          message: `全部 6 彩种同步完成（实时成功 ${liveCount}/6），已发现新期：${updatedGames.join('、')}`,
        });
      } else if (liveCount > 0) {
        setSyncBanner({
          tone: 'success',
          message: `已从乐彩网强制核验全部 6 彩种（直连成功 ${liveCount}/6），当前均为最新开奖数据。`,
        });
      } else {
        setSyncBanner({
          tone: 'warn',
          message: '实时上游暂时繁忙，已使用本地最新快照；如需立即核对刚开出号码，请使用「手动补录」。',
          showManualLink: true,
        });
      }
    } finally {
      setRefreshingAll(false);
    }
  }, []);

  useEffect(() => {
    if (rawDrawsByGame[game].length === 0) {
      void loadGameData(game, false);
    } else {
      setLoading(false);
    }
  }, [game, rawDrawsByGame, loadGameData]);

  // Auto-load draws for any other games referenced inside the Purchase Journal
  useEffect(() => {
    if (activeTab !== 'journal' || journalEntries.length === 0) return;
    const neededGames = Array.from(new Set(journalEntries.map((e) => e.game))).filter(
      (g) => rawDrawsByGame[g].length === 0
    );
    for (const g of neededGames) {
      void loadGameData(g, false);
    }
  }, [activeTab, journalEntries, rawDrawsByGame, loadGameData]);

  const currentDraws = drawsByGame[game];
  const currentMeta = metaByGame[game];
  const cfg = GAME_CONFIGS[game];
  const basketCountForGame = savedTickets.filter((t) => t.game === game).length;
  const totalManualCount = GAME_LIST.reduce(
    (sum, g) => sum + (manualDraws[g]?.length ?? 0),
    0
  );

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

  const handleSaveManualDraw = (record: DrawRecord) => {
    setManualDraws((prev) => {
      const existing = prev[record.game] ?? [];
      const filtered = existing.filter((d) => d.issue !== record.issue);
      return {
        ...prev,
        [record.game]: [record, ...filtered].slice(0, 20),
      };
    });
    setSyncBanner({
      tone: 'success',
      message: `已手动补录 ${GAME_CONFIGS[record.game].shortName} 第 ${record.issue} 期（${record.date}），已自动同步至走势、核对与复盘账本。`,
    });
  };

  const handleDeleteManualDraw = (targetGame: GameType, issue: string) => {
    setManualDraws((prev) => ({
      ...prev,
      [targetGame]: (prev[targetGame] ?? []).filter((d) => d.issue !== issue),
    }));
  };

  const sourceBadge = getSourceBadge(currentMeta);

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
                乐彩网直连 · 每日22:00自动更新 · 复盘账本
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

          {/* Right: Live Data Sync Status + Manual Update + Insurance Override */}
          <div className="order-2 lg:order-3 flex items-center gap-1.5 sm:gap-2">
            <div
              className="hidden xl:flex items-center gap-1.5 rounded-xl border border-[#E2DFD6] bg-white px-2.5 py-1.5 text-xs text-[#565E6D]"
              title="主源：乐彩网 data.17500.cn · 每晚 22:00 / 22:30 自动同步"
            >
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
              onClick={() => void loadGameData(game, true, { showFeedback: true })}
              disabled={refreshing || refreshingAll}
              title={`跳过缓存，立即从乐彩网拉取${cfg.shortName}最新开奖`}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#14171F] px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#2A2F3D] disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>{refreshing ? '更新中…' : '手动更新'}</span>
            </button>

            <button
              type="button"
              onClick={() => setManualModalOpen(true)}
              title="一键更新全部 6 彩种，或应急手动补录最新开奖号码"
              className="inline-flex items-center gap-1 rounded-xl border border-[#E2DFD6] bg-white px-2.5 py-1.5 text-xs font-medium text-[#14171F] transition hover:border-[#14171F] cursor-pointer"
            >
              <PenLine className="h-3.5 w-3.5 text-[#D92D20]" />
              <span className="hidden sm:inline">手动补录</span>
              {totalManualCount > 0 && (
                <span className="rounded-full bg-amber-500 px-1.5 py-0.5 font-num text-[10px] font-bold text-white leading-none">
                  {totalManualCount}
                </span>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 sm:px-6 py-5 sm:py-6 space-y-5">
        {syncBanner && (
          <div
            className={`rounded-xl border px-4 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2 ${
              syncBanner.tone === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : syncBanner.tone === 'warn'
                  ? 'border-amber-200 bg-amber-50 text-amber-900'
                  : 'border-blue-200 bg-blue-50 text-blue-900'
            }`}
          >
            <div className="flex items-center gap-2">
              {syncBanner.tone === 'success' ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
              ) : (
                <Info className="h-4 w-4 shrink-0" />
              )}
              <span>{syncBanner.message}</span>
            </div>
            <div className="flex items-center gap-2">
              {syncBanner.showManualLink && (
                <button
                  type="button"
                  onClick={() => setManualModalOpen(true)}
                  className="rounded-lg bg-white/80 border border-current/20 px-2.5 py-1 font-semibold hover:bg-white cursor-pointer"
                >
                  打开手动补录
                </button>
              )}
              <button
                type="button"
                onClick={() => setSyncBanner(null)}
                className="rounded-md p-1 opacity-70 hover:opacity-100 cursor-pointer"
                aria-label="关闭提示"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800 flex items-center justify-between">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => void loadGameData(game, true, { showFeedback: true })}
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
          refreshing={refreshing}
          onQuickCheckLatest={() => {
            setActiveTab('checker');
          }}
          onManualRefresh={() => void loadGameData(game, true, { showFeedback: true })}
          onOpenManualModal={() => setManualModalOpen(true)}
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
                onRefreshGame={(targetGame) =>
                  void loadGameData(targetGame, true, { showFeedback: true })
                }
              />
            )}

            {activeTab === 'basket' && (
              <BasketAndRulesView
                game={game}
                draws={currentDraws}
                savedTickets={savedTickets}
                dataSource={currentMeta.source}
                upstream={currentMeta.upstream}
                edgeColo={currentMeta.colo}
                onDeleteTicket={handleDeleteTicket}
                onClearGameTickets={handleClearGameTickets}
                onSendToChecker={handleSendToChecker}
              />
            )}
          </div>
        )}
      </main>

      {/* Manual Sync & Insurance Override Modal */}
      <ManualDrawModal
        open={manualModalOpen}
        initialGame={game}
        drawsByGame={drawsByGame}
        manualDraws={manualDraws}
        refreshing={refreshing}
        refreshingAll={refreshingAll}
        onClose={() => setManualModalOpen(false)}
        onRefreshSingle={async (g) => {
          await loadGameData(g, true, { showFeedback: true });
        }}
        onRefreshAll={handleRefreshAllGames}
        onSaveManualDraw={handleSaveManualDraw}
        onDeleteManualDraw={handleDeleteManualDraw}
      />

      {/* Footer */}
      <footer className="mt-10 border-t border-[#E6E4DD] bg-white/70">
        <div className="mx-auto flex max-w-7xl flex-col sm:flex-row items-center justify-between gap-2 px-4 sm:px-6 py-4 text-xs text-[#757E8F]">
          <p>
            彩策 Lab · 仅供彩票数据分析、走势研究与理性复盘参考；开奖为独立随机事件，请理性购彩、禁止未成年人购彩。
          </p>
          <p className="font-num text-[11px] text-[#8B92A0]">
            乐彩网主源 · 每日22:00自动更新 · {cfg.shortName}近 {currentDraws.length} 期样本
          </p>
        </div>
      </footer>
    </div>
  );
}
