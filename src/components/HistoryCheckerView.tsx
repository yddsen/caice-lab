import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Award,
  BarChart3,
  CheckCircle2,
  History,
  Import,
  SearchCheck,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { formatCurrency, GAME_CONFIGS, pad2 } from '../lib/games';
import { checkTicketAgainstDraw } from '../lib/math';
import { formatTicketString, parseTicketLines } from '../lib/picker';
import type { DigitPlayMode, DrawRecord, GameType, SavedTicket } from '../types/lottery';
import { Ball } from './Ball';
import { SixMethodsBacktestPanel } from './SixMethodsBacktestPanel';

export interface CheckerExternalPayload {
  front: number[];
  back: number[];
  danFront?: number[];
  danBack?: number[];
  positions?: number[][];
  digitMode?: DigitPlayMode;
  kl8Play?: number;
  mode: 'single' | 'backtest';
  nonce: number;
}

interface HistoryCheckerViewProps {
  game: GameType;
  draws: DrawRecord[];
  savedTickets: SavedTicket[];
  initialPayload?: CheckerExternalPayload | null;
}

export function HistoryCheckerView({
  game,
  draws,
  savedTickets,
  initialPayload,
}: HistoryCheckerViewProps) {
  const cfg = GAME_CONFIGS[game];
  const isDigits = cfg.category === 'digits';
  const isKeno = cfg.category === 'keno';
  const isLotto = cfg.category === 'lotto';

  const [mode, setMode] = useState<'single' | 'backtest' | 'sixMethods'>('single');
  const [selectedIssue, setSelectedIssue] = useState<string>(draws[0]?.issue ?? '');
  const [isAdditional, setIsAdditional] = useState<boolean>(false);
  const [digitMode, setDigitMode] = useState<DigitPlayMode>('direct');
  const [kl8Play, setKl8Play] = useState<number>(5);
  const [backtestWindow, setBacktestWindow] = useState<number>(200);
  const [backtestSort, setBacktestSort] = useState<'prize' | 'date'>('prize');

  const effectiveDigitMode: DigitPlayMode = game === 'pl5' ? 'direct' : digitMode;

  const defaultSample = useMemo(() => {
    const latest = draws[0];
    if (!latest) return '';
    if (game === 'ssq') {
      const f = [...latest.front.slice(0, 4), 1, 33];
      const uniqF = Array.from(new Set(f)).slice(0, 6);
      while (uniqF.length < 6) {
        const cand = ((uniqF.length * 7 + 5) % 33) + 1;
        if (!uniqF.includes(cand)) uniqF.push(cand);
      }
      uniqF.sort((a, b) => a - b);
      return `${uniqF.map(pad2).join(' ')} + ${pad2(latest.back[0])}`;
    }
    if (game === 'dlt') {
      const f = [...latest.front.slice(0, 3), 2, 35];
      const uniqF = Array.from(new Set(f)).slice(0, 5);
      while (uniqF.length < 5) {
        const cand = ((uniqF.length * 5 + 3) % 35) + 1;
        if (!uniqF.includes(cand)) uniqF.push(cand);
      }
      uniqF.sort((a, b) => a - b);
      return `${uniqF.map(pad2).join(' ')} + ${latest.back.map(pad2).join(' ')}`;
    }
    if (isDigits) {
      if (effectiveDigitMode === 'direct') {
        return latest.front.join(' ');
      }
      return Array.from(new Set(latest.front)).sort((a, b) => a - b).join(' ');
    }
    // KL8: pick kl8Play numbers where 3 or 4 hit latest draw
    const hitCnt = Math.min(kl8Play, Math.max(1, kl8Play - 1));
    const picked = [...latest.front.slice(0, hitCnt)];
    for (let cand = 1; picked.length < kl8Play && cand <= 80; cand++) {
      if (!latest.front.includes(cand) && !picked.includes(cand)) picked.push(cand);
    }
    return picked.sort((a, b) => a - b).map(pad2).join(' ');
  }, [game, draws, isDigits, effectiveDigitMode, kl8Play]);

  const [inputText, setInputText] = useState<string>('');

  useEffect(() => {
    if (draws.length > 0 && !draws.some((d) => d.issue === selectedIssue)) {
      setSelectedIssue(draws[0].issue);
    }
  }, [draws, selectedIssue]);

  useEffect(() => {
    if (!initialPayload && defaultSample) {
      setInputText(defaultSample);
    }
  }, [game, defaultSample, initialPayload]);

  useEffect(() => {
    if (initialPayload) {
      setMode(initialPayload.mode);
      if (initialPayload.digitMode) setDigitMode(initialPayload.digitMode);
      if (initialPayload.kl8Play) setKl8Play(initialPayload.kl8Play);
      setInputText(formatTicketString(game, initialPayload));
    }
  }, [initialPayload, game]);

  const targetDraw = useMemo(
    () => draws.find((d) => d.issue === selectedIssue) ?? draws[0],
    [draws, selectedIssue]
  );

  const parsedLines = useMemo(
    () =>
      parseTicketLines(inputText, game, {
        digitMode: effectiveDigitMode,
        kl8Play,
      }),
    [inputText, game, effectiveDigitMode, kl8Play]
  );

  const singleDrawResults = useMemo(() => {
    if (!targetDraw) return [];
    return parsedLines.map((line) => {
      if (line.error) return { line, result: null };
      const result = checkTicketAgainstDraw(game, line.front, line.back, targetDraw, {
        isAdditional,
        digitMode: effectiveDigitMode,
        positions: line.positions,
        danFront: line.danFront,
        danBack: line.danBack,
        isExactGroup3Single: line.isExactGroup3Single,
        kl8Play,
      });
      return { line, result };
    });
  }, [game, targetDraw, parsedLines, isAdditional, effectiveDigitMode, kl8Play]);

  const singleTotals = useMemo(() => {
    let totalBets = 0;
    let totalCost = 0;
    let totalPrize = 0;
    let winningLines = 0;
    for (const row of singleDrawResults) {
      if (!row.result) continue;
      totalBets += row.result.betCount;
      totalCost += row.result.cost;
      totalPrize = Number((totalPrize + row.result.totalPrize).toFixed(2));
      if (row.result.bestLevel !== null) winningLines++;
    }
    return { totalBets, totalCost, totalPrize, winningLines };
  }, [singleDrawResults]);

  const firstValidLine = useMemo(
    () => parsedLines.find((l) => !l.error) ?? null,
    [parsedLines]
  );

  const backtestSummary = useMemo(() => {
    if (mode !== 'backtest' || !firstValidLine || draws.length === 0) return null;
    const scopeDraws = draws.slice(0, backtestWindow);
    let totalCost = 0;
    let totalPrize = 0;
    let winningDrawsCount = 0;
    let bestLevel: number | null = null;
    let bestHitDraw: DrawRecord | null = null;
    let bestPrizeName = '未中奖';
    const tierCounts = new Map<
      string,
      { level: number; name: string; bets: number; amount: number }
    >();
    const winningRows: ReturnType<typeof checkTicketAgainstDraw>[] = [];

    for (const d of scopeDraws) {
      const res = checkTicketAgainstDraw(
        game,
        firstValidLine.front,
        firstValidLine.back,
        d,
        {
          isAdditional,
          digitMode: effectiveDigitMode,
          positions: firstValidLine.positions,
          danFront: firstValidLine.danFront,
          danBack: firstValidLine.danBack,
          isExactGroup3Single: firstValidLine.isExactGroup3Single,
          kl8Play,
        }
      );
      totalCost += res.cost;
      totalPrize = Number((totalPrize + res.totalPrize).toFixed(2));
      if (res.bestLevel !== null) {
        winningDrawsCount++;
        winningRows.push(res);
        if (bestLevel === null || res.bestLevel < bestLevel) {
          bestLevel = res.bestLevel;
          bestHitDraw = d;
          bestPrizeName = res.bestPrizeName;
        }
        for (const b of res.breakdowns) {
          const prev = tierCounts.get(b.name) ?? {
            level: b.level,
            name: b.name,
            bets: 0,
            amount: 0,
          };
          prev.bets += b.betCount;
          prev.amount = Number((prev.amount + b.subtotal).toFixed(2));
          tierCounts.set(b.name, prev);
        }
      }
    }

    const sortedRows = [...winningRows].sort((a, b) => {
      if (backtestSort === 'prize') {
        return (a.bestLevel ?? 99) - (b.bestLevel ?? 99) || b.totalPrize - a.totalPrize;
      }
      return b.draw.issue.localeCompare(a.draw.issue);
    });

    const roi = totalCost > 0 ? ((totalPrize - totalCost) / totalCost) * 100 : 0;

    return {
      totalDraws: scopeDraws.length,
      totalCost,
      totalPrize,
      netProfit: Number((totalPrize - totalCost).toFixed(2)),
      roi,
      winningDrawsCount,
      hitRate: scopeDraws.length > 0 ? (winningDrawsCount / scopeDraws.length) * 100 : 0,
      bestLevel,
      bestHitDraw,
      bestPrizeName,
      tierStats: Array.from(tierCounts.values()).sort((a, b) => a.level - b.level),
      winningRows: sortedRows,
    };
  }, [
    mode,
    firstValidLine,
    draws,
    backtestWindow,
    game,
    isAdditional,
    effectiveDigitMode,
    kl8Play,
    backtestSort,
  ]);

  const importFromBasket = () => {
    const gameTickets = savedTickets.filter((t) => t.game === game);
    if (gameTickets.length === 0) return;
    setInputText(gameTickets.map((t) => formatTicketString(game, t)).join('\n'));
  };

  const gameBasketCount = savedTickets.filter((t) => t.game === game).length;

  return (
    <div className="space-y-6">
      {/* Mode Switch & Input Card */}
      <section className="rounded-2xl border border-[#E6E4DD] bg-white p-5 sm:p-6 shadow-[0_1px_2px_rgba(20,23,31,0.04)]">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between pb-4 border-b border-[#EFECE5]">
          <div className="inline-flex rounded-xl bg-[#F4F3EE] p-1 border border-[#E6E4DD] self-start">
            <button
              type="button"
              onClick={() => setMode('single')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition cursor-pointer ${
                mode === 'single'
                  ? 'bg-white text-[#14171F] shadow-xs'
                  : 'text-[#5A6270] hover:text-[#14171F]'
              }`}
            >
              <SearchCheck className="h-3.5 w-3.5 text-[#D92D20]" />
              查中奖（单期批量核对）
            </button>
            <button
              type="button"
              onClick={() => setMode('backtest')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition cursor-pointer ${
                mode === 'backtest'
                  ? 'bg-white text-[#14171F] shadow-xs'
                  : 'text-[#5A6270] hover:text-[#14171F]'
              }`}
            >
              <History className="h-3.5 w-3.5 text-[#1D5FD6]" />
              单注穿越回测（近 200 期）
            </button>
            <button
              type="button"
              onClick={() => setMode('sixMethods')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition cursor-pointer ${
                mode === 'sixMethods'
                  ? 'bg-white text-[#14171F] shadow-xs'
                  : 'text-[#5A6270] hover:text-[#14171F]'
              }`}
            >
              <BarChart3 className="h-3.5 w-3.5 text-emerald-600" />
              六法策略回测（近 80 期）
            </button>
          </div>

          {mode !== 'sixMethods' && (
            <div className="flex flex-wrap items-center gap-2.5 text-xs">
              {/* Play Mode Controls */}
              {isDigits && game !== 'pl5' && (
                <label className="flex items-center gap-1.5 text-[#49505E]">
                  <span className="font-medium">玩法：</span>
                  <select
                    value={effectiveDigitMode}
                    onChange={(e) => setDigitMode(e.target.value as DigitPlayMode)}
                    className="rounded-xl border border-[#DDDAD0] bg-[#FAF9F6] px-2.5 py-1.5 font-medium text-[#14171F]"
                  >
                    <option value="direct">直选（¥1,040）</option>
                    <option value="group3">组选三（¥346）</option>
                    <option value="group6">组选六（¥173）</option>
                  </select>
                </label>
              )}

              {isKeno && (
                <label className="flex items-center gap-1.5 text-[#49505E]">
                  <span className="font-medium">快乐8玩法：</span>
                  <select
                    value={kl8Play}
                    onChange={(e) => setKl8Play(Number(e.target.value))}
                    className="rounded-xl border border-[#DDDAD0] bg-[#FAF9F6] px-2.5 py-1.5 font-num font-semibold text-[#14171F]"
                  >
                    {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((p) => (
                      <option key={p} value={p}>
                        选{p}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {mode === 'single' ? (
                <label className="flex items-center gap-1.5 text-[#49505E]">
                  <span className="font-medium">期号：</span>
                  <select
                    value={selectedIssue}
                    onChange={(e) => setSelectedIssue(e.target.value)}
                    className="rounded-xl border border-[#DDDAD0] bg-[#FAF9F6] px-3 py-1.5 font-num font-medium text-[#14171F]"
                  >
                    {draws.map((d, idx) => (
                      <option key={d.issue} value={d.issue}>
                        第 {d.issue} 期 · {d.date}
                        {idx === 0 ? '（最新）' : ''}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <label className="flex items-center gap-1.5 text-[#49505E]">
                  <span className="font-medium">回测期数：</span>
                  <select
                    value={backtestWindow}
                    onChange={(e) => setBacktestWindow(Number(e.target.value))}
                    className="rounded-xl border border-[#DDDAD0] bg-[#FAF9F6] px-3 py-1.5 font-num font-medium text-[#14171F]"
                  >
                    <option value={50}>近 50 期</option>
                    <option value={100}>近 100 期</option>
                    <option value={200}>全部 {draws.length} 期</option>
                  </select>
                </label>
              )}

              {game === 'dlt' && (
                <label className="inline-flex items-center gap-1.5 rounded-xl border border-[#E2DFD6] bg-[#FAF9F6] px-3 py-1.5 text-xs font-medium text-[#14171F] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isAdditional}
                    onChange={(e) => setIsAdditional(e.target.checked)}
                    className="accent-[#D92D20]"
                  />
                  追加投注（3元/注）
                </label>
              )}
            </div>
          )}
        </div>

        {/* Input box (only for single-draw check & single-ticket backtest) */}
        {mode !== 'sixMethods' && (
        <div className="mt-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-xs font-semibold text-[#3B4250]">
              {isDigits
                ? effectiveDigitMode === 'direct'
                  ? `输入${cfg.frontPick}位直选号码（如 ${cfg.frontPick === 3 ? '9 5 3 / 953 或定位复式 19|5|38' : '7 8 9 1 3 / 78913 或 78|8|9|1|34'}，每行一组）：`
                  : `输入${effectiveDigitMode === 'group3' ? '组选三（至少2码，或单式如 5 5 8）' : '组选六（至少3码，如 3 5 9）'}号码：`
                : isKeno
                  ? `输入快乐8「选${kl8Play}」号码（01–80，至少 ${kl8Play} 码，多选自动按复式展开，每行一组）：`
                  : '输入待核对号码（每行一组，支持单式与复式，自动识别空格 / 逗号 / + 号）：'}
            </label>
            <div className="flex flex-wrap items-center gap-2">
              {gameBasketCount > 0 && (
                <button
                  type="button"
                  onClick={importFromBasket}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#D92D20]/30 bg-[#FEF3F2] px-2.5 py-1 text-xs font-medium text-[#B42318] hover:bg-[#FEE4E2] cursor-pointer"
                >
                  <Import className="h-3.5 w-3.5" />
                  导入号篮（{gameBasketCount} 组）
                </button>
              )}
              <button
                type="button"
                onClick={() => setInputText(defaultSample)}
                className="inline-flex items-center gap-1 rounded-lg border border-[#E2DFD6] bg-[#FAF9F6] px-2.5 py-1 text-xs text-[#49505E] hover:border-[#14171F] cursor-pointer"
              >
                <Sparkles className="h-3 w-3" />
                填入示例
              </button>
              <button
                type="button"
                onClick={() => setInputText('')}
                className="rounded-lg border border-[#E2DFD6] bg-white px-2.5 py-1 text-xs text-[#666E7D] hover:text-[#14171F] cursor-pointer"
              >
                清空
              </button>
            </div>
          </div>

          <textarea
            rows={mode === 'single' ? 4 : 2}
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder={
              isDigits
                ? cfg.frontPick === 3
                  ? '例如：\n9 5 3\n19 | 5 | 38  （定位复式 4注）'
                  : '例如：\n7 8 9 1 3\n78 | 8 | 9 | 1 | 34  （定位复式 4注）'
                : isKeno
                  ? '例如：\n04 05 12 29 33\n04 05 06 07 12 29 33  （选5复式 21注）'
                  : game === 'ssq'
                    ? '例如：\n07 15 17 21 27 30 + 14'
                    : '例如：\n01 04 21 25 28 + 06 10'
            }
            className="w-full rounded-xl border border-[#DDDAD0] bg-[#FCFBF9] p-3.5 font-num text-sm text-[#14171F] placeholder:text-[#9CA3AF] focus:border-[#14171F] focus:bg-white focus:outline-none"
          />
        </div>
        )}
      </section>

      {/* MODE C: 80-Draw Six-Method Rolling Out-of-Sample Backtest */}
      {mode === 'sixMethods' && (
        <SixMethodsBacktestPanel
          game={game}
          draws={draws}
          defaultDigitMode={effectiveDigitMode}
          defaultKl8Play={kl8Play}
          autoRun
        />
      )}

      {/* MODE A: Single-Draw Verification */}
      {mode === 'single' && targetDraw && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-[#E6E4DD] bg-white p-5 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#5A6270]">
                <span className="font-semibold text-[#14171F]">
                  {cfg.shortName} · 第 {targetDraw.issue} 期官方开奖号
                </span>
                <span className="font-num">
                  {targetDraw.date}（周{targetDraw.weekday}）
                </span>
                {targetDraw.ruleVersion === 'dlt-2026-7' && (
                  <span className="rounded-full bg-[#EFF4FF] border border-[#C7D7FE] px-2 py-0.5 text-[11px] font-medium text-[#1849A9]">
                    大乐透 2026 新规（7奖级）
                  </span>
                )}
                {targetDraw.ruleVersion === 'dlt-legacy-9' && (
                  <span className="rounded-full bg-[#F4F3EE] border border-[#E0DDD4] px-2 py-0.5 text-[11px] text-[#5A6270]">
                    历史旧规（9奖级）
                  </span>
                )}
              </div>

              {isKeno ? (
                <div className="grid grid-cols-10 gap-1.5 max-w-[380px]">
                  {targetDraw.front.map((n) => (
                    <Ball key={`td-k-${n}`} num={n} zone="front" size="xs" />
                  ))}
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  {targetDraw.front.map((n, i) => (
                    <Ball
                      key={`td-f-${i}-${n}`}
                      num={n}
                      zone="front"
                      size="md"
                      digit={isDigits}
                    />
                  ))}
                  {isLotto && (
                    <>
                      <span className="text-[#C4C0B5]">+</span>
                      {targetDraw.back.map((n) => (
                        <Ball key={`td-b-${n}`} num={n} zone="back" size="md" />
                      ))}
                    </>
                  )}
                </div>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2.5 sm:min-w-[340px] shrink-0">
              <div className="rounded-xl bg-[#FAF9F6] border border-[#ECEAE3] px-3 py-2.5">
                <div className="text-[11px] text-[#666E7D]">总注数 / 投入</div>
                <div className="mt-0.5 font-num text-sm font-bold text-[#14171F]">
                  {singleTotals.totalBets} 注 · {formatCurrency(singleTotals.totalCost)}
                </div>
              </div>
              <div className="rounded-xl bg-[#FAF9F6] border border-[#ECEAE3] px-3 py-2.5">
                <div className="text-[11px] text-[#666E7D]">中奖组数</div>
                <div className="mt-0.5 font-num text-sm font-bold text-[#14171F]">
                  {singleTotals.winningLines} / {parsedLines.length}
                </div>
              </div>
              <div className="rounded-xl bg-emerald-50/70 border border-emerald-200 px-3 py-2.5">
                <div className="text-[11px] text-emerald-800">预计税前奖金</div>
                <div className="mt-0.5 font-num text-sm font-bold text-emerald-700">
                  {formatCurrency(singleTotals.totalPrize)}
                </div>
              </div>
            </div>
          </div>

          {singleDrawResults.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#DCD9CE] bg-white p-8 text-center text-sm text-[#757E8F]">
              请在上方输入号码开始核对
            </div>
          ) : (
            <div className="space-y-3">
              {singleDrawResults.map(({ line, result }, idx) => {
                if (line.error || !result) {
                  return (
                    <div
                      key={idx}
                      className="flex items-center gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900"
                    >
                      <AlertCircle className="h-4 w-4 text-amber-600 shrink-0" />
                      <span className="font-num font-semibold">第 {idx + 1} 行：</span>
                      <span>{line.error}</span>
                      <span className="ml-auto font-num text-amber-700/80 truncate max-w-[200px]">
                        {line.raw}
                      </span>
                    </div>
                  );
                }

                const frontHitSet = new Set(result.frontHits);
                const backHitSet = new Set(result.backHits);
                const won = result.bestLevel !== null;

                return (
                  <div
                    key={idx}
                    className={`rounded-2xl border p-4 sm:p-5 transition ${
                      won
                        ? 'border-emerald-300 bg-gradient-to-r from-emerald-50/50 via-white to-white shadow-xs'
                        : 'border-[#E6E4DD] bg-white'
                    }`}
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-num font-bold text-[#757E8F]">#{idx + 1}</span>
                          {won ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-0.5 font-semibold text-white">
                              <Trophy className="h-3 w-3" />
                              最高中 {result.bestPrizeName}
                            </span>
                          ) : (
                            <span className="rounded-full bg-[#F2F1EC] px-2.5 py-0.5 text-[#666E7D]">
                              未中奖
                            </span>
                          )}
                          <span className="font-num text-[#5A6270]">
                            {isDigits && effectiveDigitMode === 'direct'
                              ? `对位命中 ${result.positionHits?.filter(Boolean).length ?? 0} / ${cfg.frontPick} 位`
                              : isKeno
                                ? `选${kl8Play} · 命中 ${result.frontHits.length} / ${line.front.length} 码`
                                : isDigits
                                  ? `包含开奖数字 ${result.frontHits.length} 个`
                                  : `命中 ${result.frontHits.length} ${cfg.frontLabel} + ${result.backHits.length} ${cfg.backLabel}`}
                          </span>
                          {result.betCount > 1 && (
                            <span className="rounded bg-[#F4F3EE] px-2 py-0.5 font-num text-[11px] text-[#454C59]">
                              复式 {result.betCount} 注 · 投入 {formatCurrency(result.cost)}
                            </span>
                          )}
                        </div>

                        {/* Ball visualization */}
                        {isDigits &&
                        effectiveDigitMode === 'direct' &&
                        line.positions ? (
                          <div className="flex flex-wrap items-center gap-2">
                            {line.positions.map((slot, pIdx) => {
                              const posMatched = Boolean(result.positionHits?.[pIdx]);
                              const targetDigit = targetDraw.front[pIdx];
                              return (
                                <div
                                  key={pIdx}
                                  className="inline-flex items-center gap-1 rounded-xl border border-[#ECEAE3] bg-[#FAF9F6] px-2 py-1"
                                >
                                  <span className="text-[10px] text-[#7B8392]">
                                    {cfg.positionLabels?.[pIdx]?.[0]}
                                  </span>
                                  {slot.map((d) => (
                                    <Ball
                                      key={d}
                                      num={d}
                                      zone="front"
                                      size="xs"
                                      digit
                                      hit={posMatched && d === targetDigit}
                                      dimmed={!(posMatched && d === targetDigit)}
                                    />
                                  ))}
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {(line.danFront ?? []).map((n) => (
                              <Ball
                                key={`cdf-${n}`}
                                num={n}
                                zone="front"
                                size="sm"
                                digit={isDigits}
                                locked
                                hit={frontHitSet.has(n)}
                                dimmed={!frontHitSet.has(n)}
                              />
                            ))}
                            {line.danFront && line.danFront.length > 0 && (
                              <span className="text-[10px] font-bold text-amber-700">拖</span>
                            )}
                            {line.front.map((n, bIdx) => (
                              <Ball
                                key={`cf-${bIdx}-${n}`}
                                num={n}
                                zone="front"
                                size="sm"
                                digit={isDigits}
                                hit={frontHitSet.has(n)}
                                dimmed={!frontHitSet.has(n)}
                              />
                            ))}
                            {isLotto && (
                              <>
                                <span className="mx-0.5 text-[#C4C0B5]">+</span>
                                {(line.danBack ?? []).map((n) => (
                                  <Ball
                                    key={`cdb-${n}`}
                                    num={n}
                                    zone="back"
                                    size="sm"
                                    locked
                                    hit={backHitSet.has(n)}
                                    dimmed={!backHitSet.has(n)}
                                  />
                                ))}
                                {line.back.map((n) => (
                                  <Ball
                                    key={`cb-${n}`}
                                    num={n}
                                    zone="back"
                                    size="sm"
                                    hit={backHitSet.has(n)}
                                    dimmed={!backHitSet.has(n)}
                                  />
                                ))}
                              </>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="text-left sm:text-right shrink-0">
                        <div className="text-[11px] text-[#666E7D]">本期预计奖金</div>
                        <div
                          className={`font-num text-xl font-bold ${
                            won ? 'text-emerald-700' : 'text-[#8B92A0]'
                          }`}
                        >
                          {formatCurrency(result.totalPrize)}
                        </div>
                      </div>
                    </div>

                    {result.breakdowns.length > 0 && (
                      <div className="mt-3 pt-3 border-t border-emerald-200/60 flex flex-wrap gap-2">
                        {result.breakdowns.map((b) => (
                          <span
                            key={b.name}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-xs text-emerald-900 font-num"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                            <strong>{b.name}</strong>
                            <span>× {b.betCount} 注</span>
                            <span className="text-emerald-700">
                              （单注 {formatCurrency(b.unitAmount)}，小计{' '}
                              {formatCurrency(b.subtotal)}）
                            </span>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* MODE B: Full Historical Backtest */}
      {mode === 'backtest' && (
        <div className="space-y-5">
          {!firstValidLine || !backtestSummary ? (
            <div className="rounded-2xl border border-dashed border-[#DCD9CE] bg-white p-8 text-center text-sm text-[#757E8F]">
              请在上方输入至少一组有效号码，系统将立即遍历近 {backtestWindow} 期真实开奖记录进行收益与中奖回测
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div className="rounded-2xl border border-[#E6E4DD] bg-white p-4">
                  <div className="text-xs text-[#666E7D]">
                    连续购买 {backtestSummary.totalDraws} 期总投入
                  </div>
                  <div className="mt-1.5 font-num text-xl font-bold text-[#14171F]">
                    {formatCurrency(backtestSummary.totalCost)}
                  </div>
                  <div className="mt-1 text-[11px] text-[#838B99] font-num">
                    每期 {formatCurrency(backtestSummary.totalCost / backtestSummary.totalDraws)}
                  </div>
                </div>

                <div className="rounded-2xl border border-[#E6E4DD] bg-white p-4">
                  <div className="text-xs text-[#666E7D]">历史累计中奖金额</div>
                  <div className="mt-1.5 font-num text-xl font-bold text-emerald-700">
                    {formatCurrency(backtestSummary.totalPrize)}
                  </div>
                  <div
                    className={`mt-1 text-[11px] font-num font-medium ${
                      backtestSummary.netProfit >= 0 ? 'text-emerald-600' : 'text-[#D92D20]'
                    }`}
                  >
                    净盈亏 {backtestSummary.netProfit >= 0 ? '+' : ''}
                    {formatCurrency(backtestSummary.netProfit)}（ROI{' '}
                    {backtestSummary.roi.toFixed(1)}%）
                  </div>
                </div>

                <div className="rounded-2xl border border-[#E6E4DD] bg-white p-4">
                  <div className="text-xs text-[#666E7D]">中奖期数 / 命中率</div>
                  <div className="mt-1.5 font-num text-xl font-bold text-[#14171F]">
                    {backtestSummary.winningDrawsCount}{' '}
                    <span className="text-sm font-normal text-[#757E8F]">
                      / {backtestSummary.totalDraws} 期
                    </span>
                  </div>
                  <div className="mt-1 text-[11px] font-num text-[#838B99]">
                    单期有奖比例 {backtestSummary.hitRate.toFixed(1)}%
                  </div>
                </div>

                <div className="rounded-2xl border border-[#E6E4DD] bg-white p-4">
                  <div className="flex items-center gap-1 text-xs text-[#666E7D]">
                    <Award className="h-3.5 w-3.5 text-amber-600" />
                    历史最高战绩
                  </div>
                  <div className="mt-1.5 text-xl font-bold text-[#D92D20]">
                    {backtestSummary.bestPrizeName}
                  </div>
                  <div className="mt-1 text-[11px] font-num text-[#838B99]">
                    {backtestSummary.bestHitDraw
                      ? `第 ${backtestSummary.bestHitDraw.issue} 期 (${backtestSummary.bestHitDraw.date})`
                      : '回测窗口内暂无中奖'}
                  </div>
                </div>
              </div>

              {backtestSummary.tierStats.length > 0 && (
                <div className="rounded-2xl border border-[#E6E4DD] bg-white p-5">
                  <div className="text-xs font-bold text-[#14171F] mb-3">
                    各奖级累计命中汇总（按当期真实规则与官方实际奖金核算）
                  </div>
                  <div className="flex flex-wrap gap-2.5">
                    {backtestSummary.tierStats.map((t) => (
                      <div
                        key={t.name}
                        className="rounded-xl border border-[#ECEAE3] bg-[#FAF9F6] px-3.5 py-2 text-xs"
                      >
                        <span className="font-bold text-[#14171F]">{t.name}</span>
                        <span className="mx-2 font-num text-[#D92D20] font-semibold">
                          {t.bets} 注
                        </span>
                        <span className="font-num text-[#5A6270]">
                          共 {formatCurrency(t.amount)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="rounded-2xl border border-[#E6E4DD] bg-white overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-4 border-b border-[#EFECE5]">
                  <h3 className="text-sm font-bold text-[#14171F]">
                    命中记录明细（共 {backtestSummary.winningRows.length} 期中奖）
                  </h3>
                  <div className="inline-flex rounded-lg bg-[#F4F3EE] p-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setBacktestSort('prize')}
                      className={`rounded-md px-2.5 py-1 font-medium cursor-pointer ${
                        backtestSort === 'prize'
                          ? 'bg-white text-[#14171F] shadow-2xs'
                          : 'text-[#666E7D]'
                      }`}
                    >
                      按最高奖级
                    </button>
                    <button
                      type="button"
                      onClick={() => setBacktestSort('date')}
                      className={`rounded-md px-2.5 py-1 font-medium cursor-pointer ${
                        backtestSort === 'date'
                          ? 'bg-white text-[#14171F] shadow-2xs'
                          : 'text-[#666E7D]'
                      }`}
                    >
                      按期号倒序
                    </button>
                  </div>
                </div>

                {backtestSummary.winningRows.length === 0 ? (
                  <div className="p-8 text-center text-xs text-[#757E8F]">
                    该组合在近 {backtestSummary.totalDraws} 期历史开奖中未命中任何奖级。
                  </div>
                ) : (
                  <div className="divide-y divide-[#F0EDE6] max-h-[460px] overflow-y-auto">
                    {backtestSummary.winningRows.map((row) => {
                      const fHit = new Set(row.frontHits);
                      const bHit = new Set(row.backHits);
                      return (
                        <div
                          key={row.draw.issue}
                          className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 px-5 py-3 hover:bg-[#FCFBF8]"
                        >
                          <div className="flex flex-wrap items-center gap-3">
                            <div className="w-[116px] shrink-0">
                              <div className="font-num text-xs font-bold text-[#14171F]">
                                第 {row.draw.issue} 期
                              </div>
                              <div className="font-num text-[11px] text-[#7B8392]">
                                {row.draw.date}
                              </div>
                            </div>

                            {isKeno ? (
                              <div className="flex flex-wrap items-center gap-1">
                                {row.frontHits.length > 0 ? (
                                  <>
                                    <span className="text-[11px] text-[#666E7D] mr-1">命中球：</span>
                                    {row.frontHits.map((n) => (
                                      <Ball key={n} num={n} zone="front" size="xs" hit />
                                    ))}
                                  </>
                                ) : (
                                  <span className="text-xs text-emerald-700 font-medium">
                                    20码全避开（触发全不中奖）
                                  </span>
                                )}
                              </div>
                            ) : (
                              <div className="flex flex-wrap items-center gap-1">
                                {row.draw.front.map((n, bIdx) => (
                                  <Ball
                                    key={`bf-${bIdx}-${n}`}
                                    num={n}
                                    zone="front"
                                    size="xs"
                                    digit={isDigits}
                                    hit={
                                      isDigits && effectiveDigitMode === 'direct'
                                        ? Boolean(row.positionHits?.[bIdx])
                                        : fHit.has(n)
                                    }
                                    dimmed={
                                      isDigits && effectiveDigitMode === 'direct'
                                        ? !row.positionHits?.[bIdx]
                                        : !fHit.has(n)
                                    }
                                  />
                                ))}
                                {isLotto && (
                                  <>
                                    <span className="mx-0.5 text-[#C4C0B5] text-xs">+</span>
                                    {row.draw.back.map((n) => (
                                      <Ball
                                        key={`bb-${n}`}
                                        num={n}
                                        zone="back"
                                        size="xs"
                                        hit={bHit.has(n)}
                                        dimmed={!bHit.has(n)}
                                      />
                                    ))}
                                  </>
                                )}
                              </div>
                            )}
                          </div>

                          <div className="flex items-center gap-3 shrink-0">
                            <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                              {row.bestPrizeName}
                            </span>
                            <span className="font-num text-sm font-bold text-emerald-700 w-24 text-right">
                              {formatCurrency(row.totalPrize)}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
