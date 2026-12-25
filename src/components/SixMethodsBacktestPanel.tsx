import { Fragment, useEffect, useState } from 'react';
import {
  Award,
  BarChart3,
  ChevronDown,
  ChevronUp,
  Info,
  Play,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { formatBallNumber, formatCurrency, GAME_CONFIGS, pad2 } from '../lib/games';
import {
  runSixMethodsBacktest,
  SIX_METHOD_WINDOW,
  type SixMethodsBacktestReport,
} from '../lib/sixMethods';
import type {
  DigitPlayMode,
  DrawRecord,
  GameType,
  PickerStrategy,
  SixMethodId,
} from '../types/lottery';

interface SixMethodsBacktestPanelProps {
  game: GameType;
  draws: DrawRecord[];
  enabledFusionMethods?: SixMethodId[];
  defaultDigitMode?: DigitPlayMode;
  defaultKl8Play?: number;
  /** If true, automatically runs backtest on mount & game change */
  autoRun?: boolean;
  /** Optional callback to apply a strategy back to SmartPicker */
  onApplyStrategy?: (strategy: PickerStrategy) => void;
}

export function SixMethodsBacktestPanel({
  game,
  draws,
  enabledFusionMethods,
  defaultDigitMode = 'direct',
  defaultKl8Play = 5,
  autoRun = false,
  onApplyStrategy,
}: SixMethodsBacktestPanelProps) {
  const cfg = GAME_CONFIGS[game];
  const isDigits = cfg.category === 'digits';
  const isKeno = cfg.category === 'keno';
  const isLotto = cfg.category === 'lotto';

  const maxTestable = Math.max(0, draws.length - SIX_METHOD_WINDOW);
  const [testPeriods, setTestPeriods] = useState<number>(() =>
    Math.min(80, Math.max(30, maxTestable))
  );
  const [ticketsPerDraw, setTicketsPerDraw] = useState<number>(5);
  const [digitMode, setDigitMode] = useState<DigitPlayMode>(
    game === 'pl5' ? 'direct' : defaultDigitMode
  );
  const [kl8Play, setKl8Play] = useState<number>(defaultKl8Play);
  const [report, setReport] = useState<SixMethodsBacktestReport | null>(null);
  const [expandedStrategy, setExpandedStrategy] = useState<PickerStrategy | null>(null);
  const [lastRunMs, setLastRunMs] = useState<number>(0);

  // Sync play modes when parent switches game
  useEffect(() => {
    setDigitMode(game === 'pl5' ? 'direct' : defaultDigitMode);
    setKl8Play(defaultKl8Play);
    setExpandedStrategy(null);
    if (!autoRun) {
      setReport(null);
    }
  }, [game, defaultDigitMode, defaultKl8Play, autoRun]);

  // Clamp testPeriods to available history
  useEffect(() => {
    if (maxTestable > 0 && testPeriods > maxTestable) {
      setTestPeriods(maxTestable);
    }
  }, [maxTestable, testPeriods]);

  const executeBacktest = (
    overridePeriods = testPeriods,
    overrideTickets = ticketsPerDraw,
    overrideDigitMode = digitMode,
    overrideKl8Play = kl8Play
  ) => {
    if (draws.length <= SIX_METHOD_WINDOW) return;
    const t0 = performance.now();
    const res = runSixMethodsBacktest(game, draws, {
      windowSize: SIX_METHOD_WINDOW,
      testPeriods: Math.min(maxTestable, overridePeriods),
      ticketsPerDraw: overrideTickets,
      digitMode: isDigits ? (game === 'pl5' ? 'direct' : overrideDigitMode) : undefined,
      kl8Play: isKeno ? overrideKl8Play : undefined,
      enabledFusionMethods,
    });
    setLastRunMs(Math.round(performance.now() - t0));
    setReport(res);
  };

  useEffect(() => {
    if (autoRun && draws.length > SIX_METHOD_WINDOW) {
      executeBacktest(
        Math.min(maxTestable, testPeriods),
        ticketsPerDraw,
        game === 'pl5' ? 'direct' : digitMode,
        kl8Play
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoRun, game, draws.length]);

  const canBacktest = draws.length > SIX_METHOD_WINDOW + 5;
  const periodOptions = [30, 60, 80, 120].filter((n) => n <= maxTestable);
  if (maxTestable > 10 && !periodOptions.includes(maxTestable) && periodOptions.length < 4) {
    periodOptions.push(maxTestable);
  }

  const effectiveDigitMode: DigitPlayMode = game === 'pl5' ? 'direct' : digitMode;

  return (
    <section className="rounded-2xl border border-[#E6E4DD] bg-white p-5 sm:p-6 shadow-[0_1px_2px_rgba(20,23,31,0.04)]">
      {/* Header & Controls */}
      <div className="flex flex-col gap-3.5 lg:flex-row lg:items-center lg:justify-between pb-4 border-b border-[#EFECE5]">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <BarChart3 className="h-4 w-4 text-[#1D5FD6]" />
            <h3 className="text-base font-bold text-[#14171F]">
              {cfg.shortName} · 近 80 期六法滚动回测验证（严格样本外）
            </h3>
            <span className="rounded-full bg-[#EFF4FF] border border-[#C7D7FE] px-2.5 py-0.5 text-[10px] font-bold text-[#1849A9]">
              防未来函数 · 逐期滑窗
            </span>
          </div>
          <p className="mt-1 text-xs text-[#646C7B]">
            预测每一期时，仅使用该期<strong>之前的 80 期</strong>开奖数据训练「周期 / 距离 / 状态转移 / 中间数值 / 数差 / 大小排列」6 种方法并生成号码，绝不偷看答案，与「真随机基准」同场实测。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs shrink-0">
          {isDigits && game !== 'pl5' && (
            <select
              value={effectiveDigitMode}
              onChange={(e) => {
                const next = e.target.value as DigitPlayMode;
                setDigitMode(next);
                if (report) executeBacktest(testPeriods, ticketsPerDraw, next, kl8Play);
              }}
              className="rounded-xl border border-[#DDDAD0] bg-[#FAF9F6] px-2.5 py-2 font-medium text-[#14171F]"
              aria-label="回测玩法"
            >
              <option value="direct">直选（¥1,040）</option>
              <option value="group6">组选六（¥173）</option>
              <option value="group3">组选三（¥346）</option>
            </select>
          )}

          {isKeno && (
            <select
              value={kl8Play}
              onChange={(e) => {
                const next = Number(e.target.value);
                setKl8Play(next);
                if (report) executeBacktest(testPeriods, ticketsPerDraw, digitMode, next);
              }}
              className="rounded-xl border border-[#DDDAD0] bg-[#FAF9F6] px-2.5 py-2 font-num font-semibold text-[#14171F]"
              aria-label="快乐8回测玩法"
            >
              {[2, 3, 4, 5, 6, 7, 8, 9, 10].map((p) => (
                <option key={p} value={p}>
                  选{p}
                </option>
              ))}
            </select>
          )}

          <select
            value={testPeriods}
            onChange={(e) => {
              const next = Number(e.target.value);
              setTestPeriods(next);
              if (report) executeBacktest(next, ticketsPerDraw, digitMode, kl8Play);
            }}
            className="rounded-xl border border-[#DDDAD0] bg-[#FAF9F6] px-2.5 py-2 font-num font-medium text-[#14171F]"
            aria-label="回测期数"
          >
            {periodOptions.map((n) => (
              <option key={n} value={n}>
                回测近 {n} 期
              </option>
            ))}
          </select>

          <select
            value={ticketsPerDraw}
            onChange={(e) => {
              const next = Number(e.target.value);
              setTicketsPerDraw(next);
              if (report) executeBacktest(testPeriods, next, digitMode, kl8Play);
            }}
            className="rounded-xl border border-[#DDDAD0] bg-[#FAF9F6] px-2.5 py-2 font-num font-medium text-[#14171F]"
            aria-label="每期模拟注数"
          >
            <option value={1}>每期 1 注</option>
            <option value={5}>每期 5 注</option>
            <option value={10}>每期 10 注</option>
          </select>

          <button
            type="button"
            disabled={!canBacktest}
            onClick={() => executeBacktest()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#1D5FD6] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#1849A9] disabled:opacity-45 cursor-pointer"
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            {report ? '重新回测' : '运行六法滚动回测'}
          </button>
        </div>
      </div>

      {!canBacktest ? (
        <div className="mt-4 rounded-xl border border-dashed border-[#DCD9CE] bg-[#FAF9F6] p-6 text-center text-xs text-[#666E7D]">
          当前历史样本不足 {SIX_METHOD_WINDOW + 10} 期，暂无法执行近 80 期滚动回测。
        </div>
      ) : !report ? (
        <div className="mt-4 rounded-xl border border-dashed border-[#D6D9E4] bg-[#F8FAFF] p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="space-y-1 text-xs text-[#454C59]">
            <div className="font-bold text-[#14171F]">
              一键检验：这 6 种方法在过去 {testPeriods} 期真实开奖中谁更准、能否跑赢真随机？
            </div>
            <p className="text-[#646C7B]">
              每次回测都会逐期滑动 80 期历史窗口，用真实官方奖级规则自动结算 6 种单法 + 六法融合 + 真随机基准的命中率与盈亏。
            </p>
          </div>
          <button
            type="button"
            onClick={() => executeBacktest()}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#14171F] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#272D3B] shrink-0 cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5 text-amber-300" />
            立即跑完近 {testPeriods} 期回测
          </button>
        </div>
      ) : (
        <div className="mt-4 space-y-4">
          {/* Summary KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-xl border border-[#ECEAE3] bg-[#FAF9F6] px-3.5 py-3">
              <div className="text-[11px] text-[#666E7D]">样本外回测区间</div>
              <div className="mt-1 font-num text-sm font-bold text-[#14171F]">
                近 {report.testedDraws} 期
              </div>
              <div className="mt-0.5 font-num text-[10px] text-[#838B99]">
                {report.startIssue} ~ {report.endIssue}（耗时 {lastRunMs}ms）
              </div>
            </div>

            <div className="rounded-xl border border-[#ECEAE3] bg-[#FAF9F6] px-3.5 py-3">
              <div className="text-[11px] text-[#666E7D]">滑动训练窗口 / 模拟规模</div>
              <div className="mt-1 font-num text-sm font-bold text-[#14171F]">
                每期前 {report.windowSize} 期 · {report.ticketsPerDraw} 注/期
              </div>
              <div className="mt-0.5 font-num text-[10px] text-[#838B99]">
                单策略共模拟 {report.rows[0]?.totalBets ?? 0} 注（
                {formatCurrency(report.rows[0]?.totalCost ?? 0)}）
              </div>
            </div>

            <div className="rounded-xl border border-[#ECEAE3] bg-[#FAF9F6] px-3.5 py-3">
              <div className="text-[11px] text-[#666E7D]">纯随机理论均值（单注）</div>
              <div className="mt-1 font-num text-sm font-bold text-[#1D5FD6]">
                {isDigits && effectiveDigitMode === 'direct'
                  ? `对位 ${report.theoreticalAvgFrontHits} 位`
                  : `前区 ${report.theoreticalAvgFrontHits} 码`}
                {isLotto && ` · 后区 ${report.theoreticalAvgBackHits}`}
              </div>
              <div className="mt-0.5 text-[10px] text-[#838B99]">
                高于此值代表本区间样本领先随机期望
              </div>
            </div>

            <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 px-3.5 py-3">
              <div className="flex items-center gap-1 text-[11px] text-emerald-800">
                <Trophy className="h-3 w-3 text-emerald-600" />
                本区间六法领先者
              </div>
              <div className="mt-1 text-sm font-bold text-emerald-900">
                {report.rows.find((r) => r.strategy === report.bestByHits)?.name}
              </div>
              <div className="mt-0.5 text-[10px] text-emerald-700">
                回报率最佳：{report.rows.find((r) => r.strategy === report.bestByRoi)?.name}
              </div>
            </div>
          </div>

          {/* 8-Strategy Head-to-Head Table */}
          <div className="overflow-x-auto rounded-xl border border-[#E6E4DD]">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-[#E6E4DD] bg-[#FAF9F6] text-[#5A6270]">
                  <th className="py-2.5 px-3 font-semibold">底层方法</th>
                  <th className="py-2.5 px-3 font-semibold text-right">
                    {isDigits && effectiveDigitMode === 'direct'
                      ? '单注均命对位'
                      : '单注均命前区'}
                  </th>
                  {isLotto && (
                    <th className="py-2.5 px-3 font-semibold text-right">均命后区</th>
                  )}
                  <th className="py-2.5 px-3 font-semibold text-right">中奖期数 / 胜率</th>
                  <th className="py-2.5 px-3 font-semibold text-right">模拟总奖金</th>
                  <th className="py-2.5 px-3 font-semibold text-right">回报率 ROI</th>
                  <th className="py-2.5 px-3 font-semibold">最高命中</th>
                  <th className="py-2.5 px-3 font-semibold text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0EDE6]">
                {report.rows.map((row) => {
                  const isRandom = row.strategy === 'random';
                  const isFusion = row.strategy === 'fusion80';
                  const isBestHits = row.strategy === report.bestByHits;
                  const isBestRoi = row.strategy === report.bestByRoi;
                  const beatsTheory = row.avgFrontHits > report.theoreticalAvgFrontHits;
                  const isExpanded = expandedStrategy === row.strategy;

                  return (
                    <Fragment key={row.strategy}>
                      <tr
                        className={`transition ${
                          isRandom
                            ? 'bg-[#F9F8F4] text-[#5A6270]'
                            : isFusion
                              ? 'bg-[#FFFDF9] hover:bg-[#FAF8F2]'
                              : 'bg-white hover:bg-[#FCFBF8]'
                        }`}
                      >
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`font-bold ${
                                isFusion
                                  ? 'text-[#D92D20]'
                                  : isRandom
                                    ? 'text-[#5A6270]'
                                    : 'text-[#14171F]'
                              }`}
                            >
                              {row.name}
                            </span>
                            {isBestHits && (
                              <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                                均命最高
                              </span>
                            )}
                            {isBestRoi && (
                              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                                回报最高
                              </span>
                            )}
                            {isRandom && (
                              <span className="rounded bg-[#EAE8E1] px-1.5 py-0.5 text-[10px] font-semibold text-[#5A6270]">
                                对照组
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="py-2.5 px-3 font-num text-right whitespace-nowrap">
                          <span
                            className={`font-bold ${
                              beatsTheory && !isRandom
                                ? 'text-emerald-700'
                                : 'text-[#14171F]'
                            }`}
                          >
                            {row.avgFrontHits.toFixed(3)}
                          </span>
                          <span className="ml-1 text-[10px] text-[#8A92A0]">
                            (最高{row.maxFrontHits})
                          </span>
                        </td>

                        {isLotto && (
                          <td className="py-2.5 px-3 font-num text-right font-semibold text-[#1D5FD6]">
                            {row.avgBackHits.toFixed(3)}
                          </td>
                        )}

                        <td className="py-2.5 px-3 font-num text-right whitespace-nowrap">
                          <span className="font-semibold text-[#14171F]">
                            {row.winningDraws}/{row.testedDraws}
                          </span>
                          <span className="ml-1.5 text-[11px] text-[#666E7D]">
                            ({row.drawWinRate}%)
                          </span>
                        </td>

                        <td className="py-2.5 px-3 font-num text-right font-bold text-[#14171F] whitespace-nowrap">
                          {formatCurrency(row.totalPrize)}
                        </td>

                        <td className="py-2.5 px-3 font-num text-right whitespace-nowrap">
                          <span
                            className={`font-bold ${
                              row.roi >= 0
                                ? 'text-emerald-700'
                                : row.roi > -50
                                  ? 'text-amber-700'
                                  : 'text-[#666E7D]'
                            }`}
                          >
                            {row.roi > 0 ? `+${row.roi}%` : `${row.roi}%`}
                          </span>
                        </td>

                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                              row.bestPrizeName !== '未中奖'
                                ? 'bg-[#FEF3F2] text-[#B42318] border border-[#FECDCA]'
                                : 'bg-[#F4F3EE] text-[#7B8392]'
                            }`}
                          >
                            {row.bestPrizeName !== '未中奖' && (
                              <Award className="h-3 w-3" />
                            )}
                            {row.bestPrizeName}
                          </span>
                        </td>

                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {row.recentWins.length > 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedStrategy(isExpanded ? null : row.strategy)
                                }
                                className="inline-flex items-center gap-0.5 rounded-lg border border-[#E2DFD6] bg-white px-2 py-1 text-[11px] font-medium text-[#454C59] hover:border-[#14171F] cursor-pointer"
                              >
                                实盘明细
                                {isExpanded ? (
                                  <ChevronUp className="h-3 w-3" />
                                ) : (
                                  <ChevronDown className="h-3 w-3" />
                                )}
                              </button>
                            )}
                            {onApplyStrategy && (
                              <button
                                type="button"
                                onClick={() => onApplyStrategy(row.strategy)}
                                className="rounded-lg bg-[#14171F] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#2A2F3D] cursor-pointer"
                              >
                                用此法选号
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>

                      {isExpanded && row.recentWins.length > 0 && (
                        <tr key={`${row.strategy}-detail`} className="bg-[#FAF9F6]">
                          <td colSpan={isLotto ? 8 : 7} className="px-4 py-3">
                            <div className="text-[11px] font-semibold text-[#5A6270] mb-2">
                              「{row.name}」近期样本外真实命中记录（展示最近 {row.recentWins.length} 次）：
                            </div>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                              {row.recentWins.map((w, idx) => (
                                <div
                                  key={`${w.issue}-${idx}`}
                                  className="rounded-lg border border-[#E6E4DD] bg-white px-3 py-2 text-[11px] flex flex-col gap-1"
                                >
                                  <div className="flex items-center justify-between">
                                    <span className="font-num font-bold text-[#14171F]">
                                      第 {w.issue} 期 · {w.date}
                                    </span>
                                    <span className="font-num font-bold text-emerald-700">
                                      {w.prizeName}（{formatCurrency(w.prize)}）
                                    </span>
                                  </div>
                                  <div className="font-num text-[#454C59]">
                                    预测：
                                    <strong className="text-[#D92D20]">
                                      {w.ticketFront.map((n) => formatBallNumber(game, n)).join(' ')}
                                    </strong>
                                    {w.ticketBack.length > 0 && (
                                      <strong className="text-[#1D5FD6]">
                                        {' '}
                                        + {w.ticketBack.map(pad2).join(' ')}
                                      </strong>
                                    )}
                                  </div>
                                  <div className="font-num text-[#666E7D]">
                                    开奖：
                                    {w.drawFront.map((n) => formatBallNumber(game, n)).join(' ')}
                                    {w.drawBack.length > 0 && ` + ${w.drawBack.map(pad2).join(' ')}`}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Transparent Statistical Grounding */}
          <div className="rounded-xl border border-[#ECEAE3] bg-[#FAF9F6] px-4 py-3 text-xs text-[#5A6270] leading-relaxed flex items-start gap-2.5">
            <Info className="h-4 w-4 text-[#1D5FD6] shrink-0 mt-0.5" />
            <div>
              <strong className="text-[#14171F]">回测解读说明：</strong>
              以上数据均在<strong>严格防未来函数（每期只看前 80 期）</strong>下实时运算得出。不同彩种、不同玩法在近 {report.testedDraws} 期内的领先方法会随随机波动自然轮动；请结合「纯随机理论均值」客观对比，将六法规律用于结构筛选与预算控制，切勿因短期回测偏高而加倍重注。
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
