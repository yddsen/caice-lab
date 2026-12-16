import type { GameConfig, GameType } from '../types/lottery';

export const GAME_LIST: GameType[] = ['ssq', 'fc3d', 'kl8', 'dlt', 'pl3', 'pl5'];

export const GAME_CONFIGS: Record<GameType, GameConfig> = {
  ssq: {
    id: 'ssq',
    category: 'lotto',
    group: 'welfare',
    name: '福彩双色球',
    shortName: '双色球',
    badge: '6+1',
    issuer: '中国福利彩票',
    schedule: '每周二、四、日 21:15 开奖',
    drawDays: [0, 2, 4],
    drawHour: 21,
    drawMinute: 15,
    frontLabel: '红球',
    backLabel: '蓝球',
    frontMin: 1,
    frontMax: 33,
    frontPick: 6,
    backMax: 16,
    backPick: 1,
    zones: [
      [1, 11],
      [12, 22],
      [23, 33],
    ],
    healthySumRange: [75, 130],
    healthySpanRange: [18, 30],
    basePrice: 2,
    jackpotOdds: 17_721_088,
    jackpotLabel: '1 / 17,721,088',
  },
  fc3d: {
    id: 'fc3d',
    category: 'digits',
    group: 'welfare',
    name: '福彩 3D',
    shortName: '福彩3D',
    badge: '3位',
    issuer: '中国福利彩票',
    schedule: '每日 21:15 开奖',
    drawDays: [0, 1, 2, 3, 4, 5, 6],
    drawHour: 21,
    drawMinute: 15,
    frontLabel: '号码',
    backLabel: '',
    frontMin: 0,
    frontMax: 9,
    frontPick: 3,
    backMax: 0,
    backPick: 0,
    positionLabels: ['百位', '十位', '个位'],
    zones: [
      [0, 3],
      [4, 6],
      [7, 9],
    ],
    healthySumRange: [9, 18],
    healthySpanRange: [3, 7],
    basePrice: 2,
    jackpotOdds: 1_000,
    jackpotLabel: '1 / 1,000（直选）',
  },
  kl8: {
    id: 'kl8',
    category: 'keno',
    group: 'welfare',
    name: '福彩快乐8',
    shortName: '快乐8',
    badge: '80选20',
    issuer: '中国福利彩票',
    schedule: '每日 21:30 开奖',
    drawDays: [0, 1, 2, 3, 4, 5, 6],
    drawHour: 21,
    drawMinute: 30,
    frontLabel: '号码',
    backLabel: '',
    frontMin: 1,
    frontMax: 80,
    frontPick: 20,
    backMax: 0,
    backPick: 0,
    zones: [
      [1, 20],
      [21, 40],
      [41, 60],
      [61, 80],
    ],
    healthySumRange: [700, 920],
    healthySpanRange: [65, 79],
    basePrice: 2,
    jackpotOdds: 8_911_711,
    jackpotLabel: '1 / 8,911,711（选十中十）',
  },
  dlt: {
    id: 'dlt',
    category: 'lotto',
    group: 'sports',
    name: '体彩超级大乐透',
    shortName: '大乐透',
    badge: '5+2',
    issuer: '中国体育彩票',
    schedule: '每周一、三、六 21:25 开奖',
    drawDays: [1, 3, 6],
    drawHour: 21,
    drawMinute: 25,
    frontLabel: '前区',
    backLabel: '后区',
    frontMin: 1,
    frontMax: 35,
    frontPick: 5,
    backMax: 12,
    backPick: 2,
    zones: [
      [1, 12],
      [13, 24],
      [25, 35],
    ],
    healthySumRange: [65, 115],
    healthySpanRange: [18, 32],
    basePrice: 2,
    additionalPrice: 3,
    jackpotOdds: 21_425_712,
    jackpotLabel: '1 / 21,425,712',
  },
  pl3: {
    id: 'pl3',
    category: 'digits',
    group: 'sports',
    name: '体彩排列3',
    shortName: '排列3',
    badge: '3位',
    issuer: '中国体育彩票',
    schedule: '每日 21:25 开奖',
    drawDays: [0, 1, 2, 3, 4, 5, 6],
    drawHour: 21,
    drawMinute: 25,
    frontLabel: '号码',
    backLabel: '',
    frontMin: 0,
    frontMax: 9,
    frontPick: 3,
    backMax: 0,
    backPick: 0,
    positionLabels: ['百位', '十位', '个位'],
    zones: [
      [0, 3],
      [4, 6],
      [7, 9],
    ],
    healthySumRange: [9, 18],
    healthySpanRange: [3, 7],
    basePrice: 2,
    jackpotOdds: 1_000,
    jackpotLabel: '1 / 1,000（直选）',
  },
  pl5: {
    id: 'pl5',
    category: 'digits',
    group: 'sports',
    name: '体彩排列5',
    shortName: '排列5',
    badge: '5位',
    issuer: '中国体育彩票',
    schedule: '每日 21:25 开奖',
    drawDays: [0, 1, 2, 3, 4, 5, 6],
    drawHour: 21,
    drawMinute: 25,
    frontLabel: '号码',
    backLabel: '',
    frontMin: 0,
    frontMax: 9,
    frontPick: 5,
    backMax: 0,
    backPick: 0,
    positionLabels: ['万位', '千位', '百位', '十位', '个位'],
    zones: [
      [0, 3],
      [4, 6],
      [7, 9],
    ],
    healthySumRange: [16, 29],
    healthySpanRange: [4, 8],
    basePrice: 2,
    jackpotOdds: 100_000,
    jackpotLabel: '1 / 100,000',
  },
};

export interface RuleReferenceRow {
  level: string;
  condition: string;
  basePrize: string;
  boostedPrize?: string;
  odds: string;
}

export const SSQ_RULE_TABLE: RuleReferenceRow[] = [
  { level: '一等奖', condition: '6红 + 1蓝', basePrize: '浮动（最高1,000万）', odds: '1 / 17,721,088' },
  { level: '二等奖', condition: '6红 + 0蓝', basePrize: '浮动（当期高等奖25%）', odds: '1 / 1,181,406' },
  { level: '三等奖', condition: '5红 + 1蓝', basePrize: '固定 3,000 元', odds: '1 / 109,389' },
  { level: '四等奖', condition: '5红+0蓝 或 4红+1蓝', basePrize: '固定 200 元', odds: '1 / 2,303' },
  { level: '五等奖', condition: '4红+0蓝 或 3红+1蓝', basePrize: '固定 10 元', odds: '1 / 129' },
  { level: '六等奖', condition: '2红+1蓝 / 1红+1蓝 / 0红+1蓝', basePrize: '固定 5 元', odds: '1 / 16' },
];

export const DLT_2026_RULE_TABLE: RuleReferenceRow[] = [
  {
    level: '一等奖',
    condition: '5前 + 2后',
    basePrize: '浮动（支持+1元追加）',
    boostedPrize: '浮动（最高1,000万+追加）',
    odds: '1 / 21,425,712',
  },
  {
    level: '二等奖',
    condition: '5前 + 1后',
    basePrize: '浮动（支持+1元追加）',
    boostedPrize: '浮动（支持追加+80%）',
    odds: '1 / 1,071,286',
  },
  {
    level: '三等奖',
    condition: '5前+0后 或 4前+2后',
    basePrize: '5,000 元',
    boostedPrize: '6,666 元',
    odds: '1 / 109,875',
  },
  {
    level: '四等奖',
    condition: '4前 + 1后',
    basePrize: '300 元',
    boostedPrize: '380 元',
    odds: '1 / 7,142',
  },
  {
    level: '五等奖',
    condition: '4前+0后 或 3前+2后',
    basePrize: '150 元',
    boostedPrize: '200 元',
    odds: '1 / 2,354',
  },
  {
    level: '六等奖',
    condition: '3前+1后 或 2前+2后',
    basePrize: '15 元',
    boostedPrize: '18 元',
    odds: '1 / 206',
  },
  {
    level: '七等奖',
    condition: '3+0 / 2+1 / 1+2 / 0+2',
    basePrize: '5 元',
    boostedPrize: '7 元',
    odds: '1 / 16.5',
  },
];

export const DIGITS3_RULE_TABLE: RuleReferenceRow[] = [
  { level: '直选（单选）', condition: '百、十、个位数字与顺序完全一致', basePrize: '固定 1,040 元', odds: '1 / 1,000' },
  { level: '组选三', condition: '开奖号为“两同+一不同”（组三形态），不限顺序一致', basePrize: '固定 346 元', odds: '1 / 333.3' },
  { level: '组选六', condition: '开奖号三个数字互不相同（组六形态），不限顺序一致', basePrize: '固定 173 元', odds: '1 / 166.7' },
];

export const PL5_RULE_TABLE: RuleReferenceRow[] = [
  { level: '一等奖（直选）', condition: '万、千、百、十、个 5 位数字与顺序完全一致', basePrize: '固定 100,000 元', odds: '1 / 100,000' },
];

export const KL8_RULE_TABLE: RuleReferenceRow[] = [
  { level: '选十', condition: '中10/9/8/7/6/5 或 中0（全不中）', basePrize: '浮动最高500万 / 8000 / 720 / 80 / 5 / 3 / 2 元', odds: '中10：1 / 8,911,711' },
  { level: '选九', condition: '中9/8/7/6/5/4 或 中0（全不中）', basePrize: '25万 / 2000 / 225 / 22 / 5 / 3 / 2 元', odds: '中9：1 / 1,380,688' },
  { level: '选八', condition: '中8/7/6/5/4 或 中0（全不中）', basePrize: '5万 / 800 / 80 / 10 / 3 / 2 元', odds: '中8：1 / 230,115' },
  { level: '选七', condition: '中7/6/5/4 或 中0（全不中）', basePrize: '8,500 / 300 / 30 / 4 / 2 元', odds: '中7：1 / 40,979' },
  { level: '选六', condition: '中6 / 中5 / 中4 / 中3', basePrize: '2,880 / 30 / 10 / 3 元', odds: '中6：1 / 7,753' },
  { level: '选五', condition: '中5 / 中4 / 中3', basePrize: '1,000 / 20 / 3 元', odds: '中5：1 / 1,551' },
  { level: '选四', condition: '中4 / 中3 / 中2', basePrize: '93 / 5 / 3 元', odds: '中4：1 / 326' },
  { level: '选三', condition: '中3 / 中2', basePrize: '52 / 3 元', odds: '中3：1 / 72' },
  { level: '选二', condition: '中2', basePrize: '19 元', odds: '中2：1 / 16.6' },
  { level: '选一', condition: '中1', basePrize: '4.5 元', odds: '中1：1 / 4' },
];

export const KL8_DEFAULT_PAYOUTS: Record<string, number> = {
  x10z10: 5_000_000,
  x10z9: 8000,
  x10z8: 720,
  x10z7: 80,
  x10z6: 5,
  x10z5: 3,
  x10z0: 2,
  x9z9: 250_000,
  x9z8: 2000,
  x9z7: 225,
  x9z6: 22,
  x9z5: 5,
  x9z4: 3,
  x9z0: 2,
  x8z8: 50_000,
  x8z7: 800,
  x8z6: 80,
  x8z5: 10,
  x8z4: 3,
  x8z0: 2,
  x7z7: 8500,
  x7z6: 300,
  x7z5: 30,
  x7z4: 4,
  x7z0: 2,
  x6z6: 2880,
  x6z5: 30,
  x6z4: 10,
  x6z3: 3,
  x5z5: 1000,
  x5z4: 20,
  x5z3: 3,
  x4z4: 93,
  x4z3: 5,
  x4z2: 3,
  x3z3: 52,
  x3z2: 3,
  x2z2: 19,
  x1z1: 4.5,
};

export function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

export function formatBallNumber(game: GameType, n: number): string {
  return GAME_CONFIGS[game].category === 'digits' ? String(n) : pad2(n);
}

export function formatCurrency(amount: number): string {
  const isFrac = Math.abs(amount - Math.round(amount)) > 0.001;
  if (isFrac) {
    return `¥${amount.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 2 })}`;
  }
  return `¥${Math.round(amount).toLocaleString('zh-CN')}`;
}

export function formatWanYi(amount: number): string {
  if (!amount || amount <= 0) return '--';
  if (amount >= 1e8) {
    return `${(amount / 1e8).toFixed(2)} 亿元`;
  }
  if (amount >= 1e4) {
    return `${(amount / 1e4).toFixed(1)} 万元`;
  }
  return `${Math.round(amount).toLocaleString('zh-CN')} 元`;
}

export function formatTimeAgo(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return iso;
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return '刚刚';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} 分钟前`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} 小时前`;
  return iso.slice(0, 10);
}

export function getBeijingNow(): {
  dateStr: string;
  dayOfWeek: number;
  hour: number;
  minute: number;
} {
  const bjt = new Date(Date.now() + 8 * 3600 * 1000);
  const y = bjt.getUTCFullYear();
  const m = pad2(bjt.getUTCMonth() + 1);
  const d = pad2(bjt.getUTCDate());
  return {
    dateStr: `${y}-${m}-${d}`,
    dayOfWeek: bjt.getUTCDay(),
    hour: bjt.getUTCHours(),
    minute: bjt.getUTCMinutes(),
  };
}

/**
 * Returns the latest draw date (YYYY-MM-DD in Beijing Time) expected to be published
 * once Beijing Time passes 22:00 on a draw day.
 */
export function getExpectedLatestDrawDate(game: GameType): string {
  const cfg = GAME_CONFIGS[game];
  const nowBjt = new Date(Date.now() + 8 * 3600 * 1000);
  const hour = nowBjt.getUTCHours();

  for (let back = 0; back <= 7; back++) {
    const dt = new Date(nowBjt.getTime() - back * 86400 * 1000);
    const dow = dt.getUTCDay();
    if (!cfg.drawDays.includes(dow)) continue;
    // Today's draw is expected once Beijing time reaches 22:00
    if (back === 0 && hour < 22) continue;
    return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
  }
  return '';
}

export function isLatestDrawBehindSchedule(game: GameType, latestDate?: string): boolean {
  const expected = getExpectedLatestDrawDate(game);
  if (!expected) return false;
  if (!latestDate) return true;
  return latestDate < expected;
}

export function getNextDrawSummary(game: GameType): string {
  const cfg = GAME_CONFIGS[game];
  const { dayOfWeek: todayDay, hour, minute } = getBeijingNow();

  for (let offset = 0; offset <= 7; offset++) {
    const candidateDay = (todayDay + offset) % 7;
    if (!cfg.drawDays.includes(candidateDay)) continue;
    if (
      offset === 0 &&
      (hour > cfg.drawHour || (hour === cfg.drawHour && minute >= cfg.drawMinute))
    ) {
      continue;
    }
    const dayLabels = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    const timeStr = `${cfg.drawHour}:${pad2(cfg.drawMinute)}`;
    if (offset === 0) return `今晚 ${timeStr} 开奖`;
    if (offset === 1) return `明天（${dayLabels[candidateDay]}）${timeStr}`;
    return `${offset} 天后（${dayLabels[candidateDay]}）${timeStr}`;
  }
  return cfg.schedule;
}
