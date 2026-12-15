import type {
  BallStat,
  DigitPlayMode,
  DrawRecord,
  GameType,
  PickerStrategy,
} from '../types/lottery';
import { formatBallNumber, GAME_CONFIGS, pad2 } from './games';
import { analyzeStructure, classifyDigit3Pattern } from './math';
import { computeStatsSummary } from './stats';

export interface StrategyMeta {
  id: PickerStrategy;
  name: string;
  tagline: string;
  description: string;
}

export const PICKER_STRATEGIES: StrategyMeta[] = [
  {
    id: 'random',
    name: '真随机机选',
    tagline: 'CSPRNG 密码学均匀抽样',
    description: '调用浏览器 crypto.getRandomValues 真随机熵源，每个号码等概率抽样，与官方摇奖机理论分布一致。',
  },
  {
    id: 'structured',
    name: '结构优选',
    tagline: '和值 / 奇偶 / 分区形态居中过滤',
    description: '先随机采样再过滤极端形态，倾向保留和值居中、奇偶与分区均衡且形态自然的组合。',
  },
  {
    id: 'balanced',
    name: '冷热均衡',
    tagline: '热号趋势 + 冷号回补混合权重',
    description: '结合近 50 期出现频率与当前遗漏期数，将高频热号与高遗漏冷号按均衡比例混合抽样。',
  },
  {
    id: 'hot',
    name: '热号追随',
    tagline: '偏好近期高频活跃号码',
    description: '按近 50 期出现频次加权抽样，高频号码权重更高（纯统计偏好，不改变单期独立开奖概率）。',
  },
  {
    id: 'cold',
    name: '遗漏回补',
    tagline: '偏好长遗漏未开号码',
    description: '按当前遗漏期数加权抽样，适合希望覆盖冷门遗漏区间的选号风格。',
  },
];

function cryptoFloat(): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0] / 0x100000000;
}

function weightedSampleWithoutReplacement(
  candidates: number[],
  weights: Map<number, number>,
  count: number
): number[] {
  const pool = [...candidates];
  const picked: number[] = [];
  const target = Math.min(count, pool.length);

  for (let i = 0; i < target; i++) {
    let totalW = 0;
    for (const num of pool) {
      totalW += Math.max(0.05, weights.get(num) ?? 1);
    }
    let r = cryptoFloat() * totalW;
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

function buildWeights(stats: BallStat[], strategy: PickerStrategy): Map<number, number> {
  const map = new Map<number, number>();
  if (strategy === 'random' || strategy === 'structured' || stats.length === 0) {
    for (const s of stats) map.set(s.num, 1);
    return map;
  }

  const maxCount = Math.max(1, ...stats.map((s) => s.count));
  const maxOmit = Math.max(1, ...stats.map((s) => s.currentOmission));

  for (const s of stats) {
    const hotNorm = s.count / maxCount;
    const coldNorm = s.currentOmission / maxOmit;
    if (strategy === 'hot') {
      map.set(s.num, 0.35 + hotNorm * 2.4);
    } else if (strategy === 'cold') {
      map.set(s.num, 0.35 + coldNorm * 2.4);
    } else {
      const extremity = Math.abs(hotNorm - 0.5) + coldNorm * 0.5;
      map.set(s.num, 0.7 + extremity * 1.1);
    }
  }
  return map;
}

export interface GenerateOptions {
  strategy: PickerStrategy;
  count: number;
  frontCount?: number;
  backCount?: number;
  lockedFront?: number[];
  excludedFront?: number[];
  lockedBack?: number[];
  excludedBack?: number[];
  /** Digits-specific options */
  digitMode?: DigitPlayMode;
  /** Per-position pick count for direct 定位复式 (e.g. [2,2,2] or [2,2,2,1,1]) */
  positionCounts?: number[];
  /** Direct N-ball box combo (e.g. 4 => 4码直选复式 4^3 = 64注) */
  directBoxCount?: number;
  lockedPositions?: (number | null)[];
  excludedPositions?: number[][];
  /** KL8-specific play (1..10) */
  kl8Play?: number;
  /** Dan-Tuo generation options */
  danFrontCount?: number;
  tuoFrontCount?: number;
  danBackCount?: number;
  tuoBackCount?: number;
}

export interface GeneratedTicket {
  front: number[];
  back: number[];
  danFront?: number[];
  danBack?: number[];
  positions?: number[][];
  digitMode?: DigitPlayMode;
  kl8Play?: number;
  score: number;
  strategy: PickerStrategy;
}

export function generateTickets(
  game: GameType,
  draws: DrawRecord[],
  options: GenerateOptions
): GeneratedTicket[] {
  const cfg = GAME_CONFIGS[game];
  const statsSummary = computeStatsSummary(game, draws, 50);

  // ---------------- DIGITS (FC3D / PL3 / PL5) ----------------
  if (cfg.category === 'digits') {
    const effectiveMode: DigitPlayMode = game === 'pl5' ? 'direct' : options.digitMode ?? 'direct';
    const results: GeneratedTicket[] = [];
    const seenKeys = new Set<string>();
    const combinedWeights = buildWeights(statsSummary.frontStats, options.strategy);
    const posWeights = statsSummary.positionStats.map((ps) => buildWeights(ps, options.strategy));

    for (let i = 0; i < options.count; i++) {
      let best: GeneratedTicket | null = null;
      const attempts = options.strategy === 'structured' ? 50 : 12;

      for (let a = 0; a < attempts; a++) {
        if (effectiveMode === 'direct') {
          // Mode 1: Direct N-ball shared box (e.g. 4码直选复式 4^3=64注, 6码直选复式 6^3=216注)
          if (options.directBoxCount && options.directBoxCount >= 2) {
            const locked = Array.from(new Set(options.lockedFront ?? [])).filter(
              (d) => d >= 0 && d <= 9
            );
            const ex = new Set(options.excludedFront ?? []);
            for (const d of locked) ex.delete(d);
            const avail = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].filter(
              (d) => !locked.includes(d) && !ex.has(d)
            );
            const target = Math.min(10, Math.max(2, options.directBoxCount));
            const need = Math.max(0, target - locked.length);
            if (avail.length < need) return [];
            const boxDigits = [
              ...locked.slice(0, target),
              ...weightedSampleWithoutReplacement(avail, combinedWeights, need),
            ].sort((x, y) => x - y);
            const positions = Array.from({ length: cfg.frontPick }, () => [...boxDigits]);
            const key = `box:${boxDigits.join(',')}`;
            if (seenKeys.has(key) && a < attempts - 1) continue;
            const analysis = analyzeStructure(game, boxDigits, [], draws, {
              digitMode: 'direct',
              positions,
            });
            best = {
              front: positions.map((p) => p[0]),
              back: [],
              positions,
              digitMode: 'direct',
              score: analysis.score,
              strategy: options.strategy,
            };
            break;
          }

          // Mode 2: Standard single or 定位复式 (positionCounts e.g. [1,1,1], [2,2,2], [3,3,3])
          const posCounts =
            options.positionCounts && options.positionCounts.length === cfg.frontPick
              ? options.positionCounts
              : Array.from({ length: cfg.frontPick }, () => 1);
          const positions: number[][] = [];
          for (let p = 0; p < cfg.frontPick; p++) {
            const want = Math.max(1, Math.min(10, posCounts[p]));
            const locked = options.lockedPositions?.[p];
            const lockedArr =
              locked !== null && locked !== undefined && locked >= 0 && locked <= 9
                ? [locked]
                : [];
            const exSet = new Set(options.excludedPositions?.[p] ?? []);
            for (const d of lockedArr) exSet.delete(d);
            const cands = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].filter(
              (d) => !lockedArr.includes(d) && !exSet.has(d)
            );
            const need = Math.max(0, want - lockedArr.length);
            if (cands.length < need) return [];
            const picked = [
              ...lockedArr,
              ...weightedSampleWithoutReplacement(cands, posWeights[p] ?? combinedWeights, need),
            ].sort((x, y) => x - y);
            positions.push(picked);
          }

          const flatFront = positions.map((p) => p[0]);
          const key = positions.map((p) => p.join('')).join('|');
          if (seenKeys.has(key) && a < attempts - 1) continue;
          const analysis = analyzeStructure(game, flatFront, [], draws, {
            digitMode: 'direct',
            positions,
          });
          const cand: GeneratedTicket = {
            front: flatFront,
            back: [],
            positions,
            digitMode: 'direct',
            score: analysis.score,
            strategy: options.strategy,
          };
          const isMulti = positions.some((p) => p.length > 1);
          if (options.strategy !== 'structured' || isMulti) {
            best = cand;
            break;
          }
          if (!best || cand.score > best.score) best = cand;
          if (cand.score >= 92 && (cfg.frontPick !== 3 || classifyDigit3Pattern(flatFront) !== '豹子')) {
            break;
          }
        } else {
          // group3 or group6 (复式 or 胆拖)
          const danCount = options.danFrontCount ?? 0;
          const locked = Array.from(new Set(options.lockedFront ?? [])).filter(
            (d) => d >= 0 && d <= 9
          );
          const ex = new Set(options.excludedFront ?? []);
          for (const d of locked) ex.delete(d);
          const avail = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].filter(
            (d) => !locked.includes(d) && !ex.has(d)
          );

          if (danCount > 0) {
            const maxDan = effectiveMode === 'group3' ? 1 : 2;
            const actualDan = Math.min(maxDan, danCount);
            const tuoCount = Math.max(
              effectiveMode === 'group3' ? 2 : 4 - actualDan,
              options.tuoFrontCount ?? 4
            );
            const danFromLock = locked.slice(0, actualDan);
            const needDan = Math.max(0, actualDan - danFromLock.length);
            if (avail.length < needDan + tuoCount) return [];
            const extraDan = weightedSampleWithoutReplacement(avail, combinedWeights, needDan);
            const danFront = [...danFromLock, ...extraDan].sort((x, y) => x - y);
            const remAvail = avail.filter((d) => !danFront.includes(d));
            const tuoFront = weightedSampleWithoutReplacement(remAvail, combinedWeights, tuoCount);
            const key = `${effectiveMode}-dt:${danFront.join(',')}#${tuoFront.join(',')}`;
            if (seenKeys.has(key) && a < attempts - 1) continue;
            const analysis = analyzeStructure(game, tuoFront, [], draws, {
              digitMode: effectiveMode,
              danFront,
            });
            best = {
              front: tuoFront,
              back: [],
              danFront,
              digitMode: effectiveMode,
              score: analysis.score,
              strategy: options.strategy,
            };
            break;
          }

          const pickCount =
            effectiveMode === 'group3'
              ? Math.max(2, Math.min(10, options.frontCount ?? 2))
              : Math.max(3, Math.min(10, options.frontCount ?? 3));
          const need = Math.max(0, pickCount - locked.length);
          if (avail.length < need) return [];
          const picked = [
            ...locked.slice(0, pickCount),
            ...weightedSampleWithoutReplacement(avail, combinedWeights, need),
          ].sort((x, y) => x - y);
          const key = `${effectiveMode}:${picked.join(',')}`;
          if (seenKeys.has(key) && a < attempts - 1) continue;
          const analysis = analyzeStructure(game, picked, [], draws, {
            digitMode: effectiveMode,
          });
          best = {
            front: picked,
            back: [],
            digitMode: effectiveMode,
            score: analysis.score,
            strategy: options.strategy,
          };
          break;
        }
      }

      if (best) {
        const key =
          best.digitMode === 'direct'
            ? (best.positions ?? []).map((p) => p.join('')).join('|')
            : `${best.digitMode}:${(best.danFront ?? []).join(',')}#${best.front.join(',')}`;
        seenKeys.add(key);
        results.push(best);
      }
    }
    return results;
  }

  // ---------------- KENO (KL8: 单式 / 复式 / 胆拖) ----------------
  if (cfg.category === 'keno') {
    const play = Math.max(1, Math.min(10, options.kl8Play ?? 5));
    const danCount = options.danFrontCount ?? 0;
    const lockedF = Array.from(new Set(options.lockedFront ?? [])).filter(
      (n) => n >= 1 && n <= 80
    );
    const excludedF = new Set(options.excludedFront ?? []);
    for (const n of lockedF) excludedF.delete(n);

    const availableF: number[] = [];
    for (let n = 1; n <= 80; n++) {
      if (!lockedF.includes(n) && !excludedF.has(n)) availableF.push(n);
    }
    const frontWeights = buildWeights(statsSummary.frontStats, options.strategy);
    const results: GeneratedTicket[] = [];
    const seenKeys = new Set<string>();

    for (let i = 0; i < options.count; i++) {
      let best: GeneratedTicket | null = null;
      const attempts = options.strategy === 'structured' ? 40 : 12;

      for (let a = 0; a < attempts; a++) {
        if (danCount > 0 && play >= 2) {
          const actualDan = Math.min(play - 1, danCount);
          const tuoCount = Math.max(play - actualDan + 1, options.tuoFrontCount ?? play);
          const danFromLock = lockedF.slice(0, actualDan);
          const needDan = Math.max(0, actualDan - danFromLock.length);
          if (availableF.length < needDan + tuoCount) return [];
          const extraDan = weightedSampleWithoutReplacement(availableF, frontWeights, needDan);
          const danFront = [...danFromLock, ...extraDan].sort((x, y) => x - y);
          const remAvail = availableF.filter((n) => !danFront.includes(n));
          const tuoFront = weightedSampleWithoutReplacement(remAvail, frontWeights, tuoCount);
          const key = `dt:${danFront.join(',')}#${tuoFront.join(',')}`;
          if (seenKeys.has(key) && a < attempts - 1) continue;
          const analysis = analyzeStructure(game, tuoFront, [], draws, {
            kl8Play: play,
            danFront,
          });
          best = {
            front: tuoFront,
            back: [],
            danFront,
            kl8Play: play,
            score: analysis.score,
            strategy: options.strategy,
          };
          break;
        }

        const targetCount = Math.max(play, Math.min(16, options.frontCount ?? play));
        const needF = Math.max(0, targetCount - lockedF.length);
        if (availableF.length < needF) return [];
        const picked = [
          ...lockedF.slice(0, targetCount),
          ...weightedSampleWithoutReplacement(availableF, frontWeights, needF),
        ].sort((x, y) => x - y);
        const key = picked.join(',');
        if (seenKeys.has(key) && a < attempts - 1) continue;

        const analysis = analyzeStructure(game, picked, [], draws, { kl8Play: play });
        const cand: GeneratedTicket = {
          front: picked,
          back: [],
          kl8Play: play,
          score: analysis.score,
          strategy: options.strategy,
        };
        if (options.strategy !== 'structured') {
          best = cand;
          break;
        }
        if (!best || cand.score > best.score) best = cand;
        if (cand.score >= 92) break;
      }

      if (best) {
        seenKeys.add(`${(best.danFront ?? []).join(',')}#${best.front.join(',')}`);
        results.push(best);
      }
    }
    return results;
  }

  // ---------------- LOTTO (SSQ / DLT: 单式 / 复式 / 胆拖) ----------------
  const danFCount = options.danFrontCount ?? 0;
  const danBCount = options.danBackCount ?? 0;

  const lockedF = Array.from(new Set(options.lockedFront ?? [])).filter(
    (n) => n >= 1 && n <= cfg.frontMax
  );
  const excludedF = new Set(options.excludedFront ?? []);
  for (const n of lockedF) excludedF.delete(n);

  const lockedB = Array.from(new Set(options.lockedBack ?? [])).filter(
    (n) => n >= 1 && n <= cfg.backMax
  );
  const excludedB = new Set(options.excludedBack ?? []);
  for (const n of lockedB) excludedB.delete(n);

  const availableF: number[] = [];
  for (let n = 1; n <= cfg.frontMax; n++) {
    if (!lockedF.includes(n) && !excludedF.has(n)) availableF.push(n);
  }
  const availableB: number[] = [];
  for (let n = 1; n <= cfg.backMax; n++) {
    if (!lockedB.includes(n) && !excludedB.has(n)) availableB.push(n);
  }

  const frontWeights = buildWeights(statsSummary.frontStats, options.strategy);
  const backWeights = buildWeights(statsSummary.backStats, options.strategy);
  const results: GeneratedTicket[] = [];
  const seenKeys = new Set<string>();

  for (let i = 0; i < options.count; i++) {
    let bestCandidate: GeneratedTicket | null = null;
    const attempts = options.strategy === 'structured' && danFCount === 0 ? 80 : 12;

    for (let a = 0; a < attempts; a++) {
      let danFront: number[] | undefined;
      let fPicked: number[];
      if (danFCount > 0) {
        const actualDanF = Math.min(cfg.frontPick - 1, danFCount);
        const tuoFCount = Math.max(
          cfg.frontPick - actualDanF + 1,
          options.tuoFrontCount ?? cfg.frontPick
        );
        const danFromLock = lockedF.slice(0, actualDanF);
        const needDan = Math.max(0, actualDanF - danFromLock.length);
        if (availableF.length < needDan + tuoFCount) return [];
        const extraDan = weightedSampleWithoutReplacement(availableF, frontWeights, needDan);
        danFront = [...danFromLock, ...extraDan].sort((x, y) => x - y);
        const remF = availableF.filter((n) => !danFront!.includes(n));
        fPicked = weightedSampleWithoutReplacement(remF, frontWeights, tuoFCount);
      } else {
        const frontTarget = Math.max(cfg.frontPick, options.frontCount ?? cfg.frontPick);
        const needF = Math.max(0, frontTarget - lockedF.length);
        if (availableF.length < needF) return [];
        fPicked = [
          ...lockedF.slice(0, frontTarget),
          ...weightedSampleWithoutReplacement(availableF, frontWeights, needF),
        ].sort((x, y) => x - y);
      }

      let danBack: number[] | undefined;
      let bPicked: number[];
      if (danBCount > 0 && cfg.backPick >= 2) {
        const actualDanB = Math.min(cfg.backPick - 1, danBCount);
        const tuoBCount = Math.max(2, options.tuoBackCount ?? 2);
        const danBFromLock = lockedB.slice(0, actualDanB);
        const needDanB = Math.max(0, actualDanB - danBFromLock.length);
        if (availableB.length < needDanB + tuoBCount) return [];
        const extraDanB = weightedSampleWithoutReplacement(availableB, backWeights, needDanB);
        danBack = [...danBFromLock, ...extraDanB].sort((x, y) => x - y);
        const remB = availableB.filter((n) => !danBack!.includes(n));
        bPicked = weightedSampleWithoutReplacement(remB, backWeights, tuoBCount);
      } else {
        const backTarget = Math.max(cfg.backPick, options.backCount ?? cfg.backPick);
        const needB = Math.max(0, backTarget - lockedB.length);
        if (availableB.length < needB) return [];
        bPicked = [
          ...lockedB.slice(0, backTarget),
          ...weightedSampleWithoutReplacement(availableB, backWeights, needB),
        ].sort((x, y) => x - y);
      }

      const key = `${(danFront ?? []).join(',')}#${fPicked.join(',')}+${(danBack ?? []).join(',')}#${bPicked.join(',')}`;
      if (seenKeys.has(key) && a < attempts - 1) continue;

      const analysis = analyzeStructure(game, fPicked, bPicked, draws, {
        danFront,
        danBack,
      });
      const candidate: GeneratedTicket = {
        front: fPicked,
        back: bPicked,
        danFront,
        danBack,
        score: analysis.score,
        strategy: options.strategy,
      };

      if (options.strategy !== 'structured' || danFCount > 0) {
        bestCandidate = candidate;
        break;
      }

      if (!bestCandidate || candidate.score > bestCandidate.score) {
        bestCandidate = candidate;
      }
      if (candidate.score >= 92 && !analysis.exactHistoryMatch) {
        break;
      }
    }

    if (bestCandidate) {
      const key = `${(bestCandidate.danFront ?? []).join(',')}#${bestCandidate.front.join(',')}+${(bestCandidate.danBack ?? []).join(',')}#${bestCandidate.back.join(',')}`;
      seenKeys.add(key);
      results.push(bestCandidate);
    }
  }

  return results;
}

/** Formats any ticket (单式 / 复式 / 定位复式 / 胆拖) into clean parseable text */
export function formatTicketString(
  game: GameType,
  ticket: {
    front: number[];
    back: number[];
    danFront?: number[];
    danBack?: number[];
    positions?: number[][];
    digitMode?: DigitPlayMode;
  }
): string {
  const cfg = GAME_CONFIGS[game];
  const fmt = (arr: number[]) => arr.map((n) => formatBallNumber(game, n)).join(' ');

  if (cfg.category === 'digits') {
    if ((ticket.digitMode ?? 'direct') === 'direct') {
      if (ticket.positions && ticket.positions.some((p) => p.length > 1)) {
        return ticket.positions.map((p) => p.join('')).join(' | ');
      }
      return ticket.front.join(' ');
    }
    if (ticket.danFront && ticket.danFront.length > 0) {
      return `(${ticket.danFront.join(' ')}) ${ticket.front.join(' ')}`;
    }
    return ticket.front.join(' ');
  }

  if (cfg.category === 'keno') {
    if (ticket.danFront && ticket.danFront.length > 0) {
      return `(${ticket.danFront.map(pad2).join(' ')}) ${ticket.front.map(pad2).join(' ')}`;
    }
    return ticket.front.map(pad2).join(' ');
  }

  const frontPart =
    ticket.danFront && ticket.danFront.length > 0
      ? `(${fmt(ticket.danFront)}) ${fmt(ticket.front)}`
      : fmt(ticket.front);
  const backPart =
    ticket.danBack && ticket.danBack.length > 0
      ? `(${fmt(ticket.danBack)}) ${fmt(ticket.back)}`
      : fmt(ticket.back);
  return `${frontPart} + ${backPart}`;
}

export interface ParsedTicketLine {
  raw: string;
  front: number[];
  back: number[];
  danFront?: number[];
  danBack?: number[];
  positions?: number[][];
  isExactGroup3Single?: boolean;
  error?: string;
}

/** Splits optional Dan-Tuo zone text: "(07 15) 17 21 27" | "07 15 # 17 21 27" | "胆 07 15 拖 17 21 27" */
function splitDanTuoSegment(
  seg: string,
  singleDigitOnly = false
): { dan: number[]; tuo: number[] } {
  const numRegex = singleDigitOnly ? /\d/g : /\d+/g;
  const trimmed = seg.trim();

  // Pattern 1: "(dan) tuo" or "（dan）tuo"
  const parenMatch = trimmed.match(/^[（(]([^）)]+)[）)]\s*(.*)$/);
  if (parenMatch) {
    const dan = Array.from(new Set((parenMatch[1].match(numRegex) ?? []).map(Number))).sort(
      (a, b) => a - b
    );
    const danSet = new Set(dan);
    const tuo = Array.from(new Set((parenMatch[2].match(numRegex) ?? []).map(Number)))
      .filter((n) => !danSet.has(n))
      .sort((a, b) => a - b);
    return { dan, tuo };
  }

  // Pattern 2: "dan # tuo" or "胆 dan 拖 tuo"
  const hashSplit = trimmed.split(/[#＃拖]/);
  if (hashSplit.length === 2) {
    const dan = Array.from(new Set((hashSplit[0].match(numRegex) ?? []).map(Number))).sort(
      (a, b) => a - b
    );
    const danSet = new Set(dan);
    const tuo = Array.from(new Set((hashSplit[1].match(numRegex) ?? []).map(Number)))
      .filter((n) => !danSet.has(n))
      .sort((a, b) => a - b);
    return { dan, tuo };
  }

  const all = (trimmed.match(numRegex) ?? []).map(Number);
  return { dan: [], tuo: all };
}

/**
 * Unified smart line parser for all 6 games, supporting 单式, 复式, 定位复式, and 胆拖!
 */
export function parseTicketLines(
  text: string,
  game: GameType,
  options: { digitMode?: DigitPlayMode; kl8Play?: number } = {}
): ParsedTicketLine[] {
  const cfg = GAME_CONFIGS[game];
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  return lines.map((raw) => {
    // Strip optional leading index like "1.", "1)", "第1注:", or "#1 "
    const cleaned = raw
      .replace(/^(?:第\s*\d+\s*[注组期行][:：、.\s]*|#\d+[:：.\s]+|\d+[.)、:：]\s*)/, '')
      .trim();

    // ---------------- DIGITS ----------------
    if (cfg.category === 'digits') {
      const mode: DigitPlayMode = game === 'pl5' ? 'direct' : options.digitMode ?? 'direct';
      const expectedLen = cfg.frontPick;

      if (mode === 'direct') {
        if (/[|｜/]/.test(cleaned)) {
          const parts = cleaned.split(/[|｜/]/).map((s) => s.trim());
          if (parts.length !== expectedLen) {
            return {
              raw,
              front: [],
              back: [],
              error: `定位格式需要恰好 ${expectedLen} 位（用 | 分隔），当前解析到 ${parts.length} 位`,
            };
          }
          const positions = parts.map((part) => {
            const digits = (part.match(/\d/g) ?? []).map(Number);
            return Array.from(new Set(digits)).sort((a, b) => a - b);
          });
          if (positions.some((p) => p.length === 0)) {
            return { raw, front: [], back: [], error: '每一位至少需要包含 1 个 0~9 的数字' };
          }
          return { raw, front: positions.map((p) => p[0]), back: [], positions };
        }

        if (/^\d+$/.test(cleaned)) {
          if (cleaned.length !== expectedLen) {
            return {
              raw,
              front: [],
              back: [],
              error: `直选单式需要 ${expectedLen} 位数字（0~9），当前为 ${cleaned.length} 位`,
            };
          }
          const digits = cleaned.split('').map(Number);
          return { raw, front: digits, back: [], positions: digits.map((d) => [d]) };
        }

        const tokens = cleaned.split(/[\s,，、\-—]+/).filter(Boolean);
        if (tokens.length === expectedLen && tokens.every((t) => /^\d+$/.test(t))) {
          const positions = tokens.map((t) =>
            Array.from(new Set(t.split('').map(Number))).sort((a, b) => a - b)
          );
          return { raw, front: positions.map((p) => p[0]), back: [], positions };
        }

        return {
          raw,
          front: [],
          back: [],
          error: `请输入 ${expectedLen} 位数字（如 ${expectedLen === 3 ? '9 5 3 或 12|5|38' : '7 8 9 1 3 或 78|8|9|1|34'}）`,
        };
      }

      // Group3 or Group6 (supports 胆拖 like "(3) 5 7 8" or "3 # 5 7 8"!)
      const { dan, tuo } = splitDanTuoSegment(cleaned, true);
      const uniqueTuo = Array.from(new Set(tuo)).sort((a, b) => a - b);

      if (dan.length > 0) {
        if (mode === 'group3') {
          if (dan.length !== 1 || uniqueTuo.length < 2) {
            return {
              raw,
              front: uniqueTuo,
              back: [],
              danFront: dan,
              error: '组选三胆拖需 1 个胆码 + 至少 2 个拖码（如 (3) 5 7 8）',
            };
          }
          return { raw, front: uniqueTuo, back: [], danFront: dan };
        }
        // group6 胆拖
        if (dan.length > 2 || dan.length + uniqueTuo.length < 4) {
          return {
            raw,
            front: uniqueTuo,
            back: [],
            danFront: dan,
            error: '组选六胆拖需 1~2 个胆码且胆+拖≥4个（如 (3) 5 7 8）',
          };
        }
        return { raw, front: uniqueTuo, back: [], danFront: dan };
      }

      if (mode === 'group3') {
        if (tuo.length === 3 && uniqueTuo.length === 2) {
          return { raw, front: tuo, back: [], isExactGroup3Single: true };
        }
        if (uniqueTuo.length < 2) {
          return {
            raw,
            front: uniqueTuo,
            back: [],
            error: '组选三至少需要 2 个不同数字（如 3 5 或单式 3 3 5）',
          };
        }
        return { raw, front: uniqueTuo, back: [] };
      }

      if (uniqueTuo.length < 3) {
        return { raw, front: uniqueTuo, back: [], error: '组选六至少需要 3 个不同数字（0~9）' };
      }
      return { raw, front: uniqueTuo, back: [] };
    }

    // ---------------- KENO (KL8: 单式 / 复式 / 胆拖) ----------------
    if (cfg.category === 'keno') {
      const { dan, tuo } = splitDanTuoSegment(cleaned, false);
      const uniqueTuo = Array.from(new Set(tuo)).sort((a, b) => a - b);
      const all = [...dan, ...uniqueTuo];
      const play = options.kl8Play ?? 1;

      if (all.some((n) => n < 1 || n > 80)) {
        return { raw, front: uniqueTuo, back: [], danFront: dan.length ? dan : undefined, error: '快乐8号码必须在 01~80 之间' };
      }
      if (dan.length > 0) {
        if (dan.length >= play) {
          return { raw, front: uniqueTuo, back: [], danFront: dan, error: `选${play}胆码数量不能大于等于 ${play}` };
        }
        if (dan.length + uniqueTuo.length < play + 1) {
          return { raw, front: uniqueTuo, back: [], danFront: dan, error: `选${play}胆拖总号码数至少为 ${play + 1} 个` };
        }
        return { raw, front: uniqueTuo, back: [], danFront: dan };
      }
      if (uniqueTuo.length < play) {
        return { raw, front: uniqueTuo, back: [], error: `选${play}玩法至少需要 ${play} 个不重复号码（当前 ${uniqueTuo.length} 个）` };
      }
      if (uniqueTuo.length > 20) {
        return { raw, front: uniqueTuo, back: [], error: `单组最多支持 20 个复式号码（当前 ${uniqueTuo.length} 个）` };
      }
      return { raw, front: uniqueTuo, back: [] };
    }

    // ---------------- LOTTO (SSQ / DLT: 单式 / 复式 / 胆拖) ----------------
    const sepMatch = cleaned.match(/[+|｜\-—:：]/);
    let leftStr = '';
    let rightStr = '';
    if (sepMatch && sepMatch.index !== undefined) {
      leftStr = cleaned.slice(0, sepMatch.index);
      rightStr = cleaned.slice(sepMatch.index + 1);
    } else {
      const allNums = (cleaned.match(/\d+/g) ?? []).map(Number);
      if (allNums.length === cfg.frontPick + cfg.backPick) {
        leftStr = allNums.slice(0, cfg.frontPick).join(' ');
        rightStr = allNums.slice(cfg.frontPick).join(' ');
      } else {
        return {
          raw,
          front: [],
          back: [],
          error: `无法区分${cfg.frontLabel}与${cfg.backLabel}，请用 "+" 分隔`,
        };
      }
    }

    const fSeg = splitDanTuoSegment(leftStr, false);
    const bSeg = splitDanTuoSegment(rightStr, false);
    const uniqueFront = Array.from(new Set(fSeg.tuo)).sort((a, b) => a - b);
    const uniqueBack = Array.from(new Set(bSeg.tuo)).sort((a, b) => a - b);
    const allF = [...fSeg.dan, ...uniqueFront];
    const allB = [...bSeg.dan, ...uniqueBack];

    if (allF.some((n) => n < 1 || n > cfg.frontMax)) {
      return { raw, front: uniqueFront, back: uniqueBack, error: `${cfg.frontLabel}号码必须在 01~${cfg.frontMax} 之间` };
    }
    if (allB.some((n) => n < 1 || n > cfg.backMax)) {
      return { raw, front: uniqueFront, back: uniqueBack, error: `${cfg.backLabel}号码必须在 01~${cfg.backMax} 之间` };
    }

    if (fSeg.dan.length > 0) {
      if (fSeg.dan.length >= cfg.frontPick || fSeg.dan.length + uniqueFront.length < cfg.frontPick + 1) {
        return {
          raw,
          front: uniqueFront,
          back: uniqueBack,
          danFront: fSeg.dan,
          error: `${cfg.frontLabel}胆拖需 1~${cfg.frontPick - 1} 胆且胆+拖 ≥ ${cfg.frontPick + 1} 个`,
        };
      }
    } else if (uniqueFront.length < cfg.frontPick) {
      return { raw, front: uniqueFront, back: uniqueBack, error: `${cfg.frontLabel}至少需要 ${cfg.frontPick} 个不重复号码` };
    }

    if (bSeg.dan.length > 0) {
      if (bSeg.dan.length >= cfg.backPick || bSeg.dan.length + uniqueBack.length < cfg.backPick + 1) {
        return {
          raw,
          front: uniqueFront,
          back: uniqueBack,
          danBack: bSeg.dan,
          error: `${cfg.backLabel}胆拖需 1 胆 + 至少 2 个拖码`,
        };
      }
    } else if (uniqueBack.length < cfg.backPick) {
      return { raw, front: uniqueFront, back: uniqueBack, error: `${cfg.backLabel}至少需要 ${cfg.backPick} 个不重复号码` };
    }

    return {
      raw,
      front: uniqueFront,
      back: uniqueBack,
      danFront: fSeg.dan.length > 0 ? fSeg.dan : undefined,
      danBack: bSeg.dan.length > 0 ? bSeg.dan : undefined,
    };
  });
}
