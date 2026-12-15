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
  updatedAt: string;
  colo?: string;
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

const EDGE_TTL_SECONDS = 600;

const CWL_HEADERS = {
  Referer: 'https://www.cwl.gov.cn/ygkj/wqkjgg/',
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'application/json, text/plain, */*',
};

const SPT_HEADERS = {
  Referer: 'https://static.sporttery.cn/',
  Origin: 'https://static.sporttery.cn',
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'application/json, text/plain, */*',
};

function parseNum(val: unknown): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (!val) return 0;
  const n = Number(String(val).replace(/,/g, '').trim());
  return Number.isFinite(n) ? n : 0;
}

function getWeekday(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return '';
  const dt = new Date(Date.UTC(y, m - 1, d));
  return WEEKDAYS[dt.getUTCDay()] ?? '';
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

async function fetchCwlPages(name: string, limit: number): Promise<Array<Record<string, unknown>>> {
  const items: Array<Record<string, unknown>> = [];
  const pageSize = 100;
  const pages = Math.min(2, Math.ceil(limit / pageSize));
  for (let pageNo = 1; pageNo <= pages; pageNo++) {
    const url = `https://www.cwl.gov.cn/cwl_admin/front/cwlkj/search/kjxx/findDrawNotice?name=${name}&issueCount=&issueStart=&issueEnd=&dayStart=&dayEnd=&pageNo=${pageNo}&pageSize=${pageSize}&week=&systemType=PC`;
    const res = await fetch(url, { signal: AbortSignal.timeout(7000), headers: CWL_HEADERS });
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
    const res = await fetch(url, { signal: AbortSignal.timeout(7000), headers: SPT_HEADERS });
    if (!res.ok) throw new Error(`SPT ${gameNo} HTTP ${res.status}`);
    const data = (await res.json()) as { value?: { list?: Array<Record<string, unknown>> } };
    const list = Array.isArray(data?.value?.list) ? data.value.list : [];
    items.push(...list);
    if (list.length < pageSize) break;
  }
  return items;
}

async function fetchLiveDraws(game: GameType, limit: number): Promise<DrawRecord[]> {
  if (game === 'ssq') {
    const list = await fetchCwlPages('ssq', limit);
    const prizeNames = ['', '一等奖', '二等奖', '三等奖', '四等奖', '五等奖', '六等奖'];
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
            name: prizeNames[level],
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
        issue: String(item.lotteryDrawNum ?? ''),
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
        issue: String(item.lotteryDrawNum ?? ''),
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
      issue: String(item.lotteryDrawNum ?? ''),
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

function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': `public, max-age=120, s-maxage=${EDGE_TTL_SECONDS}, stale-while-revalidate=3600`,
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
          { 'X-Lottery-Source': 'edge-cache', 'X-Edge-Colo': colo }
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
    const draws = await fetchLiveDraws(game, limit);
    if (draws.length > 0) {
      const payload: DrawsPayload = {
        game,
        source: 'live',
        updatedAt: new Date().toISOString(),
        colo,
        total: draws.length,
        draws,
      };
      const resp = jsonResponse(payload, 200, {
        'X-Lottery-Source': 'live',
        'X-Edge-Colo': colo,
      });
      waitUntil(cache.put(cacheKey, resp.clone()));
      if (env.LOTTERY_KV) {
        waitUntil(
          env.LOTTERY_KV.put(`draws:${game}`, JSON.stringify(payload), {
            expirationTtl: 86400 * 7,
          })
        );
      }
      return resp;
    }
    fallbackReason = 'empty-upstream';
  } catch (err) {
    fallbackReason = err instanceof Error ? err.message : 'upstream-error';
  }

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
          colo,
          total: sliced.length,
          draws: sliced,
        },
        200,
        {
          'X-Lottery-Source': 'snapshot',
          'X-Fallback-Reason': fallbackReason,
          'X-Edge-Colo': colo,
        }
      );
    }
  } catch {
    // fall through
  }

  return jsonResponse(
    { error: 'Unable to load lottery draws from upstream or snapshot.', reason: fallbackReason },
    503
  );
};
