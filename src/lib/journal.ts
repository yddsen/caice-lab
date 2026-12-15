import type {
  DigitPlayMode,
  DrawRecord,
  GameType,
  TicketCheckResult,
} from '../types/lottery';
import { formatBallNumber, GAME_CONFIGS } from './games';
import { calcBetCount, calcDigitsBetCount, calcKl8BetCount, checkTicketAgainstDraw } from './math';

export type PurchaseMethodTag =
  | '真随机机选'
  | '看走势/折线'
  | '冷热/结构优选'
  | '固定守号'
  | '灵感自选';

export const PURCHASE_METHOD_TAGS: PurchaseMethodTag[] = [
  '真随机机选',
  '看走势/折线',
  '冷热/结构优选',
  '固定守号',
  '灵感自选',
];

export interface JournalEntry {
  id: string;
  game: GameType;
  /** Target issue number, e.g. '2026144' or '26144' */
  issue: string;
  /** Purchase date YYYY-MM-DD */
  purchaseDate: string;
  front: number[];
  back: number[];
  positions?: number[][];
  digitMode?: DigitPlayMode;
  kl8Play?: number;
  isAdditional?: boolean;
  multiplier: number; // 倍投倍数 (1, 2, 5...)
  betCount: number;
  cost: number; // 总花费（含倍数）
  methodTag: PurchaseMethodTag;
  note?: string;
  createdAt: string;
}

export interface SettledJournalEntry {
  entry: JournalEntry;
  status: 'pending' | 'won' | 'lost';
  draw: DrawRecord | null;
  checkResult: TicketCheckResult | null;
  prizeAmount: number; // 乘以倍数后的总奖金
  netProfit: number;
}

const JOURNAL_STORAGE_KEY = 'caice_lab_journal_v1';
const BUDGET_STORAGE_KEY = 'caice_lab_monthly_budget_v1';

export function loadJournalEntries(): JournalEntry[] {
  try {
    const raw = localStorage.getItem(JOURNAL_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveJournalEntries(entries: JournalEntry[]): void {
  try {
    localStorage.setItem(JOURNAL_STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // ignore storage quota errors
  }
}

export function loadMonthlyBudget(): number {
  try {
    const raw = localStorage.getItem(BUDGET_STORAGE_KEY);
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? n : 100;
  } catch {
    return 100;
  }
}

export function saveMonthlyBudget(budget: number): void {
  try {
    localStorage.setItem(BUDGET_STORAGE_KEY, String(Math.max(10, Math.round(budget))));
  } catch {
    // ignore
  }
}

/** Suggest the next upcoming issue string from the latest official issue */
export function guessNextIssue(latestIssue: string | undefined): string {
  if (!latestIssue) return '';
  const m = latestIssue.match(/^(\d+)$/);
  if (!m) return latestIssue;
  const num = Number(latestIssue) + 1;
  return String(num).padStart(latestIssue.length, '0');
}

export function computeEntryCost(params: {
  game: GameType;
  front: number[];
  back: number[];
  positions?: number[][];
  digitMode?: DigitPlayMode;
  kl8Play?: number;
  isAdditional?: boolean;
  multiplier: number;
}): { betCount: number; cost: number } {
  const cfg = GAME_CONFIGS[params.game];
  let betCount = 0;
  if (cfg.category === 'lotto') {
    betCount = calcBetCount(params.game, params.front.length, params.back.length);
  } else if (cfg.category === 'keno') {
    betCount = calcKl8BetCount(params.front.length, params.kl8Play ?? 5);
  } else {
    const mode = params.game === 'pl5' ? 'direct' : params.digitMode ?? 'direct';
    const positions =
      params.positions ??
      (mode === 'direct' ? params.front.map((d) => [d]) : []);
    const isExactG3 =
      mode === 'group3' &&
      params.front.length === 3 &&
      new Set(params.front).size === 2;
    betCount = calcDigitsBetCount(params.game, mode, positions, params.front, isExactG3);
  }
  const unitPrice =
    params.game === 'dlt' && params.isAdditional ? cfg.additionalPrice ?? 3 : cfg.basePrice;
  const mult = Math.max(1, Math.min(99, Math.round(params.multiplier || 1)));
  return { betCount, cost: betCount * unitPrice * mult };
}

/** Auto-reconciles every journal entry against loaded official draws */
export function settleJournalEntry(
  entry: JournalEntry,
  drawsByGame: Record<GameType, DrawRecord[]>
): SettledJournalEntry {
  const draws = drawsByGame[entry.game] ?? [];
  const cleanIssue = entry.issue.trim();
  const matchedDraw =
    draws.find(
      (d) =>
        d.issue === cleanIssue ||
        // Allow matching e.g. '2026143' vs '26143' if user entered 7-digit or 5-digit year format
        (d.issue.length === 5 && cleanIssue.endsWith(d.issue)) ||
        (cleanIssue.length === 5 && d.issue.endsWith(cleanIssue))
    ) ?? null;

  if (!matchedDraw) {
    return {
      entry,
      status: 'pending',
      draw: null,
      checkResult: null,
      prizeAmount: 0,
      netProfit: -entry.cost,
    };
  }

  const checkResult = checkTicketAgainstDraw(
    entry.game,
    entry.front,
    entry.back,
    matchedDraw,
    {
      isAdditional: entry.isAdditional,
      digitMode: entry.digitMode,
      positions: entry.positions,
      isExactGroup3Single:
        entry.digitMode === 'group3' &&
        entry.front.length === 3 &&
        new Set(entry.front).size === 2,
      kl8Play: entry.kl8Play,
    }
  );

  const mult = Math.max(1, entry.multiplier || 1);
  const prizeAmount = Number((checkResult.totalPrize * mult).toFixed(2));
  const status = checkResult.bestLevel !== null ? 'won' : 'lost';

  return {
    entry,
    status,
    draw: matchedDraw,
    checkResult,
    prizeAmount,
    netProfit: Number((prizeAmount - entry.cost).toFixed(2)),
  };
}

export function formatJournalNumbers(entry: JournalEntry): string {
  const cfg = GAME_CONFIGS[entry.game];
  if (cfg.category === 'digits') {
    if (entry.positions && entry.positions.some((p) => p.length > 1)) {
      return entry.positions.map((p) => p.join('')).join(' | ');
    }
    return entry.front.map((n) => formatBallNumber(entry.game, n)).join(' ');
  }
  if (cfg.category === 'keno') {
    return `[选${entry.kl8Play ?? entry.front.length}] ${entry.front
      .map((n) => formatBallNumber(entry.game, n))
      .join(' ')}`;
  }
  return `${entry.front.map((n) => formatBallNumber(entry.game, n)).join(' ')} + ${entry.back
    .map((n) => formatBallNumber(entry.game, n))
    .join(' ')}`;
}

export function exportJournalCSV(settled: SettledJournalEntry[]): string {
  const header = [
    '购彩日期',
    '彩种',
    '期号',
    '投注号码',
    '选号方法',
    '注数',
    '倍数',
    '投入(元)',
    '状态',
    '最高奖级',
    '税前奖金(元)',
    '净盈亏(元)',
    '复盘备注',
  ];
  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const rows = settled.map((s) => [
    s.entry.purchaseDate,
    GAME_CONFIGS[s.entry.game].shortName,
    s.entry.issue,
    formatJournalNumbers(s.entry),
    s.entry.methodTag,
    s.entry.betCount,
    s.entry.multiplier,
    s.entry.cost,
    s.status === 'pending' ? '待开奖' : s.status === 'won' ? '已中奖' : '未中奖',
    s.checkResult?.bestPrizeName ?? '--',
    s.prizeAmount,
    s.status === 'pending' ? '--' : s.netProfit,
    s.entry.note ?? '',
  ]);
  return '\uFEFF' + [header, ...rows].map((r) => r.map(esc).join(',')).join('\n');
}
