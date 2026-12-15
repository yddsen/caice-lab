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

/** Calculate bet count for lotto (SSQ/DLT), supporting both 单/复式 and 胆拖 */
export function calcBetCount(
  game: GameType,
  frontLen: number,
  backLen: number,
  danFrontLen = 0,
  danBackLen = 0
): number {
  const cfg = GAME_CONFIGS[game];
  if (cfg.category !== 'lotto') return 0;

  let frontWays = 0;
  if (danFrontLen > 0) {
    if (danFrontLen >= cfg.frontPick) return 0;
    const needTuo = cfg.frontPick - danFrontLen;
    if (frontLen < needTuo || danFrontLen + frontLen < cfg.frontPick + 1) return 0;
    frontWays = comb(frontLen, needTuo);
  } else {
    if (frontLen < cfg.frontPick) return 0;
    frontWays = comb(frontLen, cfg.frontPick);
  }

  let backWays = 0;
  if (danBackLen > 0) {
    if (danBackLen >= cfg.backPick) return 0;
    const needBackTuo = cfg.backPick - danBackLen;
    if (backLen < needBackTuo || danBackLen + backLen < cfg.backPick + 1) return 0;
    backWays = comb(backLen, needBackTuo);
  } else {
    if (backLen < cfg.backPick) return 0;
    backWays = comb(backLen, cfg.backPick);
  }

  return frontWays * backWays;
}

/** Calculate bet count for KL8 (选1..选10, supports 复式 and 胆拖) */
export function calcKl8BetCount(
  tuoOrPickedCount: number,
  kl8Play: number,
  danCount = 0
): number {
  if (kl8Play < 1 || kl8Play > 10) return 0;
  if (danCount > 0) {
    if (danCount >= kl8Play) return 0;
    const needTuo = kl8Play - danCount;
    if (tuoOrPickedCount < needTuo || danCount + tuoOrPickedCount < kl8Play + 1) return 0;
    return comb(tuoOrPickedCount, needTuo);
  }
  if (tuoOrPickedCount < kl8Play) return 0;
  return comb(tuoOrPickedCount, kl8Play);
}

/** Calculate bet count for digits (FC3D/PL3/PL5), supporting 定位复式, 组三/组六复式, and 胆拖 */
export function calcDigitsBetCount(
  game: GameType,
  mode: DigitPlayMode,
  positions: number[][],
  groupDigits: number[],
  isExactGroup3Single = false,
  danFront: number[] = []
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

  const danSet = new Set(danFront);
  const tuoClean = Array.from(new Set(groupDigits)).filter((d) => !danSet.has(d));

  if (mode === 'group3') {
    if (danSet.size > 0) {
      // 组选三胆拖: 1 胆 + T 拖 (T >= 2) -> each drag forms 2 bets with the banker (aab, bba)
      if (danSet.size !== 1 || tuoClean.length < 2) return 0;
      return tuoClean.length * 2;
    }
    if (isExactGroup3Single && groupDigits.length === 3 && new Set(groupDigits).size === 2) {
      return 1;
    }
    const n = new Set(groupDigits).size;
    return n >= 2 ? n * (n - 1) : 0;
  }

  // group6
  if (danSet.size > 0) {
    // 组选六胆拖: 1~2 胆 + 拖 (胆+拖 >= 4) -> C(T, 3 - D)
    if (danSet.size > 2) return 0;
    const need = 3 - danSet.size;
    if (tuoClean.length < need || danSet.size + tuoClean.length < 4) return 0;
    return comb(tuoClean.length, need);
  }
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
  danFront?: number[];
  danBack?: number[];
}

/**
 * Unified exact combinatorial prize evaluator for all 6 games:
 * - SSQ / DLT (single, 复式, 胆拖, 2026 7-tier & legacy 9-tier, DLT追加)
 * - FC3D / PL3 / PL5 (直选定位单复式, 组选三单/复式/胆拖, 组选六单/复式/胆拖)
 * - KL8 (选一 ~ 选十, 单式 / 复式 / 胆拖, 当期真实赔付含全不中奖)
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
  const danF = Array.from(new Set(opts.danFront ?? [])).sort((a, b) => a - b);
  const danB = Array.from(new Set(opts.danBack ?? [])).sort((a, b) => a - b);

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
      opts.isExactGroup3Single,
      danF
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
        breakdowns: won
          ? [{ level: 1, name: prizeName, betCount: 1, unitAmount, subtotal: unitAmount, isFloating: false }]
          : [],
        isPoolBoosted: false,
      };
    }

    // Group3 or Group6 (3D / PL3), supporting both 复式 and 胆拖
    const drawPattern = classifyDigit3Pattern(draw.front);
    const drawUnique = Array.from(new Set(draw.front));
    const danSet = new Set(danF);
    const tuoUnique = Array.from(new Set(frontPick)).filter((d) => !danSet.has(d));
    const allSelected = Array.from(new Set([...danF, ...tuoUnique]));
    const frontHits = allSelected.filter((d) => drawUnique.includes(d));

    let won = false;
    if (effectiveMode === 'group3' && drawPattern === '组三' && betCount > 0) {
      if (danF.length > 0) {
        // 组三胆拖: banker MUST be one of the 2 draw digits, and the other draw digit MUST be in tuo
        won =
          drawUnique.includes(danF[0]) &&
          drawUnique.every((d) => d === danF[0] || tuoUnique.includes(d));
      } else if (opts.isExactGroup3Single && frontPick.length === 3) {
        const s1 = [...frontPick].sort((a, b) => a - b).join(',');
        const s2 = [...draw.front].sort((a, b) => a - b).join(',');
        won = s1 === s2;
      } else {
        won = drawUnique.every((d) => allSelected.includes(d));
      }
    } else if (effectiveMode === 'group6' && drawPattern === '组六' && betCount > 0) {
      if (danF.length > 0) {
        // 组六胆拖: ALL bankers must appear in draw, and all remaining draw digits must be in tuo
        won =
          danF.every((d) => drawUnique.includes(d)) &&
          drawUnique.every((d) => danSet.has(d) || tuoUnique.includes(d));
      } else {
        won = drawUnique.every((d) => allSelected.includes(d));
      }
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

  // ---------------- KENO (KL8: 单式 / 复式 / 胆拖) ----------------
  if (cfg.category === 'keno') {
    const danSet = new Set(danF);
    const tuoClean = Array.from(new Set(frontPick))
      .filter((n) => n >= 1 && n <= 80 && !danSet.has(n))
      .sort((a, b) => a - b);
    const allBalls = Array.from(new Set([...danF, ...tuoClean])).sort((a, b) => a - b);
    const play = Math.max(1, Math.min(10, opts.kl8Play ?? Math.min(10, allBalls.length)));

    const drawSet = new Set(draw.front);
    const frontHits = allBalls.filter((n) => drawSet.has(n));
    const dCount = danF.length;
    const hDan = danF.filter((n) => drawSet.has(n)).length;
    const tCount = tuoClean.length;
    const hTuo = tuoClean.filter((n) => drawSet.has(n)).length;
    const needTuo = play - dCount;

    const betCount = calcKl8BetCount(tCount, play, dCount);
    const cost = betCount * cfg.basePrice;

    const prizeLookup = new Map<string, number>();
    for (const p of draw.prizes) {
      if (p.code) prizeLookup.set(p.code, p.amount);
    }

    const breakdowns: PrizeTierBreakdown[] = [];
    let totalPrize = 0;

    if (betCount > 0) {
      for (let kTuo = Math.min(hTuo, needTuo); kTuo >= 0; kTuo--) {
        const ways = comb(hTuo, kTuo) * comb(tCount - hTuo, needTuo - kTuo);
        if (ways === 0) continue;
        const totalHitK = hDan + kTuo;
        const code = `x${play}z${totalHitK}`;
        const hasDefault = code in KL8_DEFAULT_PAYOUTS;
        const recorded = prizeLookup.get(code);
        if (!hasDefault && (recorded === undefined || recorded <= 0)) continue;

        let unitAmount =
          recorded !== undefined && recorded > 0 ? recorded : KL8_DEFAULT_PAYOUTS[code] ?? 0;
        const isFloating = code === 'x10z10';
        if (isFloating && unitAmount <= 0) unitAmount = 5_000_000;
        if (unitAmount <= 0) continue;

        const subtotal = Number((ways * unitAmount).toFixed(2));
        totalPrize = Number((totalPrize + subtotal).toFixed(2));
        const rankLevel = totalHitK === 0 ? play + 1 : play - totalHitK + 1;
        breakdowns.push({
          level: rankLevel,
          name: totalHitK === 0 ? `选${play}中0（全不中）` : `选${play}中${totalHitK}`,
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

  // ---------------- LOTTO (SSQ / DLT: 单式 / 复式 / 胆拖) ----------------
  const frontSet = new Set(draw.front);
  const backSet = new Set(draw.back);
  const danFSet = new Set(danF);
  const danBSet = new Set(danB);

  const tuoFront = Array.from(new Set(frontPick))
    .filter((n) => !danFSet.has(n))
    .sort((a, b) => a - b);
  const tuoBack = Array.from(new Set(backPick))
    .filter((n) => !danBSet.has(n))
    .sort((a, b) => a - b);

  const allFront = Array.from(new Set([...danF, ...tuoFront])).sort((a, b) => a - b);
  const allBack = Array.from(new Set([...danB, ...tuoBack])).sort((a, b) => a - b);

  const frontHits = allFront.filter((n) => frontSet.has(n));
  const backHits = allBack.filter((n) => backSet.has(n));

  const dF = danF.length;
  const hDanF = danF.filter((n) => frontSet.has(n)).length;
  const tF = tuoFront.length;
  const hTuoF = tuoFront.filter((n) => frontSet.has(n)).length;
  const needTuoF = cfg.frontPick - dF;

  const dB = danB.length;
  const hDanB = danB.filter((n) => backSet.has(n)).length;
  const tB = tuoBack.length;
  const hTuoB = tuoBack.filter((n) => backSet.has(n)).length;
  const needTuoB = cfg.backPick - dB;

  const betCount = calcBetCount(game, tF, tB, dF, dB);
  const addActive = game === 'dlt' && Boolean(opts.isAdditional);
  const unitCost = addActive ? cfg.additionalPrice ?? 3 : cfg.basePrice;
  const cost = betCount * unitCost;

  const tier3 = draw.prizes.find((p) => p.level === 3);
  const isPoolBoosted =
    draw.ruleVersion === 'dlt-2026-7' &&
    ((tier3 && tier3.amount >= 6000) || (!tier3 && draw.pool >= 800_000_000));

  const levelCounts = new Map<number, number>();
  if (betCount > 0) {
    const maxKTF = Math.min(hTuoF, needTuoF);
    const maxKTB = Math.min(hTuoB, needTuoB);
    for (let kTF = 0; kTF <= maxKTF; kTF++) {
      const waysF = comb(hTuoF, kTF) * comb(tF - hTuoF, needTuoF - kTF);
      if (waysF === 0) continue;
      for (let kTB = 0; kTB <= maxKTB; kTB++) {
        const waysB = comb(hTuoB, kTB) * comb(tB - hTuoB, needTuoB - kTB);
        if (waysB === 0) continue;
        const level = classifyPrizeLevel(draw.ruleVersion, hDanF + kTF, hDanB + kTB);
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
  danFront?: number[];
  danBack?: number[];
}

/** Comprehensive combinatorial structure health check across all 6 games (including 胆拖) */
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
  const danF = Array.from(new Set(options.danFront ?? [])).sort((a, b) => a - b);
  const danB = Array.from(new Set(options.danBack ?? [])).sort((a, b) => a - b);

  // ---------------- DIGITS ----------------
  if (cfg.category === 'digits') {
    const effectiveMode: DigitPlayMode = game === 'pl5' ? 'direct' : options.digitMode ?? 'direct';
    const positions = options.positions ?? [];
    const betCount = calcDigitsBetCount(game, effectiveMode, positions, frontNums, false, danF);
    const cost = betCount * cfg.basePrice;

    const isSingleDirect =
      effectiveMode === 'direct' &&
      positions.length === cfg.frontPick &&
      positions.every((p) => p.length === 1);
    const sampleDigits = isSingleDirect
      ? positions.map((p) => p[0])
      : effectiveMode === 'direct'
        ? Array.from(new Set(positions.flat())).sort((a, b) => a - b)
        : Array.from(new Set([...danF, ...frontNums])).sort((a, b) => a - b);

    const sum = sampleDigits.reduce((a, b) => a + b, 0);
    const span =
      sampleDigits.length >= 2 ? Math.max(...sampleDigits) - Math.min(...sampleDigits) : 0;
    const oddCount = sampleDigits.filter((n) => n % 2 === 1).length;
    const evenCount = sampleDigits.length - oddCount;
    const highCount = sampleDigits.filter((n) => n >= 5).length;
    const lowCount = sampleDigits.length - highCount;

    const mod3 = [0, 0, 0];
    for (const d of sampleDigits) mod3[d % 3]++;

    const repeatFromLatest = sampleDigits.filter((d) => latestFrontSet.has(d)).length;
    const digitPattern =
      isSingleDirect && cfg.frontPick === 3
        ? classifyDigit3Pattern(sampleDigits)
        : effectiveMode === 'group3'
          ? danF.length > 0
            ? `组三胆拖 (${danF.length}胆${frontNums.filter((x) => !danF.includes(x)).length}拖)`
            : `${sampleDigits.length}码组三复式`
          : effectiveMode === 'group6'
            ? danF.length > 0
              ? `组六胆拖 (${danF.length}胆${frontNums.filter((x) => !danF.includes(x)).length}拖)`
              : sampleDigits.length > 3
                ? `${sampleDigits.length}码组六复式`
                : '组选六单式'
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
      score = 90;
      tags.push({ label: `${digitPattern} · ${betCount} 注`, tone: 'good' });
      tags.push({ label: `奇偶 ${oddCount}:${evenCount}`, tone: 'neutral' });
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
    const danSet = new Set(danF);
    const tuo = Array.from(new Set(frontNums))
      .filter((n) => n >= 1 && n <= 80 && !danSet.has(n))
      .sort((a, b) => a - b);
    const front = Array.from(new Set([...danF, ...tuo])).sort((a, b) => a - b);
    const play = Math.max(1, Math.min(10, options.kl8Play ?? 5));
    const betCount = calcKl8BetCount(tuo.length, play, danF.length);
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
      if (danF.length > 0) {
        tags.push({
          label: `选${play}胆拖（${danF.length}胆+${tuo.length}拖 = ${betCount}注）`,
          tone: 'good',
        });
      } else if (front.length > play) {
        tags.push({ label: `选${play}复式（${front.length}码 = ${betCount}注）`, tone: 'good' });
      } else {
        tags.push({ label: `选${play}标准单式`, tone: 'good' });
      }
      tags.push({ label: `四区 ${zoneCounts.join(':')}`, tone: 'neutral' });
      tags.push({ label: `奇偶 ${oddCount}:${evenCount}`, tone: 'neutral' });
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
  const danFSet = new Set(danF);
  const danBSet = new Set(danB);
  const tuoF = Array.from(new Set(frontNums))
    .filter((n) => !danFSet.has(n))
    .sort((a, b) => a - b);
  const tuoB = Array.from(new Set(backNums))
    .filter((n) => !danBSet.has(n))
    .sort((a, b) => a - b);
  const front = Array.from(new Set([...danF, ...tuoF])).sort((a, b) => a - b);
  const back = Array.from(new Set([...danB, ...tuoB])).sort((a, b) => a - b);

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

  const betCount = calcBetCount(game, tuoF.length, tuoB.length, danF.length, danB.length);
  const cost = betCount * cfg.basePrice;
  const additionalCost = cfg.additionalPrice ? betCount * cfg.additionalPrice : undefined;

  let exactHistoryMatch: DrawRecord | null = null;
  if (danF.length === 0 && danB.length === 0 && front.length === cfg.frontPick && back.length === cfg.backPick) {
    const fKey = front.join(',');
    const bKey = back.join(',');
    exactHistoryMatch =
      draws.find((d) => d.front.join(',') === fKey && d.back.join(',') === bKey) ?? null;
  }

  let score = 100;
  const tags: StructureAnalysis['tags'] = [];

  if (betCount === 0) {
    score = 0;
  } else if (danF.length > 0 || danB.length > 0) {
    score = 92;
    tags.push({
      label: `胆拖（${cfg.frontLabel}${danF.length}胆${tuoF.length}拖 · ${cfg.backLabel}${
        danB.length > 0 ? `${danB.length}胆${tuoB.length}拖` : `${tuoB.length}码`
      } = ${betCount}注）`,
      tone: 'good',
    });
    tags.push({ label: `奇偶 ${oddCount}:${evenCount}`, tone: 'neutral' });
    tags.push({ label: `三区 ${zoneCounts.join(':')}`, tone: 'neutral' });
  } else if (front.length === cfg.frontPick) {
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
  } else {
    tags.push({ label: `复式 ${front.length}+${back.length}（${betCount} 注）`, tone: 'good' });
    score = 90;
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

export interface ExpandedSingleBet {
  front: number[];
  back: number[];
  label?: string;
}

function combinationsOf<T>(arr: T[], k: number, maxOut: number): T[][] {
  const result: T[][] = [];
  if (k === 0) return [[]];
  if (k < 0 || k > arr.length) return [];
  const curr: T[] = [];
  function backtrack(start: number) {
    if (result.length >= maxOut) return;
    if (curr.length === k) {
      result.push([...curr]);
      return;
    }
    const need = k - curr.length;
    for (let i = start; i <= arr.length - need; i++) {
      curr.push(arr[i]);
      backtrack(i + 1);
      curr.pop();
      if (result.length >= maxOut) return;
    }
  }
  backtrack(0);
  return result;
}

/**
 * Expands any 复式 / 定位复式 / 组三复式 / 组六复式 / 胆拖 ticket into exact single-bet lines
 * (capped at `maxLines` to keep UI instant even on large combos).
 */
export function expandTicketCombinations(
  game: GameType,
  params: {
    front: number[];
    back: number[];
    danFront?: number[];
    danBack?: number[];
    positions?: number[][];
    digitMode?: DigitPlayMode;
    kl8Play?: number;
  },
  maxLines = 200
): { lines: ExpandedSingleBet[]; totalBets: number; truncated: boolean } {
  const cfg = GAME_CONFIGS[game];
  const danF = Array.from(new Set(params.danFront ?? [])).sort((a, b) => a - b);
  const danB = Array.from(new Set(params.danBack ?? [])).sort((a, b) => a - b);
  const danFSet = new Set(danF);
  const danBSet = new Set(danB);

  // ---------------- DIGITS ----------------
  if (cfg.category === 'digits') {
    const mode: DigitPlayMode = game === 'pl5' ? 'direct' : params.digitMode ?? 'direct';

    if (mode === 'direct') {
      const positions =
        params.positions && params.positions.length === cfg.frontPick
          ? params.positions.map((s) => Array.from(new Set(s)).sort((a, b) => a - b))
          : params.front.length === cfg.frontPick
            ? params.front.map((d) => [d])
            : [];
      const totalBets = calcDigitsBetCount(game, 'direct', positions, []);
      if (totalBets === 0) return { lines: [], totalBets: 0, truncated: false };

      const lines: ExpandedSingleBet[] = [];
      const curr: number[] = [];
      function dfs(posIdx: number) {
        if (lines.length >= maxLines) return;
        if (posIdx === positions.length) {
          lines.push({ front: [...curr], back: [], label: '直选单式' });
          return;
        }
        for (const d of positions[posIdx]) {
          curr.push(d);
          dfs(posIdx + 1);
          curr.pop();
          if (lines.length >= maxLines) return;
        }
      }
      dfs(0);
      return { lines, totalBets, truncated: totalBets > lines.length };
    }

    const tuo = Array.from(new Set(params.front))
      .filter((d) => !danFSet.has(d))
      .sort((a, b) => a - b);
    const totalBets = calcDigitsBetCount(game, mode, [], params.front, false, danF);
    if (totalBets === 0) return { lines: [], totalBets: 0, truncated: false };

    if (mode === 'group3') {
      const lines: ExpandedSingleBet[] = [];
      if (danF.length === 1) {
        const d = danF[0];
        for (const t of tuo) {
          if (lines.length < maxLines) {
            lines.push({ front: [d, d, t].sort((a, b) => a - b), back: [], label: '组选三' });
          }
          if (lines.length < maxLines) {
            lines.push({ front: [d, t, t].sort((a, b) => a - b), back: [], label: '组选三' });
          }
        }
      } else {
        const uniq = Array.from(new Set(params.front)).sort((a, b) => a - b);
        for (let i = 0; i < uniq.length; i++) {
          for (let j = i + 1; j < uniq.length; j++) {
            const a = uniq[i];
            const b = uniq[j];
            if (lines.length < maxLines) lines.push({ front: [a, a, b], back: [], label: '组选三' });
            if (lines.length < maxLines) lines.push({ front: [a, b, b], back: [], label: '组选三' });
          }
        }
      }
      return { lines, totalBets, truncated: totalBets > lines.length };
    }

    // group6
    const need = 3 - danF.length;
    const pickedCombos = combinationsOf(tuo, need, maxLines);
    const lines: ExpandedSingleBet[] = pickedCombos.map((c) => ({
      front: [...danF, ...c].sort((a, b) => a - b),
      back: [],
      label: '组选六',
    }));
    return { lines, totalBets, truncated: totalBets > lines.length };
  }

  // ---------------- KENO (KL8) ----------------
  if (cfg.category === 'keno') {
    const play = Math.max(1, Math.min(10, params.kl8Play ?? 5));
    const tuo = Array.from(new Set(params.front))
      .filter((n) => n >= 1 && n <= 80 && !danFSet.has(n))
      .sort((a, b) => a - b);
    const totalBets = calcKl8BetCount(tuo.length, play, danF.length);
    if (totalBets === 0) return { lines: [], totalBets: 0, truncated: false };

    const need = play - danF.length;
    const combos = combinationsOf(tuo, need, maxLines);
    const lines: ExpandedSingleBet[] = combos.map((c) => ({
      front: [...danF, ...c].sort((a, b) => a - b),
      back: [],
      label: `选${play}`,
    }));
    return { lines, totalBets, truncated: totalBets > lines.length };
  }

  // ---------------- LOTTO (SSQ / DLT) ----------------
  const tuoF = Array.from(new Set(params.front))
    .filter((n) => !danFSet.has(n))
    .sort((a, b) => a - b);
  const tuoB = Array.from(new Set(params.back))
    .filter((n) => !danBSet.has(n))
    .sort((a, b) => a - b);
  const totalBets = calcBetCount(game, tuoF.length, tuoB.length, danF.length, danB.length);
  if (totalBets === 0) return { lines: [], totalBets: 0, truncated: false };

  const fCombos = combinationsOf(tuoF, cfg.frontPick - danF.length, maxLines);
  const bCombos = combinationsOf(tuoB, cfg.backPick - danB.length, maxLines);
  const lines: ExpandedSingleBet[] = [];
  for (const fc of fCombos) {
    for (const bc of bCombos) {
      lines.push({
        front: [...danF, ...fc].sort((a, b) => a - b),
        back: [...danB, ...bc].sort((a, b) => a - b),
        label: '单式',
      });
      if (lines.length >= maxLines) break;
    }
    if (lines.length >= maxLines) break;
  }
  return { lines, totalBets, truncated: totalBets > lines.length };
}

