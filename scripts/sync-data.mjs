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

function parseNum(val) {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (!val) return 0;
  const cleaned = String(val).replace(/,/g, '').trim();
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function getWeekday(isoDate) {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return '';
  const dt = new Date(Date.UTC(y, m - 1, d));
  return WEEKDAYS[dt.getUTCDay()] ?? '';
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

async function fetchCwlPages(name, limit = 200) {
  const items = [];
  const pageSize = 100;
  const pages = Math.ceil(limit / pageSize);
  for (let pageNo = 1; pageNo <= pages; pageNo++) {
    const url = `https://www.cwl.gov.cn/cwl_admin/front/cwlkj/search/kjxx/findDrawNotice?name=${name}&issueCount=&issueStart=&issueEnd=&dayStart=&dayEnd=&pageNo=${pageNo}&pageSize=${pageSize}&week=&systemType=PC`;
    const res = await fetch(url, { headers: CWL_HEADERS });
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
    const res = await fetch(url, { headers: SPT_HEADERS });
    if (!res.ok) throw new Error(`SPT ${gameNo} HTTP ${res.status}`);
    const data = await res.json();
    const list = Array.isArray(data?.value?.list) ? data.value.list : [];
    items.push(...list);
    if (list.length < pageSize) break;
  }
  return items;
}

async function fetchSSQ(limit = 200) {
  const list = await fetchCwlPages('ssq', limit);
  const prizeNames = ['', '一等奖', '二等奖', '三等奖', '四等奖', '五等奖', '六等奖'];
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
          name: prizeNames[level],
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

async function fetchFC3D(limit = 200) {
  const list = await fetchCwlPages('3d', limit);
  const draws = [];
  for (const item of list) {
    const date = String(item.date || '').slice(0, 10);
    // Positional order MUST be preserved!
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

async function fetchKL8(limit = 200) {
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

async function fetchDLT(limit = 200) {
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
      issue: String(item.lotteryDrawNum),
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

async function fetchPL3(limit = 200) {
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
      issue: String(item.lotteryDrawNum),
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

async function fetchPL5(limit = 200) {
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
    const prizes = [
      {
        level: 1,
        code: 'direct',
        name: '一等奖',
        count: first ? parseNum(first.stakeCount) : 0,
        amount: first ? parseNum(first.stakeAmountFormat || first.stakeAmount) || 100000 : 100000,
      },
    ];

    draws.push({
      game: 'pl5',
      issue: String(item.lotteryDrawNum),
      date,
      weekday: getWeekday(date),
      front,
      back: [],
      sales: parseNum(item.totalSaleAmount),
      pool: parseNum(item.poolBalanceAfterdraw || item.poolBalance),
      ruleVersion: 'digits-5',
      prizes,
    });
  }
  return dedupAndSort(draws, limit);
}

async function saveGame(game, draws, updatedAt) {
  const payload = {
    game,
    source: 'snapshot',
    updatedAt,
    total: draws.length,
    draws,
  };
  await fs.writeFile(
    path.join(OUT_DIR, `${game}.json`),
    JSON.stringify(payload),
    'utf8'
  );
  console.log(
    `${game.toUpperCase()} saved: ${draws.length} draws (${draws[draws.length - 1]?.issue} ~ ${draws[0]?.issue})`
  );
}

async function main() {
  await fs.mkdir(OUT_DIR, { recursive: true });
  const updatedAt = new Date().toISOString();

  const tasks = [
    ['ssq', fetchSSQ],
    ['fc3d', fetchFC3D],
    ['kl8', fetchKL8],
    ['dlt', fetchDLT],
    ['pl3', fetchPL3],
    ['pl5', fetchPL5],
  ];

  for (const [game, fetcher] of tasks) {
    const draws = await fetcher(200);
    await saveGame(game, draws, updatedAt);
  }
}

main().catch((err) => {
  console.error('Sync failed:', err);
  process.exit(1);
});
