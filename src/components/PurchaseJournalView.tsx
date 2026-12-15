import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpenCheck,
  CheckCircle2,
  Clock,
  Download,
  Import,
  PlusCircle,
  RefreshCw,
  Trash2,
  Trophy,
  Upload,
  Wallet,
} from 'lucide-react';
import { formatCurrency, GAME_CONFIGS, GAME_LIST, pad2 } from '../lib/games';
import {
  computeEntryCost,
  exportJournalCSV,
  guessNextIssue,
  PURCHASE_METHOD_TAGS,
  settleJournalEntry,
  type JournalEntry,
  type PurchaseMethodTag,
} from '../lib/journal';
import { formatTicketString, parseTicketLines } from '../lib/picker';
import type { DigitPlayMode, DrawRecord, GameType, SavedTicket } from '../types/lottery';
import { Ball } from './Ball';

interface PurchaseJournalViewProps {
  currentGame: GameType;
  drawsByGame: Record<GameType, DrawRecord[]>;
  entries: JournalEntry[];
  monthlyBudget: number;
  savedTickets: SavedTicket[];
  onAddEntry: (entry: JournalEntry) => void;
  onDeleteEntry: (id: string) => void;
  onImportEntries: (entries: JournalEntry[]) => void;
  onUpdateBudget: (budget: number) => void;
  onRefreshGame: (game: GameType) => void;
}

export function PurchaseJournalView({
  currentGame,
  drawsByGame,
  entries,
  monthlyBudget,
  savedTickets,
  onAddEntry,
  onDeleteEntry,
  onImportEntries,
  onUpdateBudget,
  onRefreshGame,
}: PurchaseJournalViewProps) {
  // 'all' or specific game ledger filter — defaults to currentGame if user switches header!
  const [ledgerGameFilter, setLedgerGameFilter] = useState<'all' | GameType>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'won' | 'lost'>('all');

  // Form state synced cleanly with header game switch
  const [formGame, setFormGame] = useState<GameType>(currentGame);
  const formCfg = GAME_CONFIGS[formGame];
  const formDraws = drawsByGame[formGame] ?? [];
  const latestIssue = formDraws[0]?.issue ?? '';
  const suggestedNextIssue = guessNextIssue(latestIssue);

  const [issueInput, setIssueInput] = useState<string>(suggestedNextIssue || latestIssue);
  const [purchaseDate, setPurchaseDate] = useState<string>(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [numbersText, setNumbersText] = useState<string>('');
  const [digitMode, setDigitMode] = useState<DigitPlayMode>('direct');
  const [kl8Play, setKl8Play] = useState<number>(5);
  const [isAdditional, setIsAdditional] = useState<boolean>(false);
  const [multiplier, setMultiplier] = useState<number>(1);
  const [methodTag, setMethodTag] = useState<PurchaseMethodTag>('真随机机选');
  const [note, setNote] = useState<string>('');
  const [formError, setFormError] = useState<string | null>(null);
  const [editingBudget, setEditingBudget] = useState<boolean>(false);
  const [budgetDraft, setBudgetDraft] = useState<string>(String(monthlyBudget));
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Keep formGame synchronized whenever the user switches the top global game selector!
  useEffect(() => {
    setFormGame(currentGame);
    const d = drawsByGame[currentGame] ?? [];
    const nextIss = guessNextIssue(d[0]?.issue);
    setIssueInput(nextIss || d[0]?.issue || '');
    setFormError(null);
  }, [currentGame]);

  // Auto-populate issueInput once draws for formGame finish async loading
  useEffect(() => {
    if (!issueInput && (suggestedNextIssue || latestIssue)) {
      setIssueInput(suggestedNextIssue || latestIssue);
    }
  }, [issueInput, suggestedNextIssue, latestIssue]);

  const handleSelectLedgerGame = (target: 'all' | GameType) => {
    setLedgerGameFilter(target);
    if (target !== 'all') {
      setFormGame(target);
      const d = drawsByGame[target] ?? [];
      const nextIss = guessNextIssue(d[0]?.issue);
      setIssueInput(nextIss || d[0]?.issue || '');
      setNumbersText('');
      setFormError(null);
      if (d.length === 0) onRefreshGame(target);
    }
  };

  const handleFormGameChange = (nextGame: GameType) => {
    setFormGame(nextGame);
    const d = drawsByGame[nextGame] ?? [];
    const nextIss = guessNextIssue(d[0]?.issue);
    setIssueInput(nextIss || d[0]?.issue || '');
    setNumbersText('');
    setFormError(null);
    if (d.length === 0) onRefreshGame(nextGame);
  };

  // Settle all entries across all 6 games
  const allSettled = useMemo(
    () => entries.map((e) => settleJournalEntry(e, drawsByGame)),
    [entries, drawsByGame]
  );

  // Per-game ledger stats across ALL 6 games
  const perGameStats = useMemo(() => {
    const map = new Map<
      GameType,
      { count: number; pending: number; cost: number; prize: number; net: number }
    >();
    for (const g of GAME_LIST) {
      map.set(g, { count: 0, pending: 0, cost: 0, prize: 0, net: 0 });
    }
    for (const s of allSettled) {
      const st = map.get(s.entry.game)!;
      st.count++;
      st.cost += s.entry.cost;
      if (s.status === 'pending') {
        st.pending++;
      } else {
        st.prize = Number((st.prize + s.prizeAmount).toFixed(2));
        st.net = Number((st.net + s.netProfit).toFixed(2));
      }
    }
    return map;
  }, [allSettled]);

  const scopedSettled = useMemo(
    () =>
      ledgerGameFilter === 'all'
        ? allSettled
        : allSettled.filter((s) => s.entry.game === ledgerGameFilter),
    [allSettled, ledgerGameFilter]
  );

  const visibleSettled = useMemo(
    () =>
      statusFilter === 'all'
        ? scopedSettled
        : scopedSettled.filter((s) => s.status === statusFilter),
    [scopedSettled, statusFilter]
  );

  const summary = useMemo(() => {
    let totalCost = 0;
    let settledCost = 0;
    let totalPrize = 0;
    let wonCount = 0;
    let settledCount = 0;
    let pendingCount = 0;

    const currentMonthPrefix = new Date().toISOString().slice(0, 7);
    let thisMonthCost = 0;

    for (const s of allSettled) {
      if (s.entry.purchaseDate.startsWith(currentMonthPrefix)) {
        thisMonthCost += s.entry.cost;
      }
    }

    for (const s of scopedSettled) {
      totalCost += s.entry.cost;
      if (s.status === 'pending') {
        pendingCount++;
      } else {
        settledCount++;
        settledCost += s.entry.cost;
        totalPrize = Number((totalPrize + s.prizeAmount).toFixed(2));
        if (s.status === 'won') wonCount++;
      }
    }

    const netProfit = Number((totalPrize - settledCost).toFixed(2));
    const roi = settledCost > 0 ? (netProfit / settledCost) * 100 : 0;
    const winRate = settledCount > 0 ? (wonCount / settledCount) * 100 : 0;

    return {
      totalCost,
      settledCost,
      totalPrize,
      netProfit,
      roi,
      winRate,
      wonCount,
      settledCount,
      pendingCount,
      thisMonthCost,
    };
  }, [allSettled, scopedSettled]);

  const methodAttribution = useMemo(() => {
    const map = new Map<
      PurchaseMethodTag,
      { tag: PurchaseMethodTag; count: number; cost: number; prize: number; wins: number }
    >();
    for (const s of scopedSettled) {
      if (s.status === 'pending') continue;
      const cur = map.get(s.entry.methodTag) ?? {
        tag: s.entry.methodTag,
        count: 0,
        cost: 0,
        prize: 0,
        wins: 0,
      };
      cur.count++;
      cur.cost += s.entry.cost;
      cur.prize = Number((cur.prize + s.prizeAmount).toFixed(2));
      if (s.status === 'won') cur.wins++;
      map.set(s.entry.methodTag, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [scopedSettled]);

  const formPreview = useMemo(() => {
    if (!numbersText.trim()) return null;
    const parsed = parseTicketLines(numbersText, formGame, {
      digitMode: formGame === 'pl5' ? 'direct' : digitMode,
      kl8Play,
    });
    if (parsed.length === 0) return null;
    const firstErr = parsed.find((p) => p.error);
    if (firstErr) return { error: firstErr.error, betCount: 0, cost: 0, lines: parsed };

    let totalBets = 0;
    let totalCost = 0;
    for (const line of parsed) {
      const c = computeEntryCost({
        game: formGame,
        front: line.front,
        back: line.back,
        danFront: line.danFront,
        danBack: line.danBack,
        positions: line.positions,
        digitMode: formGame === 'pl5' ? 'direct' : digitMode,
        kl8Play: formCfg.category === 'keno' ? kl8Play : undefined,
        isAdditional: formGame === 'dlt' ? isAdditional : undefined,
        multiplier,
      });
      totalBets += c.betCount;
      totalCost += c.cost;
    }
    return { error: null, betCount: totalBets, cost: totalCost, lines: parsed };
  }, [numbersText, formGame, formCfg.category, digitMode, kl8Play, isAdditional, multiplier]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!issueInput.trim()) {
      setFormError('请填写投注期号（可点击快捷填入下一期或最新期号）');
      return;
    }
    if (!formPreview || formPreview.error || formPreview.betCount === 0) {
      setFormError(formPreview?.error || '请输入有效的投注号码');
      return;
    }

    const nowIso = new Date().toISOString();
    formPreview.lines.forEach((line, idx) => {
      const calc = computeEntryCost({
        game: formGame,
        front: line.front,
        back: line.back,
        danFront: line.danFront,
        danBack: line.danBack,
        positions: line.positions,
        digitMode:
          formCfg.category === 'digits'
            ? formGame === 'pl5'
              ? 'direct'
              : digitMode
            : undefined,
        kl8Play: formCfg.category === 'keno' ? kl8Play : undefined,
        isAdditional: formGame === 'dlt' ? isAdditional : undefined,
        multiplier,
      });
      const entry: JournalEntry = {
        id: `j-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        game: formGame,
        issue: issueInput.trim(),
        purchaseDate,
        front: line.front,
        back: line.back,
        danFront: line.danFront,
        danBack: line.danBack,
        positions: line.positions,
        digitMode:
          formCfg.category === 'digits'
            ? formGame === 'pl5'
              ? 'direct'
              : digitMode
            : undefined,
        kl8Play: formCfg.category === 'keno' ? kl8Play : undefined,
        isAdditional: formGame === 'dlt' ? isAdditional : undefined,
        multiplier: Math.max(1, Math.min(99, multiplier)),
        betCount: calc.betCount,
        cost: calc.cost,
        methodTag,
        note: note.trim() || undefined,
        createdAt: nowIso,
      };
      onAddEntry(entry);
    });

    setNumbersText('');
    setNote('');
  };

  const importBasketToForm = () => {
    const gameTickets = savedTickets.filter((t) => t.game === formGame);
    if (gameTickets.length === 0) return;
    const text = gameTickets.map((t) => formatTicketString(formGame, t)).join('\n');
    setNumbersText(text);
    if (gameTickets[0].digitMode) setDigitMode(gameTickets[0].digitMode);
    if (gameTickets[0].kl8Play) setKl8Play(gameTickets[0].kl8Play);
  };

  const downloadFile = (content: string, filename: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (Array.isArray(parsed)) {
          onImportEntries(parsed as JournalEntry[]);
        }
      } catch {
        setFormError('导入 JSON 失败，请检查文件格式');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const budgetRatio = Math.min(
    100,
    Math.round((summary.thisMonthCost / Math.max(1, monthlyBudget)) * 100)
  );
  const isOverBudget = summary.thisMonthCost > monthlyBudget;
  const basketForFormGame = savedTickets.filter((t) => t.game === formGame).length;

  return (
    <div className="space-y-6">
      {/* 6-Game Dedicated Sub-Ledgers Switcher Strip */}
      <section className="rounded-2xl border border-[#E6E4DD] bg-white p-4 shadow-[0_1px_2px_rgba(20,23,31,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="text-xs font-bold text-[#14171F]">
            六大彩种复盘台账总览（点击任一彩种独立记账与复盘）
          </div>
          <span className="text-[11px] text-[#757E8F]">
            全彩种通用：双色球 · 福彩3D · 快乐8 · 大乐透 · 排列3 · 排列5
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
          <button
            type="button"
            onClick={() => handleSelectLedgerGame('all')}
            className={`rounded-xl border px-3 py-2 text-left transition cursor-pointer ${
              ledgerGameFilter === 'all'
                ? 'border-[#14171F] bg-[#14171F] text-white shadow-xs'
                : 'border-[#E6E4DD] bg-[#FAF9F6] text-[#14171F] hover:border-[#14171F]'
            }`}
          >
            <div className="text-xs font-bold">全部汇总</div>
            <div
              className={`mt-1 font-num text-[10px] ${
                ledgerGameFilter === 'all' ? 'text-[#C9CFD9]' : 'text-[#6E7685]'
              }`}
            >
              {allSettled.length} 笔 · {formatCurrency(allSettled.reduce((a, s) => a + s.entry.cost, 0))}
            </div>
          </button>

          {GAME_LIST.map((g) => {
            const gCfg = GAME_CONFIGS[g];
            const st = perGameStats.get(g)!;
            const active = ledgerGameFilter === g;
            return (
              <button
                key={g}
                type="button"
                onClick={() => handleSelectLedgerGame(g)}
                className={`rounded-xl border px-3 py-2 text-left transition cursor-pointer ${
                  active
                    ? 'border-[#D92D20] bg-[#FEF3F2] text-[#14171F] shadow-xs ring-1 ring-[#D92D20]/20'
                    : 'border-[#E6E4DD] bg-[#FAF9F6] text-[#14171F] hover:border-[#14171F]'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-bold">{gCfg.shortName}</span>
                  <span className="font-num text-[10px] text-[#757E8F]">{st.count}笔</span>
                </div>
                <div className="mt-1 font-num text-[10px] truncate">
                  {st.count === 0 ? (
                    <span className="text-[#9BA2B0]">点击记账</span>
                  ) : st.pending === st.count ? (
                    <span className="text-amber-700">待开奖 {st.pending}</span>
                  ) : (
                    <span className={st.net >= 0 ? 'text-emerald-700 font-semibold' : 'text-[#D92D20]'}>
                      {st.net >= 0 ? '+' : ''}
                      {formatCurrency(st.net)}
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Top KPI & Monthly Budget Guardrail */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-8 grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-2xl border border-[#E6E4DD] bg-white p-4">
            <div className="text-xs text-[#666E7D]">
              累计总投入（{ledgerGameFilter === 'all' ? '全6彩种' : GAME_CONFIGS[ledgerGameFilter].shortName}）
            </div>
            <div className="mt-1.5 font-num text-xl font-bold text-[#14171F]">
              {formatCurrency(summary.totalCost)}
            </div>
            <div className="mt-1 text-[11px] text-[#838B99] font-num">
              共 {scopedSettled.length} 笔（待开奖 {summary.pendingCount}）
            </div>
          </div>

          <div className="rounded-2xl border border-[#E6E4DD] bg-white p-4">
            <div className="text-xs text-[#666E7D]">已开奖累计奖金</div>
            <div className="mt-1.5 font-num text-xl font-bold text-emerald-700">
              {formatCurrency(summary.totalPrize)}
            </div>
            <div className="mt-1 text-[11px] text-[#838B99] font-num">
              已结算投入 {formatCurrency(summary.settledCost)}
            </div>
          </div>

          <div className="rounded-2xl border border-[#E6E4DD] bg-white p-4">
            <div className="text-xs text-[#666E7D]">已结算净盈亏 / ROI</div>
            <div
              className={`mt-1.5 font-num text-xl font-bold ${
                summary.netProfit >= 0 ? 'text-emerald-700' : 'text-[#D92D20]'
              }`}
            >
              {summary.netProfit >= 0 ? '+' : ''}
              {formatCurrency(summary.netProfit)}
            </div>
            <div className="mt-1 text-[11px] font-num text-[#838B99]">
              综合 ROI {summary.roi.toFixed(1)}%
            </div>
          </div>

          <div className="rounded-2xl border border-[#E6E4DD] bg-white p-4">
            <div className="text-xs text-[#666E7D]">复盘中奖率</div>
            <div className="mt-1.5 font-num text-xl font-bold text-[#14171F]">
              {summary.winRate.toFixed(1)}%
            </div>
            <div className="mt-1 text-[11px] font-num text-[#838B99]">
              中奖 {summary.wonCount} / {summary.settledCount} 笔
            </div>
          </div>
        </div>

        <div className="lg:col-span-4 rounded-2xl border border-[#E6E4DD] bg-white p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#14171F]">
              <Wallet className="h-4 w-4 text-[#1D5FD6]" />
              本月全彩种预算红线
            </div>
            {editingBudget ? (
              <div className="flex items-center gap-1">
                <input
                  type="number"
                  min={10}
                  step={10}
                  value={budgetDraft}
                  onChange={(e) => setBudgetDraft(e.target.value)}
                  className="w-20 rounded-lg border border-[#14171F] px-2 py-0.5 font-num text-xs"
                />
                <button
                  type="button"
                  onClick={() => {
                    const v = Number(budgetDraft);
                    if (Number.isFinite(v) && v >= 10) onUpdateBudget(v);
                    setEditingBudget(false);
                  }}
                  className="rounded-lg bg-[#14171F] px-2 py-0.5 text-[11px] text-white cursor-pointer"
                >
                  保存
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setBudgetDraft(String(monthlyBudget));
                  setEditingBudget(true);
                }}
                className="text-[11px] text-[#1D5FD6] hover:underline cursor-pointer"
              >
                调整上限 ({formatCurrency(monthlyBudget)})
              </button>
            )}
          </div>

          <div className="mt-3">
            <div className="flex items-baseline justify-between font-num text-xs mb-1.5">
              <span
                className={
                  isOverBudget ? 'font-bold text-[#D92D20]' : 'font-semibold text-[#14171F]'
                }
              >
                本月已花 {formatCurrency(summary.thisMonthCost)}
              </span>
              <span className="text-[#757E8F]">
                {budgetRatio}% · 上限 {formatCurrency(monthlyBudget)}
              </span>
            </div>
            <div className="h-2.5 w-full rounded-full bg-[#ECEAE3] overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  isOverBudget
                    ? 'bg-[#D92D20]'
                    : budgetRatio >= 80
                      ? 'bg-amber-500'
                      : 'bg-emerald-500'
                }`}
                style={{ width: `${budgetRatio}%` }}
              />
            </div>
            <p className="mt-1.5 text-[11px] text-[#757E8F]">
              {isOverBudget
                ? '本月已超出预算上限，建议暂停购彩，保持理性娱乐节奏。'
                : `本月剩余预算 ${formatCurrency(Math.max(0, monthlyBudget - summary.thisMonthCost))}，细水长流、量力而行。`}
            </p>
          </div>
        </div>
      </div>

      {/* Add Daily Purchase Record Form */}
      <section className="rounded-2xl border border-[#E6E4DD] bg-white p-5 sm:p-6 shadow-[0_1px_2px_rgba(20,23,31,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-[#EFECE5]">
          <div className="flex items-center gap-2">
            <PlusCircle className="h-4 w-4 text-[#D92D20]" />
            <h2 className="text-base font-bold text-[#14171F]">
              记一笔「{formCfg.name}」实买台账（支持单式 / 复式 / 定位 / 胆拖）
            </h2>
          </div>
          {basketForFormGame > 0 && (
            <button
              type="button"
              onClick={importBasketToForm}
              className="inline-flex items-center gap-1 rounded-lg border border-[#D92D20]/30 bg-[#FEF3F2] px-2.5 py-1 text-xs font-medium text-[#B42318] hover:bg-[#FEE4E2] cursor-pointer"
            >
              <Import className="h-3.5 w-3.5" />
              从{formCfg.shortName}号篮导入（{basketForFormGame}组）
            </button>
          )}
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
            <label className="space-y-1">
              <span className="font-semibold text-[#49505E]">彩种</span>
              <select
                value={formGame}
                onChange={(e) => handleFormGameChange(e.target.value as GameType)}
                className="w-full rounded-xl border border-[#DDDAD0] bg-[#FAF9F6] px-3 py-2 font-semibold text-[#14171F]"
              >
                {GAME_LIST.map((g) => (
                  <option key={g} value={g}>
                    {GAME_CONFIGS[g].name}
                  </option>
                ))}
              </select>
            </label>

            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#49505E]">投注期号</span>
                <div className="flex gap-1.5 text-[10px]">
                  {suggestedNextIssue && (
                    <button
                      type="button"
                      onClick={() => setIssueInput(suggestedNextIssue)}
                      className="text-[#1D5FD6] hover:underline cursor-pointer"
                    >
                      下期({suggestedNextIssue})
                    </button>
                  )}
                  {latestIssue && (
                    <button
                      type="button"
                      onClick={() => setIssueInput(latestIssue)}
                      className="text-[#D92D20] hover:underline cursor-pointer"
                    >
                      最新({latestIssue})
                    </button>
                  )}
                </div>
              </div>
              <input
                type="text"
                value={issueInput}
                onChange={(e) => setIssueInput(e.target.value)}
                placeholder={suggestedNextIssue || '如 2026335'}
                className="w-full rounded-xl border border-[#DDDAD0] bg-[#FAF9F6] px-3 py-2 font-num text-[#14171F] focus:border-[#14171F] focus:bg-white focus:outline-none"
              />
            </div>

            <label className="space-y-1">
              <span className="font-semibold text-[#49505E]">购彩日期</span>
              <input
                type="date"
                value={purchaseDate}
                onChange={(e) => setPurchaseDate(e.target.value)}
                className="w-full rounded-xl border border-[#DDDAD0] bg-[#FAF9F6] px-3 py-2 font-num text-[#14171F]"
              />
            </label>

            <label className="space-y-1">
              <span className="font-semibold text-[#49505E]">选号方法标签</span>
              <select
                value={methodTag}
                onChange={(e) => setMethodTag(e.target.value as PurchaseMethodTag)}
                className="w-full rounded-xl border border-[#DDDAD0] bg-[#FAF9F6] px-3 py-2 text-[#14171F]"
              >
                {PURCHASE_METHOD_TAGS.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </label>

            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="font-semibold text-[#49505E]">倍数</span>
                <input
                  type="number"
                  min={1}
                  max={99}
                  value={multiplier}
                  onChange={(e) => setMultiplier(Math.max(1, Number(e.target.value) || 1))}
                  className="w-full rounded-xl border border-[#DDDAD0] bg-[#FAF9F6] px-3 py-2 font-num text-[#14171F]"
                />
              </label>

              {formCfg.category === 'digits' && formGame !== 'pl5' ? (
                <label className="space-y-1">
                  <span className="font-semibold text-[#49505E]">玩法</span>
                  <select
                    value={digitMode}
                    onChange={(e) => setDigitMode(e.target.value as DigitPlayMode)}
                    className="w-full rounded-xl border border-[#DDDAD0] bg-[#FAF9F6] px-2 py-2 text-[#14171F]"
                  >
                    <option value="direct">直选</option>
                    <option value="group6">组选六</option>
                    <option value="group3">组选三</option>
                  </select>
                </label>
              ) : formCfg.category === 'keno' ? (
                <label className="space-y-1">
                  <span className="font-semibold text-[#49505E]">玩法</span>
                  <select
                    value={kl8Play}
                    onChange={(e) => setKl8Play(Number(e.target.value))}
                    className="w-full rounded-xl border border-[#DDDAD0] bg-[#FAF9F6] px-2 py-2 font-num text-[#14171F]"
                  >
                    {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((p) => (
                      <option key={p} value={p}>
                        选{p}
                      </option>
                    ))}
                  </select>
                </label>
              ) : formGame === 'dlt' ? (
                <label className="flex flex-col justify-end pb-2 cursor-pointer">
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#14171F]">
                    <input
                      type="checkbox"
                      checked={isAdditional}
                      onChange={(e) => setIsAdditional(e.target.checked)}
                      className="accent-[#D92D20]"
                    />
                    追加(+1元)
                  </span>
                </label>
              ) : (
                <div className="flex items-end pb-2 text-[11px] text-[#8B92A0]">
                  单注 ¥{formCfg.basePrice}
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
            <div className="lg:col-span-7 space-y-1">
              <label className="text-xs font-semibold text-[#49505E]">
                实买号码（每行一组；胆拖用括号标胆码如 <code className="font-num">(07 15) 17 21 27 30 33 + 14</code> 或 <code className="font-num">(3) 5 7 8 9</code>）
              </label>
              <textarea
                rows={2}
                value={numbersText}
                onChange={(e) => setNumbersText(e.target.value)}
                placeholder={
                  formCfg.category === 'digits'
                    ? formCfg.frontPick === 3
                      ? digitMode === 'direct'
                        ? '直选/定位复式例如：9 5 3 或 19 | 5 | 38'
                        : '复式或胆拖例如：3 5 7 9（4码复式）或 (3) 5 7 8 9（1胆4拖）'
                      : '排列5例如：7 8 9 1 3 或定位复式 78 | 8 | 9 | 1 | 34'
                    : formCfg.category === 'keno'
                      ? '快乐8例如：04 05 12 29 33 或胆拖 (04 05) 12 29 33 41 65'
                      : formGame === 'ssq'
                        ? '双色球例如：07 15 17 21 27 30 + 14 或胆拖 (07 15) 17 21 27 30 33 + 14'
                        : '大乐透例如：01 04 21 25 28 + 06 10 或胆拖 (01 04) 11 21 25 28 + 06 10'
                }
                className="w-full rounded-xl border border-[#DDDAD0] bg-[#FCFBF9] p-3 font-num text-sm text-[#14171F] focus:border-[#14171F] focus:bg-white focus:outline-none"
              />
            </div>

            <div className="lg:col-span-5 space-y-1 flex flex-col justify-between">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#49505E]">
                  当时的选号思路 / 复盘笔记（选填）
                </label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="例如：3D 4码组六复式 / 看十位走势买的"
                  className="w-full rounded-xl border border-[#DDDAD0] bg-[#FCFBF9] px-3 py-2.5 text-xs text-[#14171F] focus:border-[#14171F] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-between gap-2 pt-2">
                <div className="text-xs text-[#5A6270]">
                  {formPreview && !formPreview.error ? (
                    <>
                      预计记录：
                      <strong className="font-num text-[#14171F]">
                        {formPreview.betCount} 注 × {multiplier}倍 ={' '}
                        {formatCurrency(formPreview.cost)}
                      </strong>
                    </>
                  ) : (
                    <span>填完号码自动核算金额</span>
                  )}
                </div>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#D92D20] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#B42318] cursor-pointer"
                >
                  <PlusCircle className="h-3.5 w-3.5" />
                  写入复盘台账
                </button>
              </div>
            </div>
          </div>

          {formError && (
            <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs text-amber-900">
              <AlertCircle className="h-4 w-4 text-amber-600 shrink-0" />
              {formError}
            </div>
          )}
        </form>
      </section>

      {/* Method Attribution Review */}
      {methodAttribution.length > 0 && (
        <section className="rounded-2xl border border-[#E6E4DD] bg-white p-5 shadow-[0_1px_2px_rgba(20,23,31,0.04)]">
          <h3 className="text-sm font-bold text-[#14171F] mb-3">
            我的选号方法实盘复盘对照（仅统计已开奖记录）
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
            {methodAttribution.map((m) => {
              const roi = m.cost > 0 ? ((m.prize - m.cost) / m.cost) * 100 : 0;
              return (
                <div
                  key={m.tag}
                  className="rounded-xl border border-[#ECEAE3] bg-[#FAF9F6] p-3 text-xs"
                >
                  <div className="font-bold text-[#14171F]">{m.tag}</div>
                  <div className="mt-1.5 font-num text-[11px] text-[#5A6270] space-y-0.5">
                    <div>
                      实买 {m.count} 笔 · 中奖 {m.wins} 笔
                    </div>
                    <div>
                      投入 {formatCurrency(m.cost)} · 奖金 {formatCurrency(m.prize)}
                    </div>
                    <div
                      className={`font-semibold ${
                        roi >= 0 ? 'text-emerald-700' : 'text-[#D92D20]'
                      }`}
                    >
                      ROI {roi >= 0 ? '+' : ''}
                      {roi.toFixed(1)}%
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Journal Ledger Table */}
      <section className="rounded-2xl border border-[#E6E4DD] bg-white overflow-hidden shadow-[0_1px_2px_rgba(20,23,31,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-[#EFECE5]">
          <div className="flex flex-wrap items-center gap-2">
            <BookOpenCheck className="h-4 w-4 text-[#1D5FD6]" />
            <h3 className="text-base font-bold text-[#14171F]">
              {ledgerGameFilter === 'all'
                ? '全彩种购彩复盘台账'
                : `${GAME_CONFIGS[ledgerGameFilter].name} · 复盘台账`}
              （{visibleSettled.length} 笔）
            </h3>
            <div className="inline-flex rounded-lg bg-[#F4F3EE] p-0.5 text-xs">
              {(
                [
                  { id: 'all', label: '全部' },
                  { id: 'pending', label: '待开奖' },
                  { id: 'won', label: '已中奖' },
                  { id: 'lost', label: '未中奖' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setStatusFilter(f.id)}
                  className={`rounded-md px-2 py-1 font-medium cursor-pointer ${
                    statusFilter === f.id
                      ? 'bg-white text-[#14171F] shadow-2xs'
                      : 'text-[#666E7D]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                downloadFile(
                  exportJournalCSV(scopedSettled),
                  `caice-journal-${new Date().toISOString().slice(0, 10)}.csv`,
                  'text/csv;charset=utf-8'
                )
              }
              disabled={scopedSettled.length === 0}
              className="inline-flex items-center gap-1 rounded-lg border border-[#E2DFD6] bg-[#FAF9F6] px-2.5 py-1.5 text-xs text-[#454C59] hover:border-[#14171F] disabled:opacity-40 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              导出 CSV
            </button>
            <button
              type="button"
              onClick={() =>
                downloadFile(
                  JSON.stringify(entries, null, 2),
                  `caice-journal-backup-${new Date().toISOString().slice(0, 10)}.json`,
                  'application/json'
                )
              }
              disabled={entries.length === 0}
              className="inline-flex items-center gap-1 rounded-lg border border-[#E2DFD6] bg-[#FAF9F6] px-2.5 py-1.5 text-xs text-[#454C59] hover:border-[#14171F] disabled:opacity-40 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              备份 JSON
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1 rounded-lg border border-[#E2DFD6] bg-white px-2.5 py-1.5 text-xs text-[#454C59] hover:border-[#14171F] cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" />
              导入备份
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleImportJson}
              className="hidden"
            />
          </div>
        </div>

        {visibleSettled.length === 0 ? (
          <div className="p-10 text-center space-y-1.5">
            <p className="text-sm font-medium text-[#454C59]">
              当前{ledgerGameFilter === 'all' ? '' : GAME_CONFIGS[ledgerGameFilter].shortName}
              复盘台账暂无记录
            </p>
            <p className="text-xs text-[#7B8392]">
              可在上方手动录入，或在「智能选号」任一彩种生成方案后点「记入复盘账本」，开奖后自动核对盈亏。
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#EFECE5]">
            {visibleSettled.map((item) => {
              const { entry, status, draw, checkResult, prizeAmount, netProfit } = item;
              const eCfg = GAME_CONFIGS[entry.game];
              const isE = eCfg.category === 'digits';
              const isK = eCfg.category === 'keno';
              const isL = eCfg.category === 'lotto';
              const fHit = new Set(checkResult?.frontHits ?? []);
              const bHit = new Set(checkResult?.backHits ?? []);
              const hasDan = Boolean(entry.danFront?.length || entry.danBack?.length);

              return (
                <div
                  key={entry.id}
                  className={`px-5 py-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between ${
                    status === 'won' ? 'bg-emerald-50/40' : 'bg-white'
                  }`}
                >
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="rounded-md bg-[#14171F] px-2 py-0.5 font-bold text-white">
                        {eCfg.shortName}
                      </span>
                      <span className="font-num font-bold text-[#14171F]">
                        第 {entry.issue} 期
                      </span>
                      <span className="font-num text-[#7B8392]">{entry.purchaseDate}</span>
                      <span className="rounded-md bg-[#F4F3EE] px-2 py-0.5 text-[11px] text-[#49505E]">
                        {entry.methodTag}
                      </span>
                      {hasDan && (
                        <span className="rounded-md bg-amber-50 border border-amber-200 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                          胆拖
                        </span>
                      )}
                      {entry.kl8Play && (
                        <span className="rounded-md bg-[#FEF3F2] px-1.5 py-0.5 text-[11px] font-semibold text-[#B42318]">
                          选{entry.kl8Play}
                        </span>
                      )}
                      {entry.digitMode && (
                        <span className="rounded-md bg-[#FEF3F2] px-1.5 py-0.5 text-[11px] font-semibold text-[#B42318]">
                          {entry.digitMode === 'direct'
                            ? '直选'
                            : entry.digitMode === 'group3'
                              ? '组三'
                              : '组六'}
                        </span>
                      )}
                      {entry.isAdditional && (
                        <span className="rounded-md bg-amber-50 border border-amber-200 px-1.5 py-0.5 text-[10px] text-amber-800">
                          追加
                        </span>
                      )}
                      {status === 'pending' ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
                          <Clock className="h-3 w-3" />
                          待开奖
                        </span>
                      ) : status === 'won' ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-0.5 text-[11px] font-semibold text-white">
                          <Trophy className="h-3 w-3" />
                          {checkResult?.bestPrizeName}
                        </span>
                      ) : (
                        <span className="rounded-full bg-[#F2F1EC] px-2.5 py-0.5 text-[11px] text-[#666E7D]">
                          未中奖
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {isE && entry.positions && entry.positions.some((p) => p.length > 1) ? (
                        entry.positions.map((slot, pIdx) => (
                          <span
                            key={pIdx}
                            className={`rounded-lg border px-2 py-0.5 font-num text-xs font-bold ${
                              checkResult?.positionHits?.[pIdx]
                                ? 'border-emerald-400 bg-emerald-50 text-emerald-800'
                                : 'border-[#E2DFD6] bg-[#FAF9F6] text-[#49505E]'
                            }`}
                          >
                            {eCfg.positionLabels?.[pIdx]?.[0]}:{slot.join('')}
                          </span>
                        ))
                      ) : (
                        <>
                          {(entry.danFront ?? []).map((n) => (
                            <Ball
                              key={`jdf-${n}`}
                              num={n}
                              zone="front"
                              size="xs"
                              digit={isE}
                              locked
                              hit={status !== 'pending' && fHit.has(n)}
                              dimmed={status !== 'pending' && !fHit.has(n)}
                            />
                          ))}
                          {entry.danFront && entry.danFront.length > 0 && (
                            <span className="text-[10px] font-bold text-amber-700">拖</span>
                          )}
                          {entry.front.map((n, bIdx) => (
                            <Ball
                              key={`jf-${bIdx}-${n}`}
                              num={n}
                              zone="front"
                              size="xs"
                              digit={isE}
                              hit={
                                status !== 'pending' &&
                                (isE && (entry.digitMode ?? 'direct') === 'direct'
                                  ? Boolean(checkResult?.positionHits?.[bIdx])
                                  : fHit.has(n))
                              }
                              dimmed={
                                status !== 'pending' &&
                                !(isE && (entry.digitMode ?? 'direct') === 'direct'
                                  ? Boolean(checkResult?.positionHits?.[bIdx])
                                  : fHit.has(n))
                              }
                            />
                          ))}
                          {isL && (
                            <>
                              <span className="text-xs text-[#C4C0B5]">+</span>
                              {(entry.danBack ?? []).map((n) => (
                                <Ball
                                  key={`jdb-${n}`}
                                  num={n}
                                  zone="back"
                                  size="xs"
                                  locked
                                  hit={status !== 'pending' && bHit.has(n)}
                                  dimmed={status !== 'pending' && !bHit.has(n)}
                                />
                              ))}
                              {entry.back.map((n) => (
                                <Ball
                                  key={`jb-${n}`}
                                  num={n}
                                  zone="back"
                                  size="xs"
                                  hit={status !== 'pending' && bHit.has(n)}
                                  dimmed={status !== 'pending' && !bHit.has(n)}
                                />
                              ))}
                            </>
                          )}
                        </>
                      )}

                      {draw && (
                        <span className="ml-2 text-[11px] font-num text-[#7B8392]">
                          开奖：
                          {isK
                            ? `${draw.front.slice(0, 6).map(pad2).join(' ')}…（20码）`
                            : draw.front.map((n) => (isE ? String(n) : pad2(n))).join(' ')}
                          {isL ? ` + ${draw.back.map(pad2).join(' ')}` : ''}
                        </span>
                      )}
                    </div>

                    {entry.note && (
                      <p className="text-xs text-[#5A6270]">复盘笔记：{entry.note}</p>
                    )}

                    {checkResult && checkResult.breakdowns.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {checkResult.breakdowns.map((b) => (
                          <span
                            key={b.name}
                            className="inline-flex items-center gap-1 rounded-md bg-emerald-50 border border-emerald-200 px-2 py-0.5 font-num text-[11px] text-emerald-900"
                          >
                            <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                            {b.name} × {b.betCount * entry.multiplier}注
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between lg:justify-end gap-4 shrink-0">
                    <div className="text-left lg:text-right font-num">
                      <div className="text-[11px] text-[#757E8F]">
                        {entry.betCount}注 × {entry.multiplier}倍 · 投入 {formatCurrency(entry.cost)}
                      </div>
                      {status === 'pending' ? (
                        <button
                          type="button"
                          onClick={() => onRefreshGame(entry.game)}
                          className="mt-0.5 inline-flex items-center gap-1 text-xs font-medium text-[#1D5FD6] hover:underline cursor-pointer"
                        >
                          <RefreshCw className="h-3 w-3" />
                          拉取最新开奖核对
                        </button>
                      ) : (
                        <div className="mt-0.5 text-sm font-bold">
                          <span className={prizeAmount > 0 ? 'text-emerald-700' : 'text-[#8B92A0]'}>
                            奖金 {formatCurrency(prizeAmount)}
                          </span>
                          <span
                            className={`ml-2 text-xs ${
                              netProfit >= 0 ? 'text-emerald-600' : 'text-[#D92D20]'
                            }`}
                          >
                            ({netProfit >= 0 ? '+' : ''}
                            {formatCurrency(netProfit)})
                          </span>
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => onDeleteEntry(entry.id)}
                      className="rounded-lg border border-[#E2DFD6] p-1.5 text-[#8B92A0] hover:text-[#D92D20] hover:border-red-200 cursor-pointer"
                      title="删除此笔记录"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
