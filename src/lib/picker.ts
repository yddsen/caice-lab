import type {
  BallStat,
  DigitPlayMode,
  DrawRecord,
  GameType,
  PickerStrategy,
} from '../types/lottery';
import { GAME_CONFIGS } from './games';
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

function weightedPickOne(candidates: number[], weights: Map<number, number>): number {
  let totalW = 0;
  for (const num of candidates) totalW += Math.max(0.05, weights.get(num) ?? 1);
  let r = cryptoFloat() * totalW;
  for (const num of candidates) {
    r -= Math.max(0.05, weights.get(num) ?? 1);
    if (r <= 0) return num;
  }
  return candidates[candidates.length - 1];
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
  lockedPositions?: (number | null)[];
  excludedPositions?: number[][];
  /** KL8-specific play (1..10) */
  kl8Play?: number;
}

export interface GeneratedTicket {
  front: number[];
  back: number[];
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
      const attempts = options.strategy === 'structured' ? 60 : 12;

      for (let a = 0; a < attempts; a++) {
        if (effectiveMode === 'direct') {
          const digits: number[] = [];
          for (let p = 0; p < cfg.frontPick; p++) {
            const locked = options.lockedPositions?.[p];
            if (locked !== null && locked !== undefined && locked >= 0 && locked <= 9) {
              digits.push(locked);
            } else {
              const exSet = new Set(options.excludedPositions?.[p] ?? []);
              const cands = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].filter((d) => !exSet.has(d));
              if (cands.length === 0) return [];
              digits.push(weightedPickOne(cands, posWeights[p] ?? combinedWeights));
            }
          }
          const key = digits.join('-');
          if (seenKeys.has(key) && a < attempts - 1) continue;
          const positions = digits.map((d) => [d]);
          const analysis = analyzeStructure(game, digits, [], draws, {
            digitMode: 'direct',
            positions,
          });
          const cand: GeneratedTicket = {
            front: digits,
            back: [],
            positions,
            digitMode: 'direct',
            score: analysis.score,
            strategy: options.strategy,
          };
          if (options.strategy !== 'structured') {
            best = cand;
            break;
          }
          if (!best || cand.score > best.score) best = cand;
          if (cand.score >= 92 && (cfg.frontPick !== 3 || classifyDigit3Pattern(digits) !== '豹子')) {
            break;
          }
        } else {
          // group3 or group6 (3D / PL3)
          const pickCount =
            effectiveMode === 'group3'
              ? Math.max(2, options.frontCount ?? 2)
              : Math.max(3, options.frontCount ?? 3);
          const locked = Array.from(new Set(options.lockedFront ?? []))
            .filter((d) => d >= 0 && d <= 9)
            .slice(0, pickCount);
          const ex = new Set(options.excludedFront ?? []);
          for (const d of locked) ex.delete(d);
          const avail = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].filter(
            (d) => !locked.includes(d) && !ex.has(d)
          );
          const need = Math.max(0, pickCount - locked.length);
          if (avail.length < need) return [];
          const picked = [
            ...locked,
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
        seenKeys.add(
          best.digitMode === 'direct'
            ? best.front.join('-')
            : `${best.digitMode}:${best.front.join(',')}`
        );
        results.push(best);
      }
    }
    return results;
  }

  // ---------------- KENO (KL8) ----------------
  if (cfg.category === 'keno') {
    const play = Math.max(1, Math.min(10, options.kl8Play ?? 5));
    const targetCount = Math.max(play, Math.min(16, options.frontCount ?? play));
    const lockedF = Array.from(new Set(options.lockedFront ?? []))
      .filter((n) => n >= 1 && n <= 80)
      .slice(0, targetCount);
    const excludedF = new Set(options.excludedFront ?? []);
    for (const n of lockedF) excludedF.delete(n);

    const availableF: number[] = [];
    for (let n = 1; n <= 80; n++) {
      if (!lockedF.includes(n) && !excludedF.has(n)) availableF.push(n);
    }
    const needF = Math.max(0, targetCount - lockedF.length);
    if (availableF.length < needF) return [];

    const frontWeights = buildWeights(statsSummary.frontStats, options.strategy);
    const results: GeneratedTicket[] = [];
    const seenKeys = new Set<string>();

    for (let i = 0; i < options.count; i++) {
      let best: GeneratedTicket | null = null;
      const attempts = options.strategy === 'structured' ? 60 : 12;

      for (let a = 0; a < attempts; a++) {
        const picked = [
          ...lockedF,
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
        seenKeys.add(best.front.join(','));
        results.push(best);
      }
    }
    return results;
  }

  // ---------------- LOTTO (SSQ / DLT) ----------------
  const frontTarget = Math.max(cfg.frontPick, options.frontCount ?? cfg.frontPick);
  const backTarget = Math.max(cfg.backPick, options.backCount ?? cfg.backPick);

  const lockedF = Array.from(new Set(options.lockedFront ?? []))
    .filter((n) => n >= 1 && n <= cfg.frontMax)
    .slice(0, frontTarget);
  const excludedF = new Set(options.excludedFront ?? []);
  for (const n of lockedF) excludedF.delete(n);

  const lockedB = Array.from(new Set(options.lockedBack ?? []))
    .filter((n) => n >= 1 && n <= cfg.backMax)
    .slice(0, backTarget);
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

  const needF = Math.max(0, frontTarget - lockedF.length);
  const needB = Math.max(0, backTarget - lockedB.length);
  if (availableF.length < needF || availableB.length < needB) return [];

  const frontWeights = buildWeights(statsSummary.frontStats, options.strategy);
  const backWeights = buildWeights(statsSummary.backStats, options.strategy);

  const results: GeneratedTicket[] = [];
  const seenKeys = new Set<string>();

  for (let i = 0; i < options.count; i++) {
    let bestCandidate: GeneratedTicket | null = null;
    const attempts = options.strategy === 'structured' ? 90 : 12;

    for (let a = 0; a < attempts; a++) {
      const fPicked = [
        ...lockedF,
        ...weightedSampleWithoutReplacement(availableF, frontWeights, needF),
      ].sort((x, y) => x - y);
      const bPicked = [
        ...lockedB,
        ...weightedSampleWithoutReplacement(availableB, backWeights, needB),
      ].sort((x, y) => x - y);

      const key = `${fPicked.join(',')}+${bPicked.join(',')}`;
      if (seenKeys.has(key) && a < attempts - 1) continue;

      const analysis = analyzeStructure(game, fPicked, bPicked, draws);
      const candidate: GeneratedTicket = {
        front: fPicked,
        back: bPicked,
        score: analysis.score,
        strategy: options.strategy,
      };

      if (options.strategy !== 'structured') {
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
      const key = `${bestCandidate.front.join(',')}+${bestCandidate.back.join(',')}`;
      seenKeys.add(key);
      results.push(bestCandidate);
    }
  }

  return results;
}

export interface ParsedTicketLine {
  raw: string;
  front: number[];
  back: number[];
  positions?: number[][];
  isExactGroup3Single?: boolean;
  error?: string;
}

/**
 * Unified smart line parser for all 6 games:
 * - SSQ/DLT: "07 15 17 21 27 30 + 14" | "07,15,17,21,27,30|14" | 复式
 * - FC3D/PL3/PL5:
 *     direct single: "953", "9 5 3", "78913", "7 8 9 1 3"
 *     direct 定位复式: "1,2 | 5 | 3,8" or "12 5 38" (each whitespace-separated group is a position!)
 *     group3/group6: "3 5 8", "3,5,8,9", "335"
 * - KL8: "04 05 12 29 33" (1..20 distinct numbers from 01..80)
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
    // Strip optional leading index like "1.", "1)", "第1注:", or "#1 " (never bare "01 ")
    const cleaned = raw
      .replace(/^(?:第\s*\d+\s*[注组期行][:：、.\s]*|#\d+[:：.\s]+|\d+[.)、:：]\s*)/, '')
      .trim();

    // ---------------- DIGITS ----------------
    if (cfg.category === 'digits') {
      const mode: DigitPlayMode = game === 'pl5' ? 'direct' : options.digitMode ?? 'direct';
      const expectedLen = cfg.frontPick;

      if (mode === 'direct') {
        // Case 1: pipe or slash separated positions (e.g. "1,2 | 5 | 3,8" or "12/5/38")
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
          return {
            raw,
            front: positions.map((p) => p[0]),
            back: [],
            positions,
          };
        }

        // Case 2: compact digits like "953" or "78913"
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

        // Case 3: space/comma/dash separated tokens (e.g. "9 5 3" or "12 5 38" for 定位复式)
        const tokens = cleaned.split(/[\s,，、\-—]+/).filter(Boolean);
        if (tokens.length === expectedLen && tokens.every((t) => /^\d+$/.test(t))) {
          const positions = tokens.map((t) =>
            Array.from(new Set(t.split('').map(Number))).sort((a, b) => a - b)
          );
          return {
            raw,
            front: positions.map((p) => p[0]),
            back: [],
            positions,
          };
        }

        return {
          raw,
          front: [],
          back: [],
          error: `请输入 ${expectedLen} 位数字（如 ${expectedLen === 3 ? '9 5 3 或 12|5|38' : '7 8 9 1 3'}）`,
        };
      }

      // Group3 or Group6 (3D / PL3)
      const allDigits = (cleaned.match(/\d/g) ?? []).map(Number);
      const uniqueDigits = Array.from(new Set(allDigits)).sort((a, b) => a - b);

      if (mode === 'group3') {
        if (allDigits.length === 3 && uniqueDigits.length === 2) {
          return {
            raw,
            front: allDigits,
            back: [],
            isExactGroup3Single: true,
          };
        }
        if (uniqueDigits.length < 2) {
          return {
            raw,
            front: uniqueDigits,
            back: [],
            error: '组选三至少需要 2 个不同数字（如 3 5 或单式 3 3 5）',
          };
        }
        return { raw, front: uniqueDigits, back: [] };
      }

      // group6
      if (uniqueDigits.length < 3) {
        return {
          raw,
          front: uniqueDigits,
          back: [],
          error: '组选六至少需要 3 个不同数字（0~9）',
        };
      }
      return { raw, front: uniqueDigits, back: [] };
    }

    // ---------------- KENO (KL8) ----------------
    if (cfg.category === 'keno') {
      const nums = (cleaned.match(/\d+/g) ?? []).map(Number);
      const unique = Array.from(new Set(nums)).sort((a, b) => a - b);
      const minNeed = options.kl8Play ?? 1;
      if (unique.length < minNeed) {
        return {
          raw,
          front: unique,
          back: [],
          error: `选${minNeed}玩法至少需要 ${minNeed} 个不重复号码（当前 ${unique.length} 个）`,
        };
      }
      if (unique.length > 20) {
        return {
          raw,
          front: unique,
          back: [],
          error: `单组最多支持 20 个复式号码（当前 ${unique.length} 个）`,
        };
      }
      if (unique.some((n) => n < 1 || n > 80)) {
        return {
          raw,
          front: unique,
          back: [],
          error: '快乐8号码必须在 01~80 之间',
        };
      }
      return { raw, front: unique, back: [] };
    }

    // ---------------- LOTTO (SSQ / DLT) ----------------
    const sepMatch = cleaned.match(/[+|｜\-—:：]/);
    let front: number[] = [];
    let back: number[] = [];

    if (sepMatch && sepMatch.index !== undefined) {
      const left = cleaned.slice(0, sepMatch.index);
      const right = cleaned.slice(sepMatch.index + 1);
      front = (left.match(/\d+/g) ?? []).map(Number);
      back = (right.match(/\d+/g) ?? []).map(Number);
    } else {
      const allNums = (cleaned.match(/\d+/g) ?? []).map(Number);
      if (allNums.length === cfg.frontPick + cfg.backPick) {
        front = allNums.slice(0, cfg.frontPick);
        back = allNums.slice(cfg.frontPick);
      } else {
        return {
          raw,
          front: [],
          back: [],
          error: `无法区分${cfg.frontLabel}与${cfg.backLabel}，请用 "+" 分隔（共 ${allNums.length} 个数字）`,
        };
      }
    }

    const uniqueFront = Array.from(new Set(front)).sort((a, b) => a - b);
    const uniqueBack = Array.from(new Set(back)).sort((a, b) => a - b);

    if (uniqueFront.length < cfg.frontPick) {
      return {
        raw,
        front: uniqueFront,
        back: uniqueBack,
        error: `${cfg.frontLabel}至少需要 ${cfg.frontPick} 个不重复号码`,
      };
    }
    if (uniqueBack.length < cfg.backPick) {
      return {
        raw,
        front: uniqueFront,
        back: uniqueBack,
        error: `${cfg.backLabel}至少需要 ${cfg.backPick} 个不重复号码`,
      };
    }
    if (uniqueFront.some((n) => n < 1 || n > cfg.frontMax)) {
      return {
        raw,
        front: uniqueFront,
        back: uniqueBack,
        error: `${cfg.frontLabel}号码必须在 01~${cfg.frontMax} 之间`,
      };
    }
    if (uniqueBack.some((n) => n < 1 || n > cfg.backMax)) {
      return {
        raw,
        front: uniqueFront,
        back: uniqueBack,
        error: `${cfg.backLabel}号码必须在 01~${cfg.backMax} 之间`,
      };
    }

    return { raw, front: uniqueFront, back: uniqueBack };
  });
}
