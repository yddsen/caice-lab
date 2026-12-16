interface Env {
  ASSETS: Fetcher;
  LOTTERY_KV?: KVNamespace;
}

type GameType = 'ssq' | 'dlt' | 'fc3d' | 'kl8' | 'pl3' | 'pl5';
type RuleVersion =
  | 'ssq-6'
  | 'dlt-2026-7'
  | 'dlt-legacy-9'
  | 'digits-3'
  | 'digits-5'
  | 'kl8-2026';

type UpstreamProvider = '17500' | 'official' | 'snapshot';

interface PrizeTierRecord {
  level: number;
  code?: string;
  name: string;
  count: number;
  amount: number;
  addCount?: number;
  addAmount?: number;
}

interface DrawRecord {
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
}

interface DrawsPayload {
  game: GameType;
  source: 'live' | 'edge-cache' | 'kv-cache' | 'snapshot';
  upstream?: UpstreamProvider;
  updatedAt: string;
  colo?: string;
  fallbackReason?: string;
  total: number;
  draws: DrawRecord[];
}

const VALID_GAMES = new Set<GameType>(['ssq', 'dlt', 'fc3d', 'kl8', 'pl3', 'pl5']);
const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];
const LEVEL_MAP: Record<string, number> = {
  一等奖: 1,
  二等奖: 2,
  三等奖: 3,
  四等奖: 4,
  五等奖: 5,
  六等奖: 6,
  七等奖: 7,
  八等奖: 8,
  九等奖: 9,
};

const PRIZE_NAMES = [
  '',
  '一等奖',
  '二等奖',
  '三等奖',
  '四等奖',
  '五等奖',
  '六等奖',
  '七等奖',
  '八等奖',
  '九等奖',
];

const KL8_PRIZE_CODES: ReadonlyArray<readonly [string, string]> = [
  ['x10z10', '选10中10'],
  ['x10z9', '选10中9'],
  ['x10z8', '选10中8'],
  ['x10z7', '选10中7'],
  ['x10z6', '选10中6'],
  ['x10z5', '选10中5'],
  ['x10z0', '选10中0'],
  ['x9z9', '选9中9'],
  ['x9z8', '选9中8'],
  ['x9z7', '选9中7'],
  ['x9z6', '选9中6'],
  ['x9z5', '选9中5'],
  ['x9z4', '选9中4'],
  ['x9z0', '选9中0'],
  ['x8z8', '选8中8'],
  ['x8z7', '选8中7'],
  ['x8z6', '选8中6'],
  ['x8z5', '选8中5'],
  ['x8z4', '选8中4'],
  ['x8z0', '选8中0'],
  ['x7z7', '选7中7'],
  ['x7z6', '选7中6'],
  ['x7z5', '选7中5'],
  ['x7z4', '选7中4'],
  ['x7z0', '选7中0'],
  ['x6z6', '选6中6'],
  ['x6z5', '选6中5'],
  ['x6z4', '选6中4'],
  ['x6z3', '选6中3'],
  ['x5z5', '选5中5'],
  ['x5z4', '选5中4'],
  ['x5z3', '选5中3'],
  ['x4z4', '选4中4'],
  ['x4z3', '选4中3'],
  ['x4z2', '选4中2'],
  ['x3z3', '选3中3'],
  ['x3z2', '选3中2'],
  ['x2z2', '选2中2'],
  ['x1z1', '选1中1'],
];

const LECAI_URLS: Record<GameType, Array<{ url: string; order: 'desc' | 'asc' }>> = {
  ssq: [
    { url: 'https://data.17500.cn/ssq_desc.txt', order: 'desc' },
    { url: 'https://www.17500.cn/getData/ssq.TXT', order: 'asc' },
  ],
  dlt: [
    { url: 'https://data.17500.cn/dlt_desc.txt', order: 'desc' },
    { url: 'https://www.17500.cn/getData/dlt.TXT', order: 'asc' },
  ],
  fc3d: [
    { url: 'https://data.17500.cn/3d_desc.txt', order: 'desc' },
    { url: 'https://www.17500.cn/getData/3d.TXT', order: 'asc' },
  ],
  kl8: [{ url: 'https://data.17500.cn/kl8_desc.txt', order: 'desc' }],
  pl3: [
    { url: 'https://data.17500.cn/pl3_desc.txt', order: 'desc' },
    { url: 'https://www.17500.cn/getData/p3.TXT', order: 'asc' },
  ],
  pl5: [
    { url: 'https://data.17500.cn/pl5_desc.txt', order: 'desc' },
    { url: 'https://www.17500.cn/getData/p5.TXT', order: 'asc' },
  ],
};

const EDGE_TTL_SECONDS = 600;

const CHROME_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const LECAI_HEADERS = {
  Referer: 'https://www.17500.cn/',
  'User-Agent': CHROME_UA,
  Accept: 'text/plain, text/html, */*',
  'Accept-Language': 'zh-CN,zh;q=0.9',
};

const CWL_HEADERS = {
  Referer: 'https://www.cwl.gov.cn/ygkj/wqkjgg/',
  'User-Agent': CHROME_UA,
  Accept: 'application/json, text/plain, */*',
};

const SPT_HEADERS = {
  Referer: 'https://static.sporttery.cn/',
  Origin: 'https://static.sporttery.cn',
  'User-Agent': CHROME_UA,
  Accept: 'application/json, text/plain, */*',
};

function parseNum(val: unknown): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (!val) return 0;
  const cleaned = String(val).replace(/,/g, '').trim();
  if (!cleaned || cleaned === '-') return 0;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function getWeekday(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return '';
  const dt = new Date(Date.UTC(y, m - 1, d));
  return WEEKDAYS[dt.getUTCDay()] ?? '';
}

function normalizeSportsIssue(raw: unknown): string {
  const s = String(raw ?? '').trim();
  if (s.length === 7 && s.startsWith('20')) return s.slice(2);
  return s;
}

function dedupAndSort(draws: DrawRecord[], limit: number): DrawRecord[] {
  const dedup = new Map<string, DrawRecord>();
  for (const d of draws) {
    if (d.issue && !dedup.has(d.issue)) dedup.set(d.issue, d);
  }
  return Array.from(dedup.values())
    .sort((a, b) => b.issue.localeCompare(a.issue))
    .slice(0, limit);
}

// =====================================================================
// Primary Source: 乐彩网 (data.17500.cn / www.17500.cn)
// =====================================================================

async function fetchLecaiLines(
  url: string,
  order: 'desc' | 'asc',
  maxLines: number
): Promise<string[]> {
  const res = await fetch(url, {
    headers: LECAI_HEADERS,
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`17500 HTTP ${res.status}`);

  // For newest-first `_desc.txt`, read stream chunks until we have enough lines,
  // avoiding `Range` headers (which trigger HTTP 429) while staying fast in Workers.
  if (order === 'desc' && res.body) {
    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let text = '';
    let lineCount = 0;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = decoder.decode(value, { stream: true });
        text += chunk;
        for (let i = 0; i < chunk.length; i++) {
          if (chunk.charCodeAt(i) === 10) lineCount++;
        }
        if (lineCount >= maxLines + 5) {
          await reader.cancel().catch(() => {});
          break;
        }
      }
    } finally {
      reader.releaseLock();
    }

    return text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(0, maxLines);
  }

  const fullText = await res.text();
  const lines = fullText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  return order === 'asc' ? lines.slice(-maxLines).reverse() : lines.slice(0, maxLines);
}

function parseLecaiLines(game: GameType, lines: string[], limit: number): DrawRecord[] {
  const draws: DrawRecord[] = [];

  for (const line of lines) {
    const cols = line.split(/\s+/);
    if (cols.length < 6) continue;

    const rawIssue = cols[0];
    const date = cols[1];
    if (!/^\d{5,8}$/.test(rawIssue) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;

    if (game === 'ssq') {
      if (cols.length < 17) continue;
      const front = cols
        .slice(2, 8)
        .map(Number)
        .filter((n) => Number.isInteger(n) && n >= 1 && n <= 33)
        .sort((a, b) => a - b);
      const blue = Number(cols[8]);
      if (front.length !== 6 || !Number.isInteger(blue) || blue < 1 || blue > 16) continue;

      const prizes: PrizeTierRecord[] = [];
      for (let level = 1; level <= 6; level++) {
        const base = 17 + (level - 1) * 2;
        prizes.push({
          level,
          name: PRIZE_NAMES[level],
          count: parseNum(cols[base]),
          amount: parseNum(cols[base + 1]),
        });
      }

      draws.push({
        game: 'ssq',
        issue: rawIssue,
        date,
        weekday: getWeekday(date),
        front,
        back: [blue],
        sales: parseNum(cols[15]),
        pool: parseNum(cols[16]),
        ruleVersion: 'ssq-6',
        prizes,
      });
    } else if (game === 'dlt') {
      if (cols.length < 32) continue;
      const front = cols
        .slice(2, 7)
        .map(Number)
        .filter((n) => Number.isInteger(n) && n >= 1 && n <= 35)
        .sort((a, b) => a - b);
      const back = cols
        .slice(7, 9)
        .map(Number)
        .filter((n) => Number.isInteger(n) && n >= 1 && n <= 12)
        .sort((a, b) => a - b);
      if (front.length !== 5 || back.length !== 2) continue;

      const hasLegacyTiers =
        parseNum(cols[32]) > 0 ||
        parseNum(cols[33]) > 0 ||
        parseNum(cols[34]) > 0 ||
        parseNum(cols[35]) > 0;
      const maxLevel = hasLegacyTiers ? 9 : 7;
      const ruleVersion: RuleVersion = hasLegacyTiers ? 'dlt-legacy-9' : 'dlt-2026-7';

      const prizes: PrizeTierRecord[] = [];
      for (let level = 1; level <= maxLevel; level++) {
        const base = 18 + (level - 1) * 2;
        const entry: PrizeTierRecord = {
          level,
          name: PRIZE_NAMES[level],
          count: parseNum(cols[base]),
          amount: parseNum(cols[base + 1]),
        };
        if (level === 1 && cols.length >= 38) {
          entry.addCount = parseNum(cols[36]);
          entry.addAmount = parseNum(cols[37]);
        } else if (level === 2 && cols.length >= 40) {
          entry.addCount = parseNum(cols[38]);
          entry.addAmount = parseNum(cols[39]);
        }
        prizes.push(entry);
      }

      draws.push({
        game: 'dlt',
        issue: normalizeSportsIssue(rawIssue),
        date,
        weekday: getWeekday(date),
        front,
        back,
        sales: parseNum(cols[16]),
        pool: parseNum(cols[17]),
        ruleVersion,
        prizes,
      });
    } else if (game === 'fc3d') {
      const front = cols
        .slice(2, 5)
        .map(Number)
        .filter((n) => Number.isInteger(n) && n >= 0 && n <= 9);
      if (front.length !== 3) continue;

      const sales = cols.length >= 11 ? parseNum(cols[10]) : 0;
      const prizes: PrizeTierRecord[] = [
        {
          level: 1,
          code: 'direct',
          name: '直选',
          count: cols.length >= 12 ? parseNum(cols[11]) : 0,
          amount: (cols.length >= 13 ? parseNum(cols[12]) : 0) || 1040,
        },
        {
          level: 2,
          code: 'group3',
          name: '组选三',
          count: cols.length >= 14 ? parseNum(cols[13]) : 0,
          amount: (cols.length >= 15 ? parseNum(cols[14]) : 0) || 346,
        },
        {
          level: 3,
          code: 'group6',
          name: '组选六',
          count: cols.length >= 16 ? parseNum(cols[15]) : 0,
          amount: (cols.length >= 17 ? parseNum(cols[16]) : 0) || 173,
        },
      ];

      draws.push({
        game: 'fc3d',
        issue: rawIssue,
        date,
        weekday: getWeekday(date),
        front,
        back: [],
        sales,
        pool: 0,
        ruleVersion: 'digits-3',
        prizes,
      });
    } else if (game === 'kl8') {
      if (cols.length < 24) continue;
      const front = cols
        .slice(2, 22)
        .map(Number)
        .filter((n) => Number.isInteger(n) && n >= 1 && n <= 80)
        .sort((a, b) => a - b);
      if (front.length !== 20) continue;

      const prizes: PrizeTierRecord[] = [];
      for (let i = 0; i < KL8_PRIZE_CODES.length; i++) {
        const base = 24 + i * 2;
        if (base + 1 >= cols.length) break;
        const [code, name] = KL8_PRIZE_CODES[i];
        prizes.push({
          level: i + 1,
          code,
          name,
          count: parseNum(cols[base]),
          amount: parseNum(cols[base + 1]),
        });
      }

      draws.push({
        game: 'kl8',
        issue: rawIssue,
        date,
        weekday: getWeekday(date),
        front,
        back: [],
        sales: parseNum(cols[22]),
        pool: parseNum(cols[23]),
        ruleVersion: 'kl8-2026',
        prizes,
      });
    } else if (game === 'pl3') {
      const front = cols
        .slice(2, 5)
        .map(Number)
        .filter((n) => Number.isInteger(n) && n >= 0 && n <= 9);
      if (front.length !== 3) continue;

      const prizes: PrizeTierRecord[] = [
        {
          level: 1,
          code: 'direct',
          name: '直选',
          count: cols.length >= 7 ? parseNum(cols[6]) : 0,
          amount: (cols.length >= 8 ? parseNum(cols[7]) : 0) || 1040,
        },
        {
          level: 2,
          code: 'group3',
          name: '组选三',
          count: cols.length >= 9 ? parseNum(cols[8]) : 0,
          amount: (cols.length >= 10 ? parseNum(cols[9]) : 0) || 346,
        },
        {
          level: 3,
          code: 'group6',
          name: '组选六',
          count: cols.length >= 11 ? parseNum(cols[10]) : 0,
          amount: (cols.length >= 12 ? parseNum(cols[11]) : 0) || 173,
        },
      ];

      draws.push({
        game: 'pl3',
        issue: normalizeSportsIssue(rawIssue),
        date,
        weekday: getWeekday(date),
        front,
        back: [],
        sales: cols.length >= 6 ? parseNum(cols[5]) : 0,
        pool: 0,
        ruleVersion: 'digits-3',
        prizes,
      });
    } else if (game === 'pl5') {
      const front = cols
        .slice(2, 7)
        .map(Number)
        .filter((n) => Number.isInteger(n) && n >= 0 && n <= 9);
      if (front.length !== 5) continue;

      draws.push({
        game: 'pl5',
        issue: normalizeSportsIssue(rawIssue),
        date,
        weekday: getWeekday(date),
        front,
        back: [],
        sales: cols.length >= 8 ? parseNum(cols[7]) : 0,
        pool: 0,
        ruleVersion: 'digits-5',
        prizes: [
          {
            level: 1,
            code: 'direct',
            name: '一等奖',
            count: cols.length >= 9 ? parseNum(cols[8]) : 0,
            amount: (cols.length >= 10 ? parseNum(cols[9]) : 0) || 100000,
          },
        ],
      });
    }
  }

  return dedupAndSort(draws, limit);
}

async function fetchLecaiDraws(game: GameType, limit: number): Promise<DrawRecord[]> {
  const sources = LECAI_URLS[game];
  let lastErr = new Error(`17500 unavailable for ${game}`);

  for (const src of sources) {
    try {
      const lines = await fetchLecaiLines(src.url, src.order, limit + 25);
      const draws = parseLecaiLines(game, lines, limit);
      if (draws.length > 0) return draws;
      lastErr = new Error(`17500 empty parse for ${game}`);
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error(String(err));
    }
  }
  throw lastErr;
}

// =====================================================================
// Secondary Fallback: Official CWL & Sporttery APIs
// =====================================================================

async function fetchCwlPages(name: string, limit: number): Promise<Array<Record<string, unknown>>> {
  const items: Array<Record<string, unknown>> = [];
  const pageSize = 100;
  const pages = Math.min(2, Math.ceil(limit / pageSize));
  for (let pageNo = 1; pageNo <= pages; pageNo++) {
    const url = `https://www.cwl.gov.cn/cwl_admin/front/cwlkj/search/kjxx/findDrawNotice?name=${name}&issueCount=&issueStart=&issueEnd=&dayStart=&dayEnd=&pageNo=${pageNo}&pageSize=${pageSize}&week=&systemType=PC`;
    const res = await fetch(url, { signal: AbortSignal.timeout(5500), headers: CWL_HEADERS });
    if (!res.ok) throw new Error(`CWL ${name} HTTP ${res.status}`);
    const data = (await res.json()) as { result?: Array<Record<string, unknown>> };
    const list = Array.isArray(data?.result) ? data.result : [];
    items.push(...list);
    if (list.length < pageSize) break;
  }
  return items;
}

async function fetchSptPages(gameNo: string, limit: number): Promise<Array<Record<string, unknown>>> {
  const items: Array<Record<string, unknown>> = [];
  const pageSize = 100;
  const pages = Math.min(2, Math.ceil(limit / pageSize));
  for (let pageNo = 1; pageNo <= pages; pageNo++) {
    const url = `https://webapi.sporttery.cn/gateway/lottery/getHistoryPageListV1.qry?gameNo=${gameNo}&provinceId=0&pageSize=${pageSize}&isVerify=1&pageNo=${pageNo}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(5500), headers: SPT_HEADERS });
    if (!res.ok) throw new Error(`SPT ${gameNo} HTTP ${res.status}`);
    const data = (await res.json()) as { value?: { list?: Array<Record<string, unknown>> } };
    const list = Array.isArray(data?.value?.list) ? data.value.list : [];
    items.push(...list);
    if (list.length < pageSize) break;
  }
  return items;
}

async function fetchOfficialDraws(game: GameType, limit: number): Promise<DrawRecord[]> {
  if (game === 'ssq') {
    const list = await fetchCwlPages('ssq', limit);
    const draws: DrawRecord[] = [];
    for (const item of list) {
      const date = String(item.date ?? '').slice(0, 10);
      const front = String(item.red ?? '')
        .split(',')
        .map((s) => Number(s.trim()))
        .filter((n) => n >= 1 && n <= 33)
        .sort((a, b) => a - b);
      const blue = Number(String(item.blue ?? '').trim());
      if (front.length !== 6 || !(blue >= 1 && blue <= 16)) continue;

      const rawGrades = Array.isArray(item.prizegrades)
        ? (item.prizegrades as Array<Record<string, unknown>>)
        : [];
      const prizes: PrizeTierRecord[] = rawGrades
        .filter((p) => Number(p.type) >= 1 && Number(p.type) <= 6)
        .map((p) => {
          const level = Number(p.type);
          return {
            level,
            name: PRIZE_NAMES[level],
            count: parseNum(p.typenum),
            amount: parseNum(p.typemoney),
          };
        })
        .sort((a, b) => a.level - b.level);

      draws.push({
        game: 'ssq',
        issue: String(item.code ?? ''),
        date,
        weekday: String(item.week ?? '') || getWeekday(date),
        front,
        back: [blue],
        sales: parseNum(item.sales),
        pool: parseNum(item.poolmoney),
        ruleVersion: 'ssq-6',
        prizes,
        note: item.content ? String(item.content).trim() : undefined,
      });
    }
    return dedupAndSort(draws, limit);
  }

  if (game === 'fc3d') {
    const list = await fetchCwlPages('3d', limit);
    const draws: DrawRecord[] = [];
    for (const item of list) {
      const date = String(item.date ?? '').slice(0, 10);
      const front = String(item.red ?? '')
        .split(',')
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isInteger(n) && n >= 0 && n <= 9);
      if (front.length !== 3) continue;

      draws.push({
        game: 'fc3d',
        issue: String(item.code ?? ''),
        date,
        weekday: String(item.week ?? '') || getWeekday(date),
        front,
        back: [],
        sales: parseNum(item.sales),
        pool: parseNum(item.poolmoney),
        ruleVersion: 'digits-3',
        prizes: [
          { level: 1, code: 'direct', name: '直选', count: 0, amount: 1040 },
          { level: 2, code: 'group3', name: '组选三', count: 0, amount: 346 },
          { level: 3, code: 'group6', name: '组选六', count: 0, amount: 173 },
        ],
      });
    }
    return dedupAndSort(draws, limit);
  }

  if (game === 'kl8') {
    const list = await fetchCwlPages('kl8', limit);
    const draws: DrawRecord[] = [];
    for (const item of list) {
      const date = String(item.date ?? '').slice(0, 10);
      const front = String(item.red ?? '')
        .split(',')
        .map((s) => Number(s.trim()))
        .filter((n) => n >= 1 && n <= 80)
        .sort((a, b) => a - b);
      if (front.length !== 20) continue;

      const rawGrades = Array.isArray(item.prizegrades)
        ? (item.prizegrades as Array<Record<string, unknown>>)
        : [];
      const prizes: PrizeTierRecord[] = [];
      let idx = 1;
      for (const p of rawGrades) {
        const code = String(p.type ?? '').trim();
        const m = code.match(/^x(\d+)z(\d+)$/);
        if (!m) continue;
        prizes.push({
          level: idx++,
          code,
          name: `选${m[1]}中${m[2]}`,
          count: parseNum(p.typenum),
          amount: parseNum(p.typemoney),
        });
      }

      draws.push({
        game: 'kl8',
        issue: String(item.code ?? ''),
        date,
        weekday: String(item.week ?? '') || getWeekday(date),
        front,
        back: [],
        sales: parseNum(item.sales),
        pool: parseNum(item.poolmoney),
        ruleVersion: 'kl8-2026',
        prizes,
      });
    }
    return dedupAndSort(draws, limit);
  }

  if (game === 'dlt') {
    const list = await fetchSptPages('85', limit);
    const draws: DrawRecord[] = [];
    for (const item of list) {
      const nums = String(item.lotteryDrawResult ?? '')
        .trim()
        .split(/\s+/)
        .map(Number);
      if (nums.length !== 7) continue;
      const front = nums.slice(0, 5).sort((a, b) => a - b);
      const back = nums.slice(5, 7).sort((a, b) => a - b);
      if (front.some((n) => !(n >= 1 && n <= 35)) || back.some((n) => !(n >= 1 && n <= 12))) {
        continue;
      }

      const date = String(item.lotteryDrawTime ?? '').slice(0, 10);
      const tierMap = new Map<number, PrizeTierRecord>();
      const rawPrizes = Array.isArray(item.prizeLevelList)
        ? (item.prizeLevelList as Array<Record<string, unknown>>)
        : [];
      for (const p of rawPrizes) {
        const rawName = String(p.prizeLevel ?? '').trim();
        const isAdd = rawName.includes('追加');
        const baseName = rawName.replace(/\(追加\)|（追加）|追加/g, '').trim();
        const level = LEVEL_MAP[baseName];
        if (!level) continue;
        const existing = tierMap.get(level) ?? { level, name: baseName, count: 0, amount: 0 };
        if (isAdd) {
          existing.addCount = parseNum(p.stakeCount);
          existing.addAmount = parseNum(p.stakeAmountFormat || p.stakeAmount);
        } else {
          existing.count = parseNum(p.stakeCount);
          existing.amount = parseNum(p.stakeAmountFormat || p.stakeAmount);
        }
        tierMap.set(level, existing);
      }

      const prizes = Array.from(tierMap.values()).sort((a, b) => a.level - b.level);
      const ruleVersion: RuleVersion = prizes.some((p) => p.level >= 8)
        ? 'dlt-legacy-9'
        : 'dlt-2026-7';

      draws.push({
        game: 'dlt',
        issue: normalizeSportsIssue(item.lotteryDrawNum),
        date,
        weekday: getWeekday(date),
        front,
        back,
        sales: parseNum(item.totalSaleAmount),
        pool: parseNum(item.poolBalanceAfterdraw || item.poolBalance),
        ruleVersion,
        prizes,
      });
    }
    return dedupAndSort(draws, limit);
  }

  if (game === 'pl3') {
    const list = await fetchSptPages('35', limit);
    const draws: DrawRecord[] = [];
    for (const item of list) {
      const front = String(item.lotteryDrawResult ?? '')
        .trim()
        .split(/\s+/)
        .map(Number)
        .filter((n) => Number.isInteger(n) && n >= 0 && n <= 9);
      if (front.length !== 3) continue;

      const date = String(item.lotteryDrawTime ?? '').slice(0, 10);
      const rawPrizes = Array.isArray(item.prizeLevelList)
        ? (item.prizeLevelList as Array<Record<string, unknown>>)
        : [];
      const prizes: PrizeTierRecord[] = [];
      for (const p of rawPrizes) {
        const name = String(p.prizeLevel ?? '').trim();
        if (name === '直选') {
          prizes.push({
            level: 1,
            code: 'direct',
            name: '直选',
            count: parseNum(p.stakeCount),
            amount: parseNum(p.stakeAmountFormat || p.stakeAmount) || 1040,
          });
        } else if (name.includes('组选3') || name.includes('组选三')) {
          prizes.push({
            level: 2,
            code: 'group3',
            name: '组选三',
            count: parseNum(p.stakeCount),
            amount: parseNum(p.stakeAmountFormat || p.stakeAmount) || 346,
          });
        } else if (name.includes('组选6') || name.includes('组选六')) {
          prizes.push({
            level: 3,
            code: 'group6',
            name: '组选六',
            count: parseNum(p.stakeCount),
            amount: parseNum(p.stakeAmountFormat || p.stakeAmount) || 173,
          });
        }
      }
      if (prizes.length === 0) {
        prizes.push(
          { level: 1, code: 'direct', name: '直选', count: 0, amount: 1040 },
          { level: 2, code: 'group3', name: '组选三', count: 0, amount: 346 },
          { level: 3, code: 'group6', name: '组选六', count: 0, amount: 173 }
        );
      }

      draws.push({
        game: 'pl3',
        issue: normalizeSportsIssue(item.lotteryDrawNum),
        date,
        weekday: getWeekday(date),
        front,
        back: [],
        sales: parseNum(item.totalSaleAmount),
        pool: parseNum(item.poolBalanceAfterdraw || item.poolBalance),
        ruleVersion: 'digits-3',
        prizes: prizes.sort((a, b) => a.level - b.level),
      });
    }
    return dedupAndSort(draws, limit);
  }

  // pl5
  const list = await fetchSptPages('350133', limit);
  const draws: DrawRecord[] = [];
  for (const item of list) {
    const front = String(item.lotteryDrawResult ?? '')
      .trim()
      .split(/\s+/)
      .map(Number)
      .filter((n) => Number.isInteger(n) && n >= 0 && n <= 9);
    if (front.length !== 5) continue;

    const date = String(item.lotteryDrawTime ?? '').slice(0, 10);
    const rawPrizes = Array.isArray(item.prizeLevelList)
      ? (item.prizeLevelList as Array<Record<string, unknown>>)
      : [];
    const first = rawPrizes[0];
    draws.push({
      game: 'pl5',
      issue: normalizeSportsIssue(item.lotteryDrawNum),
      date,
      weekday: getWeekday(date),
      front,
      back: [],
      sales: parseNum(item.totalSaleAmount),
      pool: parseNum(item.poolBalanceAfterdraw || item.poolBalance),
      ruleVersion: 'digits-5',
      prizes: [
        {
          level: 1,
          code: 'direct',
          name: '一等奖',
          count: first ? parseNum(first.stakeCount) : 0,
          amount: first
            ? parseNum(first.stakeAmountFormat || first.stakeAmount) || 100000
            : 100000,
        },
      ],
    });
  }
  return dedupAndSort(draws, limit);
}

async function fetchLiveWithCascade(
  game: GameType,
  limit: number
): Promise<{ draws: DrawRecord[]; upstream: UpstreamProvider; errors: string[] }> {
  const errors: string[] = [];

  // 1) Primary: 乐彩网 (data.17500.cn)
  try {
    const draws = await fetchLecaiDraws(game, limit);
    if (draws.length > 0) {
      return { draws, upstream: '17500', errors };
    }
    errors.push('17500:empty');
  } catch (err) {
    errors.push(`17500:${err instanceof Error ? err.message : 'err'}`);
  }

  // 2) Secondary: Official CWL / Sporttery
  try {
    const draws = await fetchOfficialDraws(game, limit);
    if (draws.length > 0) {
      return { draws, upstream: 'official', errors };
    }
    errors.push('official:empty');
  } catch (err) {
    errors.push(`official:${err instanceof Error ? err.message : 'err'}`);
  }

  throw new Error(errors.join(' | '));
}

function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {},
  noStore = false
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': noStore
        ? 'no-store, no-cache, must-revalidate'
        : `public, max-age=120, s-maxage=${EDGE_TTL_SECONDS}, stale-while-revalidate=3600`,
      ...extraHeaders,
    },
  });
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env, waitUntil } = context;
  const url = new URL(request.url);
  const rawGame = (url.searchParams.get('game') || 'ssq').toLowerCase() as GameType;
  if (!VALID_GAMES.has(rawGame)) {
    return jsonResponse(
      { error: 'Invalid game parameter. Use ssq, dlt, fc3d, kl8, pl3, or pl5.' },
      400
    );
  }
  const game: GameType = rawGame;
  const limit = Math.max(20, Math.min(200, Number(url.searchParams.get('limit')) || 200));
  const forceRefresh = url.searchParams.get('refresh') === '1';
  const cfInfo = (request as Request & { cf?: { colo?: string } }).cf;
  const colo = cfInfo?.colo || 'LOCAL';

  const cache = caches.default;
  const cacheKeyUrl = new URL(`/api/draws?game=${game}&limit=${limit}`, url.origin);
  const cacheKey = new Request(cacheKeyUrl.toString(), { method: 'GET' });

  if (!forceRefresh) {
    const cached = await cache.match(cacheKey);
    if (cached) {
      try {
        const data = (await cached.json()) as DrawsPayload;
        return jsonResponse(
          { ...data, source: 'edge-cache', colo },
          200,
          {
            'X-Lottery-Source': 'edge-cache',
            'X-Upstream': data.upstream || '17500',
            'X-Edge-Colo': colo,
          }
        );
      } catch {
        // ignore corrupted cache
      }
    }
  }

  if (!forceRefresh && env.LOTTERY_KV) {
    try {
      const kvRaw = await env.LOTTERY_KV.get(`draws:${game}`, 'json');
      if (kvRaw && typeof kvRaw === 'object' && 'updatedAt' in kvRaw) {
        const kvPayload = kvRaw as DrawsPayload;
        const ageMs = Date.now() - Date.parse(kvPayload.updatedAt);
        if (Number.isFinite(ageMs) && ageMs < EDGE_TTL_SECONDS * 1000 && kvPayload.draws?.length) {
          const trimmed: DrawsPayload = {
            ...kvPayload,
            source: 'kv-cache',
            colo,
            draws: kvPayload.draws.slice(0, limit),
            total: Math.min(kvPayload.draws.length, limit),
          };
          const resp = jsonResponse(trimmed, 200, {
            'X-Lottery-Source': 'kv-cache',
            'X-Upstream': kvPayload.upstream || '17500',
            'X-Edge-Colo': colo,
          });
          waitUntil(cache.put(cacheKey, resp.clone()));
          return resp;
        }
      }
    } catch {
      // ignore KV error
    }
  }

  let fallbackReason = '';
  try {
    const { draws, upstream } = await fetchLiveWithCascade(game, limit);
    if (draws.length > 0) {
      const payload: DrawsPayload = {
        game,
        source: 'live',
        upstream,
        updatedAt: new Date().toISOString(),
        colo,
        total: draws.length,
        draws,
      };
      const cacheableResp = jsonResponse(
        payload,
        200,
        {
          'X-Lottery-Source': 'live',
          'X-Upstream': upstream,
          'X-Edge-Colo': colo,
        },
        false
      );
      waitUntil(cache.put(cacheKey, cacheableResp.clone()));
      if (env.LOTTERY_KV) {
        waitUntil(
          env.LOTTERY_KV.put(`draws:${game}`, JSON.stringify(payload), {
            expirationTtl: 86400 * 7,
          })
        );
      }
      if (forceRefresh) {
        return jsonResponse(
          payload,
          200,
          {
            'X-Lottery-Source': 'live',
            'X-Upstream': upstream,
            'X-Edge-Colo': colo,
          },
          true
        );
      }
      return cacheableResp;
    }
    fallbackReason = 'empty-upstream';
  } catch (err) {
    fallbackReason = err instanceof Error ? err.message : 'upstream-error';
  }

  // 3) Final fallback: Bundled CDN snapshot
  try {
    const snapshotUrl = new URL(`/data/${game}.json`, url.origin);
    const assetRes = await env.ASSETS.fetch(snapshotUrl);
    if (assetRes.ok) {
      const snapshot = (await assetRes.json()) as DrawsPayload;
      const sliced = (snapshot.draws || []).slice(0, limit);
      return jsonResponse(
        {
          ...snapshot,
          source: 'snapshot',
          upstream: snapshot.upstream || 'snapshot',
          fallbackReason,
          colo,
          total: sliced.length,
          draws: sliced,
        },
        200,
        {
          'X-Lottery-Source': 'snapshot',
          'X-Upstream': snapshot.upstream || 'snapshot',
          'X-Fallback-Reason': fallbackReason,
          'X-Edge-Colo': colo,
        },
        forceRefresh
      );
    }
  } catch {
    // fall through
  }

  return jsonResponse(
    { error: 'Unable to load lottery draws from upstream or snapshot.', reason: fallbackReason },
    503,
    {},
    true
  );
};
