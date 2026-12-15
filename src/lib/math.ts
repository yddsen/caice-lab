import type {
  DigitPlayMode,
  DrawRecord,
  GameType,
  PrizeTierBreakdown,
  RuleVersion,
  StructureAnalysis,
  TicketCheckResult,
} from '../types/lottery';
import { GAME_CONFIGS, KL8_DEFAULT_PAYOUTS } from './games';

/** Exact binomial coefficient C(n, k) */
export function comb(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  if (k === 0 || k === n) return 1;
  const kk = Math.min(k, n - k);
  let res = 1;
  for (let i = 1; i <= kk; i++) {
    res = (res * (n - kk + i)) / i;
  }
  return Math.round(res);
}

/** Classify 3-digit draw pattern */
export function classifyDigit3Pattern(digits: number[]): '豹子' | '组三' | '组六' {
  const uniq = new Set(digits).size;
  if (uniq === 1) return '豹子';
  if (uniq === 2) return '组三';
  return '组六';
}

/** Calculate bet count for lotto (SSQ/DLT) */
export function calcBetCount(game: GameType, frontLen: number, backLen: number): number {
  const cfg = GAME_CONFIGS[game];
  if (cfg.category === 'lotto') {
    if (frontLen < cfg.frontPick || backLen < cfg.backPick) return 0;
    return comb(frontLen, cfg.frontPick) * comb(backLen, cfg.backPick);
  }
  return 0;
}

/** Calculate bet count for KL8 (选1..选10, supports 复式 n >= play) */
export function calcKl8BetCount(pickedCount: number, kl8Play: number): number {
  if (kl8Play < 1 || kl8Play > 10 || pickedCount < kl8Play) return 0;
  return comb(pickedCount, kl8Play);
}

/** Calculate bet count for digits (FC3D/PL3/PL5) */
export function calcDigitsBetCount(
  game: GameType,
  mode: DigitPlayMode,
  positions: number[][],
  groupDigits: number[],
  isExactGroup3Single = false
): number {
  const cfg = GAME_CONFIGS[game];
  if (mode === 'direct' || game === 'pl5') {
    if (positions.length !== cfg.frontPick) return 0;
    let total = 1;
    for (const slot of positions) {
      const uniq = new Set(slot).size;
      if (uniq === 0) return 0;
      total *= uniq;
    }
    return total;
  }
  if (mode === 'group3') {
    if (isExactGroup3Single && groupDigits.length === 3 && new Set(groupDigits).size === 2) {
      return 1;
    }
    const n = new Set(groupDigits).size;
    return n >= 2 ? n * (n - 1) : 0;
  }
  // group6
  const n = new Set(groupDigits).size;
  return n >= 3 ? comb(n, 3) : 0;
}

/** Arithmetic Complexity (AC值) */
export function calcACValue(nums: number[]): number {
  const sorted = [...nums].sort((a, b) => a - b);
  if (sorted.length < 2) return 0;
  const diffs = new Set<number>();
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length; j++) {
      diffs.add(sorted[j] - sorted[i]);
    }
  }
  return Math.max(0, diffs.size - (sorted.length - 1));
}

export function classifyPrizeLevel(
  ruleVersion: RuleVersion,
  frontHit: number,
  backHit: number
): number | null {
  if (ruleVersion === 'ssq-6') {
    if (frontHit === 6 && backHit === 1) return 1;
    if (frontHit === 6 && backHit === 0) return 2;
    if (frontHit === 5 && backHit === 1) return 3;
    if ((frontHit === 5 && backHit === 0) || (frontHit === 4 && backHit === 1)) return 4;
    if ((frontHit === 4 && backHit === 0) || (frontHit === 3 && backHit === 1)) return 5;
    if (backHit === 1 && frontHit <= 2) return 6;
    return null;
  }

  if (ruleVersion === 'dlt-2026-7') {
    if (frontHit === 5 && backHit === 2) return 1;
    if (frontHit === 5 && backHit === 1) return 2;
    if ((frontHit === 5 && backHit === 0) || (frontHit === 4 && backHit === 2)) return 3;
    if (frontHit === 4 && backHit === 1) return 4;
    if ((frontHit === 4 && backHit === 0) || (frontHit === 3 && backHit === 2)) return 5;
    if ((frontHit === 3 && backHit === 1) || (frontHit === 2 && backHit === 2)) return 6;
    if (
      (frontHit === 3 && backHit === 0) ||
      (frontHit === 2 && backHit === 1) ||
      (frontHit === 1 && backHit === 2) ||
      (frontHit === 0 && backHit === 2)
    ) {
      return 7;
    }
    return null;
  }

  if (ruleVersion === 'dlt-legacy-9') {
    if (frontHit === 5 && backHit === 2) return 1;
    if (frontHit === 5 && backHit === 1) return 2;
    if (frontHit === 5 && backHit === 0) return 3;
    if (frontHit === 4 && backHit === 2) return 4;
    if (frontHit === 4 && backHit === 1) return 5;
    if (frontHit === 3 && backHit === 2) return 6;
    if (frontHit === 4 && backHit === 0) return 7;
    if ((frontHit === 3 && backHit === 1) || (frontHit === 2 && backHit === 2)) return 8;
    if (
      (frontHit === 3 && backHit === 0) ||
      (frontHit === 2 && backHit === 1) ||
      (frontHit === 1 && backHit === 2) ||
      (frontHit === 0 && backHit === 2)
    ) {
      return 9;
    }
  }
  return null;
}

const PRIZE_NAMES = ['', '一等奖', '二等奖', '三等奖', '四等奖', '五等奖', '六等奖', '七等奖', '八等奖', '九等奖'];

function fallbackUnitAmount(
  ruleVersion: RuleVersion,
  level: number,
  poolBoosted: boolean,
  isAdditional: boolean
): { amount: number; isFloating: boolean } {
  if (level === 1) {
    const base = 5_000_000;
    return { amount: isAdditional ? Math.round(base * 1.8) : base, isFloating: true };
  }
  if (level === 2) {
    const base = 150_000;
    return { amount: isAdditional ? Math.round(base * 1.8) : base, isFloating: true };
  }

  if (ruleVersion === 'ssq-6') {
    const fixed: Record<number, number> = { 3: 3000, 4: 200, 5: 10, 6: 5 };
    return { amount: fixed[level] ?? 0, isFloating: false };
  }
  if (ruleVersion === 'dlt-2026-7') {
    const normal: Record<number, number> = { 3: 5000, 4: 300, 5: 150, 6: 15, 7: 5 };
    const boosted: Record<number, number> = { 3: 6666, 4: 380, 5: 200, 6: 18, 7: 7 };
    return { amount: (poolBoosted ? boosted : normal)[level] ?? 0, isFloating: false };
  }
  const legacy: Record<number, number> = { 3: 10000, 4: 3000, 5: 300, 6: 200, 7: 100, 8: 15, 9: 5 };
  return { amount: legacy[level] ?? 0, isFloating: false };
}

export interface CheckTicketOptions {
  isAdditional?: boolean;
  digitMode?: DigitPlayMode;
  positions?: number[][];
  isExactGroup3Single?: boolean;
  kl8Play?: number;
}

/**
 * Unified exact combinatorial prize evaluator for all 6 games:
 * - SSQ / DLT (single & 复式, 2026 7-tier & legacy 9-tier, DLT追加)
 * - FC3D / PL3 / PL5 (直选定位单复式, 组选三单复式, 组选六单复式)
 * - KL8 (选一 ~ 选十, 单式 & 复式, 当期真实赔付含全不中奖)
 */
export function checkTicketAgainstDraw(
  game: GameType,
  frontPick: number[],
  backPick: number[],
  draw: DrawRecord,
  optionsOrAdditional: boolean | CheckTicketOptions = false
): TicketCheckResult {
  const opts: CheckTicketOptions =
    typeof optionsOrAdditional === 'boolean'
      ? { isAdditional: optionsOrAdditional }
      : optionsOrAdditional;

  const cfg = GAME_CONFIGS[game];

  // ---------------- DIGITS (FC3D / PL3 / PL5) ----------------
  if (cfg.category === 'digits') {
    const effectiveMode: DigitPlayMode = game === 'pl5' ? 'direct' : opts.digitMode ?? 'direct';
    const positions: number[][] =
      opts.positions && opts.positions.length === cfg.frontPick
        ? opts.positions.map((s) => Array.from(new Set(s)).sort((a, b) => a - b))
        : frontPick.length === cfg.frontPick
          ? frontPick.map((d) => [d])
          : [];

    const betCount = calcDigitsBetCount(
      game,
      effectiveMode,
      positions,
      frontPick,
      opts.isExactGroup3Single
    );
    const cost = betCount * cfg.basePrice;

    if (effectiveMode === 'direct') {
      const positionHits = draw.front.map((d, idx) => Boolean(positions[idx]?.includes(d)));
      const frontHits = draw.front.filter((_, idx) => positionHits[idx]);
      const won = betCount > 0 && positionHits.every(Boolean);
      const official = draw.prizes.find((p) => p.code === 'direct' || p.level === 1);
      const unitAmount =
        official && official.amount > 0 ? official.amount : game === 'pl5' ? 100_000 : 1040;
      const prizeName = game === 'pl5' ? '排列5一等奖' : '直选';

      const breakdowns: PrizeTierBreakdown[] = won
        ? [
            {
              level: 1,
              name: prizeName,
              betCount: 1,
              unitAmount,
              subtotal: unitAmount,
              isFloating: false,
            },
          ]
        : [];

      return {
        draw,
        frontHits,
        backHits: [],
        positionHits,
        betCount,
        cost,
        totalPrize: won ? unitAmount : 0,
        bestLevel: won ? 1 : null,
        bestPrizeName: won ? prizeName : '未中奖',
        breakdowns,
        isPoolBoosted: false,
      };
    }

    // Group3 or Group6 (3D / PL3)
    const drawPattern = classifyDigit3Pattern(draw.front);
    const drawUnique = Array.from(new Set(draw.front));
    const pickUnique = Array.from(new Set(frontPick));
    const frontHits = pickUnique.filter((d) => drawUnique.includes(d));

    let won = false;
    if (effectiveMode === 'group3' && drawPattern === '组三' && betCount > 0) {
      if (opts.isExactGroup3Single && frontPick.length === 3) {
        const s1 = [...frontPick].sort((a, b) => a - b).join(',');
        const s2 = [...draw.front].sort((a, b) => a - b).join(',');
        won = s1 === s2;
      } else {
        won = drawUnique.every((d) => pickUnique.includes(d));
      }
    } else if (effectiveMode === 'group6' && drawPattern === '组六' && betCount > 0) {
      won = drawUnique.every((d) => pickUnique.includes(d));
    }

    const tierCode = effectiveMode === 'group3' ? 'group3' : 'group6';
    const official = draw.prizes.find((p) => p.code === tierCode);
    const unitAmount =
      official && official.amount > 0 ? official.amount : effectiveMode === 'group3' ? 346 : 173;
    const prizeName = effectiveMode === 'group3' ? '组选三' : '组选六';

    return {
      draw,
      frontHits,
      backHits: [],
      betCount,
      cost,
      totalPrize: won ? unitAmount : 0,
      bestLevel: won ? (effectiveMode === 'group3' ? 2 : 3) : null,
      bestPrizeName: won ? prizeName : '未中奖',
      breakdowns: won
        ? [
            {
              level: effectiveMode === 'group3' ? 2 : 3,
              name: prizeName,
              betCount: 1,
              unitAmount,
              subtotal: unitAmount,
              isFloating: false,
            },
          ]
        : [],
      isPoolBoosted: false,
    };
  }

  // ---------------- KENO (KL8) ----------------
  if (cfg.category === 'keno') {
    const uniqueFront = Array.from(new Set(frontPick))
      .filter((n) => n >= 1 && n <= 80)
      .sort((a, b) => a - b);
    const play = Math.max(1, Math.min(10, opts.kl8Play ?? Math.min(10, uniqueFront.length)));
    const drawSet = new Set(draw.front);
    const frontHits = uniqueFront.filter((n) => drawSet.has(n));
    const n = uniqueFront.length;
    const h = frontHits.length;

    const betCount = calcKl8BetCount(n, play);
    const cost = betCount * cfg.basePrice;

    const prizeLookup = new Map<string, number>();
    for (const p of draw.prizes) {
      if (p.code) prizeLookup.set(p.code, p.amount);
    }

    const breakdowns: PrizeTierBreakdown[] = [];
    let totalPrize = 0;

    if (betCount > 0) {
      // Iterate hits from highest (play) down to 0 so bestLevel is first
      for (let k = Math.min(h, play); k >= 0; k--) {
        const ways = comb(h, k) * comb(n - h, play - k);
        if (ways === 0) continue;
        const code = `x${play}z${k}`;
        const hasDefault = code in KL8_DEFAULT_PAYOUTS;
        const recorded = prizeLookup.get(code);
        if (!hasDefault && (recorded === undefined || recorded <= 0)) continue;

        let unitAmount = recorded !== undefined && recorded > 0 ? recorded : KL8_DEFAULT_PAYOUTS[code] ?? 0;
        const isFloating = code === 'x10z10';
        if (isFloating && unitAmount <= 0) unitAmount = 5_000_000;
        if (unitAmount <= 0) continue;

        const subtotal = Number((ways * unitAmount).toFixed(2));
        totalPrize = Number((totalPrize + subtotal).toFixed(2));
        // Higher k -> lower level number (1 = top hit); k=0 -> last tier
        const rankLevel = k === 0 ? play + 1 : play - k + 1;
        breakdowns.push({
          level: rankLevel,
          name: k === 0 ? `选${play}中0（全不中）` : `选${play}中${k}`,
          betCount: ways,
          unitAmount,
          subtotal,
          isFloating,
        });
      }
    }

    breakdowns.sort((a, b) => a.level - b.level);
    const best = breakdowns[0] ?? null;

    return {
      draw,
      frontHits,
      backHits: [],
      betCount,
      cost,
      totalPrize,
      bestLevel: best ? best.level : null,
      bestPrizeName: best ? best.name : '未中奖',
      breakdowns,
      isPoolBoosted: false,
    };
  }

  // ---------------- LOTTO (SSQ / DLT) ----------------
  const frontSet = new Set(draw.front);
  const backSet = new Set(draw.back);
  const uniqueFront = Array.from(new Set(frontPick)).sort((a, b) => a - b);
  const uniqueBack = Array.from(new Set(backPick)).sort((a, b) => a - b);

  const frontHits = uniqueFront.filter((n) => frontSet.has(n));
  const backHits = uniqueBack.filter((n) => backSet.has(n));

  const nF = uniqueFront.length;
  const nB = uniqueBack.length;
  const hF = frontHits.length;
  const hB = backHits.length;

  const betCount = calcBetCount(game, nF, nB);
  const addActive = game === 'dlt' && Boolean(opts.isAdditional);
  const unitCost = addActive ? cfg.additionalPrice ?? 3 : cfg.basePrice;
  const cost = betCount * unitCost;

  const tier3 = draw.prizes.find((p) => p.level === 3);
  const isPoolBoosted =
    draw.ruleVersion === 'dlt-2026-7' &&
    ((tier3 && tier3.amount >= 6000) || (!tier3 && draw.pool >= 800_000_000));

  const levelCounts = new Map<number, number>();
  if (betCount > 0) {
    const maxKF = Math.min(hF, cfg.frontPick);
    const maxKB = Math.min(hB, cfg.backPick);
    for (let kF = 0; kF <= maxKF; kF++) {
      const waysF = comb(hF, kF) * comb(nF - hF, cfg.frontPick - kF);
      if (waysF === 0) continue;
      for (let kB = 0; kB <= maxKB; kB++) {
        const waysB = comb(hB, kB) * comb(nB - hB, cfg.backPick - kB);
        if (waysB === 0) continue;
        const level = classifyPrizeLevel(draw.ruleVersion, kF, kB);
        if (level !== null) {
          levelCounts.set(level, (levelCounts.get(level) ?? 0) + waysF * waysB);
        }
      }
    }
  }

  const breakdowns: PrizeTierBreakdown[] = [];
  let totalPrize = 0;
  const sortedLevels = Array.from(levelCounts.keys()).sort((a, b) => a - b);

  for (const level of sortedLevels) {
    const count = levelCounts.get(level) ?? 0;
    const official = draw.prizes.find((p) => p.level === level);
    let unitAmount = 0;
    let isFloating = level <= 2;

    if (official && official.amount > 0) {
      unitAmount = official.amount;
      if (addActive && level <= 2) {
        unitAmount +=
          official.addAmount && official.addAmount > 0
            ? official.addAmount
            : Math.round(official.amount * 0.8);
      }
    } else {
      const fb = fallbackUnitAmount(draw.ruleVersion, level, isPoolBoosted, addActive);
      unitAmount = fb.amount;
      isFloating = fb.isFloating;
    }

    const subtotal = count * unitAmount;
    totalPrize += subtotal;
    breakdowns.push({
      level,
      name: official?.name || PRIZE_NAMES[level] || `${level}等奖`,
      betCount: count,
      unitAmount,
      subtotal,
      isFloating,
    });
  }

  const bestLevel = sortedLevels.length > 0 ? sortedLevels[0] : null;
  const bestPrizeName = bestLevel ? breakdowns[0].name : '未中奖';

  return {
    draw,
    frontHits,
    backHits,
    betCount,
    cost,
    totalPrize,
    bestLevel,
    bestPrizeName,
    breakdowns,
    isPoolBoosted,
  };
}

export interface AnalyzeOptions {
  digitMode?: DigitPlayMode;
  positions?: number[][];
  kl8Play?: number;
}

/** Comprehensive combinatorial structure health check across all 6 games */
export function analyzeStructure(
  game: GameType,
  frontNums: number[],
  backNums: number[],
  draws: DrawRecord[],
  options: AnalyzeOptions = {}
): StructureAnalysis {
  const cfg = GAME_CONFIGS[game];
  const latest = draws[0];
  const latestFrontSet = new Set(latest?.front ?? []);

  // ---------------- DIGITS ----------------
  if (cfg.category === 'digits') {
    const effectiveMode: DigitPlayMode = game === 'pl5' ? 'direct' : options.digitMode ?? 'direct';
    const positions = options.positions ?? [];
    const betCount = calcDigitsBetCount(game, effectiveMode, positions, frontNums);
    const cost = betCount * cfg.basePrice;

    // For single positional draw inspect exact digits; for 复式 inspect deduplicated digits
    const isSingleDirect =
      effectiveMode === 'direct' &&
      positions.length === cfg.frontPick &&
      positions.every((p) => p.length === 1);
    const sampleDigits = isSingleDirect
      ? positions.map((p) => p[0])
      : effectiveMode === 'direct'
        ? Array.from(new Set(positions.flat())).sort((a, b) => a - b)
        : Array.from(new Set(frontNums)).sort((a, b) => a - b);

    const sum = sampleDigits.reduce((a, b) => a + b, 0);
    const span =
      sampleDigits.length >= 2
        ? Math.max(...sampleDigits) - Math.min(...sampleDigits)
        : 0;
    const oddCount = sampleDigits.filter((n) => n % 2 === 1).length;
    const evenCount = sampleDigits.length - oddCount;
    const highCount = sampleDigits.filter((n) => n >= 5).length;
    const lowCount = sampleDigits.length - highCount;

    // 012路 distribution (mod 3)
    const mod3 = [0, 0, 0];
    for (const d of sampleDigits) mod3[d % 3]++;

    const repeatFromLatest = sampleDigits.filter((d) => latestFrontSet.has(d)).length;
    const digitPattern =
      isSingleDirect && cfg.frontPick === 3
        ? classifyDigit3Pattern(sampleDigits)
        : effectiveMode === 'group3'
          ? '组选三'
          : effectiveMode === 'group6'
            ? '组选六'
            : isSingleDirect && cfg.frontPick === 5
              ? `${new Set(sampleDigits).size}不同码`
              : `定位复式 (${betCount}注)`;

    let exactHistoryMatch: DrawRecord | null = null;
    if (isSingleDirect) {
      const key = sampleDigits.join(',');
      exactHistoryMatch = draws.find((d) => d.front.join(',') === key) ?? null;
    }

    let score = 100;
    const tags: StructureAnalysis['tags'] = [];

    if (betCount === 0) {
      score = 0;
    } else if (isSingleDirect) {
      const [sumMin, sumMax] = cfg.healthySumRange;
      if (sum >= sumMin && sum <= sumMax) {
        tags.push({ label: `和值 ${sum} 居中（和尾 ${sum % 10}）`, tone: 'good' });
      } else {
        score -= 18;
        tags.push({ label: `和值 ${sum} 偏极端`, tone: 'warn' });
      }

      const [spanMin, spanMax] = cfg.healthySpanRange;
      if (span >= spanMin && span <= spanMax) {
        tags.push({ label: `跨度 ${span} 适中`, tone: 'good' });
      } else {
        score -= 12;
        tags.push({ label: `跨度 ${span} 偏窄/偏宽`, tone: 'neutral' });
      }

      if (oddCount === 0 || evenCount === 0) {
        score -= 14;
        tags.push({ label: `全奇/全偶 (${oddCount}:${evenCount})`, tone: 'warn' });
      } else {
        tags.push({ label: `奇偶 ${oddCount}:${evenCount} 均衡`, tone: 'good' });
      }

      if (highCount === 0 || lowCount === 0) {
        score -= 12;
        tags.push({ label: `全大/全小 (${highCount}:${lowCount})`, tone: 'neutral' });
      } else {
        tags.push({ label: `大小 ${highCount}:${lowCount}`, tone: 'good' });
      }

      if (cfg.frontPick === 3) {
        if (digitPattern === '豹子') {
          score -= 22;
          tags.push({ label: '豹子形态（极低频）', tone: 'warn' });
        } else {
          tags.push({ label: `${digitPattern}形态`, tone: 'good' });
        }
      }
      tags.push({ label: `012路 ${mod3.join(':')}`, tone: 'neutral' });
    } else {
      score = 88;
      tags.push({ label: `${digitPattern} · ${betCount} 注`, tone: 'good' });
    }

    return {
      sum,
      span,
      oddCount,
      evenCount,
      highCount,
      lowCount,
      zoneCounts: mod3,
      acValue: calcACValue(Array.from(new Set(sampleDigits))),
      consecutivePairs: 0,
      repeatFromLatest,
      sameTailCount: 0,
      digitPattern,
      betCount,
      cost,
      exactHistoryMatch,
      score: Math.max(0, Math.min(100, score)),
      tags,
    };
  }

  // ---------------- KENO (KL8) ----------------
  if (cfg.category === 'keno') {
    const front = Array.from(new Set(frontNums))
      .filter((n) => n >= 1 && n <= 80)
      .sort((a, b) => a - b);
    const play = Math.max(1, Math.min(10, options.kl8Play ?? 5));
    const betCount = calcKl8BetCount(front.length, play);
    const cost = betCount * cfg.basePrice;

    const sum = front.reduce((a, b) => a + b, 0);
    const span = front.length >= 2 ? front[front.length - 1] - front[0] : 0;
    const oddCount = front.filter((n) => n % 2 === 1).length;
    const evenCount = front.length - oddCount;
    const lowCount = front.filter((n) => n <= 40).length;
    const highCount = front.length - lowCount;

    const zoneCounts = [0, 0, 0, 0];
    for (const n of front) {
      if (n <= 20) zoneCounts[0]++;
      else if (n <= 40) zoneCounts[1]++;
      else if (n <= 60) zoneCounts[2]++;
      else zoneCounts[3]++;
    }

    let consecutivePairs = 0;
    for (let i = 1; i < front.length; i++) {
      if (front[i] - front[i - 1] === 1) consecutivePairs++;
    }
    const repeatFromLatest = front.filter((n) => latestFrontSet.has(n)).length;

    const tailBuckets = new Map<number, number>();
    for (const n of front) tailBuckets.set(n % 10, (tailBuckets.get(n % 10) ?? 0) + 1);
    const sameTailCount = Array.from(tailBuckets.values()).filter((c) => c >= 2).length;

    let score = betCount > 0 ? 100 : 0;
    const tags: StructureAnalysis['tags'] = [];
    if (betCount > 0) {
      const coveredZones = zoneCounts.filter((c) => c > 0).length;
      const expectedZones = Math.min(4, Math.max(1, Math.ceil(front.length / 2.2)));
      if (coveredZones >= expectedZones) {
        tags.push({ label: `四区 ${zoneCounts.join(':')} 分布均衡`, tone: 'good' });
      } else {
        score -= 14;
        tags.push({ label: `四区 ${zoneCounts.join(':')} 较集中`, tone: 'neutral' });
      }

      if (front.length >= 4) {
        if (Math.abs(oddCount - evenCount) <= Math.ceil(front.length * 0.4)) {
          tags.push({ label: `奇偶 ${oddCount}:${evenCount}`, tone: 'good' });
        } else {
          score -= 12;
          tags.push({ label: `奇偶 ${oddCount}:${evenCount} 偏移`, tone: 'warn' });
        }

        if (Math.abs(highCount - lowCount) <= Math.ceil(front.length * 0.4)) {
          tags.push({ label: `大小 ${highCount}:${lowCount}`, tone: 'good' });
        } else {
          score -= 10;
          tags.push({ label: `大小 ${highCount}:${lowCount} 偏斜`, tone: 'neutral' });
        }
      }

      if (front.length > play) {
        tags.push({ label: `选${play}复式（${front.length}码 = ${betCount}注）`, tone: 'good' });
      } else {
        tags.push({ label: `选${play}标准单式`, tone: 'good' });
      }
      if (repeatFromLatest > 0) {
        tags.push({ label: `含上期重号 ${repeatFromLatest} 个`, tone: 'neutral' });
      }
    }

    return {
      sum,
      span,
      oddCount,
      evenCount,
      highCount,
      lowCount,
      zoneCounts,
      acValue: calcACValue(front),
      consecutivePairs,
      repeatFromLatest,
      sameTailCount,
      betCount,
      cost,
      exactHistoryMatch: null,
      score: Math.max(0, Math.min(100, score)),
      tags,
    };
  }

  // ---------------- LOTTO (SSQ / DLT) ----------------
  const front = Array.from(new Set(frontNums)).sort((a, b) => a - b);
  const back = Array.from(new Set(backNums)).sort((a, b) => a - b);

  const sum = front.reduce((acc, n) => acc + n, 0);
  const span = front.length >= 2 ? front[front.length - 1] - front[0] : 0;
  const oddCount = front.filter((n) => n % 2 === 1).length;
  const evenCount = front.length - oddCount;
  const mid = Math.ceil(cfg.frontMax / 2);
  const lowCount = front.filter((n) => n <= mid).length;
  const highCount = front.length - lowCount;

  const zoneCounts = [0, 0, 0];
  for (const n of front) {
    if (n <= cfg.zones[0][1]) zoneCounts[0]++;
    else if (n <= cfg.zones[1][1]) zoneCounts[1]++;
    else zoneCounts[2]++;
  }

  const acValue = calcACValue(front);
  let consecutivePairs = 0;
  for (let i = 1; i < front.length; i++) {
    if (front[i] - front[i - 1] === 1) consecutivePairs++;
  }

  const repeatFromLatest = front.filter((n) => latestFrontSet.has(n)).length;

  const tailBuckets = new Map<number, number>();
  for (const n of front) {
    const t = n % 10;
    tailBuckets.set(t, (tailBuckets.get(t) ?? 0) + 1);
  }
  const sameTailCount = Array.from(tailBuckets.values()).filter((c) => c >= 2).length;

  const betCount = calcBetCount(game, front.length, back.length);
  const cost = betCount * cfg.basePrice;
  const additionalCost = cfg.additionalPrice ? betCount * cfg.additionalPrice : undefined;

  let exactHistoryMatch: DrawRecord | null = null;
  if (front.length === cfg.frontPick && back.length === cfg.backPick) {
    const fKey = front.join(',');
    const bKey = back.join(',');
    exactHistoryMatch =
      draws.find((d) => d.front.join(',') === fKey && d.back.join(',') === bKey) ?? null;
  }

  let score = 100;
  const tags: StructureAnalysis['tags'] = [];

  if (front.length === cfg.frontPick) {
    const [sumMin, sumMax] = cfg.healthySumRange;
    if (sum >= sumMin && sum <= sumMax) {
      tags.push({ label: `和值 ${sum} 居中`, tone: 'good' });
    } else {
      score -= 18;
      tags.push({ label: `和值 ${sum} 偏极端`, tone: 'warn' });
    }

    const [spanMin, spanMax] = cfg.healthySpanRange;
    if (span >= spanMin && span <= spanMax) {
      tags.push({ label: `跨度 ${span} 适中`, tone: 'good' });
    } else {
      score -= 12;
      tags.push({ label: `跨度 ${span} 偏窄/偏宽`, tone: 'neutral' });
    }

    if (Math.abs(oddCount - evenCount) <= 2) {
      tags.push({ label: `奇偶 ${oddCount}:${evenCount} 均衡`, tone: 'good' });
    } else {
      score -= 16;
      tags.push({ label: `奇偶 ${oddCount}:${evenCount} 失衡`, tone: 'warn' });
    }

    const emptyZones = zoneCounts.filter((c) => c === 0).length;
    if (emptyZones === 0) {
      tags.push({ label: `三区 ${zoneCounts.join(':')} 全覆盖`, tone: 'good' });
    } else if (emptyZones === 1) {
      score -= 8;
      tags.push({ label: `三区 ${zoneCounts.join(':')} 断一区`, tone: 'neutral' });
    } else {
      score -= 22;
      tags.push({ label: `三区 ${zoneCounts.join(':')} 高度集中`, tone: 'warn' });
    }

    const minHealthyAC = game === 'ssq' ? 6 : 4;
    if (acValue >= minHealthyAC) {
      tags.push({ label: `AC值 ${acValue} 离散良好`, tone: 'good' });
    } else {
      score -= 14;
      tags.push({ label: `AC值 ${acValue} 偏规整`, tone: 'warn' });
    }

    if (consecutivePairs >= 3) {
      score -= 12;
      tags.push({ label: `多组连号 (${consecutivePairs})`, tone: 'warn' });
    } else if (consecutivePairs >= 1) {
      tags.push({ label: `含 ${consecutivePairs} 组连号`, tone: 'neutral' });
    }
  } else if (front.length > cfg.frontPick) {
    tags.push({ label: `复式 ${front.length}+${back.length}（${betCount} 注）`, tone: 'good' });
    score = 88;
  } else {
    score = 0;
  }

  return {
    sum,
    span,
    oddCount,
    evenCount,
    highCount,
    lowCount,
    zoneCounts,
    acValue,
    consecutivePairs,
    repeatFromLatest,
    sameTailCount,
    betCount,
    cost,
    additionalCost,
    exactHistoryMatch,
    score: Math.max(0, Math.min(100, score)),
    tags,
  };
}
