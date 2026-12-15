import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookmarkPlus,
  BookOpenCheck,
  Check,
  Copy,
  Dices,
  HeartHandshake,
  History,
  Lock,
  RefreshCw,
  RotateCcw,
  ShieldBan,
  Sparkles,
  Wand2,
} from 'lucide-react';
import { formatCurrency, GAME_CONFIGS, pad2 } from '../lib/games';
import type { PurchaseMethodTag } from '../lib/journal';
import { analyzeStructure, checkTicketAgainstDraw } from '../lib/math';
import {
  getMoodPresetsForGame,
  type MoodPresetDefinition,
  type MoodPresetTicket,
} from '../lib/moodPresets';
import {
  generateTickets,
  PICKER_STRATEGIES,
  type GeneratedTicket,
} from '../lib/picker';
import { computeStatsSummary } from '../lib/stats';
import type {
  DigitPlayMode,
  DrawRecord,
  GameType,
  PickerStrategy,
} from '../types/lottery';
import { Ball } from './Ball';

export interface TicketSaveInput {
  front: number[];
  back: number[];
  positions?: number[][];
  digitMode?: DigitPlayMode;
  kl8Play?: number;
  strategy?: string;
}

export interface JournalQuickLogItem {
  front: number[];
  back: number[];
  positions?: number[][];
  digitMode?: DigitPlayMode;
  kl8Play?: number;
  methodTag: PurchaseMethodTag;
  note?: string;
}

export interface CheckerSendInput {
  front: number[];
  back: number[];
  positions?: number[][];
  digitMode?: DigitPlayMode;
  kl8Play?: number;
  mode: 'single' | 'backtest';
}

interface SmartPickerViewProps {
  game: GameType;
  draws: DrawRecord[];
  onSaveTicket: (ticket: TicketSaveInput) => void;
  onSaveBatch: (tickets: TicketSaveInput[]) => void;
  onSendToChecker: (payload: CheckerSendInput) => void;
  onLogToJournal: (items: JournalQuickLogItem[]) => void;
  onOpenJournal: () => void;
}

type BoardMode = 'pick' | 'lock' | 'exclude';
type BallBadgeMode = 'omission' | 'freq' | 'none';

const KL8_PLAY_TOP_PRIZE: Record<number, string> = {
  1: '¥4.5',
  2: '¥19',
  3: '¥52',
  4: '¥93',
  5: '¥1,000',
  6: '¥2,880',
  7: '¥8,500',
  8: '¥5万',
  9: '¥25万',
  10: '最高500万',
};

export function SmartPickerView({
  game,
  draws,
  onSaveTicket,
  onSaveBatch,
  onSendToChecker,
  onLogToJournal,
  onOpenJournal,
}: SmartPickerViewProps) {
  const cfg = GAME_CONFIGS[game];
  const isDigits = cfg.category === 'digits';
  const isKeno = cfg.category === 'keno';
  const isLotto = cfg.category === 'lotto';

  const moodPresets = useMemo(() => getMoodPresetsForGame(game), [game]);
  const [activeMoodId, setActiveMoodId] = useState<string | null>(null);
  const [moodTickets, setMoodTickets] = useState<MoodPresetTicket[]>([]);
  const [moodToast, setMoodToast] = useState<string | null>(null);

  const [boardMode, setBoardMode] = useState<BoardMode>('pick');
  const [badgeMode, setBadgeMode] = useState<BallBadgeMode>('omission');

  // Lotto & Keno & Group-Digits selections
  const [selectedFront, setSelectedFront] = useState<number[]>([]);
  const [selectedBack, setSelectedBack] = useState<number[]>([]);
  const [lockedFront, setLockedFront] = useState<number[]>([]);
  const [excludedFront, setExcludedFront] = useState<number[]>([]);
  const [lockedBack, setLockedBack] = useState<number[]>([]);
  const [excludedBack, setExcludedBack] = useState<number[]>([]);

  // Digits-specific state
  const [digitMode, setDigitMode] = useState<DigitPlayMode>('direct');
  const [selectedPositions, setSelectedPositions] = useState<number[][]>(() =>
    Array.from({ length: cfg.frontPick }, () => [])
  );
  const [lockedPositions, setLockedPositions] = useState<(number | null)[]>(() =>
    Array.from({ length: cfg.frontPick }, () => null)
  );
  const [excludedPositions, setExcludedPositions] = useState<number[][]>(() =>
    Array.from({ length: cfg.frontPick }, () => [])
  );

  // KL8-specific play (选1..选10)
  const [kl8Play, setKl8Play] = useState<number>(5);

  const [strategy, setStrategy] = useState<PickerStrategy>('structured');
  const [batchCount, setBatchCount] = useState<number>(5);
  const [genFrontCount, setGenFrontCount] = useState<number>(
    isKeno ? 5 : isDigits ? cfg.frontPick : cfg.frontPick
  );
  const [genBackCount, setGenBackCount] = useState<number>(cfg.backPick);
  const [generated, setGenerated] = useState<GeneratedTicket[]>([]);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [savedToast, setSavedToast] = useState<string | null>(null);

  const effectiveDigitMode: DigitPlayMode = game === 'pl5' ? 'direct' : digitMode;

  const stats50 = useMemo(() => computeStatsSummary(game, draws, 50), [game, draws]);
  const frontStatMap = useMemo(
    () => new Map(stats50.frontStats.map((s) => [s.num, s])),
    [stats50]
  );
  const backStatMap = useMemo(
    () => new Map(stats50.backStats.map((s) => [s.num, s])),
    [stats50]
  );
  const posStatMaps = useMemo(
    () => stats50.positionStats.map((ps) => new Map(ps.map((s) => [s.num, s]))),
    [stats50]
  );

  const structure = useMemo(
    () =>
      analyzeStructure(game, selectedFront, selectedBack, draws, {
        digitMode: effectiveDigitMode,
        positions: selectedPositions,
        kl8Play,
      }),
    [game, selectedFront, selectedBack, draws, effectiveDigitMode, selectedPositions, kl8Play]
  );

  const isCompleteSelection = structure.betCount > 0;

  // Quick 200-draw backtest preview
  const quickBacktest = useMemo(() => {
    if (!isCompleteSelection || draws.length === 0) return null;
    let hitDraws = 0;
    let totalPrize = 0;
    let bestLevel: number | null = null;
    let bestPrizeName = '未中奖';
    for (const d of draws) {
      const r = checkTicketAgainstDraw(game, selectedFront, selectedBack, d, {
        digitMode: effectiveDigitMode,
        positions: selectedPositions,
        kl8Play,
      });
      if (r.bestLevel !== null) {
        hitDraws++;
        totalPrize = Number((totalPrize + r.totalPrize).toFixed(2));
        if (bestLevel === null || r.bestLevel < bestLevel) {
          bestLevel = r.bestLevel;
          bestPrizeName = r.bestPrizeName;
        }
      }
    }
    return { hitDraws, totalPrize, bestLevel, bestPrizeName, totalDraws: draws.length };
  }, [
    isCompleteSelection,
    draws,
    game,
    selectedFront,
    selectedBack,
    effectiveDigitMode,
    selectedPositions,
    kl8Play,
  ]);

  const toggleFront = (num: number) => {
    const maxPick = isKeno ? 16 : isDigits ? 10 : 16;
    const maxLock = isKeno ? kl8Play - 1 : isDigits ? 2 : cfg.frontPick - 1;
    if (boardMode === 'pick') {
      setSelectedFront((prev) =>
        prev.includes(num)
          ? prev.filter((x) => x !== num)
          : prev.length < maxPick
            ? [...prev, num].sort((a, b) => a - b)
            : prev
      );
    } else if (boardMode === 'lock') {
      setExcludedFront((prev) => prev.filter((x) => x !== num));
      setLockedFront((prev) =>
        prev.includes(num)
          ? prev.filter((x) => x !== num)
          : prev.length < Math.max(1, maxLock)
            ? [...prev, num].sort((a, b) => a - b)
            : prev
      );
    } else {
      setLockedFront((prev) => prev.filter((x) => x !== num));
      setExcludedFront((prev) =>
        prev.includes(num)
          ? prev.filter((x) => x !== num)
          : [...prev, num].sort((a, b) => a - b)
      );
    }
  };

  const toggleBack = (num: number) => {
    if (boardMode === 'pick') {
      setSelectedBack((prev) =>
        prev.includes(num)
          ? prev.filter((x) => x !== num)
          : prev.length < cfg.backMax
            ? [...prev, num].sort((a, b) => a - b)
            : prev
      );
    } else if (boardMode === 'lock') {
      setExcludedBack((prev) => prev.filter((x) => x !== num));
      setLockedBack((prev) =>
        prev.includes(num)
          ? prev.filter((x) => x !== num)
          : prev.length < cfg.backPick
            ? [...prev, num].sort((a, b) => a - b)
            : prev
      );
    } else {
      setLockedBack((prev) => prev.filter((x) => x !== num));
      setExcludedBack((prev) =>
        prev.includes(num)
          ? prev.filter((x) => x !== num)
          : [...prev, num].sort((a, b) => a - b)
      );
    }
  };

  const togglePositionDigit = (posIdx: number, digit: number) => {
    if (boardMode === 'pick') {
      setSelectedPositions((prev) =>
        prev.map((slot, i) =>
          i !== posIdx
            ? slot
            : slot.includes(digit)
              ? slot.filter((x) => x !== digit)
              : [...slot, digit].sort((a, b) => a - b)
        )
      );
    } else if (boardMode === 'lock') {
      setExcludedPositions((prev) =>
        prev.map((slot, i) => (i !== posIdx ? slot : slot.filter((x) => x !== digit)))
      );
      setLockedPositions((prev) =>
        prev.map((val, i) => (i !== posIdx ? val : val === digit ? null : digit))
      );
    } else {
      setLockedPositions((prev) =>
        prev.map((val, i) => (i !== posIdx ? val : val === digit ? null : val))
      );
      setExcludedPositions((prev) =>
        prev.map((slot, i) =>
          i !== posIdx
            ? slot
            : slot.includes(digit)
              ? slot.filter((x) => x !== digit)
              : [...slot, digit].sort((a, b) => a - b)
        )
      );
    }
  };

  const fillOneRandom = () => {
    const res = generateTickets(game, draws, {
      strategy,
      count: 1,
      frontCount: isKeno
        ? kl8Play
        : isDigits && effectiveDigitMode === 'group3'
          ? 2
          : isDigits && effectiveDigitMode === 'group6'
            ? 3
            : cfg.frontPick,
      backCount: cfg.backPick,
      lockedFront,
      excludedFront,
      lockedBack,
      excludedBack,
      digitMode: effectiveDigitMode,
      lockedPositions,
      excludedPositions,
      kl8Play,
    });
    if (res[0]) {
      if (isDigits && effectiveDigitMode === 'direct') {
        setSelectedPositions(res[0].positions ?? res[0].front.map((d) => [d]));
      } else {
        setSelectedFront(res[0].front);
        setSelectedBack(res[0].back);
      }
    }
  };

  const handleBatchGenerate = () => {
    const effectiveFrontCount = isKeno
      ? Math.max(kl8Play, genFrontCount)
      : isDigits && effectiveDigitMode === 'group3'
        ? Math.max(2, genFrontCount)
        : isDigits && effectiveDigitMode === 'group6'
          ? Math.max(3, genFrontCount)
          : genFrontCount;

    const res = generateTickets(game, draws, {
      strategy,
      count: batchCount,
      frontCount: effectiveFrontCount,
      backCount: genBackCount,
      lockedFront,
      excludedFront,
      lockedBack,
      excludedBack,
      digitMode: effectiveDigitMode,
      lockedPositions,
      excludedPositions,
      kl8Play,
    });
    setGenerated(res);
  };

  const formatCurrentText = () => {
    if (isDigits) {
      if (effectiveDigitMode === 'direct') {
        const isMulti = selectedPositions.some((p) => p.length > 1);
        return isMulti
          ? selectedPositions.map((p) => p.join('')).join(' | ')
          : selectedPositions.map((p) => p[0]).join(' ');
      }
      return selectedFront.join(' ');
    }
    if (isKeno) {
      return selectedFront.map(pad2).join(' ');
    }
    return `${selectedFront.map(pad2).join(' ')} + ${selectedBack.map(pad2).join(' ')}`;
  };

  const formatTicketText = (item: GeneratedTicket) => {
    if (isDigits) {
      return item.front.join(' ');
    }
    if (isKeno) {
      return item.front.map(pad2).join(' ');
    }
    return `${item.front.map(pad2).join(' ')} + ${item.back.map(pad2).join(' ')}`;
  };

  const triggerCopy = (text: string, key: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1500);
  };

  const triggerSavedToast = (msg: string) => {
    setSavedToast(msg);
    setTimeout(() => setSavedToast(null), 2000);
  };

  const hasAnyLocksOrKills =
    lockedFront.length > 0 ||
    excludedFront.length > 0 ||
    lockedBack.length > 0 ||
    excludedBack.length > 0 ||
    lockedPositions.some((v) => v !== null) ||
    excludedPositions.some((arr) => arr.length > 0);

  const activeStrategyMeta = PICKER_STRATEGIES.find((s) => s.id === strategy)!;
  const activeMoodPreset = moodPresets.find((m) => m.id === activeMoodId) ?? null;

  const handleSelectMood = (preset: MoodPresetDefinition) => {
    setActiveMoodId(preset.id);
    setMoodTickets(preset.build(game, draws));
    setMoodToast(null);
  };

  const moodTotalCost = moodTickets.reduce((acc, t) => acc + t.cost, 0);
  const moodTotalBets = moodTickets.reduce((acc, t) => acc + t.betCount, 0);

  return (
    <div className="space-y-6">
      {/* Top Section: Mood & Budget Experience Picker */}
      <section className="rounded-2xl border border-[#E6E4DD] bg-white p-5 sm:p-6 shadow-[0_1px_2px_rgba(20,23,31,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-[#EFECE5]">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <HeartHandshake className="h-4 w-4 text-[#D92D20]" />
              <h2 className="text-base font-bold text-[#14171F]">
                {cfg.shortName} · 情绪体验选号（按预算与手气节奏一键配号）
              </h2>
            </div>
            <p className="text-xs text-[#646C7B]">
              {isDigits
                ? game === 'pl5'
                  ? '排列5 头奖十万分之一，按预算选一个最放松的参与节奏，不和折线较劲。'
                  : '告别单押直选 1/1000 的焦虑：根据今天想“常中小奖图开心”还是“轻松搏一注”一键配好直选 / 组六 / 组三方案。'
                : isKeno
                  ? '根据今天想要高频小确幸、均衡节奏还是反向“全不中彩蛋”，一键生成快乐8体验组合。'
                  : '避开人脑扎堆号，按预算一键配好防撞车真随机或理性双拼组合。'}
            </p>
          </div>
          <span className="rounded-full bg-[#FAF9F6] border border-[#E6E4DD] px-2.5 py-1 text-[11px] text-[#5A6270]">
            点击任意方案立即出号
          </span>
        </div>

        <div
          className={`mt-4 grid grid-cols-1 sm:grid-cols-2 ${
            moodPresets.length >= 4 ? 'xl:grid-cols-4' : 'lg:grid-cols-3'
          } gap-3`}
        >
          {moodPresets.map((preset) => {
            const active = activeMoodId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleSelectMood(preset)}
                className={`group rounded-xl border p-4 text-left transition cursor-pointer flex flex-col justify-between ${
                  active
                    ? 'border-[#D92D20] bg-[#FEF6F5] shadow-xs ring-1 ring-[#D92D20]/20'
                    : 'border-[#E6E4DD] bg-[#FCFBF9] hover:border-[#14171F] hover:bg-white'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        active
                          ? 'bg-[#D92D20] text-white'
                          : 'bg-[#F0EFEA] text-[#49505E] group-hover:bg-[#14171F] group-hover:text-white'
                      }`}
                    >
                      {preset.moodBadge}
                    </span>
                    <span className="font-num text-xs font-bold text-[#14171F]">
                      {preset.budgetText}
                    </span>
                  </div>
                  <div className="mt-2.5 text-sm font-bold text-[#14171F]">{preset.title}</div>
                  <p className="mt-1 text-xs text-[#646C7B] leading-relaxed">
                    {preset.description}
                  </p>
                </div>
                <div className="mt-3 pt-2 border-t border-[#EFECE5] text-[11px] font-medium text-[#1D5FD6]">
                  {preset.hitFeel}
                </div>
              </button>
            );
          })}
        </div>

        {/* Generated Mood Experience Result Strip */}
        {activeMoodPreset && moodTickets.length > 0 && (
          <div className="mt-4 rounded-xl border border-[#F2D5D2] bg-[#FFFDFC] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-bold text-[#14171F]">
                  已生成「{activeMoodPreset.title}」
                </span>
                <span className="rounded-md bg-[#FEF3F2] px-2 py-0.5 font-num font-bold text-[#B42318]">
                  共 {moodTotalBets} 注 · 预算 {formatCurrency(moodTotalCost)}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleSelectMood(activeMoodPreset)}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#DDDAD0] bg-white px-2.5 py-1.5 text-xs font-medium text-[#14171F] hover:border-[#14171F] cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  换一批
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onSaveBatch(
                      moodTickets.map((t) => ({
                        front: t.front,
                        back: t.back,
                        positions: t.positions,
                        digitMode: t.digitMode,
                        kl8Play: t.kl8Play,
                        strategy: `${activeMoodPreset.title}（${t.label}）`,
                      }))
                    );
                    setMoodToast('已全部存入我的号篮');
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#D92D20]/30 bg-[#FEF3F2] px-2.5 py-1.5 text-xs font-semibold text-[#B42318] hover:bg-[#FEE4E2] cursor-pointer"
                >
                  <BookmarkPlus className="h-3.5 w-3.5" />
                  存入号篮
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onLogToJournal(
                      moodTickets.map((t) => ({
                        front: t.front,
                        back: t.back,
                        positions: t.positions,
                        digitMode: t.digitMode,
                        kl8Play: t.kl8Play,
                        methodTag: activeMoodPreset.methodTag,
                        note: `情绪体验方案：${activeMoodPreset.title}（${t.label}）`,
                      }))
                    );
                    setMoodToast('已记入复盘账本（待下期开奖自动复核）');
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#14171F] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#272D3B] cursor-pointer"
                >
                  <BookOpenCheck className="h-3.5 w-3.5 text-amber-300" />
                  一键记入复盘账本
                </button>
              </div>
            </div>

            <div className="divide-y divide-[#F0EDE6] rounded-xl border border-[#ECEAE3] bg-white overflow-hidden">
              {moodTickets.map((t, idx) => (
                <div
                  key={idx}
                  className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 px-3.5 py-2.5"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md bg-[#F4F3EE] px-2 py-0.5 text-[11px] font-semibold text-[#3F4654]">
                      {t.label}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {t.front.map((n, bIdx) => (
                        <Ball
                          key={`mf-${idx}-${bIdx}-${n}`}
                          num={n}
                          zone="front"
                          size="sm"
                          digit={isDigits}
                        />
                      ))}
                      {isLotto && (
                        <>
                          <span className="text-[#C4C0B5]">+</span>
                          {t.back.map((n) => (
                            <Ball key={`mb-${idx}-${n}`} num={n} zone="back" size="sm" />
                          ))}
                        </>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 text-xs">
                    <span className="font-num text-[#666E7D]">
                      {t.betCount} 注 · {formatCurrency(t.cost)}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onSendToChecker({
                          front: t.front,
                          back: t.back,
                          positions: t.positions,
                          digitMode: t.digitMode,
                          kl8Play: t.kl8Play,
                          mode: 'backtest',
                        })
                      }
                      className="rounded-lg border border-[#E2DFD6] px-2 py-1 text-[11px] font-medium text-[#1D5FD6] hover:border-[#1D5FD6] cursor-pointer"
                    >
                      200期回测
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {moodToast && (
              <div className="flex items-center justify-between rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-800">
                <span>{moodToast}</span>
                {moodToast.includes('复盘账本') && (
                  <button
                    type="button"
                    onClick={onOpenJournal}
                    className="font-bold underline cursor-pointer"
                  >
                    前往复盘账本查看 →
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Main 2-column grid */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Left 8 cols: Interactive Board */}
        <div className="xl:col-span-8 rounded-2xl border border-[#E6E4DD] bg-white p-5 sm:p-6 shadow-[0_1px_2px_rgba(20,23,31,0.04)]">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#EFECE5]">
            <div>
              <h2 className="text-base font-bold text-[#14171F]">
                {cfg.shortName} · 交互选号与胆杀面板
              </h2>
              <p className="mt-0.5 text-xs text-[#646C7B]">
                {isDigits
                  ? game === 'pl5'
                    ? '按万/千/百/十/个位选择 0–9，每位可多选自动计算定位复式注数。'
                    : '支持直选定位复式、组选三与组选六；切换「定胆 / 杀号」可约束批量生成。'
                  : isKeno
                    ? '先选「选一 ~ 选十」玩法，再从 01–80 盘面点选号码（多选自动算复式注数）。'
                    : '支持单式与复式选号；切换「定胆 / 杀号」可约束下方智能批量生成。'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-xl bg-[#F4F3EE] p-1 border border-[#E6E4DD]">
                {(
                  [
                    { id: 'pick', label: '手动选号', icon: Sparkles },
                    { id: 'lock', label: '定胆', icon: Lock },
                    { id: 'exclude', label: '杀号', icon: ShieldBan },
                  ] as const
                ).map(({ id, label, icon: Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setBoardMode(id)}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition cursor-pointer ${
                      boardMode === id
                        ? 'bg-white text-[#14171F] shadow-xs'
                        : 'text-[#5A6270] hover:text-[#14171F]'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {label}
                  </button>
                ))}
              </div>

              <select
                value={badgeMode}
                onChange={(e) => setBadgeMode(e.target.value as BallBadgeMode)}
                className="rounded-xl border border-[#E2DFD6] bg-[#FAF9F6] px-2.5 py-1.5 text-xs text-[#454C59] focus:outline-none focus:border-[#14171F]"
                aria-label="角标指标"
              >
                <option value="omission">角标：当前遗漏</option>
                <option value="freq">角标：近50期频次</option>
                <option value="none">角标：隐藏</option>
              </select>
            </div>
          </div>

          {/* Digits Play-Mode Switch (FC3D & PL3 only) */}
          {isDigits && game !== 'pl5' && (
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-[#5A6270]">投注方式：</span>
              {(
                [
                  { id: 'direct', label: '直选（¥1,040）' },
                  { id: 'group3', label: '组选三（¥346）' },
                  { id: 'group6', label: '组选六（¥173）' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setDigitMode(m.id);
                    setGenerated([]);
                    setGenFrontCount(m.id === 'group3' ? 2 : 3);
                  }}
                  className={`rounded-xl px-3 py-1.5 text-xs font-semibold border transition cursor-pointer ${
                    effectiveDigitMode === m.id
                      ? 'border-[#14171F] bg-[#14171F] text-white'
                      : 'border-[#E2DFD6] bg-[#FAF9F6] text-[#49505E] hover:border-[#14171F]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          )}

          {/* KL8 Play Selector (选一 ~ 选十) */}
          {isKeno && (
            <div className="mt-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#5A6270]">
                  选择快乐8玩法（选一 ~ 选十）：
                </span>
                <span className="text-xs font-num text-[#D92D20] font-semibold">
                  当前：选{kl8Play} · 单注最高 {KL8_PLAY_TOP_PRIZE[kl8Play]}
                  {kl8Play >= 7 ? '（含全不中奖 ¥2）' : ''}
                </span>
              </div>
              <div className="grid grid-cols-5 sm:grid-cols-10 gap-1.5">
                {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => {
                      setKl8Play(p);
                      setGenFrontCount(p);
                      setGenerated([]);
                    }}
                    className={`rounded-xl py-1.5 text-xs font-semibold border transition cursor-pointer ${
                      kl8Play === p
                        ? 'border-[#D92D20] bg-[#D92D20] text-white shadow-2xs'
                        : 'border-[#E6E4DD] bg-[#FAF9F6] text-[#3F4654] hover:border-[#14171F]'
                    }`}
                  >
                    选{p}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* ================= BOARD AREA ================= */}
          {isDigits && effectiveDigitMode === 'direct' ? (
            /* POSITIONAL 0-9 BOARD (FC3D / PL3 / PL5) */
            <div className="mt-5 space-y-4">
              {Array.from({ length: cfg.frontPick }, (_, posIdx) => {
                const posLabel = cfg.positionLabels?.[posIdx] ?? `第${posIdx + 1}位`;
                const slot = selectedPositions[posIdx] ?? [];
                const locked = lockedPositions[posIdx];
                const excluded = excludedPositions[posIdx] ?? [];
                const statMap = posStatMaps[posIdx];

                return (
                  <div
                    key={posIdx}
                    className="rounded-xl border border-[#EFECE5] bg-[#FCFBF9] p-3.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                      <div className="flex items-center gap-2">
                        <span className="inline-flex h-5 items-center rounded-md bg-[#14171F] px-2 text-[11px] font-bold text-white">
                          {posLabel}
                        </span>
                        <span className="text-xs text-[#666E7D]">
                          已选{' '}
                          <strong className="font-num text-[#D92D20]">{slot.length}</strong> 个
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 text-[11px]">
                        {locked !== null && (
                          <span className="rounded bg-amber-50 border border-amber-200 px-1.5 py-0.5 text-amber-800 font-num">
                            胆 {locked}
                          </span>
                        )}
                        {excluded.length > 0 && (
                          <span className="rounded bg-[#F2F1EC] px-1.5 py-0.5 text-[#5A6270] font-num">
                            杀 {excluded.join(',')}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedPositions((prev) =>
                              prev.map((s, i) => (i === posIdx ? [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] : s))
                            )
                          }
                          className="text-[#666E7D] hover:text-[#14171F] px-1 cursor-pointer"
                        >
                          全
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedPositions((prev) =>
                              prev.map((s, i) => (i === posIdx ? [5, 6, 7, 8, 9] : s))
                            )
                          }
                          className="text-[#666E7D] hover:text-[#14171F] px-1 cursor-pointer"
                        >
                          大
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedPositions((prev) =>
                              prev.map((s, i) => (i === posIdx ? [0, 1, 2, 3, 4] : s))
                            )
                          }
                          className="text-[#666E7D] hover:text-[#14171F] px-1 cursor-pointer"
                        >
                          小
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedPositions((prev) =>
                              prev.map((s, i) => (i === posIdx ? [1, 3, 5, 7, 9] : s))
                            )
                          }
                          className="text-[#666E7D] hover:text-[#14171F] px-1 cursor-pointer"
                        >
                          奇
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedPositions((prev) =>
                              prev.map((s, i) => (i === posIdx ? [0, 2, 4, 6, 8] : s))
                            )
                          }
                          className="text-[#666E7D] hover:text-[#14171F] px-1 cursor-pointer"
                        >
                          偶
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedPositions((prev) =>
                              prev.map((s, i) => (i === posIdx ? [] : s))
                            )
                          }
                          className="text-[#8B92A0] hover:text-[#D92D20] px-1 cursor-pointer"
                        >
                          清
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-5 sm:grid-cols-10 gap-2">
                      {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => {
                        const isSel = slot.includes(d);
                        const isLk = locked === d;
                        const isEx = excluded.includes(d);
                        const stat = statMap?.get(d);
                        return (
                          <div key={d} className="flex flex-col items-center gap-1">
                            <Ball
                              num={d}
                              zone="front"
                              size="md"
                              digit
                              dimmed={!isSel && !isLk && !isEx}
                              locked={isLk}
                              excluded={isEx}
                              onClick={() => togglePositionDigit(posIdx, d)}
                              title={
                                stat
                                  ? `${posLabel} ${d} · 近50期出现 ${stat.count} 次 · 当前遗漏 ${stat.currentOmission} 期`
                                  : undefined
                              }
                            />
                            {badgeMode !== 'none' && stat && (
                              <span
                                className={`font-num text-[10px] leading-none ${
                                  badgeMode === 'omission' && stat.currentOmission >= 15
                                    ? 'text-[#D92D20] font-semibold'
                                    : badgeMode === 'freq' && stat.heat === 'hot'
                                      ? 'text-[#D92D20] font-semibold'
                                      : 'text-[#8C93A1]'
                                }`}
                              >
                                {badgeMode === 'omission'
                                  ? `${stat.currentOmission}期`
                                  : `${stat.count}次`}
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : isDigits ? (
            /* GROUP3 / GROUP6 0-9 SINGLE BOARD */
            <div className="mt-5 rounded-xl border border-[#EFECE5] bg-[#FCFBF9] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <span className="text-sm font-semibold text-[#14171F]">
                  {effectiveDigitMode === 'group3'
                    ? '组选三复式（至少选 2 个数字，每 2 码组成 2 注）'
                    : '组选六单/复式（至少选 3 个不同数字）'}
                </span>
                <span className="text-xs text-[#666E7D]">
                  已选 <strong className="font-num text-[#D92D20]">{selectedFront.length}</strong> 个
                </span>
              </div>
              <div className="grid grid-cols-5 sm:grid-cols-10 gap-2.5">
                {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => {
                  const isSel = selectedFront.includes(d);
                  const isLk = lockedFront.includes(d);
                  const isEx = excludedFront.includes(d);
                  const stat = frontStatMap.get(d);
                  return (
                    <div key={d} className="flex flex-col items-center gap-1">
                      <Ball
                        num={d}
                        zone="front"
                        size="md"
                        digit
                        dimmed={!isSel && !isLk && !isEx}
                        locked={isLk}
                        excluded={isEx}
                        onClick={() => toggleFront(d)}
                        title={
                          stat
                            ? `数字 ${d} · 近50期总出现 ${stat.count} 次 · 当前遗漏 ${stat.currentOmission} 期`
                            : undefined
                        }
                      />
                      {badgeMode !== 'none' && stat && (
                        <span className="font-num text-[10px] text-[#8C93A1]">
                          {badgeMode === 'omission'
                            ? `${stat.currentOmission}期`
                            : `${stat.count}次`}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : isKeno ? (
            /* KL8 8x10 80-BALL BOARD */
            <div className="mt-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-[#5A6270]">
                  选{kl8Play} 至少选 <strong className="font-num text-[#14171F]">{kl8Play}</strong>{' '}
                  个（最多 16 个复式），已选{' '}
                  <strong className="font-num text-[#D92D20]">{selectedFront.length}</strong> 个
                </span>
                <div className="flex items-center gap-2 text-[11px] text-[#757E8F]">
                  {lockedFront.length > 0 && (
                    <span className="rounded bg-amber-50 border border-amber-200 px-2 py-0.5 text-amber-800 font-num">
                      胆码：{lockedFront.map(pad2).join(' ')}
                    </span>
                  )}
                  {excludedFront.length > 0 && (
                    <span className="rounded bg-[#F2F1EC] px-2 py-0.5 font-num">
                      杀号：{excludedFront.length} 个
                    </span>
                  )}
                </div>
              </div>

              <div className="space-y-2">
                {[0, 1, 2, 3].map((zoneIdx) => {
                  const start = zoneIdx * 20 + 1;
                  const end = (zoneIdx + 1) * 20;
                  return (
                    <div
                      key={zoneIdx}
                      className="rounded-xl border border-[#EFECE5] bg-[#FCFBF9] p-2.5 sm:p-3"
                    >
                      <div className="mb-2 flex items-center justify-between text-[10px] font-medium text-[#7B8392]">
                        <span>
                          第 {zoneIdx + 1} 区（{pad2(start)}–{pad2(end)}）
                        </span>
                        <span className="font-num">
                          已选{' '}
                          {selectedFront.filter((n) => n >= start && n <= end).length} 个
                        </span>
                      </div>
                      <div className="grid grid-cols-10 gap-1.5 sm:gap-2">
                        {Array.from({ length: 20 }, (_, i) => start + i).map((num) => {
                          const isSel = selectedFront.includes(num);
                          const isLk = lockedFront.includes(num);
                          const isEx = excludedFront.includes(num);
                          const stat = frontStatMap.get(num);
                          return (
                            <div key={num} className="flex flex-col items-center gap-0.5">
                              <Ball
                                num={num}
                                zone="front"
                                size="sm"
                                dimmed={!isSel && !isLk && !isEx}
                                locked={isLk}
                                excluded={isEx}
                                onClick={() => toggleFront(num)}
                                title={
                                  stat
                                    ? `号码 ${pad2(num)} · 近50期出现 ${stat.count} 次 · 当前遗漏 ${stat.currentOmission} 期`
                                    : undefined
                                }
                              />
                              {badgeMode !== 'none' && stat && (
                                <span
                                  className={`font-num text-[9px] leading-none ${
                                    badgeMode === 'omission' && stat.currentOmission >= 8
                                      ? 'text-[#D92D20] font-semibold'
                                      : badgeMode === 'freq' && stat.heat === 'hot'
                                        ? 'text-[#D92D20] font-semibold'
                                        : 'text-[#979EAB]'
                                  }`}
                                >
                                  {badgeMode === 'omission'
                                    ? `${stat.currentOmission}`
                                    : `${stat.count}`}
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            /* LOTTO DUAL-ZONE BOARD (SSQ / DLT) */
            <>
              <div className="mt-5">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <div className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#D92D20]" />
                    <span className="text-sm font-semibold text-[#14171F]">
                      {cfg.frontLabel}区（01–{pad2(cfg.frontMax)}）
                    </span>
                    <span className="text-xs text-[#666E7D]">
                      至少选 {cfg.frontPick} 个，已选{' '}
                      <strong className="font-num text-[#D92D20]">{selectedFront.length}</strong> 个
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-[#757E8F]">
                    {lockedFront.length > 0 && (
                      <span className="rounded-md bg-amber-50 px-2 py-0.5 text-amber-800 border border-amber-200 font-num">
                        胆码：{lockedFront.map(pad2).join(' ')}
                      </span>
                    )}
                    {excludedFront.length > 0 && (
                      <span className="rounded-md bg-[#F2F1EC] px-2 py-0.5 text-[#5A6270] border border-[#E0DDD4] font-num">
                        杀号：{excludedFront.length} 个
                      </span>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-7 sm:grid-cols-9 md:grid-cols-11 gap-2">
                  {Array.from({ length: cfg.frontMax }, (_, i) => i + 1).map((num) => {
                    const isSelected = selectedFront.includes(num);
                    const isLocked = lockedFront.includes(num);
                    const isExcluded = excludedFront.includes(num);
                    const stat = frontStatMap.get(num);
                    return (
                      <div key={num} className="flex flex-col items-center gap-1">
                        <Ball
                          num={num}
                          zone="front"
                          size="md"
                          dimmed={!isSelected && !isLocked && !isExcluded}
                          locked={isLocked}
                          excluded={isExcluded}
                          onClick={() => toggleFront(num)}
                          title={
                            stat
                              ? `${cfg.frontLabel} ${pad2(num)} · 近50期出现 ${stat.count} 次 · 当前遗漏 ${stat.currentOmission} 期`
                              : undefined
                          }
                        />
                        {badgeMode !== 'none' && stat && (
                          <span
                            className={`font-num text-[10px] leading-none ${
                              badgeMode === 'omission' && stat.currentOmission >= 12
                                ? 'text-[#D92D20] font-semibold'
                                : badgeMode === 'freq' && stat.heat === 'hot'
                                  ? 'text-[#D92D20] font-semibold'
                                  : 'text-[#8C93A1]'
                            }`}
                          >
                            {badgeMode === 'omission'
                              ? `${stat.currentOmission}期`
                              : `${stat.count}次`}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="mt-6 pt-5 border-t border-[#F0EDE6]">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <div className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#1D5FD6]" />
                    <span className="text-sm font-semibold text-[#14171F]">
                      {cfg.backLabel}区（01–{pad2(cfg.backMax)}）
                    </span>
                    <span className="text-xs text-[#666E7D]">
                      至少选 {cfg.backPick} 个，已选{' '}
                      <strong className="font-num text-[#1D5FD6]">{selectedBack.length}</strong> 个
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-[#757E8F]">
                    {lockedBack.length > 0 && (
                      <span className="rounded-md bg-amber-50 px-2 py-0.5 text-amber-800 border border-amber-200 font-num">
                        胆码：{lockedBack.map(pad2).join(' ')}
                      </span>
                    )}
                    {excludedBack.length > 0 && (
                      <span className="rounded-md bg-[#F2F1EC] px-2 py-0.5 text-[#5A6270] border border-[#E0DDD4] font-num">
                        杀号：{excludedBack.length} 个
                      </span>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-6 sm:grid-cols-8 md:grid-cols-12 gap-2">
                  {Array.from({ length: cfg.backMax }, (_, i) => i + 1).map((num) => {
                    const isSelected = selectedBack.includes(num);
                    const isLocked = lockedBack.includes(num);
                    const isExcluded = excludedBack.includes(num);
                    const stat = backStatMap.get(num);
                    return (
                      <div key={num} className="flex flex-col items-center gap-1">
                        <Ball
                          num={num}
                          zone="back"
                          size="md"
                          dimmed={!isSelected && !isLocked && !isExcluded}
                          locked={isLocked}
                          excluded={isExcluded}
                          onClick={() => toggleBack(num)}
                          title={
                            stat
                              ? `${cfg.backLabel} ${pad2(num)} · 近50期出现 ${stat.count} 次 · 当前遗漏 ${stat.currentOmission} 期`
                              : undefined
                          }
                        />
                        {badgeMode !== 'none' && stat && (
                          <span
                            className={`font-num text-[10px] leading-none ${
                              badgeMode === 'omission' && stat.currentOmission >= 15
                                ? 'text-[#1D5FD6] font-semibold'
                                : badgeMode === 'freq' && stat.heat === 'hot'
                                  ? 'text-[#1D5FD6] font-semibold'
                                  : 'text-[#8C93A1]'
                            }`}
                          >
                            {badgeMode === 'omission'
                              ? `${stat.currentOmission}期`
                              : `${stat.count}次`}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {/* Board Action Bar */}
          <div className="mt-6 pt-4 border-t border-[#F0EDE6] flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={fillOneRandom}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#14171F] px-3.5 py-2 text-xs font-medium text-white transition hover:bg-[#272C3A] cursor-pointer"
              >
                <Dices className="h-3.5 w-3.5" />
                机选 1 注填盘
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedFront([]);
                  setSelectedBack([]);
                  setSelectedPositions(Array.from({ length: cfg.frontPick }, () => []));
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#DFDCD3] bg-white px-3 py-2 text-xs font-medium text-[#454C59] hover:border-[#14171F] cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                清空已选
              </button>
              {hasAnyLocksOrKills && (
                <button
                  type="button"
                  onClick={() => {
                    setLockedFront([]);
                    setExcludedFront([]);
                    setLockedBack([]);
                    setExcludedBack([]);
                    setLockedPositions(Array.from({ length: cfg.frontPick }, () => null));
                    setExcludedPositions(Array.from({ length: cfg.frontPick }, () => []));
                  }}
                  className="inline-flex items-center gap-1 rounded-xl border border-[#DFDCD3] bg-[#FAF9F6] px-3 py-2 text-xs text-[#646C7B] hover:text-[#14171F] cursor-pointer"
                >
                  清除全部胆杀
                </button>
              )}
            </div>

            <div className="text-xs text-[#646C7B]">
              注数与金额：
              <strong className="font-num text-[#14171F] ml-1">
                {structure.betCount} 注 · {formatCurrency(structure.cost)}
              </strong>
              {structure.additionalCost !== undefined && structure.betCount > 0 && (
                <span className="font-num text-[#7B8392] ml-1.5">
                  （追加 {formatCurrency(structure.additionalCost)}）
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Right 4 cols: Real-time Structure Health Inspector */}
        <div className="xl:col-span-4 rounded-2xl border border-[#E6E4DD] bg-white p-5 sm:p-6 shadow-[0_1px_2px_rgba(20,23,31,0.04)] flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between pb-3.5 border-b border-[#EFECE5]">
              <div>
                <h3 className="text-sm font-bold text-[#14171F]">组合结构体检</h3>
                <p className="text-[11px] text-[#757E8F] mt-0.5">
                  实时评估组合分布特征（非中奖率预测）
                </p>
              </div>
              {isCompleteSelection && (
                <div className="text-right">
                  <span className="font-num text-xl font-bold text-[#14171F]">
                    {structure.score}
                  </span>
                  <span className="text-[11px] text-[#757E8F] ml-0.5">/100</span>
                </div>
              )}
            </div>

            {!isCompleteSelection ? (
              <div className="my-8 rounded-xl border border-dashed border-[#DCD9CE] bg-[#FAF9F6] p-6 text-center">
                <p className="text-sm font-medium text-[#454C59]">
                  {isDigits
                    ? effectiveDigitMode === 'direct'
                      ? `请在左侧为全部 ${cfg.frontPick} 个位置各选至少 1 个数字`
                      : `请在左侧选择至少 ${effectiveDigitMode === 'group3' ? 2 : 3} 个数字`
                    : isKeno
                      ? `请在左侧选择至少 ${kl8Play} 个号码（选${kl8Play}玩法）`
                      : `请在左侧至少选择 ${cfg.frontPick} 个${cfg.frontLabel} + ${cfg.backPick} 个${cfg.backLabel}`}
                </p>
                <p className="mt-1.5 text-xs text-[#7B8392]">
                  或点击「机选 1 注填盘」查看实时结构体检与 200 期模拟回测
                </p>
              </div>
            ) : (
              <div className="mt-4 space-y-4">
                {/* Preview selected balls */}
                <div className="rounded-xl bg-[#FAF9F6] border border-[#ECEAE3] p-3">
                  {isDigits && effectiveDigitMode === 'direct' ? (
                    <div className="flex flex-wrap items-center gap-2">
                      {selectedPositions.map((slot, idx) => (
                        <div key={idx} className="flex items-center gap-1">
                          <span className="text-[10px] text-[#8B92A0]">
                            {cfg.positionLabels?.[idx]?.[0]}
                          </span>
                          <span className="rounded-lg bg-[#D92D20] px-2 py-0.5 font-num text-xs font-bold text-white">
                            {slot.join('')}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {selectedFront.map((n) => (
                        <Ball
                          key={`sel-f-${n}`}
                          num={n}
                          zone="front"
                          size="sm"
                          digit={isDigits}
                        />
                      ))}
                      {isLotto && (
                        <>
                          <span className="mx-0.5 text-[#BDB8AA]">+</span>
                          {selectedBack.map((n) => (
                            <Ball key={`sel-b-${n}`} num={n} zone="back" size="sm" />
                          ))}
                        </>
                      )}
                    </div>
                  )}
                </div>

                {structure.exactHistoryMatch && (
                  <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                    <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                    <div>
                      <strong className="font-semibold">历史重合提醒：</strong>
                      该组合曾在第{' '}
                      <span className="font-num font-bold">
                        {structure.exactHistoryMatch.issue}
                      </span>{' '}
                      期（{structure.exactHistoryMatch.date}）开出过头奖。
                    </div>
                  </div>
                )}

                {/* Metrics Grid */}
                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <div className="rounded-xl border border-[#EFECE5] bg-[#FCFBF9] p-2.5">
                    <div className="text-[#757E8F]">
                      {isDigits ? '和值 / 和尾' : '号码和值'}
                    </div>
                    <div className="mt-0.5 font-num text-sm font-bold text-[#14171F]">
                      {structure.sum}
                      {isDigits ? (
                        <span className="ml-1.5 text-[11px] font-normal text-[#858D9B]">
                          和尾 {structure.sum % 10}
                        </span>
                      ) : isLotto ? (
                        <span className="ml-1.5 text-[10px] font-normal text-[#858D9B]">
                          建议 {cfg.healthySumRange[0]}~{cfg.healthySumRange[1]}
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#EFECE5] bg-[#FCFBF9] p-2.5">
                    <div className="text-[#757E8F]">首尾跨度</div>
                    <div className="mt-0.5 font-num text-sm font-bold text-[#14171F]">
                      {structure.span}
                      {isDigits && structure.digitPattern && (
                        <span className="ml-1.5 text-[11px] font-sans font-semibold text-[#D92D20]">
                          {structure.digitPattern}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#EFECE5] bg-[#FCFBF9] p-2.5">
                    <div className="text-[#757E8F]">奇偶 / 大小</div>
                    <div className="mt-0.5 font-num text-sm font-bold text-[#14171F]">
                      {structure.oddCount}:{structure.evenCount}{' '}
                      <span className="text-[#C0BBB0] mx-0.5">/</span> {structure.highCount}:
                      {structure.lowCount}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#EFECE5] bg-[#FCFBF9] p-2.5">
                    <div className="text-[#757E8F]">
                      {isDigits ? '012 路比' : isKeno ? '四区分布' : '三区分布'}
                    </div>
                    <div className="mt-0.5 font-num text-sm font-bold text-[#14171F]">
                      {structure.zoneCounts.join(' : ')}
                    </div>
                  </div>
                  {!isDigits && (
                    <>
                      <div className="rounded-xl border border-[#EFECE5] bg-[#FCFBF9] p-2.5">
                        <div className="text-[#757E8F]">AC 值 / 连号</div>
                        <div className="mt-0.5 font-num text-sm font-bold text-[#14171F]">
                          AC {structure.acValue}{' '}
                          <span className="text-[#C0BBB0] mx-0.5">·</span>{' '}
                          {structure.consecutivePairs} 组连号
                        </div>
                      </div>
                      <div className="rounded-xl border border-[#EFECE5] bg-[#FCFBF9] p-2.5">
                        <div className="text-[#757E8F]">上期重号 / 同尾</div>
                        <div className="mt-0.5 font-num text-sm font-bold text-[#14171F]">
                          {structure.repeatFromLatest} 个重号{' '}
                          <span className="text-[#C0BBB0] mx-0.5">·</span> {structure.sameTailCount}{' '}
                          组尾
                        </div>
                      </div>
                    </>
                  )}
                </div>

                {/* Structural Tags */}
                {structure.tags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {structure.tags.map((t, i) => (
                      <span
                        key={i}
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium border ${
                          t.tone === 'good'
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : t.tone === 'warn'
                              ? 'bg-amber-50 text-amber-800 border-amber-200'
                              : 'bg-[#F4F3EE] text-[#565E6D] border-[#E4E1D8]'
                        }`}
                      >
                        {t.label}
                      </span>
                    ))}
                  </div>
                )}

                {/* Quick 200-draw backtest summary */}
                {quickBacktest && (
                  <div className="rounded-xl border border-[#E5E8F0] bg-[#F7F9FD] px-3.5 py-2.5 text-xs">
                    <div className="flex items-center justify-between text-[#344054]">
                      <span className="font-medium">
                        近 {quickBacktest.totalDraws} 期历史模拟
                      </span>
                      <span className="font-num font-bold text-[#1D5FD6]">
                        中奖 {quickBacktest.hitDraws} 期
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[11px] text-[#667085]">
                      <span>最高战绩：{quickBacktest.bestPrizeName}</span>
                      <span className="font-num">
                        累计奖金 {formatCurrency(quickBacktest.totalPrize)}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right Column Footer Actions */}
          <div className="mt-5 pt-4 border-t border-[#EFECE5] space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={!isCompleteSelection}
                onClick={() => {
                  const frontToSave =
                    isDigits && effectiveDigitMode === 'direct'
                      ? selectedPositions.map((p) => p[0])
                      : selectedFront;
                  onSaveTicket({
                    front: frontToSave,
                    back: selectedBack,
                    positions:
                      isDigits && effectiveDigitMode === 'direct' ? selectedPositions : undefined,
                    digitMode: isDigits ? effectiveDigitMode : undefined,
                    kl8Play: isKeno ? kl8Play : undefined,
                    strategy: isKeno
                      ? `选${kl8Play} · 盘面选号`
                      : isDigits
                        ? `${effectiveDigitMode === 'direct' ? '直选' : effectiveDigitMode === 'group3' ? '组三' : '组六'} · 盘面选号`
                        : '手动/盘面选号',
                  });
                  triggerSavedToast('已存入我的号篮');
                }}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#D92D20] px-3 py-2.5 text-xs font-semibold text-white transition hover:bg-[#B42318] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                <BookmarkPlus className="h-3.5 w-3.5" />
                存入号篮
              </button>
              <button
                type="button"
                disabled={!isCompleteSelection}
                onClick={() => {
                  const frontToSend =
                    isDigits && effectiveDigitMode === 'direct'
                      ? selectedPositions.map((p) => p[0])
                      : selectedFront;
                  onSendToChecker({
                    front: frontToSend,
                    back: selectedBack,
                    positions:
                      isDigits && effectiveDigitMode === 'direct' ? selectedPositions : undefined,
                    digitMode: isDigits ? effectiveDigitMode : undefined,
                    kl8Play: isKeno ? kl8Play : undefined,
                    mode: 'backtest',
                  });
                }}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#14171F] bg-white px-3 py-2.5 text-xs font-semibold text-[#14171F] transition hover:bg-[#14171F] hover:text-white disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                <History className="h-3.5 w-3.5" />
                全历史回测
              </button>
            </div>
            {isCompleteSelection && (
              <button
                type="button"
                onClick={() => triggerCopy(formatCurrentText(), 'board')}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#E2DFD6] bg-[#FAF9F6] py-2 text-xs text-[#49505E] hover:border-[#14171F] cursor-pointer"
              >
                {copiedKey === 'board' ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    已复制号码
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    复制当前组合
                  </>
                )}
              </button>
            )}
            {savedToast && (
              <div className="text-center text-xs font-medium text-emerald-700">{savedToast}</div>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Section: Multi-Strategy Batch Generator */}
      <section className="rounded-2xl border border-[#E6E4DD] bg-white p-5 sm:p-6 shadow-[0_1px_2px_rgba(20,23,31,0.04)]">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between pb-5 border-b border-[#EFECE5]">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Wand2 className="h-4 w-4 text-[#D92D20]" />
              <h2 className="text-base font-bold text-[#14171F]">
                多策略智能批量机选（{cfg.shortName}
                {isKeno
                  ? ` · 选${kl8Play}`
                  : isDigits
                    ? ` · ${effectiveDigitMode === 'direct' ? '直选' : effectiveDigitMode === 'group3' ? '组选三' : '组选六'}`
                    : ''}
                ）
              </h2>
            </div>
            <p className="text-xs text-[#646C7B]">{activeStrategyMeta.description}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {isLotto && (
              <label className="flex items-center gap-1.5 text-xs text-[#5A6270]">
                <span>规模</span>
                <select
                  value={`${genFrontCount}+${genBackCount}`}
                  onChange={(e) => {
                    const [f, b] = e.target.value.split('+').map(Number);
                    setGenFrontCount(f);
                    setGenBackCount(b);
                  }}
                  className="rounded-xl border border-[#DDDAD0] bg-[#FAF9F6] px-2.5 py-2 text-xs font-num font-medium text-[#14171F]"
                >
                  {game === 'ssq' ? (
                    <>
                      <option value="6+1">标准 6+1（1注）</option>
                      <option value="7+1">复式 7+1（7注）</option>
                      <option value="8+1">复式 8+1（28注）</option>
                      <option value="7+2">复式 7+2（14注）</option>
                    </>
                  ) : (
                    <>
                      <option value="5+2">标准 5+2（1注）</option>
                      <option value="6+2">复式 6+2（6注）</option>
                      <option value="7+2">复式 7+2（21注）</option>
                      <option value="6+3">复式 6+3（18注）</option>
                    </>
                  )}
                </select>
              </label>
            )}

            {isKeno && (
              <label className="flex items-center gap-1.5 text-xs text-[#5A6270]">
                <span>每组码数</span>
                <select
                  value={Math.max(kl8Play, genFrontCount)}
                  onChange={(e) => setGenFrontCount(Number(e.target.value))}
                  className="rounded-xl border border-[#DDDAD0] bg-[#FAF9F6] px-2.5 py-2 text-xs font-num font-medium text-[#14171F]"
                >
                  <option value={kl8Play}>标准 {kl8Play} 码（1注）</option>
                  {kl8Play + 1 <= 12 && (
                    <option value={kl8Play + 1}>复式 {kl8Play + 1} 码</option>
                  )}
                  {kl8Play + 2 <= 12 && (
                    <option value={kl8Play + 2}>复式 {kl8Play + 2} 码</option>
                  )}
                </select>
              </label>
            )}

            <label className="flex items-center gap-1.5 text-xs text-[#5A6270]">
              <span>组数</span>
              <select
                value={batchCount}
                onChange={(e) => setBatchCount(Number(e.target.value))}
                className="rounded-xl border border-[#DDDAD0] bg-[#FAF9F6] px-2.5 py-2 text-xs font-num font-medium text-[#14171F]"
              >
                <option value={1}>1 组</option>
                <option value={5}>5 组</option>
                <option value={10}>10 组</option>
              </select>
            </label>

            <button
              type="button"
              onClick={handleBatchGenerate}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#14171F] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#272D3B] cursor-pointer"
            >
              <Dices className="h-4 w-4" />
              立即生成 {batchCount} 组
            </button>
          </div>
        </div>

        {/* Strategy Cards */}
        <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
          {PICKER_STRATEGIES.map((s) => {
            const active = strategy === s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setStrategy(s.id)}
                className={`rounded-xl border p-3 text-left transition cursor-pointer ${
                  active
                    ? 'border-[#14171F] bg-[#14171F] text-white shadow-xs'
                    : 'border-[#E6E4DD] bg-[#FAF9F6] text-[#14171F] hover:border-[#B6B2A6]'
                }`}
              >
                <div className="text-xs font-bold">{s.name}</div>
                <div
                  className={`mt-1 text-[11px] leading-snug ${
                    active ? 'text-[#C9CFD9]' : 'text-[#6E7685]'
                  }`}
                >
                  {s.tagline}
                </div>
              </button>
            );
          })}
        </div>

        {/* Generated Results */}
        {generated.length > 0 && (
          <div className="mt-5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#5A6270]">
                已生成 <strong className="font-num text-[#14171F]">{generated.length}</strong>{' '}
                组推荐组合
              </span>
              <button
                type="button"
                onClick={() => {
                  onSaveBatch(
                    generated.map((g) => ({
                      front: g.front,
                      back: g.back,
                      positions: g.positions,
                      digitMode: g.digitMode,
                      kl8Play: g.kl8Play,
                      strategy: activeStrategyMeta.name,
                    }))
                  );
                  triggerSavedToast(`已批量存入 ${generated.length} 组到号篮`);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-[#D92D20]/30 bg-[#FEF3F2] px-3 py-1.5 text-xs font-medium text-[#B42318] hover:bg-[#FEE4E2] cursor-pointer"
              >
                <BookmarkPlus className="h-3.5 w-3.5" />
                全部存入号篮
              </button>
            </div>

            <div className="divide-y divide-[#EFECE5] rounded-xl border border-[#E6E4DD] overflow-hidden">
              {generated.map((item, idx) => {
                const a = analyzeStructure(game, item.front, item.back, draws, {
                  digitMode: item.digitMode,
                  positions: item.positions,
                  kl8Play: item.kl8Play,
                });
                const rowKey = `gen-${idx}`;
                return (
                  <div
                    key={rowKey}
                    className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between bg-white px-4 py-3 hover:bg-[#FCFBF8] transition"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-num text-xs font-semibold text-[#8A92A0] w-6">
                        #{idx + 1}
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {item.front.map((n, bIdx) => (
                          <Ball
                            key={`gf-${bIdx}-${n}`}
                            num={n}
                            zone="front"
                            size="sm"
                            digit={isDigits}
                          />
                        ))}
                        {isLotto && (
                          <>
                            <span className="mx-0.5 text-[#BDB8AA]">+</span>
                            {item.back.map((n) => (
                              <Ball key={`gb-${n}`} num={n} zone="back" size="sm" />
                            ))}
                          </>
                        )}
                      </div>
                      <div className="ml-1 flex flex-wrap items-center gap-1.5 text-[11px] font-num text-[#666E7D]">
                        <span className="rounded bg-[#F4F3EE] px-1.5 py-0.5">和 {a.sum}</span>
                        <span className="rounded bg-[#F4F3EE] px-1.5 py-0.5">
                          奇偶 {a.oddCount}:{a.evenCount}
                        </span>
                        {a.digitPattern ? (
                          <span className="rounded bg-[#F4F3EE] px-1.5 py-0.5 font-sans">
                            {a.digitPattern}
                          </span>
                        ) : (
                          <span className="rounded bg-[#F4F3EE] px-1.5 py-0.5">
                            区 {a.zoneCounts.join(':')}
                          </span>
                        )}
                        <span className="rounded bg-emerald-50 text-emerald-800 px-1.5 py-0.5 font-semibold">
                          结构 {a.score}分
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          if (isDigits && item.digitMode === 'direct') {
                            setSelectedPositions(item.positions ?? item.front.map((d) => [d]));
                          } else {
                            setSelectedFront(item.front);
                            setSelectedBack(item.back);
                          }
                        }}
                        className="rounded-lg border border-[#E2DFD6] px-2.5 py-1 text-[11px] font-medium text-[#454C59] hover:border-[#14171F] cursor-pointer"
                      >
                        载入盘面
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onSendToChecker({
                            front: item.front,
                            back: item.back,
                            positions: item.positions,
                            digitMode: item.digitMode,
                            kl8Play: item.kl8Play,
                            mode: 'backtest',
                          })
                        }
                        className="rounded-lg border border-[#E2DFD6] px-2.5 py-1 text-[11px] font-medium text-[#1D5FD6] hover:border-[#1D5FD6] cursor-pointer"
                      >
                        回测
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onSaveTicket({
                            front: item.front,
                            back: item.back,
                            positions: item.positions,
                            digitMode: item.digitMode,
                            kl8Play: item.kl8Play,
                            strategy: activeStrategyMeta.name,
                          });
                          triggerSavedToast('已存入号篮');
                        }}
                        className="rounded-lg border border-[#E2DFD6] px-2.5 py-1 text-[11px] font-medium text-[#D92D20] hover:border-[#D92D20] cursor-pointer"
                      >
                        收藏
                      </button>
                      <button
                        type="button"
                        onClick={() => triggerCopy(formatTicketText(item), rowKey)}
                        className="rounded-lg border border-[#E2DFD6] p-1 text-[#666E7D] hover:text-[#14171F] cursor-pointer"
                        title="复制号码"
                      >
                        {copiedKey === rowKey ? (
                          <Check className="h-3.5 w-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
