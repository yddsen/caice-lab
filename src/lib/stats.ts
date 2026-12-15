import type { BallStat, DrawRecord, GameType } from '../types/lottery';
import { GAME_CONFIGS } from './games';
import { classifyDigit3Pattern } from './math';

export interface ZoneStatsSummary {
  frontStats: BallStat[];
  backStats: BallStat[];
  /** Per-position 0..9 stats for digits games (FC3D/PL3/PL5) */
  positionStats: BallStat[][];
  avgSum: number;
  minSum: number;
  maxSum: number;
  avgSpan: number;
  oddEvenDist: Record<string, number>;
  highLowDist: Record<string, number>;
  zonePatternDist: Record<string, number>;
  digitPatternDist: Record<string, number>;
  consecutiveRate: number;
  repeatAvg: number;
  sumSeries: { issue: string; date: string; sum: number; span: number }[];
}

function computePoolStats(
  drawsNewestFirst: DrawRecord[],
  minNum: number,
  maxNum: number,
  expectedPerDraw: number,
  extractor: (d: DrawRecord) => number[]
): BallStat[] {
  const total = drawsNewestFirst.length;
  const rangeSize = maxNum - minNum + 1;
  const expected = total > 0 ? (total * expectedPerDraw) / rangeSize : 0;

  const chrono = [...drawsNewestFirst].reverse();
  const stats: BallStat[] = [];

  for (let num = minNum; num <= maxNum; num++) {
    let count = 0;
    let curOmit = 0;
    let maxOmit = 0;
    let curStreak = 0;
    let maxStreak = 0;

    for (const draw of chrono) {
      const vals = extractor(draw);
      const hitsInDraw = vals.filter((v) => v === num).length;
      if (hitsInDraw > 0) {
        count += hitsInDraw;
        if (curOmit > maxOmit) maxOmit = curOmit;
        curOmit = 0;
        curStreak++;
        if (curStreak > maxStreak) maxStreak = curStreak;
      } else {
        curOmit++;
        if (curOmit > maxOmit) maxOmit = curOmit;
        curStreak = 0;
      }
    }

    const avgOmission =
      count > 0 ? Number(((total - Math.min(total, count)) / (count + 1)).toFixed(1)) : total;

    let heat: BallStat['heat'] = 'warm';
    if (expected > 0) {
      if (count >= expected * 1.16) heat = 'hot';
      else if (count <= expected * 0.84) heat = 'cold';
    }

    stats.push({
      num,
      count,
      frequency: total > 0 ? Number(((count / total) * 100).toFixed(1)) : 0,
      currentOmission: curOmit,
      maxOmission: maxOmit,
      avgOmission,
      maxConsecutive: maxStreak,
      heat,
    });
  }

  return stats;
}

export function computeStatsSummary(
  game: GameType,
  drawsNewestFirst: DrawRecord[],
  windowSize: number
): ZoneStatsSummary {
  const cfg = GAME_CONFIGS[game];
  const sliced = drawsNewestFirst.slice(0, windowSize);

  const frontStats = computePoolStats(
    sliced,
    cfg.frontMin,
    cfg.frontMax,
    cfg.frontPick,
    (d) => d.front
  );
  const backStats =
    cfg.backMax > 0
      ? computePoolStats(sliced, 1, cfg.backMax, cfg.backPick, (d) => d.back)
      : [];

  const positionStats: BallStat[][] =
    cfg.category === 'digits'
      ? Array.from({ length: cfg.frontPick }, (_, posIdx) =>
          computePoolStats(sliced, 0, 9, 1, (d) => [d.front[posIdx]])
        )
      : [];

  let sumTotal = 0;
  let minSum = Infinity;
  let maxSum = 0;
  let spanTotal = 0;
  let drawsWithConsecutive = 0;
  let repeatTotal = 0;
  const oddEvenDist: Record<string, number> = {};
  const highLowDist: Record<string, number> = {};
  const zonePatternDist: Record<string, number> = {};
  const digitPatternDist: Record<string, number> = {};

  const mid =
    cfg.category === 'digits'
      ? 4 // 0..4 low, 5..9 high
      : cfg.category === 'keno'
        ? 40 // 1..40 low, 41..80 high
        : Math.ceil(cfg.frontMax / 2);

  const chrono = [...sliced].reverse();
  const sumSeries: ZoneStatsSummary['sumSeries'] = [];

  for (let idx = 0; idx < chrono.length; idx++) {
    const d = chrono[idx];
    const sum = d.front.reduce((a, b) => a + b, 0);
    const span = Math.max(...d.front) - Math.min(...d.front);
    sumTotal += sum;
    if (sum < minSum) minSum = sum;
    if (sum > maxSum) maxSum = sum;
    spanTotal += span;
    sumSeries.push({ issue: d.issue, date: d.date, sum, span });

    const odd = d.front.filter((n) => n % 2 === 1).length;
    const oeKey = `${odd}:${d.front.length - odd}`;
    oddEvenDist[oeKey] = (oddEvenDist[oeKey] ?? 0) + 1;

    const low = d.front.filter((n) => n <= mid).length;
    const hlKey = `${d.front.length - low}:${low}`;
    highLowDist[hlKey] = (highLowDist[hlKey] ?? 0) + 1;

    if (cfg.category === 'digits') {
      const mod3 = [0, 0, 0];
      for (const n of d.front) mod3[n % 3]++;
      const zKey = mod3.join(':');
      zonePatternDist[zKey] = (zonePatternDist[zKey] ?? 0) + 1;

      if (cfg.frontPick === 3) {
        const pat = classifyDigit3Pattern(d.front);
        digitPatternDist[pat] = (digitPatternDist[pat] ?? 0) + 1;
      } else {
        const uniq = new Set(d.front).size;
        const pat = `${uniq}不同码`;
        digitPatternDist[pat] = (digitPatternDist[pat] ?? 0) + 1;
      }
    } else if (cfg.category === 'keno') {
      const z = [0, 0, 0, 0];
      for (const n of d.front) {
        if (n <= 20) z[0]++;
        else if (n <= 40) z[1]++;
        else if (n <= 60) z[2]++;
        else z[3]++;
      }
      const zKey = z.join(':');
      zonePatternDist[zKey] = (zonePatternDist[zKey] ?? 0) + 1;
    } else {
      const z = [0, 0, 0];
      for (const n of d.front) {
        if (n <= cfg.zones[0][1]) z[0]++;
        else if (n <= cfg.zones[1][1]) z[1]++;
        else z[2]++;
      }
      const zKey = z.join(':');
      zonePatternDist[zKey] = (zonePatternDist[zKey] ?? 0) + 1;
    }

    const sortedFront = [...d.front].sort((a, b) => a - b);
    let hasConsec = false;
    for (let i = 1; i < sortedFront.length; i++) {
      if (sortedFront[i] - sortedFront[i - 1] === 1) {
        hasConsec = true;
        break;
      }
    }
    if (hasConsec) drawsWithConsecutive++;

    if (idx > 0) {
      const prevSet = new Set(chrono[idx - 1].front);
      const currUniq = Array.from(new Set(d.front));
      repeatTotal += currUniq.filter((n) => prevSet.has(n)).length;
    }
  }

  const n = sliced.length || 1;
  return {
    frontStats,
    backStats,
    positionStats,
    avgSum: Number((sumTotal / n).toFixed(1)),
    minSum: Number.isFinite(minSum) ? minSum : 0,
    maxSum,
    avgSpan: Number((spanTotal / n).toFixed(1)),
    oddEvenDist,
    highLowDist,
    zonePatternDist,
    digitPatternDist,
    consecutiveRate: Number(((drawsWithConsecutive / n) * 100).toFixed(1)),
    repeatAvg: chrono.length > 1 ? Number((repeatTotal / (chrono.length - 1)).toFixed(2)) : 0,
    sumSeries,
  };
}

export interface TrendMatrixRow {
  draw: DrawRecord;
  frontCells: number[];
  backCells: number[];
  sum: number;
  span: number;
  oddEven: string;
  zoneRatio: string;
}

/** Builds trend matrix for lotto (SSQ/DLT) or a KL8 20-ball slice (zoneIndex 0..3) */
export function buildTrendMatrix(
  game: GameType,
  allDrawsNewestFirst: DrawRecord[],
  visibleRows = 30,
  kl8ZoneIndex = 0
): TrendMatrixRow[] {
  const cfg = GAME_CONFIGS[game];
  const chrono = [...allDrawsNewestFirst].reverse();

  const rangeStart = cfg.category === 'keno' ? kl8ZoneIndex * 20 + 1 : 1;
  const rangeEnd = cfg.category === 'keno' ? (kl8ZoneIndex + 1) * 20 : cfg.frontMax;
  const frontOmit = new Array<number>(cfg.frontMax + 1).fill(0);
  const backOmit = new Array<number>(cfg.backMax + 1).fill(0);

  const startIdx = Math.max(0, chrono.length - visibleRows);
  const rows: TrendMatrixRow[] = [];

  for (let idx = 0; idx < chrono.length; idx++) {
    const draw = chrono[idx];
    const fSet = new Set(draw.front);
    const bSet = new Set(draw.back);

    const frontCells: number[] = [];
    for (let n = rangeStart; n <= rangeEnd; n++) {
      if (fSet.has(n)) {
        frontOmit[n] = 0;
        frontCells.push(0);
      } else {
        frontOmit[n]++;
        frontCells.push(frontOmit[n]);
      }
    }

    const backCells: number[] = [];
    for (let n = 1; n <= cfg.backMax; n++) {
      if (bSet.has(n)) {
        backOmit[n] = 0;
        backCells.push(0);
      } else {
        backOmit[n]++;
        backCells.push(backOmit[n]);
      }
    }

    if (idx >= startIdx) {
      const sum = draw.front.reduce((a, b) => a + b, 0);
      const span = Math.max(...draw.front) - Math.min(...draw.front);
      const odd = draw.front.filter((n) => n % 2 === 1).length;
      const z =
        cfg.category === 'keno' ? [0, 0, 0, 0] : [0, 0, 0];
      for (const n of draw.front) {
        if (cfg.category === 'keno') {
          if (n <= 20) z[0]++;
          else if (n <= 40) z[1]++;
          else if (n <= 60) z[2]++;
          else z[3]++;
        } else {
          if (n <= cfg.zones[0][1]) z[0]++;
          else if (n <= cfg.zones[1][1]) z[1]++;
          else z[2]++;
        }
      }
      rows.push({
        draw,
        frontCells,
        backCells,
        sum,
        span,
        oddEven: `${odd}:${draw.front.length - odd}`,
        zoneRatio: z.join(':'),
      });
    }
  }

  return rows;
}

export interface DigitTrendMatrixRow {
  draw: DrawRecord;
  /** posCells[posIdx][digit 0..9]: 0 means HIT, >0 means omission count */
  posCells: number[][];
  sum: number;
  sumTail: number;
  span: number;
  pattern: string;
  oddEven: string;
}

/** Builds authentic positional trend matrix for FC3D, PL3, and PL5 */
export function buildDigitTrendMatrix(
  game: GameType,
  allDrawsNewestFirst: DrawRecord[],
  visibleRows = 30
): DigitTrendMatrixRow[] {
  const cfg = GAME_CONFIGS[game];
  const chrono = [...allDrawsNewestFirst].reverse();
  const posCount = cfg.frontPick;
  const omits = Array.from({ length: posCount }, () => new Array<number>(10).fill(0));
  const startIdx = Math.max(0, chrono.length - visibleRows);
  const rows: DigitTrendMatrixRow[] = [];

  for (let idx = 0; idx < chrono.length; idx++) {
    const draw = chrono[idx];
    const posCells: number[][] = [];
    for (let p = 0; p < posCount; p++) {
      const hitDigit = draw.front[p];
      const cells: number[] = [];
      for (let d = 0; d <= 9; d++) {
        if (d === hitDigit) {
          omits[p][d] = 0;
          cells.push(0);
        } else {
          omits[p][d]++;
          cells.push(omits[p][d]);
        }
      }
      posCells.push(cells);
    }

    if (idx >= startIdx) {
      const sum = draw.front.reduce((a, b) => a + b, 0);
      const span = Math.max(...draw.front) - Math.min(...draw.front);
      const odd = draw.front.filter((n) => n % 2 === 1).length;
      const pattern =
        posCount === 3
          ? classifyDigit3Pattern(draw.front)
          : `${new Set(draw.front).size}不同`;

      rows.push({
        draw,
        posCells,
        sum,
        sumTail: sum % 10,
        span,
        pattern,
        oddEven: `${odd}:${posCount - odd}`,
      });
    }
  }

  return rows;
}
