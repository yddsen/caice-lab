import type {
  DigitPlayMode,
  DrawRecord,
  GameType,
  PickerStrategy,
  SixMethodId,
} from '../types/lottery';
import { formatBallNumber, GAME_CONFIGS, pad2 } from './games';
import { checkTicketAgainstDraw, classifyDigit3Pattern } from './math';

export const SIX_METHOD_WINDOW = 80;

export const ALL_SIX_METHODS: SixMethodId[] = [
  'cycle',
  'distance',
  'transition',
  'median',
  'diff',
  'sizePattern',
];

export interface SixMethodMeta {
  id: SixMethodId;
  order: number;
  name: string;
  shortName: string;
  tagline: string;
  description: string;
}

export const SIX_METHOD_METAS: SixMethodMeta[] = [
  {
    id: 'cycle',
    order: 1,
    name: '① 周期法',
    shortName: '周期',
    tagline: '近80期出现间隔与主周期到期回补',
    description:
      '统计近 80 期每个号码的出号间隔、平均周期与主周期，重点捕捉当前遗漏步入历史主周期窗口的回补号码。',
  },
  {
    id: 'distance',
    order: 2,
    name: '② 距离法',
    shortName: '距离',
    tagline: '近80期邻期步长 / 斜连距离与球间距',
    description:
      '分析上期到下期在号码轴上的跳跃距离（数字彩分位步长/环距；乐透斜连重邻距离与同行球间距），投射高频落点。',
  },
  {
    id: 'transition',
    order: 3,
    name: '③ 数字状态转移',
    shortName: '状态转移',
    tagline: '近80期马尔可夫跟随转移矩阵',
    description:
      '将近 80 期建模为一阶马尔可夫转移链，统计上期开奖数字对次期数字的条件跟随概率与冷热状态转移率。',
  },
  {
    id: 'median',
    order: 4,
    name: '④ 中间的数值',
    shortName: '中间数值',
    tagline: '近80期中位数锚点走廊与对称重心',
    description:
      '追踪每期排序后的正中位数（3D/排3取中间位、大乐透取第3球、双色球取3~4球均值）在近 80 期的高频锚定走廊。',
  },
  {
    id: 'diff',
    order: 5,
    name: '⑤ 数差法',
    shortName: '数差',
    tagline: '近80期首尾跨度 + 相邻数差 + 期际差',
    description:
      '结合近 80 期高频首尾跨度（最大−最小）、排序相邻数差与相邻两期同序差值模板，筛选贴合主流差值结构的组合。',
  },
  {
    id: 'sizePattern',
    order: 6,
    name: '⑥ 大小号排列',
    shortName: '大小排列',
    tagline: '近80期分位大小排列形态与比例转移',
    description:
      '按大/小分界追踪数字彩精确分位大小排列（如大小小/小大小）或乐透大小比与区段排列在近 80 期的高频转移形态。',
  },
];

export interface SixMethodInsight {
  id: SixMethodId;
  name: string;
  shortName: string;
  headline: string;
  detail: string;
  topFocusText: string;
  confidenceTag: string;
}

export interface SixMethodModel {
  game: GameType;
  windowSize: number;
  actualDraws: number;
  latestDraw: DrawRecord | null;
  enabledMethods: SixMethodId[];
  /** Ball scores 0..100 for each method on front pool */
  frontScores: Record<SixMethodId, Map<number, number>>;
  /** Ball scores 0..100 for each method on back pool (lotto only) */
  backScores: Record<SixMethodId, Map<number, number>>;
  /** Per-position ball scores 0..100 for each method (digits only) */
  positionScores: Array<Record<SixMethodId, Map<number, number>>>;
  /** Composite 0..100 score using enabledMethods */
  compositeFront: Map<number, number>;
  compositeBack: Map<number, number>;
  compositePositions: Array<Map<number, number>>;
  /** Structural reference profiles learned strictly from the 80-draw window */
  profile: {
    lowMax: number;
    backLowMax: number;
    dominantCycle: number;
    topSpans: number[];
    spanProb: Map<number, number>;
    topAdjDiffs: number[];
    adjDiffProb: Map<number, number>;
    posDiffProbs: Array<Map<number, number>>;
    medianMean: number;
    medianStd: number;
    medianTarget: number;
    medianTopValues: number[];
    medianProb: Map<number, number>;
    avgIntraSpacing: number;
    stdIntraSpacing: number;
    topSizePatterns: Array<{ pattern: string; prob: number; count: number }>;
    sizePatternProb: Map<string, number>;
    topSizeRatios: Array<{ ratio: string; prob: number; count: number }>;
    sizeRatioProb: Map<string, number>;
    backSizeRatioProb: Map<string, number>;
  };
  insights: SixMethodInsight[];
}

export interface SixMethodCandidateScore {
  total: number;
  byMethod: Record<SixMethodId, number>;
  matchedTags: string[];
}

function getLowThreshold(game: GameType): { lowMax: number; backLowMax: number } {
  if (game === 'ssq') return { lowMax: 16, backLowMax: 8 };
  if (game === 'dlt') return { lowMax: 17, backLowMax: 6 };
  if (game === 'kl8') return { lowMax: 40, backLowMax: 0 };
  return { lowMax: 4, backLowMax: 0 }; // 0..4 low, 5..9 high
}

function normalizeScoreMap(raw: Map<number, number>): Map<number, number> {
  const vals = Array.from(raw.values());
  if (vals.length === 0) return new Map();
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const out = new Map<number, number>();
  if (max - min < 1e-9) {
    for (const k of raw.keys()) out.set(k, 50);
    return out;
  }
  for (const [k, v] of raw.entries()) {
    const norm = 15 + ((v - min) / (max - min)) * 85;
    out.set(k, Number(norm.toFixed(1)));
  }
  return out;
}

function topKeysFromMap(map: Map<number, number>, limit: number): number[] {
  return Array.from(map.entries())
    .sort((a, b) => b[1] - a[1] || a[0] - b[0])
    .slice(0, limit)
    .map(([k]) => k);
}

function getDrawMedian(nums: number[]): number {
  if (nums.length === 0) return 0;
  const s = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  if (s.length % 2 === 1) return s[mid];
  return (s[mid - 1] + s[mid]) / 2;
}

function getDigitSizePattern(digits: number[], lowMax = 4): string {
  return digits.map((d) => (d > lowMax ? '大' : '小')).join('');
}

function getSizeRatioKey(nums: number[], lowMax: number): string {
  const high = nums.filter((n) => n > lowMax).length;
  return `${high}大${nums.length - high}小`;
}

/** ① 周期法单池评分 */
function computeCyclePoolScores(
  chrono: DrawRecord[],
  minNum: number,
  maxNum: number,
  expectedPerDraw: number,
  extractor: (d: DrawRecord) => number[]
): { scores: Map<number, number>; dominantCycle: number; avgCycles: Map<number, number> } {
  const nDraws = chrono.length;
  const rangeSize = maxNum - minNum + 1;
  const theoCycle = Math.max(1.5, rangeSize / Math.max(1, expectedPerDraw));
  const raw = new Map<number, number>();
  const avgCycles = new Map<number, number>();
  let totalGapSum = 0;
  let totalGapCount = 0;

  for (let num = minNum; num <= maxNum; num++) {
    const hitIdx: number[] = [];
    for (let i = 0; i < nDraws; i++) {
      if (extractor(chrono[i]).includes(num)) hitIdx.push(i);
    }

    const gaps: number[] = [];
    for (let k = 1; k < hitIdx.length; k++) {
      const g = hitIdx[k] - hitIdx[k - 1];
      gaps.push(g);
      totalGapSum += g;
      totalGapCount++;
    }

    const curOmit = hitIdx.length > 0 ? nDraws - 1 - hitIdx[hitIdx.length - 1] : nDraws;
    const nextGap = curOmit + 1;

    const avgCycle =
      gaps.length > 0
        ? gaps.reduce((a, b) => a + b, 0) / gaps.length
        : theoCycle;
    avgCycles.set(num, Number(avgCycle.toFixed(1)));

    // Find mode cycle for this ball
    let modeCycle = avgCycle;
    if (gaps.length >= 2) {
      const freq = new Map<number, number>();
      for (const g of gaps) freq.set(g, (freq.get(g) ?? 0) + 1);
      const best = Array.from(freq.entries()).sort(
        (a, b) => b[1] - a[1] || Math.abs(a[0] - avgCycle) - Math.abs(b[0] - avgCycle)
      )[0];
      if (best) modeCycle = best[0];
    }

    // Cycle stability (lower variance => stronger periodicity)
    const variance =
      gaps.length >= 2
        ? gaps.reduce((acc, g) => acc + (g - avgCycle) ** 2, 0) / gaps.length
        : avgCycle * avgCycle;
    const std = Math.sqrt(variance);
    const stability = 1 / (1 + std / Math.max(1, avgCycle));

    // Match between current upcoming gap (curOmit + 1) and avgCycle / modeCycle
    const avgSigma = Math.max(1.2, avgCycle * 0.35);
    const avgMatch = Math.exp(-0.5 * ((nextGap - avgCycle) / avgSigma) ** 2);

    const modeSigma = Math.max(1.0, modeCycle * 0.28);
    const modeMatch = Math.exp(-0.5 * ((nextGap - modeCycle) / modeSigma) ** 2);

    // Direct empirical gap resonance: how often did this ball appear at nextGap ± 1?
    let exactHits = 0;
    for (const g of gaps) {
      if (g === nextGap) exactHits += 1;
      else if (Math.abs(g - nextGap) === 1) exactHits += 0.45;
    }
    const empResonance = gaps.length > 0 ? exactHits / gaps.length : 0.15;

    // Gentle overdue pressure when exceeding 1.1x average cycle (capped to avoid cold-only bias)
    const overdueRatio = nextGap / Math.max(1, avgCycle);
    const overdueBonus =
      overdueRatio >= 0.85 && overdueRatio <= 1.65
        ? 0.25 * (1 - Math.abs(overdueRatio - 1.15) / 0.8)
        : overdueRatio > 1.65
          ? 0.12
          : 0;

    const score =
      (0.38 * avgMatch + 0.27 * modeMatch + 0.23 * empResonance + overdueBonus) *
      (0.65 + 0.35 * stability);

    raw.set(num, score);
  }

  // Average appearance cycle across the 80-draw window
  const dominantCycle =
    totalGapCount > 0
      ? Number((totalGapSum / totalGapCount).toFixed(1))
      : Number(theoCycle.toFixed(1));

  return {
    scores: normalizeScoreMap(raw),
    dominantCycle,
    avgCycles,
  };
}

/** ② 距离法：数字彩分位步长/距离 */
function computeDigitPosDistanceScores(
  chrono: DrawRecord[],
  posIdx: number
): { scores: Map<number, number>; topAbsDist: number[] } {
  const absFreq = new Map<number, number>();
  const signedFreq = new Map<number, number>();
  const ringFreq = new Map<number, number>();

  for (let i = 1; i < chrono.length; i++) {
    const prev = chrono[i - 1].front[posIdx];
    const curr = chrono[i].front[posIdx];
    const delta = curr - prev;
    const absD = Math.abs(delta);
    const ringD = Math.min(absD, 10 - absD);
    absFreq.set(absD, (absFreq.get(absD) ?? 0) + 1);
    signedFreq.set(delta, (signedFreq.get(delta) ?? 0) + 1);
    ringFreq.set(ringD, (ringFreq.get(ringD) ?? 0) + 1);
  }

  const totalSteps = Math.max(1, chrono.length - 1);
  const lastDigit = chrono[chrono.length - 1]?.front[posIdx] ?? 5;
  const raw = new Map<number, number>();

  for (let d = 0; d <= 9; d++) {
    const delta = d - lastDigit;
    const absD = Math.abs(delta);
    const ringD = Math.min(absD, 10 - absD);
    const pAbs = ((absFreq.get(absD) ?? 0) + 0.4) / (totalSteps + 4);
    const pSigned = ((signedFreq.get(delta) ?? 0) + 0.25) / (totalSteps + 4.75);
    const pRing = ((ringFreq.get(ringD) ?? 0) + 0.5) / (totalSteps + 3);
    raw.set(d, 0.45 * pAbs + 0.35 * pSigned + 0.2 * pRing);
  }

  return {
    scores: normalizeScoreMap(raw),
    topAbsDist: topKeysFromMap(absFreq, 3),
  };
}

/** ② 距离法：乐透/快乐8 邻期最小距离 lift 评分 */
function computePoolDistanceScores(
  chrono: DrawRecord[],
  minNum: number,
  maxNum: number,
  extractor: (d: DrawRecord) => number[]
): { scores: Map<number, number>; topDistBucket: number } {
  const bucketHits = new Map<number, number>();
  const bucketCapacity = new Map<number, number>();

  const clampBucket = (dist: number) => Math.min(5, dist);

  for (let i = 1; i < chrono.length; i++) {
    const prev = extractor(chrono[i - 1]);
    const curr = extractor(chrono[i]);
    if (prev.length === 0 || curr.length === 0) continue;

    // Count how many candidate numbers in the entire pool lie at each min-distance from prev
    for (let n = minNum; n <= maxNum; n++) {
      let minD = Infinity;
      for (const p of prev) {
        const d = Math.abs(n - p);
        if (d < minD) minD = d;
      }
      const b = clampBucket(minD);
      bucketCapacity.set(b, (bucketCapacity.get(b) ?? 0) + 1);
    }

    for (const c of curr) {
      let minD = Infinity;
      for (const p of prev) {
        const d = Math.abs(c - p);
        if (d < minD) minD = d;
      }
      const b = clampBucket(minD);
      bucketHits.set(b, (bucketHits.get(b) ?? 0) + 1);
    }
  }

  const bucketRate = new Map<number, number>();
  for (let b = 0; b <= 5; b++) {
    const hits = bucketHits.get(b) ?? 0;
    const cap = bucketCapacity.get(b) ?? 1;
    bucketRate.set(b, (hits + 1) / (cap + 6));
  }

  const latest = extractor(chrono[chrono.length - 1]);
  const raw = new Map<number, number>();
  for (let n = minNum; n <= maxNum; n++) {
    let minD = Infinity;
    for (const p of latest) {
      const d = Math.abs(n - p);
      if (d < minD) minD = d;
    }
    const b = clampBucket(minD);
    raw.set(n, bucketRate.get(b) ?? 0.1);
  }

  const topDistBucket =
    Array.from(bucketRate.entries()).sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? 1;

  return {
    scores: normalizeScoreMap(raw),
    topDistBucket,
  };
}

/** ③ 数字状态转移：数字彩分位一阶马尔可夫转移 + 方向惯性 */
function computeDigitPosTransitionScores(
  chrono: DrawRecord[],
  posIdx: number
): Map<number, number> {
  const trans = Array.from({ length: 10 }, () => new Array<number>(10).fill(0));
  const rowTotals = new Array<number>(10).fill(0);
  // Direction transition: -1 (down), 0 (same), +1 (up) -> index 0,1,2
  const dirTrans = Array.from({ length: 3 }, () => [0, 0, 0]);

  const toDirIdx = (delta: number) => (delta < 0 ? 0 : delta === 0 ? 1 : 2);

  for (let i = 1; i < chrono.length; i++) {
    const a = chrono[i - 1].front[posIdx];
    const b = chrono[i].front[posIdx];
    trans[a][b]++;
    rowTotals[a]++;
    if (i >= 2) {
      const prevDir = toDirIdx(a - chrono[i - 2].front[posIdx]);
      const currDir = toDirIdx(b - a);
      dirTrans[prevDir][currDir]++;
    }
  }

  const last = chrono[chrono.length - 1]?.front[posIdx] ?? 5;
  const prev = chrono[chrono.length - 2]?.front[posIdx] ?? last;
  const lastDirIdx = toDirIdx(last - prev);
  const dirTotal = dirTrans[lastDirIdx].reduce((a, b) => a + b, 0);

  const raw = new Map<number, number>();
  for (let d = 0; d <= 9; d++) {
    const pMarkov = (trans[last][d] + 0.35) / (rowTotals[last] + 3.5);
    const nextDir = toDirIdx(d - last);
    const pDir = (dirTrans[lastDirIdx][nextDir] + 0.5) / (dirTotal + 1.5);
    raw.set(d, 0.72 * pMarkov + 0.28 * pDir);
  }
  return normalizeScoreMap(raw);
}

/** ③ 数字状态转移：乐透/快乐8 条件跟随矩阵 + 遗漏状态转移率 */
function computePoolTransitionScores(
  chrono: DrawRecord[],
  minNum: number,
  maxNum: number,
  extractor: (d: DrawRecord) => number[]
): Map<number, number> {
  const rangeSize = maxNum - minNum + 1;
  const appearCount = new Array<number>(maxNum + 1).fill(0);
  const follow = Array.from({ length: maxNum + 1 }, () => new Float32Array(maxNum + 1));

  // Omission state buckets: 0 (just hit), 1 (1..2), 2 (3..5), 3 (6+)
  const stateBucket = (omit: number) => (omit === 0 ? 0 : omit <= 2 ? 1 : omit <= 5 ? 2 : 3);
  const stateHits = [0, 0, 0, 0];
  const stateTotal = [0, 0, 0, 0];
  const curOmit = new Array<number>(maxNum + 1).fill(2);

  for (let i = 0; i < chrono.length; i++) {
    const curr = extractor(chrono[i]);
    const currSet = new Set(curr);

    if (i > 0) {
      const prev = extractor(chrono[i - 1]);
      for (const a of prev) {
        appearCount[a]++;
        for (const b of curr) {
          follow[a][b]++;
        }
      }
      for (let n = minNum; n <= maxNum; n++) {
        const sb = stateBucket(curOmit[n]);
        stateTotal[sb]++;
        if (currSet.has(n)) stateHits[sb]++;
      }
    }

    for (let n = minNum; n <= maxNum; n++) {
      curOmit[n] = currSet.has(n) ? 0 : curOmit[n] + 1;
    }
  }

  const latest = extractor(chrono[chrono.length - 1]);
  const alpha = 0.25;
  const beta = alpha * rangeSize;
  const raw = new Map<number, number>();

  for (let n = minNum; n <= maxNum; n++) {
    let followSum = 0;
    for (const a of latest) {
      followSum += (follow[a][n] + alpha) / (appearCount[a] + beta);
    }
    const followProb = latest.length > 0 ? followSum / latest.length : 1 / rangeSize;

    const sb = stateBucket(curOmit[n]);
    const stateProb = (stateHits[sb] + 1) / (stateTotal[sb] + 4);

    raw.set(n, 0.68 * followProb + 0.32 * stateProb);
  }
  return normalizeScoreMap(raw);
}

/**
 * Core 80-Draw Six-Method Analysis Engine.
 * Strictly operates on the most recent `windowSize` (default 80) draws from `drawsNewestFirst`.
 */
export function analyzeSixMethods(
  game: GameType,
  drawsNewestFirst: DrawRecord[],
  options: {
    windowSize?: number;
    enabledMethods?: SixMethodId[];
  } = {}
): SixMethodModel {
  const cfg = GAME_CONFIGS[game];
  const windowSize = options.windowSize ?? SIX_METHOD_WINDOW;
  const enabledMethods =
    options.enabledMethods && options.enabledMethods.length > 0
      ? options.enabledMethods
      : ALL_SIX_METHODS;

  const sliced = drawsNewestFirst.slice(0, windowSize);
  const chrono = [...sliced].reverse(); // oldest -> newest
  const latestDraw = chrono[chrono.length - 1] ?? null;
  const { lowMax, backLowMax } = getLowThreshold(game);

  // Initialize empty score maps
  const makeEmptyRecord = (): Record<SixMethodId, Map<number, number>> => ({
    cycle: new Map(),
    distance: new Map(),
    transition: new Map(),
    median: new Map(),
    diff: new Map(),
    sizePattern: new Map(),
  });

  const frontScores = makeEmptyRecord();
  const backScores = makeEmptyRecord();
  const positionScores: Array<Record<SixMethodId, Map<number, number>>> =
    cfg.category === 'digits'
      ? Array.from({ length: cfg.frontPick }, () => makeEmptyRecord())
      : [];

  // Guard for empty data
  if (chrono.length === 0) {
    return {
      game,
      windowSize,
      actualDraws: 0,
      latestDraw: null,
      enabledMethods,
      frontScores,
      backScores,
      positionScores,
      compositeFront: new Map(),
      compositeBack: new Map(),
      compositePositions: [],
      profile: {
        lowMax,
        backLowMax,
        dominantCycle: 5,
        topSpans: [],
        spanProb: new Map(),
        topAdjDiffs: [],
        adjDiffProb: new Map(),
        posDiffProbs: [],
        medianMean: 0,
        medianStd: 1,
        medianTarget: 0,
        medianTopValues: [],
        medianProb: new Map(),
        avgIntraSpacing: 1,
        stdIntraSpacing: 1,
        topSizePatterns: [],
        sizePatternProb: new Map(),
        topSizeRatios: [],
        sizeRatioProb: new Map(),
        backSizeRatioProb: new Map(),
      },
      insights: [],
    };
  }

  // ==================== ① 周期法 (Cycle) ====================
  const frontCycle = computeCyclePoolScores(
    chrono,
    cfg.frontMin,
    cfg.frontMax,
    cfg.frontPick,
    (d) => d.front
  );
  frontScores.cycle = frontCycle.scores;

  if (cfg.backMax > 0) {
    backScores.cycle = computeCyclePoolScores(
      chrono,
      1,
      cfg.backMax,
      cfg.backPick,
      (d) => d.back
    ).scores;
  }

  let posAvgCycle = frontCycle.dominantCycle;
  if (cfg.category === 'digits') {
    let posCycleSum = 0;
    for (let p = 0; p < cfg.frontPick; p++) {
      const pRes = computeCyclePoolScores(chrono, 0, 9, 1, (d) => [d.front[p]]);
      positionScores[p].cycle = pRes.scores;
      posCycleSum += pRes.dominantCycle;
    }
    posAvgCycle = Number((posCycleSum / cfg.frontPick).toFixed(1));
  }

  // ==================== ② 距离法 (Distance) ====================
  let distanceHeadline = '';
  let distanceDetail = '';
  let avgIntraSpacing = 0;
  let stdIntraSpacing = 1;
  const intraSpacings: number[] = [];

  for (const d of chrono) {
    const s = [...d.front].sort((a, b) => a - b);
    if (s.length >= 2) {
      let sumGap = 0;
      for (let k = 1; k < s.length; k++) sumGap += s[k] - s[k - 1];
      intraSpacings.push(sumGap / (s.length - 1));
    }
  }
  if (intraSpacings.length > 0) {
    avgIntraSpacing = intraSpacings.reduce((a, b) => a + b, 0) / intraSpacings.length;
    const v =
      intraSpacings.reduce((acc, x) => acc + (x - avgIntraSpacing) ** 2, 0) /
      intraSpacings.length;
    stdIntraSpacing = Math.max(0.5, Math.sqrt(v));
  }

  if (cfg.category === 'digits') {
    const posTopDists: string[] = [];
    const aggDist = new Map<number, number>();
    for (let d = 0; d <= 9; d++) aggDist.set(d, 0);

    for (let p = 0; p < cfg.frontPick; p++) {
      const res = computeDigitPosDistanceScores(chrono, p);
      positionScores[p].distance = res.scores;
      for (const [digit, sc] of res.scores.entries()) {
        aggDist.set(digit, (aggDist.get(digit) ?? 0) + sc / cfg.frontPick);
      }
      posTopDists.push(`${cfg.positionLabels?.[p]?.[0] ?? p + 1}±${res.topAbsDist[0] ?? 1}`);
    }
    frontScores.distance = normalizeScoreMap(aggDist);
    distanceHeadline = `高频位距：${posTopDists.join(' / ')}`;
    distanceDetail = `基于近 ${chrono.length} 期分位邻期步长与环距统计，从上期「${latestDraw?.front.join('-')}」推演下期高频跳跃落点。`;
  } else {
    const fDist = computePoolDistanceScores(chrono, cfg.frontMin, cfg.frontMax, (d) => d.front);
    frontScores.distance = fDist.scores;
    if (cfg.backMax > 0) {
      backScores.distance = computePoolDistanceScores(chrono, 1, cfg.backMax, (d) => d.back).scores;
    }
    const distName =
      fDist.topDistBucket === 0
        ? '重号 (距0)'
        : fDist.topDistBucket === 1
          ? '斜连邻号 (距1)'
          : fDist.topDistBucket === 2
            ? '隔邻号 (距2)'
            : `跳距 ${fDist.topDistBucket}+`;
    distanceHeadline = `优势邻距：${distName} · 均球距 ${avgIntraSpacing.toFixed(1)}`;
    distanceDetail = `结合近 ${chrono.length} 期新号到上期最近球的距离提升度（重/邻/隔距）及期内置球间距均值。`;
  }

  // ==================== ③ 数字状态转移 (Markov Transition) ====================
  if (cfg.category === 'digits') {
    const aggTrans = new Map<number, number>();
    for (let d = 0; d <= 9; d++) aggTrans.set(d, 0);
    for (let p = 0; p < cfg.frontPick; p++) {
      const pTrans = computeDigitPosTransitionScores(chrono, p);
      positionScores[p].transition = pTrans;
      for (const [digit, sc] of pTrans.entries()) {
        aggTrans.set(digit, (aggTrans.get(digit) ?? 0) + sc / cfg.frontPick);
      }
    }
    frontScores.transition = normalizeScoreMap(aggTrans);
  } else {
    frontScores.transition = computePoolTransitionScores(
      chrono,
      cfg.frontMin,
      cfg.frontMax,
      (d) => d.front
    );
    if (cfg.backMax > 0) {
      backScores.transition = computePoolTransitionScores(
        chrono,
        1,
        cfg.backMax,
        (d) => d.back
      );
    }
  }

  // ==================== ④ 中间的数值 (Median Corridor) ====================
  const medians = chrono.map((d) => getDrawMedian(d.front));
  const medianMean = medians.reduce((a, b) => a + b, 0) / medians.length;
  const medianVar =
    medians.reduce((acc, m) => acc + (m - medianMean) ** 2, 0) / medians.length;
  const medianStd = Math.max(0.8, Math.sqrt(medianVar));

  // Quantize median to integer key (rounded) for histogram + 1-step transition
  const medianFreq = new Map<number, number>();
  const medianTrans = new Map<number, Map<number, number>>();
  for (let i = 0; i < medians.length; i++) {
    const mk = Math.round(medians[i]);
    medianFreq.set(mk, (medianFreq.get(mk) ?? 0) + 1);
    if (i > 0) {
      const prevMk = Math.round(medians[i - 1]);
      const inner = medianTrans.get(prevMk) ?? new Map<number, number>();
      inner.set(mk, (inner.get(mk) ?? 0) + 1);
      medianTrans.set(prevMk, inner);
    }
  }

  const medianProb = new Map<number, number>();
  const lastMedKey = Math.round(medians[medians.length - 1]);
  const lastMedTrans = medianTrans.get(lastMedKey);
  const lastMedTransTotal = lastMedTrans
    ? Array.from(lastMedTrans.values()).reduce((a, b) => a + b, 0)
    : 0;

  for (const [mk, cnt] of medianFreq.entries()) {
    const baseP = cnt / medians.length;
    const transP =
      lastMedTrans && lastMedTransTotal >= 3
        ? (lastMedTrans.get(mk) ?? 0) / lastMedTransTotal
        : baseP;
    medianProb.set(mk, 0.65 * baseP + 0.35 * transP);
  }

  const medianTopValues = topKeysFromMap(medianProb, 3);
  const medianTarget =
    medianTopValues.length > 0
      ? Number(
          (
            medianTopValues.reduce((a, b) => a + b, 0) / medianTopValues.length * 0.5 +
            medianMean * 0.5
          ).toFixed(1)
        )
      : Number(medianMean.toFixed(1));

  // Ball-level score for Median method:
  // Numbers near the median anchor + balanced left/right wing get highest structural support
  const frontMedianRaw = new Map<number, number>();
  const wingOffset =
    cfg.category === 'digits'
      ? 2.2
      : cfg.category === 'keno'
        ? 18
        : (cfg.frontMax - cfg.frontMin) * 0.24;

  for (let n = cfg.frontMin; n <= cfg.frontMax; n++) {
    const centerAffinity = Math.exp(-0.5 * ((n - medianTarget) / Math.max(1.5, medianStd * 1.4)) ** 2);
    const leftWing = Math.exp(
      -0.5 * ((n - (medianTarget - wingOffset)) / Math.max(1.5, wingOffset * 0.55)) ** 2
    );
    const rightWing = Math.exp(
      -0.5 * ((n - (medianTarget + wingOffset)) / Math.max(1.5, wingOffset * 0.55)) ** 2
    );
    frontMedianRaw.set(n, 0.58 * centerAffinity + 0.21 * leftWing + 0.21 * rightWing);
  }
  frontScores.median = normalizeScoreMap(frontMedianRaw);

  if (cfg.category === 'digits') {
    for (let p = 0; p < cfg.frontPick; p++) {
      // Position-specific median of digit values across the 80 draws
      const posVals = chrono.map((d) => d.front[p]).sort((a, b) => a - b);
      const posMed = posVals[Math.floor(posVals.length / 2)];
      const raw = new Map<number, number>();
      for (let d = 0; d <= 9; d++) {
        const nearPosMed = Math.exp(-0.5 * ((d - posMed) / 2.2) ** 2);
        const nearGlobalMed = Math.exp(-0.5 * ((d - medianTarget) / 2.4) ** 2);
        raw.set(d, 0.55 * nearPosMed + 0.45 * nearGlobalMed);
      }
      positionScores[p].median = normalizeScoreMap(raw);
    }
  }

  if (cfg.backMax > 0) {
    const backMeds = chrono.map((d) => getDrawMedian(d.back));
    const bMean = backMeds.reduce((a, b) => a + b, 0) / backMeds.length;
    const rawB = new Map<number, number>();
    for (let b = 1; b <= cfg.backMax; b++) {
      rawB.set(b, Math.exp(-0.5 * ((b - bMean) / Math.max(1.8, cfg.backMax * 0.28)) ** 2));
    }
    backScores.median = normalizeScoreMap(rawB);
  }

  // ==================== ⑤ 数差法 (Differences: Span + Adj Diff + Inter-Draw Diff) ====================
  const spanFreq = new Map<number, number>();
  const adjDiffFreq = new Map<number, number>();
  const interDiffFreq = new Map<number, number>();
  const posDiffFreqs: Array<Map<number, number>> =
    cfg.category === 'digits'
      ? Array.from({ length: Math.max(1, cfg.frontPick - 1) }, () => new Map<number, number>())
      : [];

  let totalAdjDiffs = 0;
  let totalInterDiffs = 0;

  for (let i = 0; i < chrono.length; i++) {
    const d = chrono[i];
    const s = [...d.front].sort((a, b) => a - b);
    const span = s[s.length - 1] - s[0];
    spanFreq.set(span, (spanFreq.get(span) ?? 0) + 1);

    for (let k = 1; k < s.length; k++) {
      const df = s[k] - s[k - 1];
      adjDiffFreq.set(df, (adjDiffFreq.get(df) ?? 0) + 1);
      totalAdjDiffs++;
    }

    if (cfg.category === 'digits') {
      for (let p = 0; p < cfg.frontPick - 1; p++) {
        const pd = Math.abs(d.front[p] - d.front[p + 1]);
        posDiffFreqs[p].set(pd, (posDiffFreqs[p].get(pd) ?? 0) + 1);
      }
    }

    if (i > 0) {
      const prevS = [...chrono[i - 1].front].sort((a, b) => a - b);
      const len = Math.min(s.length, prevS.length);
      for (let k = 0; k < len; k++) {
        const idf = Math.abs(s[k] - prevS[k]);
        interDiffFreq.set(idf, (interDiffFreq.get(idf) ?? 0) + 1);
        totalInterDiffs++;
      }
    }
  }

  const spanProb = new Map<number, number>();
  for (const [sp, cnt] of spanFreq.entries()) spanProb.set(sp, cnt / chrono.length);
  const topSpans = topKeysFromMap(spanProb, 3);

  const adjDiffProb = new Map<number, number>();
  for (const [df, cnt] of adjDiffFreq.entries()) {
    adjDiffProb.set(df, cnt / Math.max(1, totalAdjDiffs));
  }
  const topAdjDiffs = topKeysFromMap(adjDiffProb, 3);

  const posDiffProbs = posDiffFreqs.map((m) => {
    const pm = new Map<number, number>();
    for (const [k, v] of m.entries()) pm.set(k, v / chrono.length);
    return pm;
  });

  // Ball-level diff scores: numbers forming top inter-draw diffs against latest draw
  const latestSorted = [...(latestDraw?.front ?? [])].sort((a, b) => a - b);
  const frontDiffRaw = new Map<number, number>();
  for (let n = cfg.frontMin; n <= cfg.frontMax; n++) {
    let sc = 0;
    for (const prevVal of latestSorted) {
      const diff = Math.abs(n - prevVal);
      sc += (interDiffFreq.get(diff) ?? 0) / Math.max(1, totalInterDiffs);
      sc += 0.5 * ((adjDiffFreq.get(diff) ?? 0) / Math.max(1, totalAdjDiffs));
    }
    frontDiffRaw.set(n, sc / Math.max(1, latestSorted.length));
  }
  frontScores.diff = normalizeScoreMap(frontDiffRaw);

  if (cfg.category === 'digits') {
    for (let p = 0; p < cfg.frontPick; p++) {
      // Position-level inter-draw diff distribution + neighbor position diff alignment
      const posInter = new Map<number, number>();
      for (let i = 1; i < chrono.length; i++) {
        const idf = Math.abs(chrono[i].front[p] - chrono[i - 1].front[p]);
        posInter.set(idf, (posInter.get(idf) ?? 0) + 1);
      }
      const prevVal = latestDraw?.front[p] ?? 5;
      const rawP = new Map<number, number>();
      for (let d = 0; d <= 9; d++) {
        const idf = Math.abs(d - prevVal);
        const pInter = ((posInter.get(idf) ?? 0) + 0.3) / (chrono.length + 2.5);
        // Check compatibility with top spans when paired with latest neighbor digits
        let spanSupport = 0;
        for (const sp of topSpans) {
          if (d + sp <= 9 || d - sp >= 0) spanSupport += 0.25;
        }
        rawP.set(d, pInter + 0.15 * spanSupport);
      }
      positionScores[p].diff = normalizeScoreMap(rawP);
    }
  }

  if (cfg.backMax > 0) {
    const backInter = new Map<number, number>();
    for (let i = 1; i < chrono.length; i++) {
      const len = Math.min(chrono[i].back.length, chrono[i - 1].back.length);
      for (let k = 0; k < len; k++) {
        const df = Math.abs(chrono[i].back[k] - chrono[i - 1].back[k]);
        backInter.set(df, (backInter.get(df) ?? 0) + 1);
      }
    }
    const lastB = latestDraw?.back ?? [1];
    const rawB = new Map<number, number>();
    for (let b = 1; b <= cfg.backMax; b++) {
      let sc = 0;
      for (const lb of lastB) {
        sc += ((backInter.get(Math.abs(b - lb)) ?? 0) + 0.3) / (chrono.length + 3);
      }
      rawB.set(b, sc / lastB.length);
    }
    backScores.diff = normalizeScoreMap(rawB);
  }

  // ==================== ⑥ 大小号排列法 (Size Pattern Arrangement) ====================
  const sizePatternFreq = new Map<string, number>();
  const sizePatternTrans = new Map<string, Map<string, number>>();
  const sizeRatioFreq = new Map<string, number>();
  const sizeRatioTrans = new Map<string, Map<string, number>>();
  const backRatioFreq = new Map<string, number>();

  for (let i = 0; i < chrono.length; i++) {
    const d = chrono[i];
    const rKey = getSizeRatioKey(d.front, lowMax);
    sizeRatioFreq.set(rKey, (sizeRatioFreq.get(rKey) ?? 0) + 1);
    if (i > 0) {
      const prevR = getSizeRatioKey(chrono[i - 1].front, lowMax);
      const inner = sizeRatioTrans.get(prevR) ?? new Map<string, number>();
      inner.set(rKey, (inner.get(rKey) ?? 0) + 1);
      sizeRatioTrans.set(prevR, inner);
    }

    if (cfg.category === 'digits') {
      const pKey = getDigitSizePattern(d.front, lowMax);
      sizePatternFreq.set(pKey, (sizePatternFreq.get(pKey) ?? 0) + 1);
      if (i > 0) {
        const prevP = getDigitSizePattern(chrono[i - 1].front, lowMax);
        const inner = sizePatternTrans.get(prevP) ?? new Map<string, number>();
        inner.set(pKey, (inner.get(pKey) ?? 0) + 1);
        sizePatternTrans.set(prevP, inner);
      }
    }

    if (cfg.backMax > 0 && d.back.length > 0) {
      const brKey = getSizeRatioKey(d.back, backLowMax);
      backRatioFreq.set(brKey, (backRatioFreq.get(brKey) ?? 0) + 1);
    }
  }

  const sizePatternProb = new Map<string, number>();
  const lastDigitPat =
    cfg.category === 'digits' && latestDraw
      ? getDigitSizePattern(latestDraw.front, lowMax)
      : '';
  const lastPatTrans = sizePatternTrans.get(lastDigitPat);
  const lastPatTransTot = lastPatTrans
    ? Array.from(lastPatTrans.values()).reduce((a, b) => a + b, 0)
    : 0;

  for (const [pat, cnt] of sizePatternFreq.entries()) {
    const baseP = cnt / chrono.length;
    const transP =
      lastPatTrans && lastPatTransTot >= 3
        ? (lastPatTrans.get(pat) ?? 0) / lastPatTransTot
        : baseP;
    sizePatternProb.set(pat, 0.52 * baseP + 0.48 * transP);
  }
  const topSizePatterns = Array.from(sizePatternProb.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([pattern, prob]) => ({
      pattern,
      prob: Number(prob.toFixed(3)),
      count: sizePatternFreq.get(pattern) ?? 0,
    }));

  const sizeRatioProb = new Map<string, number>();
  const lastRatio = latestDraw ? getSizeRatioKey(latestDraw.front, lowMax) : '';
  const lastRatioTrans = sizeRatioTrans.get(lastRatio);
  const lastRatioTransTot = lastRatioTrans
    ? Array.from(lastRatioTrans.values()).reduce((a, b) => a + b, 0)
    : 0;

  for (const [rk, cnt] of sizeRatioFreq.entries()) {
    const baseP = cnt / chrono.length;
    const transP =
      lastRatioTrans && lastRatioTransTot >= 3
        ? (lastRatioTrans.get(rk) ?? 0) / lastRatioTransTot
        : baseP;
    sizeRatioProb.set(rk, 0.55 * baseP + 0.45 * transP);
  }
  const topSizeRatios = Array.from(sizeRatioProb.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([ratio, prob]) => ({
      ratio,
      prob: Number(prob.toFixed(3)),
      count: sizeRatioFreq.get(ratio) ?? 0,
    }));

  const backSizeRatioProb = new Map<string, number>();
  for (const [rk, cnt] of backRatioFreq.entries()) {
    backSizeRatioProb.set(rk, cnt / chrono.length);
  }

  // Ball-level Size Pattern scores
  if (cfg.category === 'digits') {
    const aggSize = new Map<number, number>();
    for (let d = 0; d <= 9; d++) aggSize.set(d, 0);

    for (let p = 0; p < cfg.frontPick; p++) {
      // Conditional probability P(Big at pos p | prevBig at pos p) blended with top pattern bias
      let bigCnt = 0;
      let condBigHits = 0;
      let condTotal = 0;
      const lastIsBig = (latestDraw?.front[p] ?? 0) > lowMax;

      for (let i = 0; i < chrono.length; i++) {
        const isBig = chrono[i].front[p] > lowMax;
        if (isBig) bigCnt++;
        if (i > 0) {
          const prevBig = chrono[i - 1].front[p] > lowMax;
          if (prevBig === lastIsBig) {
            condTotal++;
            if (isBig) condBigHits++;
          }
        }
      }
      const pBigBase = bigCnt / chrono.length;
      const pBigCond = condTotal >= 4 ? condBigHits / condTotal : pBigBase;
      // Also incorporate top predicted full-draw arrangement character at position p
      let pBigFromPat = 0.5;
      if (topSizePatterns.length > 0) {
        let wSum = 0;
        let bigW = 0;
        for (const tp of topSizePatterns.slice(0, 3)) {
          wSum += tp.prob;
          if (tp.pattern[p] === '大') bigW += tp.prob;
        }
        if (wSum > 0) pBigFromPat = bigW / wSum;
      }
      const pBig = 0.35 * pBigBase + 0.35 * pBigCond + 0.3 * pBigFromPat;

      // Within the big/small half, lightly differentiate by recent 80-draw frequency
      const digitFreq = new Array<number>(10).fill(0);
      for (const dr of chrono) digitFreq[dr.front[p]]++;

      const rawP = new Map<number, number>();
      for (let d = 0; d <= 9; d++) {
        const sideProb = d > lowMax ? pBig : 1 - pBig;
        const innerFreq = (digitFreq[d] + 1) / (chrono.length + 10);
        rawP.set(d, sideProb * 0.78 + innerFreq * 2.2);
      }
      positionScores[p].sizePattern = normalizeScoreMap(rawP);
      for (const [digit, sc] of positionScores[p].sizePattern.entries()) {
        aggSize.set(digit, (aggSize.get(digit) ?? 0) + sc / cfg.frontPick);
      }
    }
    frontScores.sizePattern = normalizeScoreMap(aggSize);
  } else {
    // Lotto & KL8: expected proportion of High numbers from top predicted size ratios
    let expectedHighShare = 0.5;
    if (topSizeRatios.length > 0) {
      let wTot = 0;
      let hSum = 0;
      for (const tr of topSizeRatios.slice(0, 3)) {
        const m = tr.ratio.match(/^(\d+)大(\d+)小$/);
        if (!m) continue;
        const hi = Number(m[1]);
        const lo = Number(m[2]);
        wTot += tr.prob;
        hSum += tr.prob * (hi / Math.max(1, hi + lo));
      }
      if (wTot > 0) expectedHighShare = hSum / wTot;
    }

    // Also compute per-ball recent 80-draw appearance rate within its size half
    const ballFreq = new Map<number, number>();
    for (const dr of chrono) {
      for (const n of dr.front) ballFreq.set(n, (ballFreq.get(n) ?? 0) + 1);
    }
    const rawF = new Map<number, number>();
    for (let n = cfg.frontMin; n <= cfg.frontMax; n++) {
      const sideBias = n > lowMax ? expectedHighShare : 1 - expectedHighShare;
      const freqBias = ((ballFreq.get(n) ?? 0) + 1) / (chrono.length + 10);
      rawF.set(n, sideBias * 0.7 + freqBias * 1.4);
    }
    frontScores.sizePattern = normalizeScoreMap(rawF);

    if (cfg.backMax > 0) {
      let bigBack = 0;
      let totalBack = 0;
      const bFreq = new Map<number, number>();
      for (const dr of chrono) {
        for (const b of dr.back) {
          totalBack++;
          if (b > backLowMax) bigBack++;
          bFreq.set(b, (bFreq.get(b) ?? 0) + 1);
        }
      }
      const pBigB = totalBack > 0 ? bigBack / totalBack : 0.5;
      const rawB = new Map<number, number>();
      for (let b = 1; b <= cfg.backMax; b++) {
        const sideB = b > backLowMax ? pBigB : 1 - pBigB;
        const fB = ((bFreq.get(b) ?? 0) + 1) / (chrono.length + 6);
        rawB.set(b, sideB * 0.72 + fB * 1.2);
      }
      backScores.sizePattern = normalizeScoreMap(rawB);
    }
  }

  // ==================== Composite Fusion Scores (using enabledMethods) ====================
  const fuseMap = (rec: Record<SixMethodId, Map<number, number>>): Map<number, number> => {
    const out = new Map<number, number>();
    const firstMap = rec[enabledMethods[0]] ?? rec.cycle;
    for (const k of firstMap.keys()) {
      let sum = 0;
      for (const m of enabledMethods) {
        sum += rec[m].get(k) ?? 50;
      }
      out.set(k, Number((sum / enabledMethods.length).toFixed(1)));
    }
    return out;
  };

  const compositeFront = fuseMap(frontScores);
  const compositeBack = cfg.backMax > 0 ? fuseMap(backScores) : new Map<number, number>();
  const compositePositions =
    cfg.category === 'digits' ? positionScores.map((ps) => fuseMap(ps)) : [];

  // ==================== Build Transparent 80-Draw Insights ====================
  const fmtNums = (nums: number[]) =>
    nums.map((n) => formatBallNumber(game, n)).join('、');

  const topCycleNums = topKeysFromMap(frontScores.cycle, cfg.category === 'digits' ? 4 : 6);
  const topDistNums = topKeysFromMap(frontScores.distance, cfg.category === 'digits' ? 4 : 6);
  const topTransNums = topKeysFromMap(frontScores.transition, cfg.category === 'digits' ? 4 : 6);
  const topDiffNums = topKeysFromMap(frontScores.diff, cfg.category === 'digits' ? 4 : 6);

  const insights: SixMethodInsight[] = [
    {
      id: 'cycle',
      name: '① 周期法',
      shortName: '周期',
      headline:
        cfg.category === 'digits'
          ? `近${chrono.length}期平均回归周期：分位 ${posAvgCycle} 期 · 综合 ${frontCycle.dominantCycle} 期`
          : `近${chrono.length}期平均回归周期：约 ${frontCycle.dominantCycle} 期`,
      detail: `追踪每个号码近 ${chrono.length} 期出号间隔均值与稳定性，聚焦当前遗漏步入周期回归窗口的号码。`,
      topFocusText:
        cfg.category === 'digits'
          ? cfg.positionLabels!
              .map((lbl, idx) => `${lbl[0]}:${topKeysFromMap(positionScores[idx].cycle, 2).join('')}`)
              .join(' · ')
          : `周期焦点：${fmtNums(topCycleNums)}`,
      confidenceTag: '周期回补',
    },
    {
      id: 'distance',
      name: '② 距离法',
      shortName: '距离',
      headline: distanceHeadline,
      detail: distanceDetail,
      topFocusText:
        cfg.category === 'digits'
          ? cfg.positionLabels!
              .map((lbl, idx) => `${lbl[0]}:${topKeysFromMap(positionScores[idx].distance, 2).join('')}`)
              .join(' · ')
          : `距离焦点：${fmtNums(topDistNums)}`,
      confidenceTag: '步长落点',
    },
    {
      id: 'transition',
      name: '③ 数字状态转移',
      shortName: '状态转移',
      headline:
        cfg.category === 'digits'
          ? `上期 ${latestDraw?.front.join('-')} 触发马尔可夫转移链`
          : `上期 ${latestDraw?.front.slice(0, 5).map(pad2).join(' ')}${cfg.category === 'keno' ? '…' : ''} 条件跟随矩阵`,
      detail: `统计近 ${chrono.length} 期上期号到下期号的条件转移概率，叠加冷/温/热状态切换率推演下一期高频跟随号。`,
      topFocusText:
        cfg.category === 'digits'
          ? cfg.positionLabels!
              .map((lbl, idx) => `${lbl[0]}:${topKeysFromMap(positionScores[idx].transition, 2).join('')}`)
              .join(' · ')
          : `转移焦点：${fmtNums(topTransNums)}`,
      confidenceTag: '马尔可夫链',
    },
    {
      id: 'median',
      name: '④ 中间的数值',
      shortName: '中间数值',
      headline: `核心中位锚点：${medianTarget}（均值 ${medianMean.toFixed(1)} ± ${medianStd.toFixed(1)}）`,
      detail: `近 ${chrono.length} 期排序中位数最常落在 ${medianTopValues.join(' / ')}，据此约束组合重心与左右对称翼。`,
      topFocusText: `主中位值：${medianTopValues.join('、')}`,
      confidenceTag: '中位锚定',
    },
    {
      id: 'diff',
      name: '⑤ 数差法',
      shortName: '数差',
      headline: `高频跨度 ${topSpans.join('/')} · 高频邻差 ${topAdjDiffs.join('/')}`,
      detail: `同时捕捉近 ${chrono.length} 期首尾跨度、排序相邻数差及期际差值模板，剔除罕见极端差值结构。`,
      topFocusText:
        cfg.category === 'digits'
          ? `跨度焦点：${topSpans.join('、')} · 差值强号 ${fmtNums(topDiffNums)}`
          : `主跨度 ${topSpans.join('/')} · 强号 ${fmtNums(topDiffNums)}`,
      confidenceTag: '跨度邻差',
    },
    {
      id: 'sizePattern',
      name: '⑥ 大小号排列',
      shortName: '大小排列',
      headline:
        cfg.category === 'digits'
          ? `上期「${lastDigitPat}」→ 优势排列：${topSizePatterns
              .slice(0, 2)
              .map((p) => p.pattern)
              .join(' / ')}`
          : `上期「${lastRatio}」→ 优势大小比：${topSizeRatios
              .slice(0, 2)
              .map((r) => r.ratio)
              .join(' / ')}`,
      detail:
        cfg.category === 'digits'
          ? `以 0~4 为小、5~9 为大，结合近 ${chrono.length} 期精确分位大小排列频次与次期转移规律锁定高低位。`
          : `以 01~${pad2(lowMax)} 为小、${pad2(lowMax + 1)}~${pad2(cfg.frontMax)} 为大，追踪近 ${chrono.length} 期大小比及转移趋势。`,
      topFocusText:
        cfg.category === 'digits'
          ? topSizePatterns
              .slice(0, 3)
              .map((p) => `${p.pattern}(${Math.round(p.prob * 100)}%)`)
              .join(' · ')
          : topSizeRatios
              .slice(0, 3)
              .map((r) => `${r.ratio}(${Math.round(r.prob * 100)}%)`)
              .join(' · '),
      confidenceTag: '大小形态',
    },
  ];

  return {
    game,
    windowSize,
    actualDraws: chrono.length,
    latestDraw,
    enabledMethods,
    frontScores,
    backScores,
    positionScores,
    compositeFront,
    compositeBack,
    compositePositions,
    profile: {
      lowMax,
      backLowMax,
      dominantCycle: frontCycle.dominantCycle,
      topSpans,
      spanProb,
      topAdjDiffs,
      adjDiffProb,
      posDiffProbs,
      medianMean: Number(medianMean.toFixed(1)),
      medianStd: Number(medianStd.toFixed(1)),
      medianTarget,
      medianTopValues,
      medianProb,
      avgIntraSpacing: Number(avgIntraSpacing.toFixed(2)),
      stdIntraSpacing: Number(stdIntraSpacing.toFixed(2)),
      topSizePatterns,
      sizePatternProb,
      topSizeRatios,
      sizeRatioProb,
      backSizeRatioProb,
    },
    insights,
  };
}

/**
 * Scores any candidate ticket against all 6 methods learned from the recent 80 draws.
 * Combines ball-level signals with full-combination structural laws (median, diff, sizePattern, spacing).
 */
export function scoreCandidateBySixMethods(
  game: GameType,
  candidate: {
    front: number[];
    back: number[];
    danFront?: number[];
    danBack?: number[];
    positions?: number[][];
    digitMode?: DigitPlayMode;
  },
  model: SixMethodModel,
  strategy: PickerStrategy
): SixMethodCandidateScore {
  const cfg = GAME_CONFIGS[game];
  const isDigits = cfg.category === 'digits';
  const isDirectDigits = isDigits && (candidate.digitMode ?? 'direct') === 'direct';

  const allFront = Array.from(
    new Set([...(candidate.danFront ?? []), ...candidate.front])
  );
  const allBack = Array.from(
    new Set([...(candidate.danBack ?? []), ...candidate.back])
  );
  const evalDigits =
    isDirectDigits && candidate.positions && candidate.positions.length === cfg.frontPick
      ? candidate.positions.map((p) => p[0] ?? 0)
      : candidate.front;

  const avgBallScore = (method: SixMethodId): number => {
    if (isDirectDigits && model.positionScores.length === cfg.frontPick) {
      let sum = 0;
      let cnt = 0;
      const posArr = candidate.positions ?? evalDigits.map((d) => [d]);
      for (let p = 0; p < cfg.frontPick; p++) {
        for (const d of posArr[p] ?? []) {
          sum += model.positionScores[p][method].get(d) ?? 50;
          cnt++;
        }
      }
      return cnt > 0 ? sum / cnt : 50;
    }

    let fSum = 0;
    for (const n of allFront) fSum += model.frontScores[method].get(n) ?? 50;
    const fAvg = allFront.length > 0 ? fSum / allFront.length : 50;

    if (cfg.backMax > 0 && allBack.length > 0) {
      let bSum = 0;
      for (const b of allBack) bSum += model.backScores[method].get(b) ?? 50;
      const bAvg = bSum / allBack.length;
      return fAvg * 0.78 + bAvg * 0.22;
    }
    return fAvg;
  };

  // ① Cycle
  const cycleScore = avgBallScore('cycle');

  // ② Distance (ball distance + intra-draw spacing corridor for lotto/keno)
  let distanceScore = avgBallScore('distance');
  const sortedEval = [...(isDirectDigits ? evalDigits : allFront)].sort((a, b) => a - b);
  if (!isDigits && sortedEval.length >= 2) {
    let gapSum = 0;
    for (let i = 1; i < sortedEval.length; i++) gapSum += sortedEval[i] - sortedEval[i - 1];
    const avgGap = gapSum / (sortedEval.length - 1);
    const spacingMatch =
      100 *
      Math.exp(
        -0.5 *
          ((avgGap - model.profile.avgIntraSpacing) /
            Math.max(1.2, model.profile.stdIntraSpacing * 1.6)) **
            2
      );
    distanceScore = distanceScore * 0.65 + spacingMatch * 0.35;
  }

  // ③ Transition
  const transitionScore = avgBallScore('transition');

  // ④ Median (combines exact combo median match + ball median affinity)
  const candMedian = getDrawMedian(isDirectDigits ? evalDigits : allFront);
  const medKey = Math.round(candMedian);
  const maxMedProb = Math.max(0.01, ...Array.from(model.profile.medianProb.values()));
  const empMedScore = ((model.profile.medianProb.get(medKey) ?? 0) / maxMedProb) * 100;
  const gaussMedScore =
    100 *
    Math.exp(
      -0.5 *
        ((candMedian - model.profile.medianTarget) /
          Math.max(1.0, model.profile.medianStd * 1.15)) **
          2
    );
  const medianScore =
    avgBallScore('median') * 0.35 + (empMedScore * 0.45 + gaussMedScore * 0.55) * 0.65;

  // ⑤ Diff (span + adjacent diffs + positional diffs + ball inter-diff)
  const candSpan =
    sortedEval.length >= 2 ? sortedEval[sortedEval.length - 1] - sortedEval[0] : 0;
  const maxSpanProb = Math.max(0.01, ...Array.from(model.profile.spanProb.values()));
  const spanScore = ((model.profile.spanProb.get(candSpan) ?? 0) / maxSpanProb) * 100;

  const maxAdjProb = Math.max(0.01, ...Array.from(model.profile.adjDiffProb.values()));
  let adjScoreSum = 0;
  for (let i = 1; i < sortedEval.length; i++) {
    const df = sortedEval[i] - sortedEval[i - 1];
    adjScoreSum += ((model.profile.adjDiffProb.get(df) ?? 0) / maxAdjProb) * 100;
  }
  const adjScore = sortedEval.length > 1 ? adjScoreSum / (sortedEval.length - 1) : 50;

  let posDiffScore = adjScore;
  if (isDirectDigits && model.profile.posDiffProbs.length > 0) {
    let pdSum = 0;
    for (let p = 0; p < evalDigits.length - 1; p++) {
      const pm = model.profile.posDiffProbs[p];
      const maxP = Math.max(0.01, ...Array.from(pm.values()));
      const df = Math.abs(evalDigits[p] - evalDigits[p + 1]);
      pdSum += ((pm.get(df) ?? 0) / maxP) * 100;
    }
    posDiffScore = pdSum / Math.max(1, evalDigits.length - 1);
  }
  const diffScore =
    avgBallScore('diff') * 0.3 + spanScore * 0.38 + adjScore * 0.2 + posDiffScore * 0.12;

  // ⑥ Size Pattern (exact arrangement / ratio match + ball side score)
  let sizeComboScore = 50;
  let matchedSizeLabel = '';
  if (isDirectDigits) {
    const pat = getDigitSizePattern(evalDigits, model.profile.lowMax);
    const maxPatP = Math.max(0.01, ...Array.from(model.profile.sizePatternProb.values()));
    sizeComboScore = ((model.profile.sizePatternProb.get(pat) ?? 0) / maxPatP) * 100;
    matchedSizeLabel = pat;
  } else {
    const ratio = getSizeRatioKey(allFront, model.profile.lowMax);
    const maxRatP = Math.max(0.01, ...Array.from(model.profile.sizeRatioProb.values()));
    sizeComboScore = ((model.profile.sizeRatioProb.get(ratio) ?? 0) / maxRatP) * 100;
    matchedSizeLabel = ratio;
  }
  const sizePatternScore = avgBallScore('sizePattern') * 0.35 + sizeComboScore * 0.65;

  const byMethod: Record<SixMethodId, number> = {
    cycle: Number(cycleScore.toFixed(1)),
    distance: Number(distanceScore.toFixed(1)),
    transition: Number(transitionScore.toFixed(1)),
    median: Number(medianScore.toFixed(1)),
    diff: Number(diffScore.toFixed(1)),
    sizePattern: Number(sizePatternScore.toFixed(1)),
  };

  let total = 50;
  if (strategy === 'random') {
    total = Number(
      (
        (byMethod.cycle +
          byMethod.distance +
          byMethod.transition +
          byMethod.median +
          byMethod.diff +
          byMethod.sizePattern) /
        6
      ).toFixed(1)
    );
  } else if (strategy === 'fusion80') {
    const active = model.enabledMethods.length > 0 ? model.enabledMethods : ALL_SIX_METHODS;
    total = Number(
      (active.reduce((acc, m) => acc + byMethod[m], 0) / active.length).toFixed(1)
    );
  } else {
    total = byMethod[strategy];
  }

  // Build concise rule-match badges
  const matchedTags: string[] = [];
  if (byMethod.cycle >= 72) matchedTags.push('周期回补');
  if (byMethod.distance >= 72) matchedTags.push('高频距');
  if (byMethod.transition >= 72) matchedTags.push('强转移');
  if (model.profile.medianTopValues.includes(medKey)) {
    matchedTags.push(`中位${Number.isInteger(candMedian) ? candMedian : candMedian.toFixed(1)}`);
  }
  if (model.profile.topSpans.includes(candSpan)) {
    matchedTags.push(`跨度${candSpan}`);
  }
  if (sizeComboScore >= 72 && matchedSizeLabel) {
    matchedTags.push(matchedSizeLabel);
  }

  return {
    total,
    byMethod,
    matchedTags: matchedTags.slice(0, 4),
  };
}

// =========================================================================
// Strictly Out-of-Sample Walk-Forward Rolling Backtester (80-Draw Window)
// =========================================================================

/** Deterministic fast PRNG (Mulberry32) so backtests are 100% reproducible */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function seededWeightedSample(
  candidates: number[],
  weights: Map<number, number>,
  count: number,
  rng: () => number
): number[] {
  const pool = [...candidates];
  const picked: number[] = [];
  const target = Math.min(count, pool.length);

  for (let i = 0; i < target; i++) {
    let totalW = 0;
    for (const num of pool) totalW += Math.max(0.05, weights.get(num) ?? 1);
    let r = rng() * totalW;
    let chosenIdx = pool.length - 1;
    for (let j = 0; j < pool.length; j++) {
      r -= Math.max(0.05, weights.get(pool[j]) ?? 1);
      if (r <= 0) {
        chosenIdx = j;
        break;
      }
    }
    picked.push(pool[chosenIdx]);
    pool.splice(chosenIdx, 1);
  }
  return picked.sort((a, b) => a - b);
}

/** Converts 0..100 method scores into sharpened sampling weights */
export function scoreMapToWeights(
  scores: Map<number, number>,
  sharpness = 2.2
): Map<number, number> {
  const out = new Map<number, number>();
  for (const [k, sc] of scores.entries()) {
    // Map 15..100 -> 0.15..1.0 then apply power curve so top signals clearly lead without collapsing diversity
    const norm = Math.max(0.12, sc / 100);
    out.set(k, Math.pow(norm, sharpness) * 10);
  }
  return out;
}

function generateDeterministicTicketsForBacktest(
  game: GameType,
  model: SixMethodModel,
  strategy: PickerStrategy,
  ticketsPerDraw: number,
  seedKey: string,
  options: { digitMode?: DigitPlayMode; kl8Play?: number } = {}
): Array<{ front: number[]; back: number[]; positions?: number[][]; digitMode?: DigitPlayMode; kl8Play?: number }> {
  const cfg = GAME_CONFIGS[game];
  const rng = mulberry32(hashString(`${game}:${strategy}:${seedKey}`));

  const getFrontScoreMap = (): Map<number, number> => {
    if (strategy === 'random') {
      const m = new Map<number, number>();
      for (let n = cfg.frontMin; n <= cfg.frontMax; n++) m.set(n, 50);
      return m;
    }
    return strategy === 'fusion80' ? model.compositeFront : model.frontScores[strategy];
  };

  const getBackScoreMap = (): Map<number, number> => {
    if (strategy === 'random') {
      const m = new Map<number, number>();
      for (let n = 1; n <= cfg.backMax; n++) m.set(n, 50);
      return m;
    }
    return strategy === 'fusion80' ? model.compositeBack : model.backScores[strategy];
  };

  const getPosScoreMaps = (): Array<Map<number, number>> => {
    if (strategy === 'random') {
      return Array.from({ length: cfg.frontPick }, () => {
        const m = new Map<number, number>();
        for (let d = 0; d <= 9; d++) m.set(d, 50);
        return m;
      });
    }
    return strategy === 'fusion80'
      ? model.compositePositions
      : model.positionScores.map((ps) => ps[strategy]);
  };

  const poolSize = strategy === 'random' ? ticketsPerDraw : Math.max(ticketsPerDraw * 6, 24);
  const candidates: Array<{
    front: number[];
    back: number[];
    positions?: number[][];
    digitMode?: DigitPlayMode;
    kl8Play?: number;
    score: number;
    key: string;
  }> = [];
  const seen = new Set<string>();

  if (cfg.category === 'digits') {
    const mode: DigitPlayMode = game === 'pl5' ? 'direct' : options.digitMode ?? 'direct';
    const posWeights = getPosScoreMaps().map((m) => scoreMapToWeights(m, 2.5));
    const combWeights = scoreMapToWeights(getFrontScoreMap(), 2.4);
    const digitsAll = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

    // Candidate 0 for non-random: deterministic Top-1 greedy pick
    if (strategy !== 'random') {
      if (mode === 'direct') {
        const topPos = getPosScoreMaps().map((m) => [topKeysFromMap(m, 1)[0] ?? 0]);
        const flat = topPos.map((p) => p[0]);
        const key = flat.join('-');
        seen.add(key);
        const sc = scoreCandidateBySixMethods(
          game,
          { front: flat, back: [], positions: topPos, digitMode: 'direct' },
          model,
          strategy
        ).total;
        candidates.push({ front: flat, back: [], positions: topPos, digitMode: 'direct', score: sc, key });
      } else {
        const need = mode === 'group3' ? 2 : 3;
        const topD = topKeysFromMap(getFrontScoreMap(), need).sort((a, b) => a - b);
        const key = `${mode}:${topD.join(',')}`;
        seen.add(key);
        const sc = scoreCandidateBySixMethods(
          game,
          { front: topD, back: [], digitMode: mode },
          model,
          strategy
        ).total;
        candidates.push({ front: topD, back: [], digitMode: mode, score: sc, key });
      }
    }

    for (let k = 0; k < poolSize * 2 && candidates.length < poolSize; k++) {
      if (mode === 'direct') {
        const flat: number[] = [];
        for (let p = 0; p < cfg.frontPick; p++) {
          flat.push(seededWeightedSample(digitsAll, posWeights[p], 1, rng)[0]);
        }
        const key = flat.join('-');
        if (seen.has(key)) continue;
        seen.add(key);
        const positions = flat.map((d) => [d]);
        const sc =
          strategy === 'random'
            ? 50
            : scoreCandidateBySixMethods(
                game,
                { front: flat, back: [], positions, digitMode: 'direct' },
                model,
                strategy
              ).total;
        // Mildly penalize rare 豹子 on non-random 3D direct unless explicitly top
        const bonus = strategy !== 'random' && cfg.frontPick === 3 && classifyDigit3Pattern(flat) === '豹子' ? -12 : 0;
        candidates.push({ front: flat, back: [], positions, digitMode: 'direct', score: sc + bonus, key });
      } else {
        const need = mode === 'group3' ? 2 : 3;
        const picked = seededWeightedSample(digitsAll, combWeights, need, rng);
        const key = `${mode}:${picked.join(',')}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const sc =
          strategy === 'random'
            ? 50
            : scoreCandidateBySixMethods(
                game,
                { front: picked, back: [], digitMode: mode },
                model,
                strategy
              ).total;
        candidates.push({ front: picked, back: [], digitMode: mode, score: sc, key });
      }
    }
  } else if (cfg.category === 'keno') {
    const play = Math.max(1, Math.min(10, options.kl8Play ?? 5));
    const allNums = Array.from({ length: 80 }, (_, i) => i + 1);
    const fWeights = scoreMapToWeights(getFrontScoreMap(), 2.2);

    if (strategy !== 'random') {
      const topF = topKeysFromMap(getFrontScoreMap(), play).sort((a, b) => a - b);
      const key = topF.join(',');
      seen.add(key);
      const sc = scoreCandidateBySixMethods(game, { front: topF, back: [] }, model, strategy).total;
      candidates.push({ front: topF, back: [], kl8Play: play, score: sc, key });
    }

    for (let k = 0; k < poolSize * 2 && candidates.length < poolSize; k++) {
      const picked = seededWeightedSample(allNums, fWeights, play, rng);
      const key = picked.join(',');
      if (seen.has(key)) continue;
      seen.add(key);
      const sc =
        strategy === 'random'
          ? 50
          : scoreCandidateBySixMethods(game, { front: picked, back: [] }, model, strategy).total;
      candidates.push({ front: picked, back: [], kl8Play: play, score: sc, key });
    }
  } else {
    // Lotto (SSQ / DLT)
    const allFront = Array.from({ length: cfg.frontMax }, (_, i) => i + 1);
    const allBack = Array.from({ length: cfg.backMax }, (_, i) => i + 1);
    const fWeights = scoreMapToWeights(getFrontScoreMap(), 2.2);
    const bWeights = scoreMapToWeights(getBackScoreMap(), 2.2);

    if (strategy !== 'random') {
      const topF = topKeysFromMap(getFrontScoreMap(), cfg.frontPick).sort((a, b) => a - b);
      const topB = topKeysFromMap(getBackScoreMap(), cfg.backPick).sort((a, b) => a - b);
      const key = `${topF.join(',')}+${topB.join(',')}`;
      seen.add(key);
      const sc = scoreCandidateBySixMethods(game, { front: topF, back: topB }, model, strategy).total;
      candidates.push({ front: topF, back: topB, score: sc, key });
    }

    for (let k = 0; k < poolSize * 2 && candidates.length < poolSize; k++) {
      const f = seededWeightedSample(allFront, fWeights, cfg.frontPick, rng);
      const b = seededWeightedSample(allBack, bWeights, cfg.backPick, rng);
      const key = `${f.join(',')}+${b.join(',')}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const sc =
        strategy === 'random'
          ? 50
          : scoreCandidateBySixMethods(game, { front: f, back: b }, model, strategy).total;
      candidates.push({ front: f, back: b, score: sc, key });
    }
  }

  if (strategy !== 'random') {
    candidates.sort((a, b) => b.score - a.score);
    // Greedy diversity selection across the N tickets of a single draw:
    // prevents all 5 tickets from locking onto the exact same blue ball / identical core digits.
    const chosen: typeof candidates = [];
    const usedFront = new Map<number, number>();
    const usedBack = new Map<number, number>();
    const remaining = [...candidates];

    while (chosen.length < ticketsPerDraw && remaining.length > 0) {
      let bestIdx = 0;
      let bestAdj = -Infinity;
      for (let i = 0; i < remaining.length; i++) {
        const c = remaining[i];
        let penalty = 0;
        for (const f of c.front) penalty += (usedFront.get(f) ?? 0) * (cfg.category === 'digits' ? 3.5 : 1.6);
        for (const b of c.back) penalty += (usedBack.get(b) ?? 0) * 14;
        const adj = c.score - penalty;
        if (adj > bestAdj) {
          bestAdj = adj;
          bestIdx = i;
        }
      }
      const picked = remaining.splice(bestIdx, 1)[0];
      chosen.push(picked);
      for (const f of picked.front) usedFront.set(f, (usedFront.get(f) ?? 0) + 1);
      for (const b of picked.back) usedBack.set(b, (usedBack.get(b) ?? 0) + 1);
    }
    return chosen;
  }
  return candidates.slice(0, ticketsPerDraw);
}

export interface StrategyBacktestRow {
  strategy: PickerStrategy;
  name: string;
  testedDraws: number;
  ticketsPerDraw: number;
  totalBets: number;
  totalCost: number;
  totalPrize: number;
  roi: number;
  winningDraws: number;
  drawWinRate: number;
  /** Average front-ball hits per ticket (or per-position digit hits for direct digits) */
  avgFrontHits: number;
  /** Average back-ball hits per ticket (lotto only) */
  avgBackHits: number;
  /** Best single-ticket front hits achieved across all out-of-sample draws */
  maxFrontHits: number;
  bestPrizeName: string;
  /** Recent sample hit records (up to 6 most recent winning draws) */
  recentWins: Array<{
    issue: string;
    date: string;
    prizeName: string;
    prize: number;
    ticketFront: number[];
    ticketBack: number[];
    drawFront: number[];
    drawBack: number[];
  }>;
}

export interface SixMethodsBacktestReport {
  game: GameType;
  windowSize: number;
  testedDraws: number;
  startIssue: string;
  endIssue: string;
  ticketsPerDraw: number;
  digitMode?: DigitPlayMode;
  kl8Play?: number;
  /** Theoretical expected front hits per single ticket under uniform randomness */
  theoreticalAvgFrontHits: number;
  theoreticalAvgBackHits: number;
  rows: StrategyBacktestRow[];
  bestByHits: PickerStrategy;
  bestByRoi: PickerStrategy;
}

const BACKTEST_STRATEGY_NAMES: Record<PickerStrategy, string> = {
  fusion80: '六法综合融合（80期）',
  cycle: '① 周期法',
  distance: '② 距离法',
  transition: '③ 数字状态转移',
  median: '④ 中间的数值',
  diff: '⑤ 数差法',
  sizePattern: '⑥ 大小号排列',
  random: '真随机基准对照',
};

/**
 * Strict Walk-Forward Rolling Out-of-Sample Backtest:
 * For every target draw `t`, trains exclusively on `chrono[t - 80 .. t - 1]` (zero look-ahead!),
 * generates tickets using each of the 6 methods + fusion + random baseline,
 * and checks actual official prizes + per-ball hit accuracy on draw `t`.
 */
export function runSixMethodsBacktest(
  game: GameType,
  drawsNewestFirst: DrawRecord[],
  options: {
    windowSize?: number;
    testPeriods?: number;
    ticketsPerDraw?: number;
    digitMode?: DigitPlayMode;
    kl8Play?: number;
    enabledFusionMethods?: SixMethodId[];
  } = {}
): SixMethodsBacktestReport {
  const cfg = GAME_CONFIGS[game];
  const windowSize = options.windowSize ?? SIX_METHOD_WINDOW;
  const ticketsPerDraw = Math.max(1, Math.min(10, options.ticketsPerDraw ?? 5));
  const digitMode: DigitPlayMode | undefined =
    cfg.category === 'digits'
      ? game === 'pl5'
        ? 'direct'
        : options.digitMode ?? 'direct'
      : undefined;
  const kl8Play = cfg.category === 'keno' ? Math.max(1, Math.min(10, options.kl8Play ?? 5)) : undefined;

  const chrono = [...drawsNewestFirst].reverse(); // oldest -> newest
  const maxTestable = Math.max(0, chrono.length - windowSize);
  const testedDraws = Math.min(maxTestable, Math.max(10, options.testPeriods ?? 80));
  const startIdx = chrono.length - testedDraws;

  const strategies: PickerStrategy[] = [
    'fusion80',
    'cycle',
    'distance',
    'transition',
    'median',
    'diff',
    'sizePattern',
    'random',
  ];

  // Theoretical expected front/back hits per single bet under pure uniform randomness
  let theoreticalAvgFrontHits = 0;
  let theoreticalAvgBackHits = 0;
  if (cfg.category === 'lotto') {
    theoreticalAvgFrontHits = (cfg.frontPick * cfg.frontPick) / cfg.frontMax;
    theoreticalAvgBackHits = (cfg.backPick * cfg.backPick) / cfg.backMax;
  } else if (cfg.category === 'keno') {
    theoreticalAvgFrontHits = ((kl8Play ?? 5) * 20) / 80;
  } else if (digitMode === 'direct') {
    theoreticalAvgFrontHits = cfg.frontPick * 0.1; // expected positional matches
  } else {
    // Group3 (2 distinct digits) or Group6 (3 distinct digits) vs 3 draw digits (~2.71 distinct on avg)
    const pickN = digitMode === 'group3' ? 2 : 3;
    theoreticalAvgFrontHits = pickN * (1 - 0.9 ** 3);
  }

  const accMap = new Map<
    PickerStrategy,
    {
      totalBets: number;
      totalCost: number;
      totalPrize: number;
      winningDraws: number;
      frontHitSum: number;
      backHitSum: number;
      ticketCount: number;
      maxFrontHits: number;
      bestLevel: number | null;
      bestPrizeName: string;
      recentWins: StrategyBacktestRow['recentWins'];
    }
  >();

  for (const st of strategies) {
    accMap.set(st, {
      totalBets: 0,
      totalCost: 0,
      totalPrize: 0,
      winningDraws: 0,
      frontHitSum: 0,
      backHitSum: 0,
      ticketCount: 0,
      maxFrontHits: 0,
      bestLevel: null,
      bestPrizeName: '未中奖',
      recentWins: [],
    });
  }

  for (let t = startIdx; t < chrono.length; t++) {
    const targetDraw = chrono[t];
    // Strictly past 80 draws in newest-first order (zero future leakage!)
    const trainNewestFirst = chrono.slice(t - windowSize, t).reverse();
    const model = analyzeSixMethods(game, trainNewestFirst, {
      windowSize,
      enabledMethods: options.enabledFusionMethods,
    });

    for (const st of strategies) {
      const acc = accMap.get(st)!;
      const tickets = generateDeterministicTicketsForBacktest(
        game,
        model,
        st,
        ticketsPerDraw,
        targetDraw.issue,
        { digitMode, kl8Play }
      );

      let drawWon = false;
      let bestWinThisDraw: {
        prize: number;
        level: number;
        name: string;
        tFront: number[];
        tBack: number[];
      } | null = null;

      for (const tk of tickets) {
        const res = checkTicketAgainstDraw(game, tk.front, tk.back, targetDraw, {
          digitMode: tk.digitMode,
          positions: tk.positions,
          kl8Play: tk.kl8Play,
        });

        acc.totalBets += res.betCount;
        acc.totalCost += res.cost;
        acc.totalPrize = Number((acc.totalPrize + res.totalPrize).toFixed(2));
        acc.ticketCount++;

        const fHits =
          cfg.category === 'digits' && digitMode === 'direct'
            ? (res.positionHits ?? []).filter(Boolean).length
            : res.frontHits.length;
        const bHits = res.backHits.length;

        acc.frontHitSum += fHits;
        acc.backHitSum += bHits;
        if (fHits > acc.maxFrontHits) acc.maxFrontHits = fHits;

        if (res.bestLevel !== null) {
          drawWon = true;
          if (acc.bestLevel === null || res.bestLevel < acc.bestLevel) {
            acc.bestLevel = res.bestLevel;
            acc.bestPrizeName = res.bestPrizeName;
          }
          if (
            !bestWinThisDraw ||
            res.bestLevel < bestWinThisDraw.level ||
            res.totalPrize > bestWinThisDraw.prize
          ) {
            bestWinThisDraw = {
              prize: res.totalPrize,
              level: res.bestLevel,
              name: res.bestPrizeName,
              tFront: tk.front,
              tBack: tk.back,
            };
          }
        }
      }

      if (drawWon) {
        acc.winningDraws++;
        if (bestWinThisDraw) {
          acc.recentWins.unshift({
            issue: targetDraw.issue,
            date: targetDraw.date,
            prizeName: bestWinThisDraw.name,
            prize: bestWinThisDraw.prize,
            ticketFront: bestWinThisDraw.tFront,
            ticketBack: bestWinThisDraw.tBack,
            drawFront: targetDraw.front,
            drawBack: targetDraw.back,
          });
          if (acc.recentWins.length > 6) acc.recentWins.pop();
        }
      }
    }
  }

  const rows: StrategyBacktestRow[] = strategies.map((st) => {
    const acc = accMap.get(st)!;
    const roi =
      acc.totalCost > 0
        ? Number((((acc.totalPrize - acc.totalCost) / acc.totalCost) * 100).toFixed(1))
        : 0;
    return {
      strategy: st,
      name: BACKTEST_STRATEGY_NAMES[st],
      testedDraws,
      ticketsPerDraw,
      totalBets: acc.totalBets,
      totalCost: acc.totalCost,
      totalPrize: acc.totalPrize,
      roi,
      winningDraws: acc.winningDraws,
      drawWinRate:
        testedDraws > 0 ? Number(((acc.winningDraws / testedDraws) * 100).toFixed(1)) : 0,
      avgFrontHits:
        acc.ticketCount > 0 ? Number((acc.frontHitSum / acc.ticketCount).toFixed(3)) : 0,
      avgBackHits:
        acc.ticketCount > 0 ? Number((acc.backHitSum / acc.ticketCount).toFixed(3)) : 0,
      maxFrontHits: acc.maxFrontHits,
      bestPrizeName: acc.bestPrizeName,
      recentWins: acc.recentWins,
    };
  });

  const methodRows = rows.filter((r) => r.strategy !== 'random');
  const bestByHits =
    [...methodRows].sort((a, b) => b.avgFrontHits - a.avgFrontHits || b.avgBackHits - a.avgBackHits)[0]
      ?.strategy ?? 'fusion80';
  const bestByRoi =
    [...methodRows].sort((a, b) => b.roi - a.roi || b.winningDraws - a.winningDraws)[0]?.strategy ??
    'fusion80';

  return {
    game,
    windowSize,
    testedDraws,
    startIssue: chrono[startIdx]?.issue ?? '',
    endIssue: chrono[chrono.length - 1]?.issue ?? '',
    ticketsPerDraw,
    digitMode,
    kl8Play,
    theoreticalAvgFrontHits: Number(theoreticalAvgFrontHits.toFixed(3)),
    theoreticalAvgBackHits: Number(theoreticalAvgBackHits.toFixed(3)),
    rows,
    bestByHits,
    bestByRoi,
  };
}
