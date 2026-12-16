import {
  Award,
  CalendarClock,
  Flame,
  PenLine,
  RefreshCw,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import {
  formatCurrency,
  formatWanYi,
  GAME_CONFIGS,
  getNextDrawSummary,
  isLatestDrawBehindSchedule,
} from '../lib/games';
import { classifyDigit3Pattern } from '../lib/math';
import type { DrawRecord, GameType } from '../types/lottery';
import { Ball } from './Ball';

interface LatestDrawHeroProps {
  game: GameType;
  latestDraw: DrawRecord | undefined;
  refreshing?: boolean;
  onQuickCheckLatest: () => void;
  onManualRefresh?: () => void;
  onOpenManualModal?: () => void;
}

export function LatestDrawHero({
  game,
  latestDraw,
  refreshing = false,
  onQuickCheckLatest,
  onManualRefresh,
  onOpenManualModal,
}: LatestDrawHeroProps) {
  const cfg = GAME_CONFIGS[game];
  const nextDrawText = getNextDrawSummary(game);
  const behindSchedule = latestDraw
    ? isLatestDrawBehindSchedule(game, latestDraw.date)
    : false;

  if (!latestDraw) {
    return (
      <div className="rounded-2xl border border-[#E6E4DD] bg-white p-6 shadow-xs animate-pulse">
        <div className="h-5 w-48 rounded bg-[#EEEDE7]" />
        <div className="mt-4 flex gap-2.5">
          {Array.from({ length: 7 }).map((_, i) => (
            <div key={i} className="h-11 w-11 rounded-full bg-[#EEEDE7]" />
          ))}
        </div>
      </div>
    );
  }

  const firstPrize = latestDraw.prizes.find((p) => p.level === 1);
  const isDltPoolBoosted =
    game === 'dlt' &&
    latestDraw.ruleVersion === 'dlt-2026-7' &&
    latestDraw.pool >= 800_000_000;

  const digitSum = latestDraw.front.reduce((a, b) => a + b, 0);
  const digitSpan = Math.max(...latestDraw.front) - Math.min(...latestDraw.front);
  const digitPattern =
    cfg.category === 'digits' && cfg.frontPick === 3
      ? classifyDigit3Pattern(latestDraw.front)
      : null;

  const kl8TopHit =
    game === 'kl8'
      ? latestDraw.prizes.find((p) => p.code === 'x10z10' && p.count > 0) ??
        latestDraw.prizes.find((p) => p.code === 'x9z9' && p.count > 0) ??
        latestDraw.prizes.find((p) => p.code === 'x10z9')
      : null;

  return (
    <section className="rounded-2xl border border-[#E6E4DD] bg-white p-5 sm:p-6 shadow-[0_1px_2px_rgba(20,23,31,0.04)]">
      <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
        {/* Left: Latest draw metadata + balls */}
        <div className="space-y-3.5 flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1 rounded-full bg-[#14171F] px-2.5 py-1 font-medium text-white">
              <Sparkles className="h-3 w-3 text-amber-300" />
              {cfg.shortName} · 第 {latestDraw.issue} 期
            </span>
            <span className="font-num text-[#5A6270]">
              {latestDraw.date}（周{latestDraw.weekday}）
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-[#F5F4EF] px-2.5 py-0.5 text-[#49505E] border border-[#E6E4DD]">
              <CalendarClock className="h-3 w-3 text-[#757E8F]" />
              下期：{nextDrawText}
            </span>
            {latestDraw.isManual && (
              <button
                type="button"
                onClick={onOpenManualModal}
                className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 font-semibold text-amber-800 border border-amber-300 hover:bg-amber-100 cursor-pointer"
                title="点击管理本机补录记录"
              >
                <PenLine className="h-3 w-3" />
                手动补录
              </button>
            )}
            {behindSchedule && onManualRefresh && (
              <button
                type="button"
                disabled={refreshing}
                onClick={onManualRefresh}
                className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 font-semibold text-amber-900 border border-amber-300 hover:bg-amber-100 disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className={`h-3 w-3 ${refreshing ? 'animate-spin' : ''}`} />
                已过22:00 · 点此更新今日开奖
              </button>
            )}
            {isDltPoolBoosted && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 font-medium text-amber-800 border border-amber-200">
                <Flame className="h-3 w-3 text-amber-600" />
                奖池 ≥ 8亿 · 固定奖升级触发
              </span>
            )}
            {cfg.category === 'digits' && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FEF3F2] px-2.5 py-0.5 font-num font-medium text-[#B42318] border border-[#FECDCA]">
                和值 {digitSum} · 跨度 {digitSpan}
                {digitPattern ? ` · ${digitPattern}` : ''}
              </span>
            )}
          </div>

          {/* Ball Display by Game Category */}
          {cfg.category === 'keno' ? (
            <div className="space-y-2.5">
              <div className="grid grid-cols-10 gap-1.5 sm:gap-2 max-w-[460px]">
                {latestDraw.front.map((n, idx) => (
                  <Ball key={`k-${idx}-${n}`} num={n} zone="front" size="sm" />
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-num text-[#646C7B]">
                  20码和值 <strong className="text-[#14171F]">{digitSum}</strong> · 奇偶{' '}
                  <strong className="text-[#14171F]">
                    {latestDraw.front.filter((n) => n % 2 === 1).length}:
                    {latestDraw.front.filter((n) => n % 2 === 0).length}
                  </strong>
                </span>
                <button
                  type="button"
                  onClick={onQuickCheckLatest}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#D9D6CC] bg-[#FAF9F6] px-3 py-1.5 text-xs font-medium text-[#14171F] transition hover:border-[#14171F] hover:bg-white cursor-pointer"
                >
                  <Award className="h-3.5 w-3.5 text-[#D92D20]" />
                  核对本期中奖
                </button>
              </div>
            </div>
          ) : cfg.category === 'digits' ? (
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2.5 sm:gap-3">
                {latestDraw.front.map((n, idx) => (
                  <div key={`d-${idx}`} className="flex flex-col items-center gap-1">
                    <Ball num={n} zone="front" size="lg" digit />
                    <span className="text-[10px] font-medium text-[#757E8F]">
                      {cfg.positionLabels?.[idx] ?? `第${idx + 1}位`}
                    </span>
                  </div>
                ))}
              </div>
              <button
                type="button"
                onClick={onQuickCheckLatest}
                className="ml-1 sm:ml-2 inline-flex items-center gap-1.5 rounded-xl border border-[#D9D6CC] bg-[#FAF9F6] px-3 py-2 text-xs font-medium text-[#14171F] transition hover:border-[#14171F] hover:bg-white cursor-pointer"
              >
                <Award className="h-3.5 w-3.5 text-[#D92D20]" />
                核对本期中奖
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
              {latestDraw.front.map((n) => (
                <Ball key={`f-${n}`} num={n} zone="front" size="lg" />
              ))}
              <span className="mx-0.5 text-lg font-light text-[#C4C0B5] select-none">+</span>
              {latestDraw.back.map((n) => (
                <Ball key={`b-${n}`} num={n} zone="back" size="lg" />
              ))}
              <button
                type="button"
                onClick={onQuickCheckLatest}
                className="ml-1 sm:ml-3 inline-flex items-center gap-1.5 rounded-xl border border-[#D9D6CC] bg-[#FAF9F6] px-3 py-2 text-xs font-medium text-[#14171F] transition hover:border-[#14171F] hover:bg-white cursor-pointer"
              >
                <Award className="h-3.5 w-3.5 text-[#D92D20]" />
                核对本期中奖
              </button>
            </div>
          )}

          {latestDraw.note && (
            <p className="text-xs text-[#646C7B] leading-relaxed">
              一等奖分布：{latestDraw.note}
            </p>
          )}
        </div>

        {/* Right: Key official KPIs */}
        <div className="grid grid-cols-3 gap-2.5 sm:gap-3 lg:min-w-[385px] shrink-0">
          <div className="rounded-xl border border-[#ECEAE3] bg-[#FAF9F6] px-3.5 py-3">
            <div className="flex items-center gap-1 text-[11px] text-[#666E7D]">
              <TrendingUp className="h-3 w-3 text-[#D92D20]" />
              {cfg.category === 'digits'
                ? game === 'pl5'
                  ? '奖池余额'
                  : '直选奖金'
                : game === 'kl8'
                  ? '选十奖池'
                  : '滚存奖池'}
            </div>
            <div className="mt-1 font-num text-sm sm:text-base font-bold text-[#14171F]">
              {cfg.category === 'digits' && game !== 'pl5'
                ? '¥1,040'
                : latestDraw.pool > 0
                  ? formatWanYi(latestDraw.pool)
                  : '--'}
            </div>
            <div className="mt-0.5 text-[10px] text-[#838B99]">
              {game === 'dlt'
                ? isDltPoolBoosted
                  ? '三~七等奖已加奖'
                  : '满8亿固定奖加奖'
                : cfg.category === 'digits' && game !== 'pl5'
                  ? '组三¥346 · 组六¥173'
                  : cfg.issuer}
            </div>
          </div>

          <div className="rounded-xl border border-[#ECEAE3] bg-[#FAF9F6] px-3.5 py-3">
            <div className="text-[11px] text-[#666E7D]">当期销量</div>
            <div className="mt-1 font-num text-sm sm:text-base font-bold text-[#14171F]">
              {formatWanYi(latestDraw.sales)}
            </div>
            <div className="mt-0.5 text-[10px] text-[#838B99]">{cfg.shortName}全国销售</div>
          </div>

          <div className="rounded-xl border border-[#ECEAE3] bg-[#FAF9F6] px-3.5 py-3">
            <div className="text-[11px] text-[#666E7D]">
              {game === 'kl8'
                ? kl8TopHit?.name ?? '选十中十'
                : cfg.category === 'digits'
                  ? game === 'pl5'
                    ? '一等奖'
                    : '头奖形态'
                  : '一等奖'}
            </div>
            <div className="mt-1 font-num text-sm sm:text-base font-bold text-[#D92D20]">
              {game === 'kl8'
                ? kl8TopHit && kl8TopHit.amount > 0
                  ? formatWanYi(kl8TopHit.amount)
                  : '最高500万'
                : game === 'pl5'
                  ? '10.0 万元'
                  : cfg.category === 'digits'
                    ? digitPattern ?? '直选'
                    : firstPrize && firstPrize.amount > 0
                      ? formatWanYi(firstPrize.amount)
                      : '轮空'}
            </div>
            <div className="mt-0.5 font-num text-[10px] text-[#838B99]">
              {game === 'kl8'
                ? kl8TopHit
                  ? `${kl8TopHit.count.toLocaleString('zh-CN')} 注`
                  : '每日21:30开奖'
                : game === 'pl5'
                  ? firstPrize?.count
                    ? `全国中 ${firstPrize.count} 注`
                    : '固定10万元/注'
                  : cfg.category === 'digits'
                    ? firstPrize?.count
                      ? `直选 ${firstPrize.count.toLocaleString('zh-CN')} 注`
                      : '每日开奖'
                    : firstPrize
                      ? `${firstPrize.count} 注${
                          firstPrize.addCount ? ` · 追加${firstPrize.addCount}注` : ''
                        }`
                      : '--'}
              {cfg.category === 'lotto' && firstPrize && firstPrize.amount > 0 && firstPrize.amount < 1e4
                ? ` (${formatCurrency(firstPrize.amount)})`
                : ''}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
