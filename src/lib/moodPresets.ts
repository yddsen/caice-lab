import type { DigitPlayMode, DrawRecord, GameType, PickerStrategy } from '../types/lottery';
import { GAME_CONFIGS } from './games';
import type { PurchaseMethodTag } from './journal';
import { calcBetCount, calcDigitsBetCount, calcKl8BetCount } from './math';
import { generateTickets } from './picker';

export interface MoodPresetTicket {
  front: number[];
  back: number[];
  positions?: number[][];
  digitMode?: DigitPlayMode;
  kl8Play?: number;
  label: string; // e.g. '直选 · 真随机' or '组选六 · 结构优选'
  betCount: number;
  cost: number;
}

export interface MoodPresetDefinition {
  id: string;
  title: string;
  moodBadge: string;
  budgetText: string;
  hitFeel: string; // e.g. '中奖体验高 (1/166.7)'
  description: string;
  methodTag: PurchaseMethodTag;
  build: (game: GameType, draws: DrawRecord[]) => MoodPresetTicket[];
}

function makeTicket(
  game: GameType,
  draws: DrawRecord[],
  opts: {
    strategy: PickerStrategy;
    label: string;
    frontCount?: number;
    backCount?: number;
    digitMode?: DigitPlayMode;
    kl8Play?: number;
  }
): MoodPresetTicket | null {
  const cfg = GAME_CONFIGS[game];
  const res = generateTickets(game, draws, {
    strategy: opts.strategy,
    count: 1,
    frontCount: opts.frontCount,
    backCount: opts.backCount,
    digitMode: opts.digitMode,
    kl8Play: opts.kl8Play,
  });
  const g = res[0];
  if (!g) return null;

  let betCount = 1;
  if (cfg.category === 'lotto') {
    betCount = calcBetCount(game, g.front.length, g.back.length);
  } else if (cfg.category === 'keno') {
    betCount = calcKl8BetCount(g.front.length, opts.kl8Play ?? g.front.length);
  } else {
    const dm = game === 'pl5' ? 'direct' : opts.digitMode ?? 'direct';
    const pos = g.positions ?? (dm === 'direct' ? g.front.map((d) => [d]) : []);
    betCount = calcDigitsBetCount(game, dm, pos, g.front);
  }

  return {
    front: g.front,
    back: g.back,
    positions: g.positions,
    digitMode: g.digitMode,
    kl8Play: g.kl8Play,
    label: opts.label,
    betCount,
    cost: betCount * cfg.basePrice,
  };
}

function collectMany(
  game: GameType,
  draws: DrawRecord[],
  specs: Array<Parameters<typeof makeTicket>[2]>
): MoodPresetTicket[] {
  const list: MoodPresetTicket[] = [];
  const seen = new Set<string>();
  for (const spec of specs) {
    let picked: MoodPresetTicket | null = null;
    for (let attempt = 0; attempt < 10; attempt++) {
      const cand = makeTicket(game, draws, spec);
      if (!cand) break;
      const key = `${cand.digitMode ?? ''}-${cand.kl8Play ?? ''}-${cand.front.join(',')}+${cand.back.join(',')}`;
      if (!seen.has(key)) {
        seen.add(key);
        picked = cand;
        break;
      }
      picked = cand;
    }
    if (picked) list.push(picked);
  }
  return list;
}

const DIGITS3_PRESETS: MoodPresetDefinition[] = [
  {
    id: 'd3-feelgood-g6',
    title: '小奖正反馈 · 组六轻体验',
    moodBadge: '图个常中开心',
    budgetText: '¥6（3注组六）',
    hitFeel: '单注中奖率 1/166.7（直选的 6 倍）',
    description: '不想总陪跑？用 3 组不同数字的组选六分散覆盖，大幅提升小奖正反馈体验，中一注得 ¥173。',
    methodTag: '冷热/结构优选',
    build: (game, draws) =>
      collectMany(game, draws, [
        { strategy: 'fusion80', digitMode: 'group6', frontCount: 3, label: '组选六 · 六法综合' },
        { strategy: 'cycle', digitMode: 'group6', frontCount: 3, label: '组选六 · 周期法' },
        { strategy: 'sizePattern', digitMode: 'group6', frontCount: 3, label: '组选六 · 大小排列' },
      ]),
  },
  {
    id: 'd3-zen-4yuan',
    title: '佛系日常 · 4元双拼仪式感',
    moodBadge: '零压力不纠结',
    budgetText: '¥4（1直选 + 1组六）',
    hitFeel: '花一杯水钱买今晚期待感',
    description: '1 注真随机直选留个 ¥1,040 的念想 + 1 注组选六保底小奖体验，不看折线不内耗。',
    methodTag: '真随机机选',
    build: (game, draws) =>
      collectMany(game, draws, [
        { strategy: 'random', digitMode: 'direct', label: '直选 · 真随机（博¥1,040）' },
        { strategy: 'fusion80', digitMode: 'group6', frontCount: 3, label: '组选六 · 六法融合（¥173）' },
      ]),
  },
  {
    id: 'd3-attack-defend',
    title: '攻守兼备 · 6元标准组合包',
    moodBadge: '稳中带冲',
    budgetText: '¥6（1直选 + 2组六）',
    hitFeel: '高赔率与高命中兼顾',
    description: '1 注结构优选直选冲千元奖金，搭配 2 注冷热均衡组选六平滑手气，预算死守 ¥6。',
    methodTag: '冷热/结构优选',
    build: (game, draws) =>
      collectMany(game, draws, [
        { strategy: 'fusion80', digitMode: 'direct', label: '直选 · 六法综合（¥1,040）' },
        { strategy: 'transition', digitMode: 'group6', frontCount: 3, label: '组选六 · 状态转移（¥173）' },
        { strategy: 'diff', digitMode: 'group6', frontCount: 3, label: '组选六 · 数差优选（¥173）' },
      ]),
  },
  {
    id: 'd3-pair-hunter',
    title: '对子奇兵 · 组三小博',
    moodBadge: '想搏对子形态',
    budgetText: '¥4（2注组三）',
    hitFeel: '2 码双向包组三（¥346）',
    description: '觉得近期可能出“两同+一不同”对子号时轻松玩一把：精选 2 码组成 2 注组选三，¥4 博 ¥346。',
    methodTag: '灵感自选',
    build: (game, draws) =>
      collectMany(game, draws, [
        { strategy: 'transition', digitMode: 'group3', frontCount: 2, label: '组选三复式 · 状态转移2码（2注）' },
      ]),
  },
];

const PL5_PRESETS: MoodPresetDefinition[] = [
  {
    id: 'pl5-zen-2yuan',
    title: '佛系梦想 · 2元十万入场券',
    moodBadge: '极致轻预算',
    budgetText: '¥2（1注直选）',
    hitFeel: '花 ¥2 博固定 ¥100,000',
    description: '排列5 头奖概率十万分之一，最轻松的心态就是每期 ¥2 真随机机选 1 注，中了狂喜、没中无痛。',
    methodTag: '真随机机选',
    build: (game, draws) =>
      collectMany(game, draws, [
        { strategy: 'random', digitMode: 'direct', label: '5位直选 · 真随机' },
      ]),
  },
  {
    id: 'pl5-dual-4yuan',
    title: '双路不纠结 · 4元双拼',
    moodBadge: '日常仪式感',
    budgetText: '¥4（2注直选）',
    hitFeel: '纯随机 + 结构均衡各 1 注',
    description: '1 注密码学真随机 + 1 注和值/奇偶均衡组合，两套思路一次带走，花销严格封顶 ¥4。',
    methodTag: '真随机机选',
    build: (game, draws) =>
      collectMany(game, draws, [
        { strategy: 'random', digitMode: 'direct', label: '5位直选 · 真随机' },
        { strategy: 'fusion80', digitMode: 'direct', label: '5位直选 · 六法综合' },
      ]),
  },
  {
    id: 'pl5-matrix-10yuan',
    title: '五位分散体验 · 10元5注包',
    moodBadge: '拉满对位爽感',
    budgetText: '¥10（5注直选）',
    hitFeel: '分散覆盖多位数字，开奖有参与感',
    description: '用 ¥10 封顶生成 5 组风格各异的 5 位号码（真随机 + 冷热均衡 + 结构优选），适合周末放松体验。',
    methodTag: '冷热/结构优选',
    build: (game, draws) =>
      collectMany(game, draws, [
        { strategy: 'fusion80', digitMode: 'direct', label: '5位直选 · 六法综合' },
        { strategy: 'cycle', digitMode: 'direct', label: '5位直选 · 周期法' },
        { strategy: 'distance', digitMode: 'direct', label: '5位直选 · 距离法' },
        { strategy: 'transition', digitMode: 'direct', label: '5位直选 · 状态转移' },
        { strategy: 'sizePattern', digitMode: 'direct', label: '5位直选 · 大小排列' },
      ]),
  },
];

const KL8_PRESETS: MoodPresetDefinition[] = [
  {
    id: 'kl8-happy-small',
    title: '高频小确幸 · 选二 + 选三',
    moodBadge: '中奖体验最高',
    budgetText: '¥4（选二 + 选三各1注）',
    hitFeel: '选二中奖率 1/16.6，体验最温和',
    description: '不想空手而归？选二中二得 ¥19、选三中二就有 ¥3，正反馈频率远高于高选玩法。',
    methodTag: '真随机机选',
    build: (game, draws) =>
      collectMany(game, draws, [
        { strategy: 'fusion80', kl8Play: 2, frontCount: 2, label: '快乐8 · 选二六法融合（中2得¥19）' },
        { strategy: 'cycle', kl8Play: 3, frontCount: 3, label: '快乐8 · 选三周期法（中3得¥52）' },
      ]),
  },
  {
    id: 'kl8-balanced-x5',
    title: '黄金平衡 · 选五双拼',
    moodBadge: '口碑最稳玩法',
    budgetText: '¥4（2注选五）',
    hitFeel: '中3/4/5均有奖，最高 ¥1,000',
    description: '选五兼顾中奖频率与千元上限，1 注真随机 + 1 注四区均衡选号，日常体验极佳。',
    methodTag: '冷热/结构优选',
    build: (game, draws) =>
      collectMany(game, draws, [
        { strategy: 'random', kl8Play: 5, frontCount: 5, label: '快乐8 · 选五真随机' },
        { strategy: 'fusion80', kl8Play: 5, frontCount: 5, label: '快乐8 · 选五六法融合' },
      ]),
  },
  {
    id: 'kl8-zero-egg',
    title: '反向彩蛋 · 选十“全不中也有奖”',
    moodBadge: '趣味防空军',
    budgetText: '¥2（1注选十）',
    hitFeel: '中5~10有奖，中0也能拿回 ¥2',
    description: '快乐8 独有乐趣：选 10 个球，中得多博 500 万，万一完美避开全部 20 个开奖球也能拿回 ¥2 彩蛋！',
    methodTag: '真随机机选',
    build: (game, draws) =>
      collectMany(game, draws, [
        { strategy: 'random', kl8Play: 10, frontCount: 10, label: '快乐8 · 选十（含全不中奖）' },
      ]),
  },
];

const LOTTO_PRESETS: MoodPresetDefinition[] = [
  {
    id: 'lotto-antishare-2yuan',
    title: '防撞车极简 · 2元真随机',
    moodBadge: '博弈最优解',
    budgetText: '¥2（1注单式）',
    hitFeel: '避开生日扎堆，少与人平分头奖',
    description: '密码学真随机避开人脑偏好的生日号与对称图形，零纠结、零精神内耗，花 ¥2 买份期待。',
    methodTag: '真随机机选',
    build: (game, draws) =>
      collectMany(game, draws, [
        { strategy: 'random', label: '标准单式 · 真随机机选' },
      ]),
  },
  {
    id: 'lotto-dual-4yuan',
    title: '理性双拼 · 4元日常组合',
    moodBadge: '最推荐日常节奏',
    budgetText: '¥4（2注单式）',
    hitFeel: '真随机 + 结构优选一次配齐',
    description: '1 注完全真随机 + 1 注和值/三区/AC值均衡组合，固定 ¥4 封顶，既省心又有参与感。',
    methodTag: '冷热/结构优选',
    build: (game, draws) =>
      collectMany(game, draws, [
        { strategy: 'random', label: '标准单式 · 真随机机选' },
        { strategy: 'fusion80', label: '标准单式 · 六法综合融合' },
      ]),
  },
  {
    id: 'lotto-light-combo',
    title: '周末轻复式 · 提高小奖覆盖',
    moodBadge: '小奖体验升级',
    budgetText: '¥12~¥14（1组小复式）',
    hitFeel: '多选 1 码，中奖面明显放大',
    description: '偶尔想拉高小奖命中体验时的克制复式（双色球 7+1 ¥14 / 大乐透 6+2 ¥12），明码标价不超支。',
    methodTag: '冷热/结构优选',
    build: (game, draws) => {
      const cfg = GAME_CONFIGS[game];
      return collectMany(game, draws, [
        {
          strategy: 'fusion80',
          frontCount: cfg.frontPick + 1,
          backCount: cfg.backPick,
          label: `轻复式 ${cfg.frontPick + 1}+${cfg.backPick} · 六法综合`,
        },
      ]);
    },
  },
];

export function getMoodPresetsForGame(game: GameType): MoodPresetDefinition[] {
  if (game === 'fc3d' || game === 'pl3') return DIGITS3_PRESETS;
  if (game === 'pl5') return PL5_PRESETS;
  if (game === 'kl8') return KL8_PRESETS;
  return LOTTO_PRESETS;
}
