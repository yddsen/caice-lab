import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(__dirname, '..', 'public', 'data');

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];
const LEVEL_MAP = {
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

const KL8_PRIZE_CODES = [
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

const LECAI_URLS = {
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

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseNum(val) {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (!val) return 0;
  const cleaned = String(val).replace(/,/g, '').trim();
  if (!cleaned || cleaned === '-') return 0;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function getWeekday(isoDate) {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return '';
  const dt = new Date(Date.UTC(y, m - 1, d));
  return WEEKDAYS[dt.getUTCDay()] ?? '';
}

function normalizeSportsIssue(raw) {
  const s = String(raw || '').trim();
  if (s.length === 7 && s.startsWith('20')) return s.slice(2);
  return s;
}

function dedupAndSort(draws, limit) {
  const dedup = new Map();
  for (const d of draws) {
    if (d.issue && !dedup.has(d.issue)) dedup.set(d.issue, d);
  }
  return Array.from(dedup.values())
    .sort((a, b) => b.issue.localeCompare(a.issue))
    .slice(0, limit);
}

/**
 * Fetch top lines from a 17500 TXT feed.
 * For newest-first `_desc.txt`, stream-read only the first `maxLines` lines
 * without sending a `Range` header (which can trigger HTTP 429).
 */
async function fetchLecaiLines(url, order, maxLines) {
  const res = await fetch(url, {
    headers: LECAI_HEADERS,
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) throw new Error(`17500 ${url} HTTP ${res.status}`);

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
  if (order === 'asc') {
    return lines.slice(-maxLines).reverse();
  }
  return lines.slice(0, maxLines);
}

function parseLecaiLines(game, lines, limit) {
  const draws = [];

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

      const prizes = [];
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
      const ruleVersion = hasLegacyTiers ? 'dlt-legacy-9' : 'dlt-2026-7';

      const prizes = [];
      for (let level = 1; level <= maxLevel; level++) {
        const base = 18 + (level - 1) * 2;
        const entry = {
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
      const prizes = [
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

      const prizes = [];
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

      const prizes = [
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

async function fetchLecaiDraws(game, limit = 200) {
  const sources = LECAI_URLS[game] || [];
  let lastErr = new Error(`No 17500 URL configured for ${game}`);

  for (const src of sources) {
    try {
      const lines = await fetchLecaiLines(src.url, src.order, limit + 25);
      const draws = parseLecaiLines(game, lines, limit);
      if (draws.length > 0) return draws;
      lastErr = new Error(`17500 parsed 0 rows from ${src.url}`);
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error(String(err));
    }
  }

  throw lastErr;
}

// --- Secondary Fallback: Official CWL & Sporttery APIs ---

async function fetchCwlPages(name, limit = 200) {
  const items = [];
  const pageSize = 100;
  const pages = Math.ceil(limit / pageSize);
  for (let pageNo = 1; pageNo <= pages; pageNo++) {
    const url = `https://www.cwl.gov.cn/cwl_admin/front/cwlkj/search/kjxx/findDrawNotice?name=${name}&issueCount=&issueStart=&issueEnd=&dayStart=&dayEnd=&pageNo=${pageNo}&pageSize=${pageSize}&week=&systemType=PC`;
    const res = await fetch(url, { headers: CWL_HEADERS, signal: AbortSignal.timeout(9000) });
    if (!res.ok) throw new Error(`CWL ${name} HTTP ${res.status}`);
    const data = await res.json();
    const list = Array.isArray(data?.result) ? data.result : [];
    items.push(...list);
    if (list.length < pageSize) break;
  }
  return items;
}

async function fetchSptPages(gameNo, limit = 200) {
  const items = [];
  const pageSize = 100;
  const pages = Math.ceil(limit / pageSize);
  for (let pageNo = 1; pageNo <= pages; pageNo++) {
    const url = `https://webapi.sporttery.cn/gateway/lottery/getHistoryPageListV1.qry?gameNo=${gameNo}&provinceId=0&pageSize=${pageSize}&isVerify=1&pageNo=${pageNo}`;
    const res = await fetch(url, { headers: SPT_HEADERS, signal: AbortSignal.timeout(9000) });
    if (!res.ok) throw new Error(`SPT ${gameNo} HTTP ${res.status}`);
    const data = await res.json();
    const list = Array.isArray(data?.value?.list) ? data.value.list : [];
    items.push(...list);
    if (list.length < pageSize) break;
  }
  return items;
}

async function fetchOfficialDraws(game, limit = 200) {
  if (game === 'ssq') {
    const list = await fetchCwlPages('ssq', limit);
    const draws = [];
    for (const item of list) {
      const date = String(item.date || '').slice(0, 10);
      const front = String(item.red || '')
        .split(',')
        .map((s) => Number(s.trim()))
        .filter((n) => n >= 1 && n <= 33)
        .sort((a, b) => a - b);
      const blue = Number(String(item.blue || '').trim());
      if (front.length !== 6 || !(blue >= 1 && blue <= 16)) continue;

      const prizes = (Array.isArray(item.prizegrades) ? item.prizegrades : [])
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
        issue: String(item.code),
        date,
        weekday: item.week || getWeekday(date),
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
    const draws = [];
    for (const item of list) {
      const date = String(item.date || '').slice(0, 10);
      const front = String(item.red || '')
        .split(',')
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isInteger(n) && n >= 0 && n <= 9);
      if (front.length !== 3) continue;

      draws.push({
        game: 'fc3d',
        issue: String(item.code),
        date,
        weekday: item.week || getWeekday(date),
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
    const draws = [];
    for (const item of list) {
      const date = String(item.date || '').slice(0, 10);
      const front = String(item.red || '')
        .split(',')
        .map((s) => Number(s.trim()))
        .filter((n) => n >= 1 && n <= 80)
        .sort((a, b) => a - b);
      if (front.length !== 20) continue;

      const rawGrades = Array.isArray(item.prizegrades) ? item.prizegrades : [];
      const prizes = [];
      let idx = 1;
      for (const p of rawGrades) {
        const code = String(p.type || '').trim();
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
        issue: String(item.code),
        date,
        weekday: item.week || getWeekday(date),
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
    const draws = [];
    for (const item of list) {
      const nums = String(item.lotteryDrawResult || '')
        .trim()
        .split(/\s+/)
        .map(Number);
      if (nums.length !== 7) continue;
      const front = nums.slice(0, 5).sort((a, b) => a - b);
      const back = nums.slice(5, 7).sort((a, b) => a - b);
      if (front.some((n) => !(n >= 1 && n <= 35)) || back.some((n) => !(n >= 1 && n <= 12))) {
        continue;
      }

      const date = String(item.lotteryDrawTime || '').slice(0, 10);
      const tierMap = new Map();
      const rawPrizes = Array.isArray(item.prizeLevelList) ? item.prizeLevelList : [];
      for (const p of rawPrizes) {
        const rawName = String(p.prizeLevel || '').trim();
        const isAdd = rawName.includes('追加');
        const baseName = rawName.replace(/\(追加\)|（追加）|追加/g, '').trim();
        const level = LEVEL_MAP[baseName];
        if (!level) continue;
        const existing = tierMap.get(level) || {
          level,
          name: baseName,
          count: 0,
          amount: 0,
        };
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
      const ruleVersion = prizes.some((p) => p.level >= 8) ? 'dlt-legacy-9' : 'dlt-2026-7';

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
    const draws = [];
    for (const item of list) {
      const front = String(item.lotteryDrawResult || '')
        .trim()
        .split(/\s+/)
        .map(Number)
        .filter((n) => Number.isInteger(n) && n >= 0 && n <= 9);
      if (front.length !== 3) continue;

      const date = String(item.lotteryDrawTime || '').slice(0, 10);
      const rawPrizes = Array.isArray(item.prizeLevelList) ? item.prizeLevelList : [];
      const prizes = [];
      for (const p of rawPrizes) {
        const name = String(p.prizeLevel || '').trim();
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
  const draws = [];
  for (const item of list) {
    const front = String(item.lotteryDrawResult || '')
      .trim()
      .split(/\s+/)
      .map(Number)
      .filter((n) => Number.isInteger(n) && n >= 0 && n <= 9);
    if (front.length !== 5) continue;

    const date = String(item.lotteryDrawTime || '').slice(0, 10);
    const rawPrizes = Array.isArray(item.prizeLevelList) ? item.prizeLevelList : [];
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
          amount: first ? parseNum(first.stakeAmountFormat || first.stakeAmount) || 100000 : 100000,
        },
      ],
    });
  }
  return dedupAndSort(draws, limit);
}

async function fetchGameWithCascade(game, limit = 200) {
  try {
    const draws = await fetchLecaiDraws(game, limit);
    return { draws, upstream: '17500' };
  } catch (err17500) {
    console.warn(
      `[WARN] ${game.toUpperCase()} 17500.cn failed (${err17500 instanceof Error ? err17500.message : err17500}), falling back to official API...`
    );
    const draws = await fetchOfficialDraws(game, limit);
    return { draws, upstream: 'official' };
  }
}

async function saveGame(game, draws, upstream, updatedAt) {
  const filePath = path.join(OUT_DIR, `${game}.json`);

  // Guard against accidental empty/stale overwrite if existing snapshot is newer
  try {
    const existing = JSON.parse(await fs.readFile(filePath, 'utf8'));
    const existingLatest = existing?.draws?.[0]?.issue || '';
    const newLatest = draws?.[0]?.issue || '';
    if (existingLatest && newLatest && existingLatest.localeCompare(newLatest) > 0) {
      console.warn(
        `[SKIP] ${game.toUpperCase()} existing snapshot (${existingLatest}) is newer than fetched (${newLatest}); keeping existing.`
      );
      return false;
    }
    // Avoid noisy timestamp-only git diffs when issue & top row are identical
    if (
      existingLatest &&
      existingLatest === newLatest &&
      existing.draws?.length === draws.length &&
      JSON.stringify(existing.draws[0]) === JSON.stringify(draws[0])
    ) {
      console.log(
        `${game.toUpperCase()} unchanged [${upstream}]: ${draws.length} draws (latest ${newLatest} · ${draws[0]?.date})`
      );
      return false;
    }
  } catch {
    // No existing snapshot yet
  }

  const payload = {
    game,
    source: 'snapshot',
    upstream,
    updatedAt,
    total: draws.length,
    draws,
  };
  await fs.writeFile(filePath, JSON.stringify(payload), 'utf8');
  console.log(
    `${game.toUpperCase()} saved [${upstream}]: ${draws.length} draws (${draws[draws.length - 1]?.issue} ~ ${draws[0]?.issue} · ${draws[0]?.date})`
  );
  return true;
}

async function main() {
  await fs.mkdir(OUT_DIR, { recursive: true });
  const updatedAt = new Date().toISOString();
  const games = ['ssq', 'fc3d', 'kl8', 'dlt', 'pl3', 'pl5'];

  let succeeded = 0;
  let failed = 0;

  for (let i = 0; i < games.length; i++) {
    const game = games[i];
    if (i > 0) await sleep(900); // Polite pacing to avoid burst 429 on 17500.cn
    try {
      const { draws, upstream } = await fetchGameWithCascade(game, 200);
      if (draws.length === 0) throw new Error('Empty draw list');
      await saveGame(game, draws, upstream, updatedAt);
      succeeded++;
    } catch (err) {
      failed++;
      console.error(
        `[ERROR] ${game.toUpperCase()} sync failed on both 17500 & official:`,
        err instanceof Error ? err.message : err
      );
    }
  }

  console.log(`Sync summary: ${succeeded}/${games.length} succeeded, ${failed} failed.`);
  if (succeeded === 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Sync failed:', err);
  process.exit(1);
});
