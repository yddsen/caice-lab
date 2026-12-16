import { useState } from 'react';
import {
  Bookmark,
  Check,
  Cloud,
  Copy,
  History,
  Info,
  Scale,
  Trash2,
  Trophy,
} from 'lucide-react';
import {
  DIGITS3_RULE_TABLE,
  DLT_2026_RULE_TABLE,
  formatCurrency,
  GAME_CONFIGS,
  KL8_RULE_TABLE,
  PL5_RULE_TABLE,
  SSQ_RULE_TABLE,
} from '../lib/games';
import { checkTicketAgainstDraw } from '../lib/math';
import { formatTicketString } from '../lib/picker';
import type {
  DataSource,
  DrawRecord,
  GameType,
  SavedTicket,
  UpstreamProvider,
} from '../types/lottery';
import { Ball } from './Ball';
import type { CheckerSendInput } from './SmartPickerView';

interface BasketAndRulesViewProps {
  game: GameType;
  draws: DrawRecord[];
  savedTickets: SavedTicket[];
  dataSource: DataSource;
  upstream?: UpstreamProvider;
  edgeColo?: string;
  onDeleteTicket: (id: string) => void;
  onClearGameTickets: () => void;
  onSendToChecker: (payload: CheckerSendInput) => void;
}

export function BasketAndRulesView({
  game,
  draws,
  savedTickets,
  dataSource,
  upstream,
  edgeColo,
  onDeleteTicket,
  onClearGameTickets,
  onSendToChecker,
}: BasketAndRulesViewProps) {
  const cfg = GAME_CONFIGS[game];
  const isDigits = cfg.category === 'digits';
  const isKeno = cfg.category === 'keno';
  const isLotto = cfg.category === 'lotto';

  const latestDraw = draws[0];
  const gameTickets = savedTickets.filter((t) => t.game === game);
  const [copiedAll, setCopiedAll] = useState(false);

  const handleCopyAll = () => {
    if (gameTickets.length === 0) return;
    const text = gameTickets
      .map((t, idx) => `${idx + 1}. ${formatTicketString(game, t)}`)
      .join('\n');
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedAll(true);
    setTimeout(() => setCopiedAll(false), 1600);
  };

  const ruleRows =
    game === 'ssq'
      ? SSQ_RULE_TABLE
      : game === 'dlt'
        ? DLT_2026_RULE_TABLE
        : game === 'pl5'
          ? PL5_RULE_TABLE
          : game === 'kl8'
            ? KL8_RULE_TABLE
            : DIGITS3_RULE_TABLE;

  return (
    <div className="space-y-6">
      {/* 1. Saved Basket */}
      <section className="rounded-2xl border border-[#E6E4DD] bg-white p-5 sm:p-6 shadow-[0_1px_2px_rgba(20,23,31,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#EFECE5]">
          <div className="flex items-center gap-2">
            <Bookmark className="h-4 w-4 text-[#D92D20]" />
            <h2 className="text-base font-bold text-[#14171F]">
              我的{cfg.shortName}号篮（本地持久保存 · {gameTickets.length} 组）
            </h2>
          </div>

          {gameTickets.length > 0 && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopyAll}
                className="inline-flex items-center gap-1 rounded-xl border border-[#E2DFD6] bg-[#FAF9F6] px-3 py-1.5 text-xs font-medium text-[#14171F] hover:border-[#14171F] cursor-pointer"
              >
                {copiedAll ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    已复制全部
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    一键复制全部
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={onClearGameTickets}
                className="inline-flex items-center gap-1 rounded-xl border border-red-200 bg-red-50/70 px-3 py-1.5 text-xs font-medium text-[#B42318] hover:bg-red-100 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                清空号篮
              </button>
            </div>
          )}
        </div>

        {gameTickets.length === 0 ? (
          <div className="mt-5 rounded-xl border border-dashed border-[#DCD9CE] bg-[#FAF9F6] p-8 text-center">
            <p className="text-sm font-medium text-[#454C59]">当前{cfg.shortName}号篮为空</p>
            <p className="mt-1 text-xs text-[#7B8392]">
              在「智能选号」页面手动选号或批量机选后点击「存入号篮」，数据会保存在浏览器本地，打开即可自动对比最新一期开奖结果。
            </p>
          </div>
        ) : (
          <div className="mt-4 divide-y divide-[#EFECE5] rounded-xl border border-[#E6E4DD] overflow-hidden">
            {gameTickets.map((ticket, idx) => {
              const latestCheck = latestDraw
                ? checkTicketAgainstDraw(game, ticket.front, ticket.back, latestDraw, {
                    digitMode: ticket.digitMode,
                    positions: ticket.positions,
                    danFront: ticket.danFront,
                    danBack: ticket.danBack,
                    kl8Play: ticket.kl8Play,
                  })
                : null;
              const fHit = new Set(latestCheck?.frontHits ?? []);
              const bHit = new Set(latestCheck?.backHits ?? []);
              const wonLatest = latestCheck && latestCheck.bestLevel !== null;

              return (
                <div
                  key={ticket.id}
                  className={`flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-4 py-3.5 ${
                    wonLatest ? 'bg-emerald-50/40' : 'bg-white'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#666E7D]">
                      <span className="font-num font-bold text-[#14171F]">#{idx + 1}</span>
                      {ticket.kl8Play && (
                        <span className="rounded bg-[#FEF3F2] border border-[#FECDCA] px-2 py-0.5 font-semibold text-[#B42318]">
                          选{ticket.kl8Play}
                        </span>
                      )}
                      {ticket.digitMode && (
                        <span className="rounded bg-[#FEF3F2] border border-[#FECDCA] px-2 py-0.5 font-semibold text-[#B42318]">
                          {ticket.digitMode === 'direct'
                            ? '直选'
                            : ticket.digitMode === 'group3'
                              ? '组选三'
                              : '组选六'}
                        </span>
                      )}
                      {ticket.strategy && (
                        <span className="rounded bg-[#F4F3EE] px-2 py-0.5 text-[#49505E]">
                          {ticket.strategy}
                        </span>
                      )}
                      {latestCheck && (
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium ${
                            wonLatest
                              ? 'bg-emerald-600 text-white'
                              : 'bg-[#F2F1EC] text-[#666E7D]'
                          }`}
                        >
                          {wonLatest && <Trophy className="h-3 w-3" />}
                          对比最新第 {latestDraw.issue} 期：
                          {wonLatest
                            ? `${latestCheck.bestPrizeName} (${formatCurrency(latestCheck.totalPrize)})`
                            : isDigits && (ticket.digitMode ?? 'direct') === 'direct'
                              ? `对位中 ${latestCheck.positionHits?.filter(Boolean).length ?? 0} 位`
                              : isKeno
                                ? `命中 ${latestCheck.frontHits.length} 码`
                                : `中 ${latestCheck.frontHits.length}+${latestCheck.backHits.length}`}
                        </span>
                      )}
                    </div>

                    {isDigits &&
                    ticket.positions &&
                    ticket.positions.some((p) => p.length > 1) ? (
                      <div className="flex flex-wrap items-center gap-1.5 font-num text-xs">
                        {ticket.positions.map((slot, pIdx) => (
                          <span
                            key={pIdx}
                            className="rounded-lg bg-[#FEF3F2] border border-[#FECDCA] px-2 py-0.5 font-bold text-[#B42318]"
                          >
                            {cfg.positionLabels?.[pIdx]?.[0]}:{slot.join('')}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {(ticket.danFront ?? []).map((n) => (
                          <Ball
                            key={`tdf-${n}`}
                            num={n}
                            zone="front"
                            size="sm"
                            digit={isDigits}
                            locked
                            hit={fHit.has(n)}
                          />
                        ))}
                        {ticket.danFront && ticket.danFront.length > 0 && (
                          <span className="text-[10px] font-bold text-amber-700">拖</span>
                        )}
                        {ticket.front.map((n, bIdx) => (
                          <Ball
                            key={`tf-${bIdx}-${n}`}
                            num={n}
                            zone="front"
                            size="sm"
                            digit={isDigits}
                            hit={
                              isDigits && (ticket.digitMode ?? 'direct') === 'direct'
                                ? Boolean(latestCheck?.positionHits?.[bIdx])
                                : fHit.has(n)
                            }
                          />
                        ))}
                        {isLotto && (
                          <>
                            <span className="mx-0.5 text-[#C4C0B5]">+</span>
                            {(ticket.danBack ?? []).map((n) => (
                              <Ball key={`tdb-${n}`} num={n} zone="back" size="sm" locked hit={bHit.has(n)} />
                            ))}
                            {ticket.back.map((n) => (
                              <Ball
                                key={`tb-${n}`}
                                num={n}
                                zone="back"
                                size="sm"
                                hit={bHit.has(n)}
                              />
                            ))}
                          </>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        onSendToChecker({
                          front: ticket.front,
                          back: ticket.back,
                          danFront: ticket.danFront,
                          danBack: ticket.danBack,
                          positions: ticket.positions,
                          digitMode: ticket.digitMode,
                          kl8Play: ticket.kl8Play,
                          mode: 'backtest',
                        })
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-[#E2DFD6] bg-white px-2.5 py-1.5 text-xs font-medium text-[#1D5FD6] hover:border-[#1D5FD6] cursor-pointer"
                    >
                      <History className="h-3.5 w-3.5" />
                      历史回测
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteTicket(ticket.id)}
                      className="rounded-lg border border-[#E2DFD6] bg-white p-1.5 text-[#7B8392] hover:text-[#D92D20] hover:border-red-200 cursor-pointer"
                      title="删除"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 2. Official Prize Rules & Architecture */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-8 rounded-2xl border border-[#E6E4DD] bg-white p-5 sm:p-6">
          <div className="flex items-center gap-2 pb-3.5 border-b border-[#EFECE5]">
            <Scale className="h-4 w-4 text-[#1D5FD6]" />
            <h3 className="text-base font-bold text-[#14171F]">
              {cfg.name} · 2026 官方奖级与中奖概率对照表
            </h3>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-[#E6E4DD] text-[#5A6270] bg-[#FAF9F6]">
                  <th className="py-2.5 px-3 font-semibold">玩法 / 奖级</th>
                  <th className="py-2.5 px-3 font-semibold">中奖条件</th>
                  <th className="py-2.5 px-3 font-semibold">
                    {game === 'dlt' ? '标准奖金（奖池<8亿）' : '单注奖金'}
                  </th>
                  {game === 'dlt' && (
                    <th className="py-2.5 px-3 font-semibold text-amber-800">
                      奖池 ≥ 8亿升级奖金
                    </th>
                  )}
                  <th className="py-2.5 px-3 font-semibold text-right">理论概率</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0EDE6]">
                {ruleRows.map((row) => (
                  <tr key={row.level} className="hover:bg-[#FCFBF9]">
                    <td className="py-2.5 px-3 font-bold text-[#14171F] whitespace-nowrap">
                      {row.level}
                    </td>
                    <td className="py-2.5 px-3 text-[#454C59]">{row.condition}</td>
                    <td className="py-2.5 px-3 font-num font-medium text-[#14171F]">
                      {row.basePrize}
                    </td>
                    {game === 'dlt' && (
                      <td className="py-2.5 px-3 font-num font-semibold text-amber-800">
                        {row.boostedPrize}
                      </td>
                    )}
                    <td className="py-2.5 px-3 font-num text-right text-[#666E7D] whitespace-nowrap">
                      {row.odds}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-4 rounded-xl bg-[#FAF9F6] border border-[#ECEAE3] p-3.5 text-xs text-[#5A6270] leading-relaxed flex items-start gap-2.5">
            <Info className="h-4 w-4 text-[#1D5FD6] shrink-0 mt-0.5" />
            <div>
              <strong className="text-[#14171F]">概率与理性提示：</strong>
              {cfg.name}单注头奖理论概率为{' '}
              <span className="font-num font-semibold text-[#14171F]">
                {cfg.jackpotLabel}
              </span>
              。每一期摇奖均是独立的物理随机事件，冷热遗漏、和值跨度、形态与分区统计仅用于刻画历史样本与组合形态结构，
              <strong>无法提高任何单注的实际中奖概率</strong>。请量力而行、理性娱乐。
            </div>
          </div>
        </section>

        <section className="lg:col-span-4 rounded-2xl border border-[#E6E4DD] bg-white p-5 sm:p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 pb-3.5 border-b border-[#EFECE5]">
              <Cloud className="h-4 w-4 text-[#F38020]" />
              <h3 className="text-base font-bold text-[#14171F]">Cloudflare 免费边缘架构</h3>
            </div>

            <div className="mt-4 space-y-3 text-xs text-[#49505E]">
              <div className="rounded-xl bg-[#FAF9F6] border border-[#ECEAE3] p-3 space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-[#757E8F]">覆盖彩种</span>
                  <span className="font-semibold text-[#14171F]">6 大彩种（各 200 期）</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#757E8F]">边缘 API</span>
                  <span className="font-semibold text-[#14171F]">Pages Functions（10万次/天免费）</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#757E8F]">当前数据源</span>
                  <span className="font-num font-semibold text-emerald-700">
                    {upstream === '17500'
                      ? `乐彩网 17500 (${dataSource})`
                      : upstream === 'official'
                        ? `官方接口 (${dataSource})`
                        : dataSource}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#757E8F]">边缘节点</span>
                  <span className="font-num font-semibold text-[#14171F]">{edgeColo || 'LOCAL'}</span>
                </div>
              </div>

              <ul className="space-y-2 leading-relaxed">
                <li className="flex gap-2">
                  <span className="font-num font-bold text-[#F38020]">01</span>
                  <span>
                    <strong className="text-[#14171F]">零冷启动、零额度冲突：</strong>
                    Pages Functions 毫秒级响应，完全不占用 Render 750 小时免费额度。
                  </span>
                </li>
                <li className="flex gap-2">
                  <span className="font-num font-bold text-[#F38020]">02</span>
                  <span>
                    <strong className="text-[#14171F]">多源高可用防限流管道：</strong>
                    主接乐彩网（data.17500.cn）直连 + 官方接口自动备份 + CDN 200 期快照与本地手动补录兜底。
                  </span>
                </li>
                <li className="flex gap-2">
                  <span className="font-num font-bold text-[#F38020]">03</span>
                  <span>
                    <strong className="text-[#14171F]">每日 22:00 自动更新 + 保险手动强刷：</strong>
                    每晚 22:00（22:30 补跑）自动同步全部 6 彩种；点击顶部「手动更新」可随时穿透缓存拉取最新期。
                  </span>
                </li>
              </ul>
            </div>
          </div>

          <div className="mt-5 pt-3 border-t border-[#EFECE5] text-[11px] text-[#7B8392]">
            一键部署命令：
            <code className="font-num bg-[#F4F3EE] px-1.5 py-0.5 rounded text-[#14171F]">
              npm run cf:deploy
            </code>
          </div>
        </section>
      </div>
    </div>
  );
}
