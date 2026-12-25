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
  code?: string;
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
  front: number[];
  back: number[];
  sales: number;
  pool: number;
  ruleVersion: RuleVersion;
  prizes: PrizeTierRecord[];
  note?: string;
  isManual?: boolean;
}

export type DataSource = 'live' | 'edge-cache' | 'kv-cache' | 'snapshot';
export type UpstreamProvider = '17500' | 'official' | 'snapshot';

export interface DrawsPayload {
  game: GameType;
  source: DataSource;
  upstream?: UpstreamProvider;
  updatedAt: string;
  colo?: string;
  fallbackReason?: string;
  total: number;
  draws: DrawRecord[];
}

export interface SavedTicket {
  id: string;
  game: GameType;
  /**
   * - Standard/复式: selected front balls (or flat direct digits)
   * - 胆拖: 拖码 (drag balls); bankers live in `danFront`
   */
  front: number[];
  /** Standard/复式 back balls, or 拖码 for DLT back when `danBack` is set */
  back: number[];
  /** Banker balls (胆码) for front zone / 3D&PL3 group / KL8 */
  danFront?: number[];
  /** Banker balls (后区胆码) for DLT back zone */
  danBack?: number[];
  /** Multi-digit per position for digits 定位复式 */
  positions?: number[][];
  digitMode?: DigitPlayMode;
  kl8Play?: number;
  strategy?: string;
  createdAt: string;
  note?: string;
  isAdditional?: boolean;
}

export type SixMethodId =
  | 'cycle'
  | 'distance'
  | 'transition'
  | 'median'
  | 'diff'
  | 'sizePattern';

export type PickerStrategy = 'fusion80' | SixMethodId | 'random';

export interface GameConfig {
  id: GameType;
  category: GameCategory;
  group: 'welfare' | 'sports';
  name: string;
  shortName: string;
  badge: string;
  issuer: string;
  schedule: string;
  drawDays: number[];
  drawHour: number;
  drawMinute: number;
  frontLabel: string;
  backLabel: string;
  frontMin: number;
  frontMax: number;
  frontPick: number;
  backMax: number;
  backPick: number;
  positionLabels?: string[];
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
  digitPattern?: string;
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
  positionHits?: boolean[];
  betCount: number;
  cost: number;
  totalPrize: number;
  bestLevel: number | null;
  bestPrizeName: string;
  breakdowns: PrizeTierBreakdown[];
  isPoolBoosted: boolean;
}
