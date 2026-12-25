import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookmarkPlus,
  BookOpenCheck,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Dices,
  HeartHandshake,
  History,
  Layers,
  Lock,
  RefreshCw,
  RotateCcw,
  ShieldBan,
  Sparkles,
  Wand2,
} from 'lucide-react';
import { formatBallNumber, formatCurrency, GAME_CONFIGS, pad2 } from '../lib/games';
import type { PurchaseMethodTag } from '../lib/journal';
import {
  analyzeStructure,
  calcBetCount,
  calcDigitsBetCount,
  calcKl8BetCount,
  checkTicketAgainstDraw,
  expandTicketCombinations,
  type ExpandedSingleBet,
} from '../lib/math';
import {
  getMoodPresetsForGame,
  type MoodPresetDefinition,
  type MoodPresetTicket,
} from '../lib/moodPresets';
import {
  formatTicketString,
  generateTickets,
  PICKER_STRATEGIES,
  type GeneratedTicket,
  type GenerateOptions,
} from '../lib/picker';
import {
  ALL_SIX_METHODS,
  analyzeSixMethods,
  SIX_METHOD_WINDOW,
} from '../lib/sixMethods';
import { computeStatsSummary } from '../lib/stats';
import type {
  DigitPlayMode,
  DrawRecord,
  GameType,
  PickerStrategy,
  SixMethodId,
} from '../types/lottery';
import { Ball } from './Ball';
import { SixMethodsBacktestPanel } from './SixMethodsBacktestPanel';

export interface TicketSaveInput {
  front: number[];
  back: number[];
  danFront?: number[];
  danBack?: number[];
  positions?: number[][];
  digitMode?: DigitPlayMode;
  kl8Play?: number;
  strategy?: string;
}

export interface JournalQuickLogItem {
  front: number[];
  back: number[];
  danFront?: number[];
  danBack?: number[];
  positions?: number[][];
  digitMode?: DigitPlayMode;
  kl8Play?: number;
  methodTag: PurchaseMethodTag;
  note?: string;
}

export interface CheckerSendInput {
  front: number[];
  back: number[];
  danFront?: number[];
  danBack?: number[];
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
type BallBadgeMode = 'sixScore' | 'omission' | 'freq' | 'none';
type BetStyle = 'normal' | 'dantuo';
type DirectGenSubMode = 'positional' | 'box';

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

/** Compact, clean +/- stepper control for custom Dan/Tuo/Combo counts */
function CountStepper({
  label,
  value,
  min,
  max,
  unit = '码',
  accent = 'dark',
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  unit?: string;
  accent?: 'dark' | 'red' | 'blue' | 'amber';
  onChange: (next: number) => void;
}) {
  const valColor =
    accent === 'red'
      ? 'text-[#D92D20]'
      : accent === 'blue'
        ? 'text-[#1D5FD6]'
        : accent === 'amber'
          ? 'text-amber-700'
          : 'text-[#14171F]';

  return (
    <div className="inline-flex items-center gap-1.5 rounded-xl border border-[#DDDAD0] bg-[#FAF9F6] px-2.5 py-1.5">
      <span className="text-[11px] font-semibold text-[#5A6270] whitespace-nowrap">{label}</span>
      <button
        type="button"
        disabled={value <= min}
        onClick={() => onChange(Math.max(min, value - 1))}
        className="flex h-6 w-6 items-center justify-center rounded-lg border border-[#DCD9CE] bg-white font-num text-sm font-bold text-[#14171F] hover:border-[#14171F] disabled:opacity-35 cursor-pointer"
        aria-label={`减少${label}`}
      >
        −
      </button>
      <span className={`min-w-[34px] text-center font-num text-xs font-bold ${valColor}`}>
        {value}
        {unit}
      </span>
      <button
        type="button"
        disabled={value >= max}
        onClick={() => onChange(Math.min(max, value + 1))}
        className="flex h-6 w-6 items-center justify-center rounded-lg border border-[#DCD9CE] bg-white font-num text-sm font-bold text-[#14171F] hover:border-[#14171F] disabled:opacity-35 cursor-pointer"
        aria-label={`增加${label}`}
      >
        +
      </button>
    </div>
  );
}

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

  // Core play/bet mode controls
  const [digitMode, setDigitMode] = useState<DigitPlayMode>('direct');
  const [betStyle, setBetStyle] = useState<BetStyle>('normal');
  const [boardMode, setBoardMode] = useState<BoardMode>('pick');
  const [badgeMode, setBadgeMode] = useState<BallBadgeMode>('sixScore');
  const [kl8Play, setKl8Play] = useState<number>(5);

  // Manual board selections (in dantuo mode, selected* = 拖码, dan* = 胆码)
  const [selectedFront, setSelectedFront] = useState<number[]>([]);
  const [selectedBack, setSelectedBack] = useState<number[]>([]);
  const [danFront, setDanFront] = useState<number[]>([]);
  const [danBack, setDanBack] = useState<number[]>([]);
  const [lockedFront, setLockedFront] = useState<number[]>([]);
  const [excludedFront, setExcludedFront] = useState<number[]>([]);
  const [lockedBack, setLockedBack] = useState<number[]>([]);
  const [excludedBack, setExcludedBack] = useState<number[]>([]);

  const [selectedPositions, setSelectedPositions] = useState<number[][]>(() =>
    Array.from({ length: cfg.frontPick }, () => [])
  );
  const [lockedPositions, setLockedPositions] = useState<(number | null)[]>(() =>
    Array.from({ length: cfg.frontPick }, () => null)
  );
  const [excludedPositions, setExcludedPositions] = useState<number[][]>(() =>
    Array.from({ length: cfg.frontPick }, () => [])
  );

  // ---- FULLY CUSTOMIZABLE GENERATOR COUNTS (No rigid preset dropdown!) ----
  const [directSubMode, setDirectSubMode] = useState<DirectGenSubMode>('positional');
  const [customPosCounts, setCustomPosCounts] = useState<number[]>(() =>
    Array.from({ length: cfg.frontPick }, () => 1)
  );
  const [customBoxCount, setCustomBoxCount] = useState<number>(4); // e.g. 4码直选复式
  const [customFrontCount, setCustomFrontCount] = useState<number>(() =>
    isKeno ? 5 : isDigits ? 4 : cfg.frontPick
  );
  const [customBackCount, setCustomBackCount] = useState<number>(cfg.backPick);
  const [customDanFrontCount, setCustomDanFrontCount] = useState<number>(() =>
    isDigits ? 1 : 2
  );
  const [customTuoFrontCount, setCustomTuoFrontCount] = useState<number>(() =>
    isDigits ? 4 : isKeno ? 5 : cfg.frontPick
  );
  const [customDanBackCount, setCustomDanBackCount] = useState<number>(0);
  const [customTuoBackCount, setCustomTuoBackCount] = useState<number>(2);

  const [strategy, setStrategy] = useState<PickerStrategy>('fusion80');
  const [enabledMethods, setEnabledMethods] = useState<SixMethodId[]>(ALL_SIX_METHODS);
  const [batchCount, setBatchCount] = useState<number>(5);
  const [generated, setGenerated] = useState<GeneratedTicket[]>([]);
  const [expandedBoard, setExpandedBoard] = useState<{
    title: string;
    lines: ExpandedSingleBet[];
    totalBets: number;
    truncated: boolean;
  } | null>(null);
  const [expandedRowIdx, setExpandedRowIdx] = useState<number | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [savedToast, setSavedToast] = useState<string | null>(null);

  const effectiveDigitMode: DigitPlayMode = game === 'pl5' ? 'direct' : digitMode;
  const supportsDanTuo =
    isLotto ||
    (isKeno && kl8Play >= 2) ||
    (isDigits && game !== 'pl5' && effectiveDigitMode !== 'direct');
  const isDanTuo = supportsDanTuo && betStyle === 'dantuo';

  // Keep custom counts valid whenever play mode or kl8Play changes
  useEffect(() => {
    if (isDigits) {
      if (effectiveDigitMode === 'group6') {
        setCustomFrontCount((v) => Math.max(3, Math.min(10, v < 3 ? 4 : v)));
        setCustomDanFrontCount((v) => Math.max(1, Math.min(2, v)));
        setCustomTuoFrontCount((v) => Math.max(2, Math.min(8, v)));
      } else if (effectiveDigitMode === 'group3') {
        setCustomFrontCount((v) => Math.max(2, Math.min(10, v < 2 ? 4 : v)));
        setCustomDanFrontCount(1);
        setCustomTuoFrontCount((v) => Math.max(2, Math.min(9, v)));
      }
    } else if (isKeno) {
      setCustomFrontCount((v) => Math.max(kl8Play, Math.min(16, v)));
      setCustomDanFrontCount((v) => Math.max(1, Math.min(Math.max(1, kl8Play - 1), v)));
      setCustomTuoFrontCount((v) => Math.max(2, Math.min(15, Math.max(kl8Play, v))));
    }
  }, [isDigits, isKeno, effectiveDigitMode, kl8Play]);

  // Ensure dan + tuo always meets minimum valid rule
  const minTuoFront = isDigits
    ? effectiveDigitMode === 'group3'
      ? 2
      : Math.max(2, 4 - customDanFrontCount)
    : isKeno
      ? Math.max(2, kl8Play + 1 - customDanFrontCount)
      : Math.max(2, cfg.frontPick + 1 - customDanFrontCount);

  const effectiveTuoFrontCount = Math.max(minTuoFront, customTuoFrontCount);

  // Live bet count & cost preview for the custom generator parameters!
  const customGenSummary = useMemo(() => {
    let bets = 0;
    let label = '';
    if (isDigits) {
      if (effectiveDigitMode === 'direct') {
        if (directSubMode === 'box' && game !== 'pl5') {
          bets = customBoxCount ** 3;
          label = `${customBoxCount}码直选复式`;
        } else {
          bets = customPosCounts.reduce((acc, c) => acc * c, 1);
          label =
            bets === 1
              ? `标准${cfg.frontPick}位直选`
              : `定位复式 ${customPosCounts.join('×')}`;
        }
      } else if (isDanTuo) {
        bets = calcDigitsBetCount(
          game,
          effectiveDigitMode,
          [],
          Array.from({ length: effectiveTuoFrontCount }, (_, i) => i + customDanFrontCount),
          false,
          Array.from({ length: customDanFrontCount }, (_, i) => i)
        );
        label = `${effectiveDigitMode === 'group6' ? '组六' : '组三'}胆拖 ${customDanFrontCount}胆+${effectiveTuoFrontCount}拖`;
      } else {
        bets = calcDigitsBetCount(
          game,
          effectiveDigitMode,
          [],
          Array.from({ length: customFrontCount }, (_, i) => i)
        );
        label = `${customFrontCount}码${effectiveDigitMode === 'group6' ? '组六' : '组三'}复式`;
      }
    } else if (isKeno) {
      if (isDanTuo) {
        bets = calcKl8BetCount(effectiveTuoFrontCount, kl8Play, customDanFrontCount);
        label = `选${kl8Play}胆拖 ${customDanFrontCount}胆+${effectiveTuoFrontCount}拖`;
      } else {
        bets = calcKl8BetCount(customFrontCount, kl8Play, 0);
        label =
          customFrontCount > kl8Play
            ? `选${kl8Play}复式（${customFrontCount}码）`
            : `选${kl8Play}单式`;
      }
    } else {
      if (isDanTuo) {
        const dB = game === 'dlt' ? customDanBackCount : 0;
        const tB = dB > 0 ? Math.max(2, customTuoBackCount) : customBackCount;
        bets = calcBetCount(game, effectiveTuoFrontCount, tB, customDanFrontCount, dB);
        label = `${cfg.frontLabel}${customDanFrontCount}胆+${effectiveTuoFrontCount}拖 · ${cfg.backLabel}${
          dB > 0 ? `${dB}胆+${tB}拖` : `${tB}码`
        }`;
      } else {
        bets = calcBetCount(game, customFrontCount, customBackCount);
        label =
          bets === 1
            ? `标准 ${customFrontCount}+${customBackCount}`
            : `复式 ${customFrontCount}+${customBackCount}`;
      }
    }
    return { bets, cost: bets * cfg.basePrice, label };
  }, [
    game,
    cfg,
    isDigits,
    isKeno,
    effectiveDigitMode,
    directSubMode,
    customPosCounts,
    customBoxCount,
    isDanTuo,
    customDanFrontCount,
    effectiveTuoFrontCount,
    customFrontCount,
    customBackCount,
    customDanBackCount,
    customTuoBackCount,
    kl8Play,
  ]);

  const stats80 = useMemo(
    () => computeStatsSummary(game, draws, SIX_METHOD_WINDOW),
    [game, draws]
  );
  const sixModel = useMemo(
    () => analyzeSixMethods(game, draws, { windowSize: SIX_METHOD_WINDOW, enabledMethods }),
    [game, draws, enabledMethods]
  );
  const activeFrontScoreMap = useMemo(() => {
    if (strategy === 'fusion80' || strategy === 'random') return sixModel.compositeFront;
    return sixModel.frontScores[strategy];
  }, [sixModel, strategy]);
  const activeBackScoreMap = useMemo(() => {
    if (strategy === 'fusion80' || strategy === 'random') return sixModel.compositeBack;
    return sixModel.backScores[strategy];
  }, [sixModel, strategy]);
  const activePosScoreMaps = useMemo(() => {
    if (strategy === 'fusion80' || strategy === 'random') return sixModel.compositePositions;
    return sixModel.positionScores.map((ps) => ps[strategy]);
  }, [sixModel, strategy]);

  const frontStatMap = useMemo(
    () => new Map(stats80.frontStats.map((s) => [s.num, s])),
    [stats80]
  );
  const backStatMap = useMemo(
    () => new Map(stats80.backStats.map((s) => [s.num, s])),
    [stats80]
  );
  const posStatMaps = useMemo(
    () => stats80.positionStats.map((ps) => new Map(ps.map((s) => [s.num, s]))),
    [stats80]
  );

  const toggleFusionMethod = (methodId: SixMethodId) => {
    setEnabledMethods((prev) => {
      if (prev.includes(methodId)) {
        if (prev.length <= 1) return prev; // Keep at least 1 method enabled
        return prev.filter((m) => m !== methodId);
      }
      return [...prev, methodId];
    });
  };

  const activeDanF = isDanTuo ? danFront : [];
  const activeDanB = isDanTuo && game === 'dlt' ? danBack : [];

  const structure = useMemo(
    () =>
      analyzeStructure(game, selectedFront, selectedBack, draws, {
        digitMode: effectiveDigitMode,
        positions: selectedPositions,
        kl8Play,
        danFront: activeDanF,
        danBack: activeDanB,
      }),
    [
      game,
      selectedFront,
      selectedBack,
      draws,
      effectiveDigitMode,
      selectedPositions,
      kl8Play,
      activeDanF,
      activeDanB,
    ]
  );

  const isCompleteSelection = structure.betCount > 0;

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
        danFront: activeDanF,
        danBack: activeDanB,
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
    activeDanF,
    activeDanB,
  ]);

  const maxDanFront = isDigits
    ? effectiveDigitMode === 'group3'
      ? 1
      : 2
    : isKeno
      ? Math.max(1, kl8Play - 1)
      : cfg.frontPick - 1;

  const toggleFront = (num: number) => {
    setExpandedBoard(null);
    if (isDanTuo) {
      if (boardMode === 'lock') {
        setSelectedFront((prev) => prev.filter((x) => x !== num));
        setExcludedFront((prev) => prev.filter((x) => x !== num));
        setDanFront((prev) =>
          prev.includes(num)
            ? prev.filter((x) => x !== num)
            : prev.length < maxDanFront
              ? [...prev, num].sort((a, b) => a - b)
              : prev
        );
      } else if (boardMode === 'exclude') {
        setDanFront((prev) => prev.filter((x) => x !== num));
        setSelectedFront((prev) => prev.filter((x) => x !== num));
        setExcludedFront((prev) =>
          prev.includes(num)
            ? prev.filter((x) => x !== num)
            : [...prev, num].sort((a, b) => a - b)
        );
      } else {
        setDanFront((prev) => prev.filter((x) => x !== num));
        setExcludedFront((prev) => prev.filter((x) => x !== num));
        const maxTuo = isKeno ? 16 : isDigits ? 9 : 18;
        setSelectedFront((prev) =>
          prev.includes(num)
            ? prev.filter((x) => x !== num)
            : prev.length < maxTuo
              ? [...prev, num].sort((a, b) => a - b)
              : prev
        );
      }
      return;
    }

    const maxPick = isKeno ? 16 : isDigits ? 10 : 16;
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
          : prev.length < maxDanFront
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
    setExpandedBoard(null);
    if (isDanTuo && game === 'dlt') {
      if (boardMode === 'lock') {
        setSelectedBack((prev) => prev.filter((x) => x !== num));
        setExcludedBack((prev) => prev.filter((x) => x !== num));
        setDanBack((prev) => (prev.includes(num) ? [] : [num]));
      } else if (boardMode === 'exclude') {
        setDanBack((prev) => prev.filter((x) => x !== num));
        setSelectedBack((prev) => prev.filter((x) => x !== num));
        setExcludedBack((prev) =>
          prev.includes(num)
            ? prev.filter((x) => x !== num)
            : [...prev, num].sort((a, b) => a - b)
        );
      } else {
        setDanBack((prev) => prev.filter((x) => x !== num));
        setExcludedBack((prev) => prev.filter((x) => x !== num));
        setSelectedBack((prev) =>
          prev.includes(num)
            ? prev.filter((x) => x !== num)
            : [...prev, num].sort((a, b) => a - b)
        );
      }
      return;
    }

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
    setExpandedBoard(null);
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

  const buildCustomGenerateOptions = (count: number): GenerateOptions => {
    const base: GenerateOptions = {
      strategy,
      count,
      enabledMethods,
      lockedFront: isDanTuo ? danFront : lockedFront,
      excludedFront,
      lockedBack: isDanTuo ? danBack : lockedBack,
      excludedBack,
      digitMode: effectiveDigitMode,
      lockedPositions,
      excludedPositions,
      kl8Play,
    };

    if (isDigits) {
      if (effectiveDigitMode === 'direct') {
        if (directSubMode === 'box' && game !== 'pl5') {
          return { ...base, directBoxCount: customBoxCount };
        }
        return { ...base, positionCounts: customPosCounts };
      }
      if (isDanTuo) {
        return {
          ...base,
          danFrontCount: customDanFrontCount,
          tuoFrontCount: effectiveTuoFrontCount,
        };
      }
      return { ...base, frontCount: customFrontCount };
    }

    if (isKeno) {
      if (isDanTuo) {
        return {
          ...base,
          danFrontCount: customDanFrontCount,
          tuoFrontCount: effectiveTuoFrontCount,
        };
      }
      return { ...base, frontCount: customFrontCount };
    }

    // Lotto
    if (isDanTuo) {
      const dB = game === 'dlt' ? customDanBackCount : 0;
      return {
        ...base,
        danFrontCount: customDanFrontCount,
        tuoFrontCount: effectiveTuoFrontCount,
        danBackCount: dB,
        tuoBackCount: dB > 0 ? Math.max(2, customTuoBackCount) : undefined,
        backCount: dB === 0 ? customBackCount : undefined,
      };
    }
    return {
      ...base,
      frontCount: customFrontCount,
      backCount: customBackCount,
    };
  };

  const fillOneRandom = () => {
    setExpandedBoard(null);
    const res = generateTickets(game, draws, buildCustomGenerateOptions(1));
    if (res[0]) {
      if (isDigits && effectiveDigitMode === 'direct') {
        setSelectedPositions(res[0].positions ?? res[0].front.map((d) => [d]));
      } else {
        setSelectedFront(res[0].front);
        setSelectedBack(res[0].back);
        if (isDanTuo) {
          setDanFront(res[0].danFront ?? []);
          setDanBack(res[0].danBack ?? []);
        }
      }
    }
  };

  const handleBatchGenerate = () => {
    setExpandedRowIdx(null);
    const res = generateTickets(game, draws, buildCustomGenerateOptions(batchCount));
    setGenerated(res);
  };

  const currentBoardTicketPayload = () => {
    const frontToSave =
      isDigits && effectiveDigitMode === 'direct'
        ? selectedPositions.map((p) => p[0])
        : selectedFront;
    return {
      front: frontToSave,
      back: selectedBack,
      danFront: activeDanF.length > 0 ? activeDanF : undefined,
      danBack: activeDanB.length > 0 ? activeDanB : undefined,
      positions: isDigits && effectiveDigitMode === 'direct' ? selectedPositions : undefined,
      digitMode: isDigits ? effectiveDigitMode : undefined,
      kl8Play: isKeno ? kl8Play : undefined,
    };
  };

  const handleExpandBoardTickets = () => {
    const payload = currentBoardTicketPayload();
    const res = expandTicketCombinations(game, payload, 200);
    setExpandedBoard({
      title: `${cfg.shortName} · ${
        isDanTuo
          ? '胆拖展开'
          : isDigits
            ? effectiveDigitMode === 'direct'
              ? '直选定位展开'
              : effectiveDigitMode === 'group3'
                ? '组选三展开'
                : '组选六展开'
            : '复式展开'
      }`,
      ...res,
    });
  };

  const triggerCopy = (text: string, key: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1500);
  };

  const triggerSavedToast = (msg: string) => {
    setSavedToast(msg);
    setTimeout(() => setSavedToast(null), 2600);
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

      {/* Main 2-column grid: Self-Pick Board (with Direct Expansion!) + Inspector */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Left 8 cols: Interactive Board */}
        <div className="xl:col-span-8 rounded-2xl border border-[#E6E4DD] bg-white p-5 sm:p-6 shadow-[0_1px_2px_rgba(20,23,31,0.04)]">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#EFECE5]">
            <div>
              <h2 className="text-base font-bold text-[#14171F]">
                {cfg.shortName} · 自选盘面（自己挑好胆拖 / 复式 / 定位，直接展开生成全部号码）
              </h2>
              <p className="mt-0.5 text-xs text-[#646C7B]">
                {isDanTuo
                  ? '先点「选胆码」挑出你要的几个胆，再点「选拖码」挑出几个拖，右侧可直接展开生成全部单式组合！'
                  : isDigits
                    ? game === 'pl5'
                      ? '在万/千/百/十/个位上亲手点选多码组成定位复式，右侧可直接展开全部单式号码。'
                      : '先选好「直选定位 / 组选六 / 组选三」，亲手挑好复式码数或胆拖号码，右侧一键展开生成全部组合！'
                    : '亲手选好复式或切换「胆拖投注」挑好胆码+拖码，右侧一键展开全部单式组合并支持回测与记账。'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-xl bg-[#F4F3EE] p-1 border border-[#E6E4DD]">
                {(
                  [
                    { id: 'pick', label: isDanTuo ? '选拖码' : '选号', icon: Sparkles },
                    { id: 'lock', label: isDanTuo ? '选胆码' : '定胆约束', icon: Lock },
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
                <option value="sixScore">角标：80期六法评分</option>
                <option value="omission">角标：当前遗漏</option>
                <option value="freq">角标：近80期频次</option>
                <option value="none">角标：隐藏</option>
              </select>
            </div>
          </div>

          {/* Play-Mode & Bet-Style Switch Strip */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2.5">
            {isDigits && game !== 'pl5' && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-semibold text-[#5A6270]">玩法：</span>
                {(
                  [
                    { id: 'direct', style: 'normal', label: '直选定位/复式' },
                    { id: 'group6', style: 'normal', label: '组选六复式' },
                    { id: 'group6', style: 'dantuo', label: '组选六胆拖' },
                    { id: 'group3', style: 'normal', label: '组选三复式' },
                    { id: 'group3', style: 'dantuo', label: '组选三胆拖' },
                  ] as const
                ).map((m) => {
                  const active =
                    effectiveDigitMode === m.id &&
                    (m.id === 'direct' || betStyle === m.style);
                  return (
                    <button
                      key={`${m.id}-${m.style}`}
                      type="button"
                      onClick={() => {
                        setDigitMode(m.id);
                        setBetStyle(m.style);
                        setGenerated([]);
                        setExpandedBoard(null);
                        if (m.style === 'dantuo') setBoardMode('lock');
                        else if (boardMode === 'lock') setBoardMode('pick');
                      }}
                      className={`rounded-xl px-3 py-1.5 text-xs font-semibold border transition cursor-pointer ${
                        active
                          ? 'border-[#14171F] bg-[#14171F] text-white'
                          : 'border-[#E2DFD6] bg-[#FAF9F6] text-[#49505E] hover:border-[#14171F]'
                      }`}
                    >
                      {m.label}
                    </button>
                  );
                })}
              </div>
            )}

            {(isLotto || (isKeno && kl8Play >= 2)) && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-[#5A6270]">投注方式：</span>
                <div className="inline-flex rounded-xl bg-[#F4F3EE] p-0.5 border border-[#E6E4DD]">
                  <button
                    type="button"
                    onClick={() => {
                      setBetStyle('normal');
                      setBoardMode('pick');
                      setGenerated([]);
                      setExpandedBoard(null);
                    }}
                    className={`rounded-lg px-3 py-1 text-xs font-semibold cursor-pointer ${
                      betStyle === 'normal'
                        ? 'bg-white text-[#14171F] shadow-2xs'
                        : 'text-[#5A6270]'
                    }`}
                  >
                    普通（单式 / 复式）
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setBetStyle('dantuo');
                      setBoardMode('lock');
                      setGenerated([]);
                      setExpandedBoard(null);
                    }}
                    className={`rounded-lg px-3 py-1 text-xs font-semibold cursor-pointer ${
                      betStyle === 'dantuo'
                        ? 'bg-[#D92D20] text-white shadow-2xs'
                        : 'text-[#5A6270]'
                    }`}
                  >
                    胆拖投注（自选胆+拖）
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* KL8 Play Selector */}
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
                      if (p === 1) setBetStyle('normal');
                      setGenerated([]);
                      setExpandedBoard(null);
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
                        {[
                          { lbl: '全', vals: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] },
                          { lbl: '大', vals: [5, 6, 7, 8, 9] },
                          { lbl: '小', vals: [0, 1, 2, 3, 4] },
                          { lbl: '奇', vals: [1, 3, 5, 7, 9] },
                          { lbl: '偶', vals: [0, 2, 4, 6, 8] },
                          { lbl: '清', vals: [] },
                        ].map((btn) => (
                          <button
                            key={btn.lbl}
                            type="button"
                            onClick={() => {
                              setExpandedBoard(null);
                              setSelectedPositions((prev) =>
                                prev.map((s, i) => (i === posIdx ? btn.vals : s))
                              );
                            }}
                            className="text-[#666E7D] hover:text-[#14171F] px-1 cursor-pointer"
                          >
                            {btn.lbl}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-5 sm:grid-cols-10 gap-2">
                      {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => {
                        const isSel = slot.includes(d);
                        const isLk = locked === d;
                        const isEx = excluded.includes(d);
                        const stat = statMap?.get(d);
                        const sixSc = activePosScoreMaps[posIdx]?.get(d);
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
                                  ? `${posLabel} ${d} · 近80期六法评分 ${sixSc ?? '--'} · 出现 ${stat.count} 次 · 当前遗漏 ${stat.currentOmission} 期`
                                  : undefined
                              }
                            />
                            {badgeMode !== 'none' && stat && (
                              <span
                                className={`font-num text-[10px] leading-none ${
                                  badgeMode === 'sixScore' && (sixSc ?? 0) >= 72
                                    ? 'text-[#D92D20] font-bold'
                                    : badgeMode === 'omission' && stat.currentOmission >= 15
                                      ? 'text-[#D92D20] font-semibold'
                                      : badgeMode === 'freq' && stat.heat === 'hot'
                                        ? 'text-[#D92D20] font-semibold'
                                        : 'text-[#8C93A1]'
                                }`}
                              >
                                {badgeMode === 'sixScore'
                                  ? `${Math.round(sixSc ?? 50)}分`
                                  : badgeMode === 'omission'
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
            <div className="mt-5 rounded-xl border border-[#EFECE5] bg-[#FCFBF9] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <span className="text-sm font-semibold text-[#14171F]">
                  {isDanTuo
                    ? effectiveDigitMode === 'group3'
                      ? '组选三胆拖：先点「选胆码」选 1 胆，再点「选拖码」选拖码'
                      : '组选六胆拖：先点「选胆码」选 1~2 胆，再点「选拖码」选拖码'
                    : effectiveDigitMode === 'group3'
                      ? '组选三复式：亲手选 2~10 个数字（选好后右侧可直接展开全部组三单注）'
                      : '组选六复式：亲手选 3~10 个数字（如选 4码/6码，右侧可直接展开全部组六单注）'}
                </span>
                <div className="flex items-center gap-2 text-xs text-[#666E7D]">
                  {isDanTuo ? (
                    <span>
                      胆 <strong className="font-num text-amber-700">{danFront.length}</strong> /
                      拖 <strong className="font-num text-[#D92D20]">{selectedFront.length}</strong>
                    </span>
                  ) : (
                    <span>
                      已选{' '}
                      <strong className="font-num text-[#D92D20]">{selectedFront.length}</strong> 码
                    </span>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-5 sm:grid-cols-10 gap-2.5">
                {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => {
                  const isDan = isDanTuo ? danFront.includes(d) : lockedFront.includes(d);
                  const isSel = selectedFront.includes(d);
                  const isEx = excludedFront.includes(d);
                  const stat = frontStatMap.get(d);
                  const sixSc = activeFrontScoreMap.get(d);
                  return (
                    <div key={d} className="flex flex-col items-center gap-1">
                      <Ball
                        num={d}
                        zone="front"
                        size="md"
                        digit
                        dimmed={!isSel && !isDan && !isEx}
                        locked={isDan}
                        excluded={isEx}
                        onClick={() => toggleFront(d)}
                        title={
                          stat
                            ? `数字 ${d} · 近80期六法评分 ${sixSc ?? '--'} · 总出现 ${stat.count} 次 · 当前遗漏 ${stat.currentOmission} 期`
                            : undefined
                        }
                      />
                      {badgeMode !== 'none' && stat && (
                        <span
                          className={`font-num text-[10px] ${
                            badgeMode === 'sixScore' && (sixSc ?? 0) >= 72
                              ? 'text-[#D92D20] font-bold'
                              : 'text-[#8C93A1]'
                          }`}
                        >
                          {badgeMode === 'sixScore'
                            ? `${Math.round(sixSc ?? 50)}分`
                            : badgeMode === 'omission'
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
            <div className="mt-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-[#5A6270]">
                  {isDanTuo ? (
                    <>
                      选{kl8Play}胆拖：胆码{' '}
                      <strong className="font-num text-amber-700">{danFront.length}</strong> 个（最多{' '}
                      {kl8Play - 1} 个）+ 拖码{' '}
                      <strong className="font-num text-[#D92D20]">{selectedFront.length}</strong> 个
                    </>
                  ) : (
                    <>
                      选{kl8Play} 至少选 <strong className="font-num text-[#14171F]">{kl8Play}</strong>{' '}
                      个（多选自动算复式），已选{' '}
                      <strong className="font-num text-[#D92D20]">{selectedFront.length}</strong> 个
                    </>
                  )}
                </span>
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
                          {[...activeDanF, ...selectedFront].filter(
                            (n) => n >= start && n <= end
                          ).length}{' '}
                          个
                        </span>
                      </div>
                      <div className="grid grid-cols-10 gap-1.5 sm:gap-2">
                        {Array.from({ length: 20 }, (_, i) => start + i).map((num) => {
                          const isDan = isDanTuo
                            ? danFront.includes(num)
                            : lockedFront.includes(num);
                          const isSel = selectedFront.includes(num);
                          const isEx = excludedFront.includes(num);
                          const stat = frontStatMap.get(num);
                          const sixSc = activeFrontScoreMap.get(num);
                          return (
                            <div key={num} className="flex flex-col items-center gap-0.5">
                              <Ball
                                num={num}
                                zone="front"
                                size="sm"
                                dimmed={!isSel && !isDan && !isEx}
                                locked={isDan}
                                excluded={isEx}
                                onClick={() => toggleFront(num)}
                                title={
                                  stat
                                    ? `号码 ${pad2(num)} · 近80期六法评分 ${sixSc ?? '--'} · 出现 ${stat.count} 次 · 当前遗漏 ${stat.currentOmission} 期`
                                    : undefined
                                }
                              />
                              {badgeMode !== 'none' && stat && (
                                <span
                                  className={`font-num text-[9px] leading-none ${
                                    badgeMode === 'sixScore' && (sixSc ?? 0) >= 72
                                      ? 'text-[#D92D20] font-bold'
                                      : badgeMode === 'omission' && stat.currentOmission >= 8
                                        ? 'text-[#D92D20] font-semibold'
                                        : badgeMode === 'freq' && stat.heat === 'hot'
                                          ? 'text-[#D92D20] font-semibold'
                                          : 'text-[#979EAB]'
                                  }`}
                                >
                                  {badgeMode === 'sixScore'
                                    ? `${Math.round(sixSc ?? 50)}`
                                    : badgeMode === 'omission'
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
            <>
              <div className="mt-5">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <div className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#D92D20]" />
                    <span className="text-sm font-semibold text-[#14171F]">
                      {cfg.frontLabel}区（01–{pad2(cfg.frontMax)}）
                    </span>
                    <span className="text-xs text-[#666E7D]">
                      {isDanTuo ? (
                        <>
                          胆码 <strong className="font-num text-amber-700">{danFront.length}</strong>{' '}
                          (1~{cfg.frontPick - 1}) · 拖码{' '}
                          <strong className="font-num text-[#D92D20]">{selectedFront.length}</strong>
                        </>
                      ) : (
                        <>
                          至少选 {cfg.frontPick} 个，已选{' '}
                          <strong className="font-num text-[#D92D20]">{selectedFront.length}</strong> 个
                        </>
                      )}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-7 sm:grid-cols-9 md:grid-cols-11 gap-2">
                  {Array.from({ length: cfg.frontMax }, (_, i) => i + 1).map((num) => {
                    const isDan = isDanTuo ? danFront.includes(num) : lockedFront.includes(num);
                    const isSelected = selectedFront.includes(num);
                    const isExcluded = excludedFront.includes(num);
                    const stat = frontStatMap.get(num);
                    const sixSc = activeFrontScoreMap.get(num);
                    return (
                      <div key={num} className="flex flex-col items-center gap-1">
                        <Ball
                          num={num}
                          zone="front"
                          size="md"
                          dimmed={!isSelected && !isDan && !isExcluded}
                          locked={isDan}
                          excluded={isExcluded}
                          onClick={() => toggleFront(num)}
                          title={
                            stat
                              ? `${cfg.frontLabel} ${pad2(num)} · 近80期六法评分 ${sixSc ?? '--'} · 出现 ${stat.count} 次 · 当前遗漏 ${stat.currentOmission} 期`
                              : undefined
                          }
                        />
                        {badgeMode !== 'none' && stat && (
                          <span
                            className={`font-num text-[10px] leading-none ${
                              badgeMode === 'sixScore' && (sixSc ?? 0) >= 72
                                ? 'text-[#D92D20] font-bold'
                                : badgeMode === 'omission' && stat.currentOmission >= 12
                                  ? 'text-[#D92D20] font-semibold'
                                  : badgeMode === 'freq' && stat.heat === 'hot'
                                    ? 'text-[#D92D20] font-semibold'
                                    : 'text-[#8C93A1]'
                            }`}
                          >
                            {badgeMode === 'sixScore'
                              ? `${Math.round(sixSc ?? 50)}分`
                              : badgeMode === 'omission'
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
                      {isDanTuo && game === 'dlt' ? (
                        <>
                          后胆 <strong className="font-num text-amber-700">{danBack.length}</strong>{' '}
                          (可选0~1) · 后拖/选{' '}
                          <strong className="font-num text-[#1D5FD6]">{selectedBack.length}</strong>
                        </>
                      ) : (
                        <>
                          至少选 {cfg.backPick} 个，已选{' '}
                          <strong className="font-num text-[#1D5FD6]">{selectedBack.length}</strong> 个
                        </>
                      )}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-6 sm:grid-cols-8 md:grid-cols-12 gap-2">
                  {Array.from({ length: cfg.backMax }, (_, i) => i + 1).map((num) => {
                    const isDan =
                      isDanTuo && game === 'dlt'
                        ? danBack.includes(num)
                        : lockedBack.includes(num);
                    const isSelected = selectedBack.includes(num);
                    const isExcluded = excludedBack.includes(num);
                    const stat = backStatMap.get(num);
                    const sixSc = activeBackScoreMap.get(num);
                    return (
                      <div key={num} className="flex flex-col items-center gap-1">
                        <Ball
                          num={num}
                          zone="back"
                          size="md"
                          dimmed={!isSelected && !isDan && !isExcluded}
                          locked={isDan}
                          excluded={isExcluded}
                          onClick={() => toggleBack(num)}
                          title={
                            stat
                              ? `${cfg.backLabel} ${pad2(num)} · 近80期六法评分 ${sixSc ?? '--'} · 出现 ${stat.count} 次 · 当前遗漏 ${stat.currentOmission} 期`
                              : undefined
                          }
                        />
                        {badgeMode !== 'none' && stat && (
                          <span
                            className={`font-num text-[10px] leading-none ${
                              badgeMode === 'sixScore' && (sixSc ?? 0) >= 72
                                ? 'text-[#1D5FD6] font-bold'
                                : badgeMode === 'omission' && stat.currentOmission >= 15
                                  ? 'text-[#1D5FD6] font-semibold'
                                  : badgeMode === 'freq' && stat.heat === 'hot'
                                    ? 'text-[#1D5FD6] font-semibold'
                                    : 'text-[#8C93A1]'
                            }`}
                          >
                            {badgeMode === 'sixScore'
                              ? `${Math.round(sixSc ?? 50)}分`
                              : badgeMode === 'omission'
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
                按下方自定义参数机选填盘
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedFront([]);
                  setSelectedBack([]);
                  setDanFront([]);
                  setDanBack([]);
                  setExpandedBoard(null);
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
                  清除胆杀约束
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

          {/* Expanded Single-Bet List Drawer (When user expands their hand-picked 胆拖 / 复式 / 定位!) */}
          {expandedBoard && expandedBoard.lines.length > 0 && (
            <div className="mt-5 rounded-xl border border-[#D4DFF7] bg-[#F7FAFF] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs">
                  <Layers className="h-4 w-4 text-[#1D5FD6]" />
                  <span className="font-bold text-[#14171F]">
                    {expandedBoard.title}：已生成 {expandedBoard.totalBets} 注单式号码
                  </span>
                  {expandedBoard.truncated && (
                    <span className="text-[11px] text-[#666E7D]">
                      （仅预览前 {expandedBoard.lines.length} 注）
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const txt = expandedBoard.lines
                        .map((l, idx) => {
                          const f = l.front.map((n) => formatBallNumber(game, n)).join(' ');
                          const b = l.back.length ? ` + ${l.back.map(pad2).join(' ')}` : '';
                          return `${idx + 1}. ${f}${b}`;
                        })
                        .join('\n');
                      triggerCopy(txt, 'expanded-all');
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#C7D7FE] bg-white px-2.5 py-1 text-xs font-medium text-[#1849A9] hover:border-[#1849A9] cursor-pointer"
                  >
                    {copiedKey === 'expanded-all' ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                        已复制全部
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        复制全部单式
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setExpandedBoard(null)}
                    className="rounded-lg border border-[#DCD9CE] bg-white px-2 py-1 text-xs text-[#666E7D] hover:text-[#14171F] cursor-pointer"
                  >
                    收起
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-64 overflow-y-auto pr-1">
                {expandedBoard.lines.map((line, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between gap-2 rounded-lg border border-[#E2EAFA] bg-white px-3 py-1.5"
                  >
                    <span className="font-num text-[11px] text-[#8B92A0]">#{idx + 1}</span>
                    <div className="flex items-center gap-1">
                      {line.front.map((n, bIdx) => (
                        <Ball
                          key={`ex-f-${idx}-${bIdx}-${n}`}
                          num={n}
                          zone="front"
                          size="xs"
                          digit={isDigits}
                        />
                      ))}
                      {line.back.length > 0 && (
                        <>
                          <span className="text-[#BDB8AA] text-xs">+</span>
                          {line.back.map((n) => (
                            <Ball key={`ex-b-${idx}-${n}`} num={n} zone="back" size="xs" />
                          ))}
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right 4 cols: Real-time Structure Health Inspector */}
        <div className="xl:col-span-4 rounded-2xl border border-[#E6E4DD] bg-white p-5 sm:p-6 shadow-[0_1px_2px_rgba(20,23,31,0.04)] flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between pb-3.5 border-b border-[#EFECE5]">
              <div>
                <h3 className="text-sm font-bold text-[#14171F]">组合结构体检与拆单</h3>
                <p className="text-[11px] text-[#757E8F] mt-0.5">
                  自选好复式 / 胆拖 / 定位后，可一键展开单式号码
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
                  {isDanTuo
                    ? '先在左侧点「选胆码」选出胆码，再点「选拖码」挑出拖码'
                    : isDigits
                      ? effectiveDigitMode === 'direct'
                        ? `请在左侧为全部 ${cfg.frontPick} 个位置各选至少 1 个数字`
                        : `请在左侧亲手点选 ${effectiveDigitMode === 'group3' ? '2~10' : '3~10'} 个数字（如选 4码或 6码）`
                      : isKeno
                        ? `请在左侧选择至少 ${kl8Play} 个号码（选${kl8Play}玩法）`
                        : `请在左侧至少选择 ${cfg.frontPick} 个${cfg.frontLabel} + ${cfg.backPick} 个${cfg.backLabel}`}
                </p>
                <p className="mt-1.5 text-xs text-[#7B8392]">
                  选好后点下方「展开生成单式号码」即可直接出号！
                </p>
              </div>
            ) : (
              <div className="mt-4 space-y-4">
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
                      {activeDanF.map((n) => (
                        <Ball
                          key={`sel-df-${n}`}
                          num={n}
                          zone="front"
                          size="sm"
                          digit={isDigits}
                          locked
                        />
                      ))}
                      {activeDanF.length > 0 && (
                        <span className="text-[10px] font-bold text-amber-700 mx-0.5">拖</span>
                      )}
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
                          {activeDanB.map((n) => (
                            <Ball key={`sel-db-${n}`} num={n} zone="back" size="sm" locked />
                          ))}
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
                      期开出过头奖。
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <div className="rounded-xl border border-[#EFECE5] bg-[#FCFBF9] p-2.5">
                    <div className="text-[#757E8F]">注数 / 金额</div>
                    <div className="mt-0.5 font-num text-sm font-bold text-[#D92D20]">
                      {structure.betCount} 注 · {formatCurrency(structure.cost)}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#EFECE5] bg-[#FCFBF9] p-2.5">
                    <div className="text-[#757E8F]">和值 / 跨度</div>
                    <div className="mt-0.5 font-num text-sm font-bold text-[#14171F]">
                      {structure.sum} <span className="text-[#C0BBB0]">/</span> {structure.span}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#EFECE5] bg-[#FCFBF9] p-2.5">
                    <div className="text-[#757E8F]">奇偶 / 大小</div>
                    <div className="mt-0.5 font-num text-sm font-bold text-[#14171F]">
                      {structure.oddCount}:{structure.evenCount}{' '}
                      <span className="text-[#C0BBB0]">/</span> {structure.highCount}:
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
                </div>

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
            {/* Primary button for hand-picked 胆拖/复式/定位: Expand into exact single tickets! */}
            {isCompleteSelection && structure.betCount >= 2 && (
              <button
                type="button"
                onClick={handleExpandBoardTickets}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#1D5FD6] px-3 py-2.5 text-xs font-semibold text-white transition hover:bg-[#164EB5] cursor-pointer"
              >
                <Layers className="h-3.5 w-3.5" />
                展开生成全部单式号码（共 {structure.betCount} 注）
              </button>
            )}

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={!isCompleteSelection}
                onClick={() => {
                  const payload = currentBoardTicketPayload();
                  onLogToJournal([
                    {
                      ...payload,
                      methodTag:
                        isDanTuo || structure.betCount > 1 ? '胆拖/复式' : '灵感自选',
                      note: `盘面选号（${structure.betCount}注 · ${formatCurrency(structure.cost)}）`,
                    },
                  ]);
                  triggerSavedToast('已记入复盘账本');
                }}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#14171F] px-3 py-2.5 text-xs font-semibold text-white transition hover:bg-[#272D3B] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                <BookOpenCheck className="h-3.5 w-3.5 text-amber-300" />
                记入复盘账本
              </button>
              <button
                type="button"
                disabled={!isCompleteSelection}
                onClick={() => {
                  const payload = currentBoardTicketPayload();
                  onSaveTicket({
                    ...payload,
                    strategy: isDanTuo ? '胆拖盘面选号' : '盘面选号',
                  });
                  triggerSavedToast('已存入我的号篮');
                }}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#D92D20] px-3 py-2.5 text-xs font-semibold text-white transition hover:bg-[#B42318] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                <BookmarkPlus className="h-3.5 w-3.5" />
                存入号篮
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={!isCompleteSelection}
                onClick={() =>
                  onSendToChecker({ ...currentBoardTicketPayload(), mode: 'backtest' })
                }
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#DFDCD3] bg-white py-2 text-xs font-medium text-[#14171F] hover:border-[#14171F] disabled:opacity-40 cursor-pointer"
              >
                <History className="h-3.5 w-3.5" />
                全历史回测
              </button>
              <button
                type="button"
                disabled={!isCompleteSelection}
                onClick={() =>
                  triggerCopy(formatTicketString(game, currentBoardTicketPayload()), 'board')
                }
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#DFDCD3] bg-[#FAF9F6] py-2 text-xs text-[#49505E] hover:border-[#14171F] disabled:opacity-40 cursor-pointer"
              >
                {copiedKey === 'board' ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    已复制
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    复制号码
                  </>
                )}
              </button>
            </div>

            {savedToast && (
              <div className="flex items-center justify-center gap-2 text-xs font-medium text-emerald-700">
                <span>{savedToast}</span>
                {savedToast.includes('复盘') && (
                  <button
                    type="button"
                    onClick={onOpenJournal}
                    className="underline font-bold cursor-pointer"
                  >
                    查看账本 →
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Section: Fully Customizable Smart Batch Generator */}
      <section className="rounded-2xl border border-[#E6E4DD] bg-white p-5 sm:p-6 shadow-[0_1px_2px_rgba(20,23,31,0.04)]">
        <div className="flex flex-col gap-3 pb-5 border-b border-[#EFECE5]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Wand2 className="h-4 w-4 text-[#D92D20]" />
              <h2 className="text-base font-bold text-[#14171F]">
                近 80 期 · 六法底层规律选号引擎（支持自定义胆拖 / 复式 / 定位 / 组三组六）
              </h2>
            </div>
            <span className="rounded-full bg-[#FEF3F2] border border-[#FECDCA] px-3 py-1 font-num text-xs font-bold text-[#B42318]">
              每组：{customGenSummary.label} = {customGenSummary.bets} 注 ·{' '}
              {formatCurrency(customGenSummary.cost)}
            </span>
          </div>

          {/* Interactive Custom Parameter Controls Bar */}
          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            {/* Digits 3D/PL3 Direct: choose 定位每位几码 OR 全复式几码 */}
            {isDigits && effectiveDigitMode === 'direct' && (
              <>
                {game !== 'pl5' && (
                  <div className="inline-flex rounded-xl bg-[#F4F3EE] p-0.5 border border-[#E6E4DD] text-xs">
                    <button
                      type="button"
                      onClick={() => setDirectSubMode('positional')}
                      className={`rounded-lg px-2.5 py-1 font-semibold cursor-pointer ${
                        directSubMode === 'positional'
                          ? 'bg-white text-[#14171F] shadow-2xs'
                          : 'text-[#5A6270]'
                      }`}
                    >
                      分位定码数
                    </button>
                    <button
                      type="button"
                      onClick={() => setDirectSubMode('box')}
                      className={`rounded-lg px-2.5 py-1 font-semibold cursor-pointer ${
                        directSubMode === 'box'
                          ? 'bg-white text-[#14171F] shadow-2xs'
                          : 'text-[#5A6270]'
                      }`}
                    >
                      N码直选复式
                    </button>
                  </div>
                )}

                {directSubMode === 'box' && game !== 'pl5' ? (
                  <CountStepper
                    label="直选复式码数"
                    value={customBoxCount}
                    min={2}
                    max={9}
                    accent="red"
                    onChange={setCustomBoxCount}
                  />
                ) : (
                  cfg.positionLabels?.map((posLbl, pIdx) => (
                    <CountStepper
                      key={posLbl}
                      label={posLbl}
                      value={customPosCounts[pIdx] ?? 1}
                      min={1}
                      max={game === 'pl5' ? 6 : 9}
                      accent="red"
                      onChange={(next) =>
                        setCustomPosCounts((prev) =>
                          prev.map((v, idx) => (idx === pIdx ? next : v))
                        )
                      }
                    />
                  ))
                )}
              </>
            )}

            {/* Digits 3D/PL3 Group6 or Group3 */}
            {isDigits && effectiveDigitMode !== 'direct' && (
              <>
                {isDanTuo ? (
                  <>
                    <CountStepper
                      label="胆码个数"
                      value={customDanFrontCount}
                      min={1}
                      max={effectiveDigitMode === 'group3' ? 1 : 2}
                      unit="胆"
                      accent="amber"
                      onChange={setCustomDanFrontCount}
                    />
                    <CountStepper
                      label="拖码个数"
                      value={effectiveTuoFrontCount}
                      min={minTuoFront}
                      max={10 - customDanFrontCount}
                      unit="拖"
                      accent="red"
                      onChange={setCustomTuoFrontCount}
                    />
                  </>
                ) : (
                  <CountStepper
                    label={effectiveDigitMode === 'group6' ? '组六选几码' : '组三选几码'}
                    value={customFrontCount}
                    min={effectiveDigitMode === 'group6' ? 3 : 2}
                    max={10}
                    accent="red"
                    onChange={setCustomFrontCount}
                  />
                )}
              </>
            )}

            {/* KL8 */}
            {isKeno && (
              <>
                {isDanTuo ? (
                  <>
                    <CountStepper
                      label={`选${kl8Play}胆码`}
                      value={customDanFrontCount}
                      min={1}
                      max={Math.max(1, kl8Play - 1)}
                      unit="胆"
                      accent="amber"
                      onChange={setCustomDanFrontCount}
                    />
                    <CountStepper
                      label="拖码个数"
                      value={effectiveTuoFrontCount}
                      min={minTuoFront}
                      max={16}
                      unit="拖"
                      accent="red"
                      onChange={setCustomTuoFrontCount}
                    />
                  </>
                ) : (
                  <CountStepper
                    label={`选${kl8Play}共选几码`}
                    value={customFrontCount}
                    min={kl8Play}
                    max={16}
                    accent="red"
                    onChange={setCustomFrontCount}
                  />
                )}
              </>
            )}

            {/* Lotto (SSQ / DLT) */}
            {isLotto && (
              <>
                {isDanTuo ? (
                  <>
                    <CountStepper
                      label={`${cfg.frontLabel}胆码`}
                      value={customDanFrontCount}
                      min={1}
                      max={cfg.frontPick - 1}
                      unit="胆"
                      accent="amber"
                      onChange={setCustomDanFrontCount}
                    />
                    <CountStepper
                      label={`${cfg.frontLabel}拖码`}
                      value={effectiveTuoFrontCount}
                      min={minTuoFront}
                      max={16}
                      unit="拖"
                      accent="red"
                      onChange={setCustomTuoFrontCount}
                    />
                    {game === 'dlt' && (
                      <CountStepper
                        label="后区胆码"
                        value={customDanBackCount}
                        min={0}
                        max={1}
                        unit="胆"
                        accent="amber"
                        onChange={setCustomDanBackCount}
                      />
                    )}
                    {game === 'dlt' && customDanBackCount > 0 ? (
                      <CountStepper
                        label="后区拖码"
                        value={Math.max(2, customTuoBackCount)}
                        min={2}
                        max={11}
                        unit="拖"
                        accent="blue"
                        onChange={setCustomTuoBackCount}
                      />
                    ) : (
                      <CountStepper
                        label={`${cfg.backLabel}码数`}
                        value={customBackCount}
                        min={cfg.backPick}
                        max={cfg.backMax}
                        accent="blue"
                        onChange={setCustomBackCount}
                      />
                    )}
                  </>
                ) : (
                  <>
                    <CountStepper
                      label={`${cfg.frontLabel}复式码数`}
                      value={customFrontCount}
                      min={cfg.frontPick}
                      max={16}
                      accent="red"
                      onChange={setCustomFrontCount}
                    />
                    <CountStepper
                      label={`${cfg.backLabel}码数`}
                      value={customBackCount}
                      min={cfg.backPick}
                      max={cfg.backMax}
                      accent="blue"
                      onChange={setCustomBackCount}
                    />
                  </>
                )}
              </>
            )}

            {/* Batch count + Generate CTA */}
            <div className="ml-auto flex items-center gap-2">
              <label className="flex items-center gap-1.5 text-xs text-[#5A6270]">
                <span>生成</span>
                <select
                  value={batchCount}
                  onChange={(e) => setBatchCount(Number(e.target.value))}
                  className="rounded-xl border border-[#DDDAD0] bg-[#FAF9F6] px-2.5 py-2 text-xs font-num font-medium text-[#14171F]"
                >
                  <option value={1}>1 组</option>
                  <option value={3}>3 组</option>
                  <option value={5}>5 组</option>
                  <option value={10}>10 组</option>
                </select>
              </label>

              <button
                type="button"
                onClick={handleBatchGenerate}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#D92D20] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#B42318] cursor-pointer"
              >
                <Dices className="h-4 w-4" />
                按设定生成 {batchCount} 组
              </button>
            </div>
          </div>
        </div>

        {/* 6-Method Live 80-Draw Pattern Insights */}
        {sixModel.insights.length > 0 && (
          <div className="mt-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-[#14171F]">
                <Sparkles className="h-3.5 w-3.5 text-[#D92D20]" />
                近 {sixModel.actualDraws} 期实时提取规律（周期 · 距离 · 状态转移 · 中间数值 · 数差 · 大小排列）
              </div>
              {strategy === 'fusion80' && (
                <span className="text-[11px] text-[#666E7D]">
                  已启用 <strong className="font-num text-[#D92D20]">{enabledMethods.length}/6</strong> 项方法参与融合（点击卡片右上角可自由开关）
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {sixModel.insights.map((ins) => {
                const isIncluded = enabledMethods.includes(ins.id);
                const isSoloActive = strategy === ins.id;
                return (
                  <div
                    key={ins.id}
                    className={`rounded-xl border p-3 transition ${
                      isSoloActive
                        ? 'border-[#D92D20] bg-[#FEF3F2]/60 shadow-2xs'
                        : strategy === 'fusion80' && isIncluded
                          ? 'border-[#DFDDD4] bg-[#FCFBF8]'
                          : 'border-[#ECEAE3] bg-[#FAF9F6] opacity-70'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setStrategy(ins.id)}
                        className="text-xs font-bold text-[#14171F] hover:text-[#D92D20] cursor-pointer text-left"
                        title={`点击切换为单用「${ins.name}」选号`}
                      >
                        {ins.name}
                      </button>

                      <div className="flex items-center gap-1.5">
                        <span className="rounded bg-white border border-[#E6E4DD] px-1.5 py-0.5 text-[10px] font-medium text-[#5A6270]">
                          {ins.confidenceTag}
                        </span>
                        {strategy === 'fusion80' && (
                          <label className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#454C59] cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={isIncluded}
                              onChange={() => toggleFusionMethod(ins.id)}
                              className="accent-[#D92D20] h-3.5 w-3.5 cursor-pointer"
                            />
                            融合
                          </label>
                        )}
                      </div>
                    </div>

                    <div className="mt-1.5 text-xs font-semibold text-[#14171F] leading-snug">
                      {ins.headline}
                    </div>
                    <div className="mt-1 font-num text-[11px] font-semibold text-[#B42318]">
                      {ins.topFocusText}
                    </div>
                    <p className="mt-1 text-[10px] text-[#6E7685] leading-relaxed">
                      {ins.detail}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Strategy Cards (Fusion + 6 Methods + Random Baseline) */}
        <div className="mt-4 space-y-2">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {PICKER_STRATEGIES.map((s) => {
              const active = strategy === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setStrategy(s.id)}
                  className={`rounded-xl border p-2.5 text-left transition cursor-pointer ${
                    active
                      ? s.id === 'fusion80'
                        ? 'border-[#D92D20] bg-[#D92D20] text-white shadow-xs'
                        : 'border-[#14171F] bg-[#14171F] text-white shadow-xs'
                      : 'border-[#E6E4DD] bg-[#FAF9F6] text-[#14171F] hover:border-[#B6B2A6]'
                  }`}
                >
                  <div className="text-xs font-bold">{s.name}</div>
                  <div
                    className={`mt-0.5 text-[10px] leading-snug ${
                      active
                        ? s.id === 'fusion80'
                          ? 'text-red-100'
                          : 'text-[#C9CFD9]'
                        : 'text-[#6E7685]'
                    }`}
                  >
                    {s.tagline}
                  </div>
                </button>
              );
            })}
          </div>
          <p className="text-[11px] text-[#646C7B] bg-[#FAF9F6] border border-[#EFECE5] rounded-lg px-3 py-2">
            <strong className="text-[#14171F]">当前底层逻辑（{activeStrategyMeta.name}）：</strong>
            {activeStrategyMeta.description}
          </p>
        </div>

        {/* Generated Results */}
        {generated.length > 0 && (
          <div className="mt-5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#5A6270]">
                已按「<strong className="text-[#14171F]">{customGenSummary.label}</strong>」生成{' '}
                <strong className="font-num text-[#14171F]">{generated.length}</strong> 组
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onLogToJournal(
                      generated.map((g) => ({
                        front: g.front,
                        back: g.back,
                        danFront: g.danFront,
                        danBack: g.danBack,
                        positions: g.positions,
                        digitMode: g.digitMode,
                        kl8Play: g.kl8Play,
                        methodTag:
                          g.danFront?.length || customGenSummary.bets > 1
                            ? '胆拖/复式'
                            : strategy === 'random'
                              ? '真随机机选'
                              : '冷热/结构优选',
                        note: `${activeStrategyMeta.name} · ${customGenSummary.label}`,
                      }))
                    );
                    triggerSavedToast(`已批量记入 ${generated.length} 组到复盘账本`);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#14171F] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#272D3B] cursor-pointer"
                >
                  <BookOpenCheck className="h-3.5 w-3.5 text-amber-300" />
                  全部记入复盘
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onSaveBatch(
                      generated.map((g) => ({
                        front: g.front,
                        back: g.back,
                        danFront: g.danFront,
                        danBack: g.danBack,
                        positions: g.positions,
                        digitMode: g.digitMode,
                        kl8Play: g.kl8Play,
                        strategy: `${activeStrategyMeta.name} · ${customGenSummary.label}`,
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
            </div>

            <div className="divide-y divide-[#EFECE5] rounded-xl border border-[#E6E4DD] overflow-hidden">
              {generated.map((item, idx) => {
                const a = analyzeStructure(game, item.front, item.back, draws, {
                  digitMode: item.digitMode,
                  positions: item.positions,
                  kl8Play: item.kl8Play,
                  danFront: item.danFront,
                  danBack: item.danBack,
                });
                const rowKey = `gen-${idx}`;
                const isMultiDirect =
                  isDigits &&
                  item.digitMode === 'direct' &&
                  Boolean(item.positions?.some((p) => p.length > 1));
                const isExpanded = expandedRowIdx === idx;
                const expandedData = isExpanded
                  ? expandTicketCombinations(game, item, 120)
                  : null;

                return (
                  <div key={rowKey} className="bg-white">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between px-4 py-3 hover:bg-[#FCFBF8] transition">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-num text-xs font-semibold text-[#8A92A0] w-6">
                          #{idx + 1}
                        </span>

                        {isMultiDirect && item.positions ? (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {item.positions.map((slot, pIdx) => (
                              <span
                                key={pIdx}
                                className="rounded-lg bg-[#FEF3F2] border border-[#FECDCA] px-2 py-0.5 font-num text-xs font-bold text-[#B42318]"
                              >
                                {cfg.positionLabels?.[pIdx]?.[0]}:{slot.join('')}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {(item.danFront ?? []).map((n) => (
                              <Ball
                                key={`gdf-${n}`}
                                num={n}
                                zone="front"
                                size="sm"
                                digit={isDigits}
                                locked
                              />
                            ))}
                            {item.danFront && item.danFront.length > 0 && (
                              <span className="text-[10px] font-bold text-amber-700">拖</span>
                            )}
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
                                {(item.danBack ?? []).map((n) => (
                                  <Ball key={`gdb-${n}`} num={n} zone="back" size="sm" locked />
                                ))}
                                {item.back.map((n) => (
                                  <Ball key={`gb-${n}`} num={n} zone="back" size="sm" />
                                ))}
                              </>
                            )}
                          </div>
                        )}

                        <div className="ml-1 flex flex-wrap items-center gap-1.5 text-[11px] font-num text-[#666E7D]">
                          <span className="rounded bg-[#FEF3F2] text-[#B42318] px-1.5 py-0.5 font-semibold">
                            {a.betCount}注 · {formatCurrency(a.cost)}
                          </span>
                          <span className="rounded bg-[#F4F3EE] px-1.5 py-0.5">和 {a.sum}</span>
                          {item.sixMethodScore !== undefined && (
                            <span className="rounded bg-emerald-50 border border-emerald-200 text-emerald-800 px-1.5 py-0.5 font-bold">
                              规律 {item.sixMethodScore}分
                            </span>
                          )}
                          {(item.matchedRules ?? []).map((tag) => (
                            <span
                              key={tag}
                              className="rounded bg-[#EFF4FF] text-[#1849A9] px-1.5 py-0.5 text-[10px] font-medium"
                            >
                              {tag}
                            </span>
                          ))}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {a.betCount >= 2 && (
                          <button
                            type="button"
                            onClick={() => setExpandedRowIdx(isExpanded ? null : idx)}
                            className="inline-flex items-center gap-0.5 rounded-lg border border-[#C7D7FE] bg-[#EFF4FF] px-2 py-1 text-[11px] font-semibold text-[#1849A9] hover:border-[#1849A9] cursor-pointer"
                          >
                            展开单注
                            {isExpanded ? (
                              <ChevronUp className="h-3 w-3" />
                            ) : (
                              <ChevronDown className="h-3 w-3" />
                            )}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            if (isDigits && item.digitMode === 'direct') {
                              setSelectedPositions(item.positions ?? item.front.map((d) => [d]));
                            } else {
                              setSelectedFront(item.front);
                              setSelectedBack(item.back);
                              setDanFront(item.danFront ?? []);
                              setDanBack(item.danBack ?? []);
                            }
                          }}
                          className="rounded-lg border border-[#E2DFD6] px-2.5 py-1 text-[11px] font-medium text-[#454C59] hover:border-[#14171F] cursor-pointer"
                        >
                          载入盘面
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onLogToJournal([
                              {
                                front: item.front,
                                back: item.back,
                                danFront: item.danFront,
                                danBack: item.danBack,
                                positions: item.positions,
                                digitMode: item.digitMode,
                                kl8Play: item.kl8Play,
                                methodTag:
                                  item.danFront?.length || a.betCount > 1
                                    ? '胆拖/复式'
                                    : '真随机机选',
                                note: `${activeStrategyMeta.name} · ${customGenSummary.label}`,
                              },
                            ]);
                            triggerSavedToast('已记入复盘账本');
                          }}
                          className="rounded-lg border border-[#14171F] px-2.5 py-1 text-[11px] font-medium text-[#14171F] hover:bg-[#14171F] hover:text-white cursor-pointer"
                        >
                          记入复盘
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onSendToChecker({
                              front: item.front,
                              back: item.back,
                              danFront: item.danFront,
                              danBack: item.danBack,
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
                          onClick={() => triggerCopy(formatTicketString(game, item), rowKey)}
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

                    {isExpanded && expandedData && expandedData.lines.length > 0 && (
                      <div className="border-t border-[#EFECE5] bg-[#FAF9F6] px-4 py-3">
                        <div className="text-[11px] font-semibold text-[#5A6270] mb-2">
                          拆单明细（共 {expandedData.totalBets} 注
                          {expandedData.truncated ? `，展示前 ${expandedData.lines.length} 注` : ''}
                          ）：
                        </div>
                        <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto">
                          {expandedData.lines.map((l, lIdx) => (
                            <span
                              key={lIdx}
                              className="inline-flex items-center gap-1 rounded-md border border-[#E2DFD6] bg-white px-2 py-0.5 font-num text-xs font-semibold text-[#14171F]"
                            >
                              {l.front.map((n) => formatBallNumber(game, n)).join(' ')}
                              {l.back.length > 0 && (
                                <span className="text-[#1D5FD6]">
                                  +{l.back.map(pad2).join(' ')}
                                </span>
                              )}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Rolling 80-Draw Six-Method Walk-Forward Backtest Verification */}
      <SixMethodsBacktestPanel
        game={game}
        draws={draws}
        enabledFusionMethods={enabledMethods}
        defaultDigitMode={effectiveDigitMode}
        defaultKl8Play={kl8Play}
        onApplyStrategy={(nextStrategy) => {
          setStrategy(nextStrategy);
          setGenerated(
            generateTickets(game, draws, {
              ...buildCustomGenerateOptions(batchCount),
              strategy: nextStrategy,
            })
          );
        }}
      />
    </div>
  );
}
