import { useMemo, useState } from 'react';
import { BarChart3, Flame, Grid3X3, LineChart, Snowflake } from 'lucide-react';
import { formatBallNumber, GAME_CONFIGS, pad2 } from '../lib/games';
import {
  buildDigitTrendMatrix,
  buildTrendMatrix,
  computeStatsSummary,
} from '../lib/stats';
import type { BallStat, DrawRecord, GameType } from '../types/lottery';

interface TrendStatsViewProps {
  game: GameType;
  draws: DrawRecord[];
}

type BarMetric = 'count' | 'currentOmission' | 'maxOmission';
type SortMode = 'num' | 'desc';

export function TrendStatsView({ game, draws }: TrendStatsViewProps) {
  const cfg = GAME_CONFIGS[game];
  const isDigits = cfg.category === 'digits';
  const isKeno = cfg.category === 'keno';
  const isLotto = cfg.category === 'lotto';

  const [windowSize, setWindowSize] = useState<number>(50);
  const [matrixRowsCount, setMatrixRowsCount] = useState<number>(30);
  const [showOmissionNumbers, setShowOmissionNumbers] = useState<boolean>(true);
  const [showTrendLine, setShowTrendLine] = useState<boolean>(true);
  const [barMetric, setBarMetric] = useState<BarMetric>('count');
  const [sortMode, setSortMode] = useState<SortMode>('num');

  // KL8 4-zone tab (0=01-20, 1=21-40, 2=41-60, 3=61-80)
  const [kl8ZoneIdx, setKl8ZoneIdx] = useState<number>(0);
  // Digits bar chart position selector (-1 = 综合 0-9, 0..N-1 = specific position)
  const [digitPosFilter, setDigitPosFilter] = useState<number>(-1);

  const stats = useMemo(
    () => computeStatsSummary(game, draws, windowSize),
    [game, draws, windowSize]
  );

  const matrixRows = useMemo(
    () =>
      isDigits ? [] : buildTrendMatrix(game, draws, matrixRowsCount, kl8ZoneIdx),
    [isDigits, game, draws, matrixRowsCount, kl8ZoneIdx]
  );

  const digitMatrixRows = useMemo(
    () => (isDigits ? buildDigitTrendMatrix(game, draws, matrixRowsCount) : []),
    [isDigits, game, draws, matrixRowsCount]
  );

  const hotTop5 = useMemo(
    () => [...stats.frontStats].sort((a, b) => b.count - a.count || a.num - b.num).slice(0, 5),
    [stats.frontStats]
  );
  const coldTop5 = useMemo(
    () =>
      [...stats.frontStats]
        .sort((a, b) => b.currentOmission - a.currentOmission || a.num - b.num)
        .slice(0, 5),
    [stats.frontStats]
  );

  const activeFrontBarSource = useMemo(() => {
    if (isDigits && digitPosFilter >= 0 && stats.positionStats[digitPosFilter]) {
      return stats.positionStats[digitPosFilter];
    }
    return stats.frontStats;
  }, [isDigits, digitPosFilter, stats.positionStats, stats.frontStats]);

  const sortedFrontBars = useMemo(() => {
    const arr = [...activeFrontBarSource];
    if (sortMode === 'desc') {
      arr.sort((a, b) => b[barMetric] - a[barMetric] || a.num - b.num);
    }
    return arr;
  }, [activeFrontBarSource, sortMode, barMetric]);

  const sortedBackBars = useMemo(() => {
    const arr = [...stats.backStats];
    if (sortMode === 'desc') {
      arr.sort((a, b) => b[barMetric] - a[barMetric] || a.num - b.num);
    }
    return arr;
  }, [stats.backStats, sortMode, barMetric]);

  const CELL_W = isDigits ? 26 : 28;
  const ROW_H = 30;

  // Lotto back polyline
  const backSvgPoints = useMemo(() => {
    if (!showTrendLine || !isLotto || matrixRows.length === 0 || game !== 'ssq') return '';
    return matrixRows
      .map((row, rIdx) => {
        const b = row.draw.back[0];
        return `${(b - 1) * CELL_W + CELL_W / 2},${rIdx * ROW_H + ROW_H / 2}`;
      })
      .join(' ');
  }, [showTrendLine, isLotto, matrixRows, game, CELL_W]);

  const dltBackLines = useMemo(() => {
    if (!showTrendLine || game !== 'dlt' || matrixRows.length === 0) return { p1: '', p2: '' };
    const p1 = matrixRows
      .map((row, rIdx) => `${(row.draw.back[0] - 1) * CELL_W + CELL_W / 2},${rIdx * ROW_H + ROW_H / 2}`)
      .join(' ');
    const p2 = matrixRows
      .map((row, rIdx) => `${(row.draw.back[1] - 1) * CELL_W + CELL_W / 2},${rIdx * ROW_H + ROW_H / 2}`)
      .join(' ');
    return { p1, p2 };
  }, [showTrendLine, game, matrixRows, CELL_W]);

  // Digits per-position SVG polylines
  const digitPosPolylines = useMemo(() => {
    if (!isDigits || !showTrendLine || digitMatrixRows.length < 2) return [];
    return Array.from({ length: cfg.frontPick }, (_, pIdx) =>
      digitMatrixRows
        .map((row, rIdx) => {
          const d = row.draw.front[pIdx];
          return `${d * CELL_W + CELL_W / 2},${rIdx * ROW_H + ROW_H / 2}`;
        })
        .join(' ')
    );
  }, [isDigits, showTrendLine, digitMatrixRows, cfg.frontPick, CELL_W]);

  // Sum chart SVG geometry
  const sumChart = useMemo(() => {
    const series = stats.sumSeries.slice(-40);
    if (series.length < 2) return null;
    const width = 760;
    const height = 190;
    const padL = 40;
    const padR = 16;
    const padT = 16;
    const padB = 26;
    const innerW = width - padL - padR;
    const innerH = height - padT - padB;
    const minY = Math.min(cfg.healthySumRange[0] - 5, ...series.map((s) => s.sum)) - 2;
    const maxY = Math.max(cfg.healthySumRange[1] + 5, ...series.map((s) => s.sum)) + 2;
    const yScale = (val: number) =>
      padT + innerH - ((val - minY) / Math.max(1, maxY - minY)) * innerH;
    const xScale = (idx: number) =>
      padL + (idx / Math.max(1, series.length - 1)) * innerW;

    const points = series.map((s, idx) => ({
      ...s,
      x: xScale(idx),
      y: yScale(s.sum),
    }));
    const polyline = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    const bandTop = yScale(cfg.healthySumRange[1]);
    const bandBottom = yScale(cfg.healthySumRange[0]);
    const avgY = yScale(stats.avgSum);

    return { width, height, padL, padR, padT, padB, points, polyline, bandTop, bandBottom, avgY };
  }, [stats.sumSeries, stats.avgSum, cfg.healthySumRange]);

  const maxFrontVal = Math.max(1, ...sortedFrontBars.map((s) => s[barMetric]));
  const maxBackVal = Math.max(1, ...sortedBackBars.map((s) => s[barMetric]));

  const renderDistBars = (dist: Record<string, number>, title: string) => {
    const entries = Object.entries(dist)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6);
    const total = Math.max(1, Math.min(windowSize, draws.length));
    return (
      <div className="rounded-xl border border-[#EFECE5] bg-[#FCFBF9] p-4">
        <div className="text-xs font-bold text-[#14171F] mb-3">{title}</div>
        <div className="space-y-2.5">
          {entries.map(([label, cnt]) => {
            const pct = ((cnt / total) * 100).toFixed(1);
            return (
              <div key={label} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-num font-semibold text-[#2A303C]">{label}</span>
                  <span className="font-num text-[#666E7D]">
                    {cnt} 期 ({pct}%)
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-[#ECEAE3] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#14171F]"
                    style={{ width: `${Math.min(100, (cnt / total) * 100 * 1.4)}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const kl8RangeStart = kl8ZoneIdx * 20 + 1;
  const kl8ZoneStats = isKeno
    ? stats.frontStats.slice(kl8ZoneIdx * 20, (kl8ZoneIdx + 1) * 20)
    : stats.frontStats;

  return (
    <div className="space-y-6">
      {/* Top Window Control */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-[#5A6270]">统计周期：</span>
          <div className="inline-flex rounded-xl bg-white p-1 border border-[#E6E4DD] shadow-2xs">
            {[30, 50, 100, 200].map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => setWindowSize(w)}
                className={`rounded-lg px-3 py-1.5 text-xs font-num font-semibold transition cursor-pointer ${
                  windowSize === w
                    ? 'bg-[#14171F] text-white'
                    : 'text-[#5A6270] hover:text-[#14171F]'
                }`}
              >
                近 {w} 期
              </button>
            ))}
          </div>
        </div>
        <div className="text-xs text-[#757E8F]">
          当前样本：{cfg.shortName}近{' '}
          <strong className="font-num text-[#14171F]">
            {Math.min(windowSize, draws.length)}
          </strong>{' '}
          期真实官方开奖记录
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rounded-2xl border border-[#E6E4DD] bg-white p-4">
          <div className="flex items-center gap-1.5 text-xs font-medium text-[#666E7D]">
            <Flame className="h-3.5 w-3.5 text-[#D92D20]" />
            近 {windowSize} 期最热号码 Top 5
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {hotTop5.map((s) => (
              <div
                key={s.num}
                className="flex flex-col items-center rounded-xl bg-[#FEF3F2] border border-[#FECDCA] px-2 py-1"
              >
                <span className="font-num text-xs font-bold text-[#B42318]">
                  {formatBallNumber(game, s.num)}
                </span>
                <span className="font-num text-[10px] text-[#D92D20]">{s.count}次</span>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-[#E6E4DD] bg-white p-4">
          <div className="flex items-center gap-1.5 text-xs font-medium text-[#666E7D]">
            <Snowflake className="h-3.5 w-3.5 text-[#1D5FD6]" />
            当前最大遗漏 Top 5
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {coldTop5.map((s) => (
              <div
                key={s.num}
                className="flex flex-col items-center rounded-xl bg-[#EFF4FF] border border-[#C7D7FE] px-2 py-1"
              >
                <span className="font-num text-xs font-bold text-[#1849A9]">
                  {formatBallNumber(game, s.num)}
                </span>
                <span className="font-num text-[10px] text-[#1D5FD6]">
                  {s.currentOmission}期
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-[#E6E4DD] bg-white p-4">
          <div className="text-xs font-medium text-[#666E7D]">和值 / 跨度均值</div>
          <div className="mt-2.5 flex items-baseline gap-3">
            <div>
              <span className="font-num text-2xl font-bold text-[#14171F]">{stats.avgSum}</span>
              <span className="ml-1 text-xs text-[#757E8F]">均和</span>
            </div>
            <div className="text-xs font-num text-[#666E7D]">
              跨度均值 <strong className="text-[#14171F]">{stats.avgSpan}</strong>
            </div>
          </div>
          <div className="mt-1.5 font-num text-[11px] text-[#838B99]">
            区间：{stats.minSum} ~ {stats.maxSum}
          </div>
        </div>

        <div className="rounded-2xl border border-[#E6E4DD] bg-white p-4">
          <div className="text-xs font-medium text-[#666E7D]">
            {isDigits && cfg.frontPick === 3
              ? '组六 / 组三 / 豹子占比'
              : '连号率 & 期均重号'}
          </div>
          {isDigits && cfg.frontPick === 3 ? (
            <>
              <div className="mt-2.5 flex items-baseline gap-2.5 font-num">
                <span className="text-lg font-bold text-[#14171F]">
                  组六 {stats.digitPatternDist['组六'] ?? 0}
                </span>
                <span className="text-sm font-semibold text-[#D92D20]">
                  组三 {stats.digitPatternDist['组三'] ?? 0}
                </span>
                <span className="text-xs text-[#757E8F]">
                  豹子 {stats.digitPatternDist['豹子'] ?? 0}
                </span>
              </div>
              <div className="mt-1.5 font-num text-[11px] text-[#838B99]">
                期均与上期重复 <strong className="text-[#14171F]">{stats.repeatAvg}</strong> 码
              </div>
            </>
          ) : (
            <>
              <div className="mt-2.5 flex items-baseline gap-3">
                <div>
                  <span className="font-num text-2xl font-bold text-[#14171F]">
                    {stats.consecutiveRate}%
                  </span>
                  <span className="ml-1 text-xs text-[#757E8F]">含连号</span>
                </div>
              </div>
              <div className="mt-1.5 font-num text-[11px] text-[#838B99]">
                与上期平均重复 <strong className="text-[#14171F]">{stats.repeatAvg}</strong> 个号码
              </div>
            </>
          )}
        </div>
      </div>

      {/* KL8 Exclusive: 8x10 Full 80-Ball Heatmap Overview */}
      {isKeno && (
        <section className="rounded-2xl border border-[#E6E4DD] bg-white p-5 shadow-[0_1px_2px_rgba(20,23,31,0.04)]">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="text-base font-bold text-[#14171F]">
                快乐8 · 80 号码冷热与遗漏全景热力图（近 {windowSize} 期）
              </h2>
              <p className="text-xs text-[#666E7D] mt-0.5">
                红底为高频热码，蓝底为低频冷码，角标显示「出现次数 / 当前遗漏期」
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px]">
              <span className="inline-flex items-center gap-1 text-[#B42318]">
                <span className="h-2.5 w-2.5 rounded bg-[#FEE4E2] border border-[#FECDCA]" />
                热码
              </span>
              <span className="inline-flex items-center gap-1 text-[#49505E]">
                <span className="h-2.5 w-2.5 rounded bg-[#FAF9F6] border border-[#E6E4DD]" />
                温码
              </span>
              <span className="inline-flex items-center gap-1 text-[#1849A9]">
                <span className="h-2.5 w-2.5 rounded bg-[#EFF4FF] border border-[#C7D7FE]" />
                冷码
              </span>
            </div>
          </div>

          <div className="grid grid-cols-5 sm:grid-cols-10 gap-1.5">
            {stats.frontStats.map((s) => {
              const cls =
                s.heat === 'hot'
                  ? 'bg-[#FEF3F2] border-[#FECDCA] text-[#B42318]'
                  : s.heat === 'cold'
                    ? 'bg-[#EFF4FF] border-[#C7D7FE] text-[#1849A9]'
                    : 'bg-[#FAF9F6] border-[#ECEAE3] text-[#2A303C]';
              return (
                <div
                  key={s.num}
                  title={`号码 ${pad2(s.num)} · 近${windowSize}期出 ${s.count} 次 (${s.frequency}%) · 当前遗漏 ${s.currentOmission} 期 · 最大遗漏 ${s.maxOmission} 期`}
                  className={`rounded-xl border px-1.5 py-2 text-center transition hover:scale-[1.03] ${cls}`}
                >
                  <div className="font-num text-xs font-bold">{pad2(s.num)}</div>
                  <div className="mt-0.5 font-num text-[10px] opacity-80 whitespace-nowrap">
                    {s.count}次/遗{s.currentOmission}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 1. Trend Matrix Section */}
      <section className="rounded-2xl border border-[#E6E4DD] bg-white p-5 shadow-[0_1px_2px_rgba(20,23,31,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex flex-wrap items-center gap-2">
            <Grid3X3 className="h-4 w-4 text-[#D92D20]" />
            <h2 className="text-base font-bold text-[#14171F]">
              {isDigits
                ? `${cfg.shortName} 分位走势矩阵（自上而下至最新期）`
                : isKeno
                  ? `快乐8 分区多期走势矩阵（${pad2(kl8RangeStart)}–${pad2(kl8RangeStart + 19)}）`
                  : '专业多期号码走势矩阵（自上而下至最新期）'}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            {isKeno && (
              <div className="inline-flex rounded-lg bg-[#F4F3EE] p-0.5 border border-[#E6E4DD]">
                {[
                  { idx: 0, label: '01-20' },
                  { idx: 1, label: '21-40' },
                  { idx: 2, label: '41-60' },
                  { idx: 3, label: '61-80' },
                ].map((z) => (
                  <button
                    key={z.idx}
                    type="button"
                    onClick={() => setKl8ZoneIdx(z.idx)}
                    className={`rounded-md px-2 py-1 font-num font-semibold cursor-pointer ${
                      kl8ZoneIdx === z.idx
                        ? 'bg-white text-[#14171F] shadow-2xs'
                        : 'text-[#646C7B] hover:text-[#14171F]'
                    }`}
                  >
                    {z.label}
                  </button>
                ))}
              </div>
            )}

            <label className="inline-flex items-center gap-1.5 text-[#49505E] cursor-pointer">
              <input
                type="checkbox"
                checked={showOmissionNumbers}
                onChange={(e) => setShowOmissionNumbers(e.target.checked)}
                className="accent-[#14171F]"
              />
              显示遗漏层
            </label>
            {!isKeno && (
              <label className="inline-flex items-center gap-1.5 text-[#49505E] cursor-pointer">
                <input
                  type="checkbox"
                  checked={showTrendLine}
                  onChange={(e) => setShowTrendLine(e.target.checked)}
                  className="accent-[#1D5FD6]"
                />
                {isDigits ? '分位折线' : `${cfg.backLabel}折线`}
              </label>
            )}
            <select
              value={matrixRowsCount}
              onChange={(e) => setMatrixRowsCount(Number(e.target.value))}
              className="rounded-lg border border-[#DDDAD0] bg-[#FAF9F6] px-2.5 py-1 text-xs font-num text-[#14171F]"
            >
              <option value={20}>展示近 20 期</option>
              <option value={30}>展示近 30 期</option>
              <option value={50}>展示近 50 期</option>
            </select>
          </div>
        </div>

        {/* DIGITS POSITIONAL TREND MATRIX */}
        {isDigits ? (
          <div className="trend-scroll overflow-x-auto rounded-xl border border-[#E6E4DD]">
            <div className="inline-flex min-w-full flex-col">
              {/* Group Header */}
              <div className="flex items-stretch bg-[#F6F5F0] border-b border-[#E2DFD6] text-[11px] font-bold text-[#3B4250]">
                <div className="sticky left-0 z-20 flex w-[80px] shrink-0 items-center justify-center border-r border-[#E2DFD6] bg-[#F6F5F0] py-1.5">
                  期号
                </div>
                <div className="flex w-[64px] shrink-0 items-center justify-center border-r-2 border-[#D4D0C5] py-1.5">
                  开奖号
                </div>
                {Array.from({ length: cfg.frontPick }, (_, pIdx) => (
                  <div
                    key={pIdx}
                    style={{ width: 10 * CELL_W }}
                    className={`flex shrink-0 items-center justify-center py-1.5 border-r-2 border-[#D4D0C5] ${
                      pIdx % 2 === 1 ? 'bg-[#EFF4FF]/60 text-[#1849A9]' : 'bg-[#FEF3F2]/50 text-[#B42318]'
                    }`}
                  >
                    {cfg.positionLabels?.[pIdx] ?? `第${pIdx + 1}位`}（0–9）
                  </div>
                ))}
                <div className="flex shrink-0 items-center">
                  <div className="w-[44px] text-center">和值</div>
                  <div className="w-[42px] text-center">和尾</div>
                  <div className="w-[42px] text-center">跨度</div>
                  <div className="w-[54px] text-center">形态</div>
                </div>
              </div>

              {/* Digit Sub-header 0..9 */}
              <div className="flex items-stretch bg-[#FAF9F6] border-b border-[#E2DFD6] text-[10px] font-num font-semibold text-[#666E7D]">
                <div className="sticky left-0 z-20 w-[80px] shrink-0 border-r border-[#E2DFD6] bg-[#FAF9F6]" />
                <div className="w-[64px] shrink-0 border-r-2 border-[#D4D0C5]" />
                {Array.from({ length: cfg.frontPick }, (_, pIdx) => (
                  <div key={pIdx} className="flex shrink-0 border-r-2 border-[#D4D0C5]">
                    {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => (
                      <div
                        key={d}
                        style={{ width: CELL_W }}
                        className="flex items-center justify-center py-1 border-r border-[#EFECE5]"
                      >
                        {d}
                      </div>
                    ))}
                  </div>
                ))}
                <div className="w-[182px] shrink-0" />
              </div>

              {/* Body */}
              <div className="flex">
                {/* Sticky Issues */}
                <div className="sticky left-0 z-10 w-[80px] shrink-0 border-r border-[#E2DFD6] bg-white">
                  {digitMatrixRows.map((row, idx) => (
                    <div
                      key={row.draw.issue}
                      style={{ height: ROW_H }}
                      className={`flex items-center justify-center font-num text-[11px] text-[#3F4654] border-b border-[#F0EDE6] ${
                        idx === digitMatrixRows.length - 1
                          ? 'bg-amber-50/70 font-bold text-[#14171F]'
                          : idx % 2 === 1
                            ? 'bg-[#FCFBF8]'
                            : 'bg-white'
                      }`}
                    >
                      {row.draw.issue}
                    </div>
                  ))}
                </div>

                {/* Winning Digits Compact Column */}
                <div className="w-[64px] shrink-0 border-r-2 border-[#D4D0C5] bg-white">
                  {digitMatrixRows.map((row, idx) => (
                    <div
                      key={`dn-${row.draw.issue}`}
                      style={{ height: ROW_H }}
                      className={`flex items-center justify-center font-num text-xs font-bold tracking-wider text-[#D92D20] border-b border-[#F0EDE6] ${
                        idx === digitMatrixRows.length - 1
                          ? 'bg-amber-50/60'
                          : idx % 2 === 1
                            ? 'bg-[#FCFBF8]'
                            : 'bg-white'
                      }`}
                    >
                      {row.draw.front.join('')}
                    </div>
                  ))}
                </div>

                {/* Per-Position 0..9 Columns with SVG Polylines */}
                {Array.from({ length: cfg.frontPick }, (_, pIdx) => {
                  const isBluePos = pIdx % 2 === 1;
                  return (
                    <div
                      key={`pos-${pIdx}`}
                      className="relative shrink-0 border-r-2 border-[#D4D0C5]"
                    >
                      {showTrendLine && digitPosPolylines[pIdx] && (
                        <svg
                          width={10 * CELL_W}
                          height={digitMatrixRows.length * ROW_H}
                          className="pointer-events-none absolute inset-0 z-0"
                        >
                          <polyline
                            fill="none"
                            stroke={isBluePos ? '#60A5FA' : '#F87171'}
                            strokeWidth="1.6"
                            strokeLinejoin="round"
                            points={digitPosPolylines[pIdx]}
                          />
                        </svg>
                      )}
                      {digitMatrixRows.map((row, rIdx) => (
                        <div
                          key={`pr-${row.draw.issue}`}
                          style={{ height: ROW_H }}
                          className={`flex border-b border-[#F0EDE6] ${
                            rIdx === digitMatrixRows.length - 1
                              ? 'bg-amber-50/40'
                              : isBluePos
                                ? rIdx % 2 === 1
                                  ? 'bg-[#F8FAFF]'
                                  : 'bg-white'
                                : rIdx % 2 === 1
                                  ? 'bg-[#FCFBF8]'
                                  : 'bg-white'
                          }`}
                        >
                          {row.posCells[pIdx].map((val, d) => (
                            <div
                              key={d}
                              style={{ width: CELL_W, height: ROW_H }}
                              className="relative z-10 flex items-center justify-center border-r border-[#F3F1EB]"
                            >
                              {val === 0 ? (
                                <span
                                  className={`flex h-[21px] w-[21px] items-center justify-center rounded-full font-num text-[11px] font-bold text-white ${
                                    isBluePos ? 'ball-blue' : 'ball-red'
                                  }`}
                                >
                                  {d}
                                </span>
                              ) : showOmissionNumbers ? (
                                <span className="font-num text-[10px] text-[#B8BCC5] select-none">
                                  {val}
                                </span>
                              ) : null}
                            </div>
                          ))}
                        </div>
                      ))}
                    </div>
                  );
                })}

                {/* Right meta */}
                <div className="shrink-0">
                  {digitMatrixRows.map((row, idx) => (
                    <div
                      key={`dm-${row.draw.issue}`}
                      style={{ height: ROW_H }}
                      className={`flex font-num text-[11px] text-[#454C59] border-b border-[#F0EDE6] ${
                        idx === digitMatrixRows.length - 1
                          ? 'bg-amber-50/40 font-semibold'
                          : idx % 2 === 1
                            ? 'bg-[#FCFBF8]'
                            : 'bg-white'
                      }`}
                    >
                      <div className="w-[44px] flex items-center justify-center border-r border-[#F0EDE6]">
                        {row.sum}
                      </div>
                      <div className="w-[42px] flex items-center justify-center border-r border-[#F0EDE6]">
                        {row.sumTail}
                      </div>
                      <div className="w-[42px] flex items-center justify-center border-r border-[#F0EDE6]">
                        {row.span}
                      </div>
                      <div className="w-[54px] flex items-center justify-center font-sans text-[10px]">
                        {row.pattern}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Bottom Summary Rows per position */}
              {(
                [
                  { label: `近${windowSize}期次数`, key: 'count' as const },
                  { label: '当前遗漏', key: 'currentOmission' as const },
                  { label: '最大遗漏', key: 'maxOmission' as const },
                ] as const
              ).map((sRow) => (
                <div
                  key={sRow.label}
                  className="flex items-stretch bg-[#F6F5F0] border-t border-[#E2DFD6] text-[10px] font-num"
                >
                  <div className="sticky left-0 z-20 flex w-[80px] shrink-0 items-center justify-center border-r border-[#E2DFD6] bg-[#F6F5F0] py-1.5 font-sans font-semibold text-[#49505E]">
                    {sRow.label}
                  </div>
                  <div className="w-[64px] shrink-0 border-r-2 border-[#D4D0C5]" />
                  {stats.positionStats.map((pStats, pIdx) => (
                    <div key={pIdx} className="flex shrink-0 border-r-2 border-[#D4D0C5]">
                      {pStats.map((st) => (
                        <div
                          key={st.num}
                          style={{ width: CELL_W }}
                          className={`flex items-center justify-center py-1.5 border-r border-[#ECEAE3] ${
                            sRow.key === 'currentOmission' && st.currentOmission >= 15
                              ? 'font-bold text-[#D92D20]'
                              : 'text-[#565E6D]'
                          }`}
                        >
                          {st[sRow.key]}
                        </div>
                      ))}
                    </div>
                  ))}
                  <div className="w-[182px] shrink-0 flex items-center justify-center text-[#8B92A0] font-sans">
                    分位窗口汇总
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          /* LOTTO & KL8 ZONE MATRIX */
          <div className="trend-scroll overflow-x-auto rounded-xl border border-[#E6E4DD]">
            <div className="inline-flex min-w-full flex-col">
              <div className="flex items-stretch bg-[#F6F5F0] border-b border-[#E2DFD6] text-[11px] font-semibold text-[#565E6D]">
                <div className="sticky left-0 z-20 flex w-[84px] shrink-0 items-center justify-center border-r border-[#E2DFD6] bg-[#F6F5F0] py-2">
                  期号
                </div>
                <div className="flex shrink-0 border-r-2 border-[#D4D0C5]">
                  {Array.from(
                    { length: isKeno ? 20 : cfg.frontMax },
                    (_, i) => (isKeno ? kl8RangeStart + i : i + 1)
                  ).map((n) => {
                    const isZoneEnd =
                      isLotto && (n === cfg.zones[0][1] || n === cfg.zones[1][1]);
                    return (
                      <div
                        key={`hf-${n}`}
                        style={{ width: CELL_W }}
                        className={`flex items-center justify-center py-2 font-num border-r ${
                          isZoneEnd ? 'border-[#D5D1C6]' : 'border-[#ECEAE3]'
                        }`}
                      >
                        {pad2(n)}
                      </div>
                    );
                  })}
                </div>
                {isLotto && (
                  <div className="flex shrink-0 border-r-2 border-[#D4D0C5] bg-[#EFF4FF]/60">
                    {Array.from({ length: cfg.backMax }, (_, i) => i + 1).map((n) => (
                      <div
                        key={`hb-${n}`}
                        style={{ width: CELL_W }}
                        className="flex items-center justify-center py-2 font-num text-[#1849A9] border-r border-[#DFE6F7]"
                      >
                        {pad2(n)}
                      </div>
                    ))}
                  </div>
                )}
                <div className="flex shrink-0">
                  <div className="w-[48px] flex items-center justify-center border-r border-[#ECEAE3]">
                    和值
                  </div>
                  <div className="w-[44px] flex items-center justify-center border-r border-[#ECEAE3]">
                    跨度
                  </div>
                  <div className="w-[50px] flex items-center justify-center border-r border-[#ECEAE3]">
                    奇偶
                  </div>
                  <div className="w-[68px] flex items-center justify-center">
                    {isKeno ? '四区' : '三区'}
                  </div>
                </div>
              </div>

              <div className="flex">
                <div className="sticky left-0 z-10 w-[84px] shrink-0 border-r border-[#E2DFD6] bg-white">
                  {matrixRows.map((row, idx) => (
                    <div
                      key={row.draw.issue}
                      style={{ height: ROW_H }}
                      className={`flex items-center justify-center font-num text-[11px] text-[#3F4654] border-b border-[#F0EDE6] ${
                        idx === matrixRows.length - 1
                          ? 'bg-amber-50/70 font-bold text-[#14171F]'
                          : idx % 2 === 1
                            ? 'bg-[#FCFBF8]'
                            : 'bg-white'
                      }`}
                    >
                      {row.draw.issue}
                    </div>
                  ))}
                </div>

                <div className="shrink-0 border-r-2 border-[#D4D0C5]">
                  {matrixRows.map((row, idx) => (
                    <div
                      key={`rf-${row.draw.issue}`}
                      style={{ height: ROW_H }}
                      className={`flex border-b border-[#F0EDE6] ${
                        idx === matrixRows.length - 1
                          ? 'bg-amber-50/40'
                          : idx % 2 === 1
                            ? 'bg-[#FCFBF8]'
                            : 'bg-white'
                      }`}
                    >
                      {row.frontCells.map((val, cIdx) => {
                        const num = isKeno ? kl8RangeStart + cIdx : cIdx + 1;
                        const isZoneEnd =
                          isLotto && (num === cfg.zones[0][1] || num === cfg.zones[1][1]);
                        return (
                          <div
                            key={num}
                            style={{ width: CELL_W, height: ROW_H }}
                            className={`flex items-center justify-center border-r ${
                              isZoneEnd ? 'border-[#DCD8CD]' : 'border-[#F3F1EB]'
                            }`}
                          >
                            {val === 0 ? (
                              <span className="flex h-[22px] w-[22px] items-center justify-center rounded-full ball-red font-num text-[11px] font-bold text-white">
                                {pad2(num)}
                              </span>
                            ) : showOmissionNumbers ? (
                              <span className="font-num text-[10px] text-[#B7BAC2] select-none">
                                {val}
                              </span>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>

                {isLotto && (
                  <div className="relative shrink-0 border-r-2 border-[#D4D0C5]">
                    {showTrendLine && matrixRows.length > 1 && (
                      <svg
                        width={cfg.backMax * CELL_W}
                        height={matrixRows.length * ROW_H}
                        className="pointer-events-none absolute inset-0 z-0"
                      >
                        {game === 'ssq' ? (
                          <polyline
                            fill="none"
                            stroke="#60A5FA"
                            strokeWidth="1.8"
                            strokeLinejoin="round"
                            points={backSvgPoints}
                          />
                        ) : (
                          <>
                            <polyline
                              fill="none"
                              stroke="#60A5FA"
                              strokeWidth="1.6"
                              strokeLinejoin="round"
                              points={dltBackLines.p1}
                            />
                            <polyline
                              fill="none"
                              stroke="#2563EB"
                              strokeWidth="1.6"
                              strokeDasharray="3 2"
                              strokeLinejoin="round"
                              points={dltBackLines.p2}
                            />
                          </>
                        )}
                      </svg>
                    )}

                    {matrixRows.map((row, idx) => (
                      <div
                        key={`rb-${row.draw.issue}`}
                        style={{ height: ROW_H }}
                        className={`flex border-b border-[#EAEFF8] ${
                          idx === matrixRows.length - 1
                            ? 'bg-[#EFF4FF]/70'
                            : idx % 2 === 1
                              ? 'bg-[#F8FAFF]'
                              : 'bg-white'
                        }`}
                      >
                        {row.backCells.map((val, cIdx) => {
                          const num = cIdx + 1;
                          return (
                            <div
                              key={num}
                              style={{ width: CELL_W, height: ROW_H }}
                              className="relative z-10 flex items-center justify-center border-r border-[#EDF1FA]"
                            >
                              {val === 0 ? (
                                <span className="flex h-[22px] w-[22px] items-center justify-center rounded-full ball-blue font-num text-[11px] font-bold text-white">
                                  {pad2(num)}
                                </span>
                              ) : showOmissionNumbers ? (
                                <span className="font-num text-[10px] text-[#B4C0D8] select-none">
                                  {val}
                                </span>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                )}

                <div className="shrink-0">
                  {matrixRows.map((row, idx) => (
                    <div
                      key={`rm-${row.draw.issue}`}
                      style={{ height: ROW_H }}
                      className={`flex font-num text-[11px] text-[#454C59] border-b border-[#F0EDE6] ${
                        idx === matrixRows.length - 1
                          ? 'bg-amber-50/40 font-semibold'
                          : idx % 2 === 1
                            ? 'bg-[#FCFBF8]'
                            : 'bg-white'
                      }`}
                    >
                      <div className="w-[48px] flex items-center justify-center border-r border-[#F0EDE6]">
                        {row.sum}
                      </div>
                      <div className="w-[44px] flex items-center justify-center border-r border-[#F0EDE6]">
                        {row.span}
                      </div>
                      <div className="w-[50px] flex items-center justify-center border-r border-[#F0EDE6]">
                        {row.oddEven}
                      </div>
                      <div className="w-[68px] flex items-center justify-center">
                        {row.zoneRatio}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {(
                [
                  { label: `近${windowSize}期次数`, key: 'count' as const },
                  { label: '当前遗漏', key: 'currentOmission' as const },
                  { label: '最大遗漏', key: 'maxOmission' as const },
                ] as const
              ).map((summaryRow) => (
                <div
                  key={summaryRow.label}
                  className="flex items-stretch bg-[#F6F5F0] border-t border-[#E2DFD6] text-[10px] font-num"
                >
                  <div className="sticky left-0 z-20 flex w-[84px] shrink-0 items-center justify-center border-r border-[#E2DFD6] bg-[#F6F5F0] py-1.5 font-sans font-semibold text-[#49505E]">
                    {summaryRow.label}
                  </div>
                  <div className="flex shrink-0 border-r-2 border-[#D4D0C5]">
                    {kl8ZoneStats.map((s) => (
                      <div
                        key={`sf-${s.num}`}
                        style={{ width: CELL_W }}
                        className={`flex items-center justify-center py-1.5 border-r border-[#ECEAE3] ${
                          summaryRow.key === 'currentOmission' &&
                          s.currentOmission >= (isKeno ? 8 : 12)
                            ? 'font-bold text-[#D92D20]'
                            : 'text-[#565E6D]'
                        }`}
                      >
                        {s[summaryRow.key]}
                      </div>
                    ))}
                  </div>
                  {isLotto && (
                    <div className="flex shrink-0 border-r-2 border-[#D4D0C5] bg-[#EFF4FF]/50">
                      {stats.backStats.map((s) => (
                        <div
                          key={`sb-${s.num}`}
                          style={{ width: CELL_W }}
                          className={`flex items-center justify-center py-1.5 border-r border-[#DFE6F7] ${
                            summaryRow.key === 'currentOmission' && s.currentOmission >= 15
                              ? 'font-bold text-[#1D5FD6]'
                              : 'text-[#4B5A78]'
                          }`}
                        >
                          {s[summaryRow.key]}
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="w-[210px] shrink-0 flex items-center justify-center text-[#8B92A0] font-sans">
                    窗口统计汇总
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* 2. Interactive Frequency & Omission Bar Charts */}
      <section className="rounded-2xl border border-[#E6E4DD] bg-white p-5 sm:p-6 shadow-[0_1px_2px_rgba(20,23,31,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-[#1D5FD6]" />
            <h2 className="text-base font-bold text-[#14171F]">
              号码冷热频率 & 遗漏分布柱图（近 {windowSize} 期）
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isDigits && (
              <div className="inline-flex rounded-xl bg-[#F4F3EE] p-1 border border-[#E6E4DD]">
                <button
                  type="button"
                  onClick={() => setDigitPosFilter(-1)}
                  className={`rounded-lg px-2 py-1 text-xs font-medium cursor-pointer ${
                    digitPosFilter === -1 ? 'bg-white text-[#14171F] shadow-2xs' : 'text-[#5A6270]'
                  }`}
                >
                  全位综合
                </button>
                {cfg.positionLabels?.map((label, idx) => (
                  <button
                    key={label}
                    type="button"
                    onClick={() => setDigitPosFilter(idx)}
                    className={`rounded-lg px-2 py-1 text-xs font-medium cursor-pointer ${
                      digitPosFilter === idx
                        ? 'bg-white text-[#14171F] shadow-2xs'
                        : 'text-[#5A6270]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}

            <div className="inline-flex rounded-xl bg-[#F4F3EE] p-1 border border-[#E6E4DD]">
              {(
                [
                  { id: 'count', label: '出现次数' },
                  { id: 'currentOmission', label: '当前遗漏' },
                  { id: 'maxOmission', label: '最大遗漏' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setBarMetric(m.id)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium transition cursor-pointer ${
                    barMetric === m.id
                      ? 'bg-white text-[#14171F] shadow-2xs'
                      : 'text-[#5A6270] hover:text-[#14171F]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setSortMode((s) => (s === 'num' ? 'desc' : 'num'))}
              className="rounded-xl border border-[#E2DFD6] bg-[#FAF9F6] px-3 py-1.5 text-xs font-medium text-[#454C59] hover:border-[#14171F] cursor-pointer"
            >
              排序：{sortMode === 'num' ? '按号码顺序' : '按数值降序'}
            </button>
          </div>
        </div>

        <div className="space-y-2">
          <div className="text-xs font-semibold text-[#5A6270]">
            {isDigits
              ? digitPosFilter === -1
                ? '0–9 全位置综合分布'
                : `${cfg.positionLabels?.[digitPosFilter]}（0–9）分布`
              : isKeno
                ? '01–80 全号码分布（可横向滚动查看）'
                : `${cfg.frontLabel}区（01–${pad2(cfg.frontMax)}）`}
          </div>
          <div className="trend-scroll overflow-x-auto pb-2">
            <div
              className={`flex items-end gap-1.5 h-40 pt-6 px-2 rounded-xl bg-[#FAF9F6] border border-[#EFECE5] ${
                isKeno ? 'min-w-[1480px]' : isDigits ? 'min-w-[320px]' : 'min-w-[660px]'
              }`}
            >
              {sortedFrontBars.map((s: BallStat) => {
                const val = s[barMetric];
                const pct = Math.max(4, Math.round((val / maxFrontVal) * 100));
                const barColor =
                  barMetric === 'count'
                    ? s.heat === 'hot'
                      ? 'bg-[#D92D20]'
                      : s.heat === 'cold'
                        ? 'bg-[#94A3B8]'
                        : 'bg-[#E86F66]'
                    : val >= maxFrontVal * 0.72
                      ? 'bg-[#D97706]'
                      : 'bg-[#475569]';
                return (
                  <div
                    key={s.num}
                    className="group flex-1 flex flex-col items-center justify-end h-full"
                    title={`号码 ${formatBallNumber(game, s.num)} · 出现 ${s.count} 次 · 当前遗漏 ${s.currentOmission} 期 · 最大遗漏 ${s.maxOmission} 期`}
                  >
                    <span className="font-num text-[10px] text-[#5A6270] mb-1">{val}</span>
                    <div
                      className={`w-full ${isDigits ? 'max-w-[32px]' : 'max-w-[18px]'} rounded-t-md transition-all ${barColor} group-hover:opacity-85`}
                      style={{ height: `${pct}%` }}
                    />
                    <span className="mt-1.5 font-num text-[10px] font-semibold text-[#3B4250]">
                      {formatBallNumber(game, s.num)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {isLotto && sortedBackBars.length > 0 && (
          <div className="mt-5 space-y-2">
            <div className="text-xs font-semibold text-[#5A6270]">
              {cfg.backLabel}区（01–{pad2(cfg.backMax)}）
            </div>
            <div className="flex items-end gap-2 h-32 pt-6 px-3 rounded-xl bg-[#F6F9FF] border border-[#E2EAFA]">
              {sortedBackBars.map((s: BallStat) => {
                const val = s[barMetric];
                const pct = Math.max(5, Math.round((val / maxBackVal) * 100));
                const barColor =
                  barMetric === 'count'
                    ? s.heat === 'hot'
                      ? 'bg-[#1D5FD6]'
                      : s.heat === 'cold'
                        ? 'bg-[#93B4EE]'
                        : 'bg-[#4D84E8]'
                    : val >= maxBackVal * 0.72
                      ? 'bg-[#D97706]'
                      : 'bg-[#3B6FD4]';
                return (
                  <div
                    key={s.num}
                    className="group flex-1 flex flex-col items-center justify-end h-full"
                    title={`${cfg.backLabel} ${pad2(s.num)} · 出现 ${s.count} 次 (${s.frequency}%) · 当前遗漏 ${s.currentOmission} 期`}
                  >
                    <span className="font-num text-[10px] text-[#4B5A78] mb-1">{val}</span>
                    <div
                      className={`w-full max-w-[26px] rounded-t-md transition-all ${barColor} group-hover:opacity-85`}
                      style={{ height: `${pct}%` }}
                    />
                    <span className="mt-1.5 font-num text-[11px] font-semibold text-[#1849A9]">
                      {pad2(s.num)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* 3. Sum Trend Line & Pattern Distributions */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 rounded-2xl border border-[#E6E4DD] bg-white p-5">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <LineChart className="h-4 w-4 text-[#D92D20]" />
              <h3 className="text-sm font-bold text-[#14171F]">
                近 40 期{isKeno ? ' 20 码' : ''}和值折线走势
              </h3>
            </div>
            <span className="text-[11px] text-[#666E7D]">
              绿色带：常见区间 ({cfg.healthySumRange[0]}~{cfg.healthySumRange[1]})
            </span>
          </div>

          {sumChart && (
            <div className="overflow-x-auto">
              <svg
                viewBox={`0 0 ${sumChart.width} ${sumChart.height}`}
                className="w-full min-w-[520px] h-auto"
              >
                <rect
                  x={sumChart.padL}
                  y={sumChart.bandTop}
                  width={sumChart.width - sumChart.padL - sumChart.padR}
                  height={Math.max(4, sumChart.bandBottom - sumChart.bandTop)}
                  fill="#10B981"
                  fillOpacity="0.10"
                />
                <line
                  x1={sumChart.padL}
                  x2={sumChart.width - sumChart.padR}
                  y1={sumChart.avgY}
                  y2={sumChart.avgY}
                  stroke="#94A3B8"
                  strokeDasharray="4 4"
                  strokeWidth="1"
                />
                <text
                  x={sumChart.padL - 4}
                  y={sumChart.avgY + 3}
                  textAnchor="end"
                  className="fill-[#64748B] text-[10px] font-num"
                >
                  {Math.round(stats.avgSum)}
                </text>
                <text
                  x={sumChart.padL - 4}
                  y={sumChart.bandTop + 4}
                  textAnchor="end"
                  className="fill-[#059669] text-[10px] font-num"
                >
                  {cfg.healthySumRange[1]}
                </text>
                <text
                  x={sumChart.padL - 4}
                  y={sumChart.bandBottom + 4}
                  textAnchor="end"
                  className="fill-[#059669] text-[10px] font-num"
                >
                  {cfg.healthySumRange[0]}
                </text>

                <polyline
                  fill="none"
                  stroke="#D92D20"
                  strokeWidth="2.2"
                  strokeLinejoin="round"
                  points={sumChart.polyline}
                />

                {sumChart.points.map((p, idx) => (
                  <g key={p.issue}>
                    <circle
                      cx={p.x}
                      cy={p.y}
                      r={idx === sumChart.points.length - 1 ? 4.2 : 2.8}
                      fill={idx === sumChart.points.length - 1 ? '#14171F' : '#D92D20'}
                      stroke="#FFFFFF"
                      strokeWidth="1.2"
                    >
                      <title>{`第 ${p.issue} 期 (${p.date}) · 和值 ${p.sum} · 跨度 ${p.span}`}</title>
                    </circle>
                    {(idx === 0 ||
                      idx === Math.floor(sumChart.points.length / 2) ||
                      idx === sumChart.points.length - 1) && (
                      <text
                        x={p.x}
                        y={sumChart.height - 6}
                        textAnchor="middle"
                        className="fill-[#757E8F] text-[10px] font-num"
                      >
                        {p.issue.slice(-3)}期
                      </text>
                    )}
                  </g>
                ))}
              </svg>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-4">
          {renderDistBars(
            isDigits ? stats.digitPatternDist : stats.oddEvenDist,
            isDigits
              ? `形态分布（近 ${windowSize} 期）`
              : `奇偶比分布（近 ${windowSize} 期）`
          )}
          {renderDistBars(
            stats.zonePatternDist,
            isDigits
              ? `012 路比分布（近 ${windowSize} 期）`
              : isKeno
                ? `四区比 Top 分布（近 ${windowSize} 期）`
                : `三区比分布（近 ${windowSize} 期）`
          )}
        </div>
      </div>
    </div>
  );
}
