import { GAME_CONFIGS, KL8_DEFAULT_PAYOUTS } from './games';
import type { DrawRecord, GameType, PrizeTierRecord, RuleVersion } from '../types/lottery';

const MANUAL_STORAGE_KEY = 'caice_lab_manual_draws_v1';
const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

export type ManualDrawsMap = Record<GameType, DrawRecord[]>;

export const EMPTY_MANUAL_DRAWS: ManualDrawsMap = {
  ssq: [],
  dlt: [],
  fc3d: [],
  kl8: [],
  pl3: [],
  pl5: [],
};

export function loadManualDraws(): ManualDrawsMap {
  try {
    const raw = localStorage.getItem(MANUAL_STORAGE_KEY);
    if (!raw) return { ...EMPTY_MANUAL_DRAWS };
    const parsed = JSON.parse(raw) as Partial<ManualDrawsMap>;
    return {
      ssq: Array.isArray(parsed.ssq) ? parsed.ssq : [],
      dlt: Array.isArray(parsed.dlt) ? parsed.dlt : [],
      fc3d: Array.isArray(parsed.fc3d) ? parsed.fc3d : [],
      kl8: Array.isArray(parsed.kl8) ? parsed.kl8 : [],
      pl3: Array.isArray(parsed.pl3) ? parsed.pl3 : [],
      pl5: Array.isArray(parsed.pl5) ? parsed.pl5 : [],
    };
  } catch {
    return { ...EMPTY_MANUAL_DRAWS };
  }
}

export function saveManualDraws(data: ManualDrawsMap): void {
  try {
    localStorage.setItem(MANUAL_STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Merges upstream draws with user manual overrides.
 * Upstream draws ALWAYS take precedence for the same issue so manual entries
 * automatically yield once Lecai 17500 / official API publishes that issue.
 */
export function mergeDrawsWithManual(
  upstreamDraws: DrawRecord[],
  manualDraws: DrawRecord[]
): DrawRecord[] {
  if (!manualDraws || manualDraws.length === 0) return upstreamDraws;
  const map = new Map<string, DrawRecord>();
  for (const d of upstreamDraws) {
    if (d.issue) map.set(d.issue, d);
  }
  for (const m of manualDraws) {
    if (m.issue && !map.has(m.issue)) {
      map.set(m.issue, { ...m, isManual: true });
    }
  }
  return Array.from(map.values()).sort((a, b) => b.issue.localeCompare(a.issue));
}

function getWeekday(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return '';
  const dt = new Date(Date.UTC(y, m - 1, d));
  return WEEKDAYS[dt.getUTCDay()] ?? '';
}

function buildDefaultPrizes(game: GameType, pool: number): {
  ruleVersion: RuleVersion;
  prizes: PrizeTierRecord[];
} {
  if (game === 'ssq') {
    return {
      ruleVersion: 'ssq-6',
      prizes: [
        { level: 1, name: '一等奖', count: 0, amount: 5_000_000 },
        { level: 2, name: '二等奖', count: 0, amount: 150_000 },
        { level: 3, name: '三等奖', count: 0, amount: 3000 },
        { level: 4, name: '四等奖', count: 0, amount: 200 },
        { level: 5, name: '五等奖', count: 0, amount: 10 },
        { level: 6, name: '六等奖', count: 0, amount: 5 },
      ],
    };
  }
  if (game === 'dlt') {
    const boosted = pool >= 800_000_000;
    return {
      ruleVersion: 'dlt-2026-7',
      prizes: [
        { level: 1, name: '一等奖', count: 0, amount: 10_000_000, addCount: 0, addAmount: 8_000_000 },
        { level: 2, name: '二等奖', count: 0, amount: 150_000, addCount: 0, addAmount: 120_000 },
        { level: 3, name: '三等奖', count: 0, amount: boosted ? 6666 : 5000 },
        { level: 4, name: '四等奖', count: 0, amount: boosted ? 380 : 300 },
        { level: 5, name: '五等奖', count: 0, amount: boosted ? 200 : 150 },
        { level: 6, name: '六等奖', count: 0, amount: boosted ? 18 : 15 },
        { level: 7, name: '七等奖', count: 0, amount: boosted ? 7 : 5 },
      ],
    };
  }
  if (game === 'fc3d' || game === 'pl3') {
    return {
      ruleVersion: 'digits-3',
      prizes: [
        { level: 1, code: 'direct', name: '直选', count: 0, amount: 1040 },
        { level: 2, code: 'group3', name: '组选三', count: 0, amount: 346 },
        { level: 3, code: 'group6', name: '组选六', count: 0, amount: 173 },
      ],
    };
  }
  if (game === 'pl5') {
    return {
      ruleVersion: 'digits-5',
      prizes: [{ level: 1, code: 'direct', name: '一等奖', count: 0, amount: 100_000 }],
    };
  }
  // kl8
  const prizes: PrizeTierRecord[] = Object.entries(KL8_DEFAULT_PAYOUTS).map(
    ([code, amount], idx) => {
      const m = code.match(/^x(\d+)z(\d+)$/);
      return {
        level: idx + 1,
        code,
        name: m ? `选${m[1]}中${m[2]}` : code,
        count: 0,
        amount,
      };
    }
  );
  return { ruleVersion: 'kl8-2026', prizes };
}

export interface ParsedManualNumbers {
  front: number[];
  back: number[];
  error?: string;
}

export function parseManualDrawInput(game: GameType, raw: string): ParsedManualNumbers {
  const cfg = GAME_CONFIGS[game];
  const cleaned = raw
    .trim()
    .replace(/[，、；;]/g, ' ')
    .replace(/[＋|:/]/g, '+')
    .replace(/\s+/g, ' ');

  if (!cleaned) {
    return { front: [], back: [], error: '请输入开奖号码' };
  }

  if (cfg.category === 'digits') {
    // Allow "955" or "9 5 5" or "50908" or "5 0 9 0 8"
    let digits: number[];
    if (/^\d+$/.test(cleaned) && cleaned.length === cfg.frontPick) {
      digits = cleaned.split('').map(Number);
    } else {
      const tokens = cleaned.split(/[\s+-]+/).filter(Boolean);
      if (tokens.length === 1 && tokens[0].length === cfg.frontPick && /^\d+$/.test(tokens[0])) {
        digits = tokens[0].split('').map(Number);
      } else {
        digits = tokens.map(Number);
      }
    }
    if (
      digits.length !== cfg.frontPick ||
      digits.some((n) => !Number.isInteger(n) || n < 0 || n > 9)
    ) {
      return {
        front: [],
        back: [],
        error: `${cfg.shortName}需要正好 ${cfg.frontPick} 位 0~9 的数字（按位置顺序，例如 ${cfg.frontPick === 3 ? '9 5 5 或 955' : '5 0 9 0 8 或 50908'}）`,
      };
    }
    return { front: digits, back: [] };
  }

  if (cfg.category === 'keno') {
    const nums = cleaned
      .split(/[\s+-]+/)
      .filter(Boolean)
      .map(Number);
    if (nums.some((n) => !Number.isInteger(n) || n < 1 || n > 80)) {
      return { front: [], back: [], error: '快乐8号码必须为 01~80 之间的整数' };
    }
    const unique = Array.from(new Set(nums)).sort((a, b) => a - b);
    if (unique.length !== 20) {
      return {
        front: [],
        back: [],
        error: `快乐8开奖号码需输入 20 个不重复的 01~80 数字（当前解析到 ${unique.length} 个）`,
      };
    }
    return { front: unique, back: [] };
  }

  // Lotto (SSQ / DLT)
  let frontRaw: number[] = [];
  let backRaw: number[] = [];

  if (cleaned.includes('+')) {
    const parts = cleaned.split('+');
    if (parts.length !== 2) {
      return { front: [], back: [], error: '请使用一个 + 号分隔前后区号码' };
    }
    frontRaw = parts[0].trim().split(/\s+/).filter(Boolean).map(Number);
    backRaw = parts[1].trim().split(/\s+/).filter(Boolean).map(Number);
  } else {
    const all = cleaned.split(/\s+/).filter(Boolean).map(Number);
    if (all.length === cfg.frontPick + cfg.backPick) {
      frontRaw = all.slice(0, cfg.frontPick);
      backRaw = all.slice(cfg.frontPick);
    } else {
      return {
        front: [],
        back: [],
        error: `请输入 ${cfg.frontPick} 个${cfg.frontLabel} + ${cfg.backPick} 个${cfg.backLabel}（用 + 或空格分隔）`,
      };
    }
  }

  if (
    frontRaw.some((n) => !Number.isInteger(n) || n < cfg.frontMin || n > cfg.frontMax)
  ) {
    return {
      front: [],
      back: [],
      error: `${cfg.frontLabel}范围应为 01~${cfg.frontMax}`,
    };
  }
  if (backRaw.some((n) => !Number.isInteger(n) || n < 1 || n > cfg.backMax)) {
    return {
      front: [],
      back: [],
      error: `${cfg.backLabel}范围应为 01~${cfg.backMax}`,
    };
  }

  const front = Array.from(new Set(frontRaw)).sort((a, b) => a - b);
  const back = Array.from(new Set(backRaw)).sort((a, b) => a - b);
  if (front.length !== cfg.frontPick) {
    return {
      front: [],
      back: [],
      error: `${cfg.frontLabel}需要 ${cfg.frontPick} 个不重复数字（当前 ${front.length} 个）`,
    };
  }
  if (back.length !== cfg.backPick) {
    return {
      front: [],
      back: [],
      error: `${cfg.backLabel}需要 ${cfg.backPick} 个不重复数字（当前 ${back.length} 个）`,
    };
  }

  return { front, back };
}

export function buildManualDrawRecord(params: {
  game: GameType;
  issue: string;
  date: string;
  front: number[];
  back: number[];
  poolYi?: number;
}): DrawRecord {
  const { game, date, front, back } = params;
  const issueTrim = params.issue.trim();
  const normalizedIssue =
    (game === 'dlt' || game === 'pl3' || game === 'pl5') &&
    issueTrim.length === 7 &&
    issueTrim.startsWith('20')
      ? issueTrim.slice(2)
      : issueTrim;

  const pool =
    params.poolYi && Number.isFinite(params.poolYi) && params.poolYi > 0
      ? Math.round(params.poolYi * 1e8)
      : game === 'dlt'
        ? 850_000_000
        : 0;

  const { ruleVersion, prizes } = buildDefaultPrizes(game, pool);

  return {
    game,
    issue: normalizedIssue,
    date,
    weekday: getWeekday(date),
    front,
    back,
    sales: 0,
    pool,
    ruleVersion,
    prizes,
    note: '手动补录开奖（乐彩网同步到同期官方公告后将自动替换）',
    isManual: true,
  };
}
