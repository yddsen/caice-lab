export type GameType = 'ssq' | 'dlt' | 'fc3d' | 'kl8' | 'pl3' | 'pl5';

export type GameCategory = 'lotto' | 'digits' | 'keno';

export type RuleVersion =
  | 'ssq-6'
  | 'dlt-2026-7'
  | 'dlt-legacy-9'
  | 'digits-3'
  | 'digits-5'
  | 'kl8-2026';

export type DigitPlayMode = 'direct' | 'group3' | 'group6';

export interface PrizeTierRecord {
  level: number;
  code?: string; // e.g. 'x10z9' for KL8, 'direct' / 'group3' / 'group6' for 3D/PL3
  name: string;
  count: number;
  amount: number;
  addCount?: number;
  addAmount?: number;
}

export interface DrawRecord {
  game: GameType;
  issue: string;
  date: string;
  weekday: string;
  /**
   * - lotto (SSQ/DLT): sorted ascending red/front balls
   * - digits (FC3D/PL3/PL5): POSITIONAL ordered digits (0..9, repeats allowed! DO NOT SORT)
   * - keno (KL8): 20 sorted ascending balls (1..80)
   */
  front: number[];
  /** Only used by lotto (SSQ/DLT); empty array for digits & keno */
  back: number[];
  sales: number;
  pool: number;
  ruleVersion: RuleVersion;
  prizes: PrizeTierRecord[];
  note?: string;
}

export type DataSource = 'live' | 'edge-cache' | 'kv-cache' | 'snapshot';

export interface DrawsPayload {
  game: GameType;
  source: DataSource;
  updatedAt: string;
  colo?: string;
  total: number;
  draws: DrawRecord[];
}

export interface SavedTicket {
  id: string;
  game: GameType;
  /**
   * - lotto / keno: selected front balls
   * - digits direct: flat positional single ticket (length 3 or 5)
   * - digits group3/group6: selected digits (unordered)
   */
  front: number[];
  back: number[];
  /** Optional multi-digit per position for digits 定位复式 */
  positions?: number[][];
  /** Play mode: 'direct' | 'group3' | 'group6' for 3D/PL3, or 1..10 for KL8 选N */
  digitMode?: DigitPlayMode;
  kl8Play?: number;
  strategy?: string;
  createdAt: string;
  note?: string;
  isAdditional?: boolean;
}

export type PickerStrategy = 'random' | 'balanced' | 'hot' | 'cold' | 'structured';

export interface GameConfig {
  id: GameType;
  category: GameCategory;
  group: 'welfare' | 'sports';
  name: string;
  shortName: string;
  badge: string;
  issuer: string;
  schedule: string;
  drawDays: number[]; // JS getDay(): 0=Sun..6=Sat
  drawHour: number;
  drawMinute: number;
  frontLabel: string;
  backLabel: string;
  frontMin: number; // 1 for lotto/keno, 0 for digits
  frontMax: number; // 33 / 35 / 9 / 80
  frontPick: number; // 6 / 5 / 3 / 5 / 20 (draw count)
  backMax: number; // 16 / 12 / 0
  backPick: number; // 1 / 2 / 0
  positionLabels?: string[]; // ['百位','十位','个位'] or ['万位','千位','百位','十位','个位']
  zones: [number, number][];
  healthySumRange: [number, number];
  healthySpanRange: [number, number];
  basePrice: number;
  additionalPrice?: number;
  jackpotOdds: number;
  jackpotLabel: string;
}

export interface BallStat {
  num: number;
  count: number;
  frequency: number;
  currentOmission: number;
  maxOmission: number;
  avgOmission: number;
  maxConsecutive: number;
  heat: 'hot' | 'warm' | 'cold';
}

export interface StructureAnalysis {
  sum: number;
  span: number;
  oddCount: number;
  evenCount: number;
  highCount: number;
  lowCount: number;
  zoneCounts: number[];
  acValue: number;
  consecutivePairs: number;
  repeatFromLatest: number;
  sameTailCount: number;
  digitPattern?: string; // e.g. '组六' | '组三' | '豹子' | '五星形态'
  betCount: number;
  cost: number;
  additionalCost?: number;
  exactHistoryMatch?: DrawRecord | null;
  score: number;
  tags: { label: string; tone: 'good' | 'neutral' | 'warn' }[];
}

export interface PrizeTierBreakdown {
  level: number;
  name: string;
  betCount: number;
  unitAmount: number;
  subtotal: number;
  isFloating: boolean;
}

export interface TicketCheckResult {
  draw: DrawRecord;
  frontHits: number[];
  backHits: number[];
  /** For digits direct mode: boolean per position */
  positionHits?: boolean[];
  betCount: number;
  cost: number;
  totalPrize: number;
  bestLevel: number | null;
  bestPrizeName: string;
  breakdowns: PrizeTierBreakdown[];
  isPoolBoosted: boolean;
}
