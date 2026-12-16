import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  PenLine,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { GAME_CONFIGS, GAME_LIST, getBeijingNow } from '../lib/games';
import { guessNextIssue } from '../lib/journal';
import {
  buildManualDrawRecord,
  parseManualDrawInput,
  type ManualDrawsMap,
} from '../lib/manualDraws';
import type { DrawRecord, GameType } from '../types/lottery';
import { Ball } from './Ball';

interface ManualDrawModalProps {
  open: boolean;
  initialGame: GameType;
  drawsByGame: Record<GameType, DrawRecord[]>;
  manualDraws: ManualDrawsMap;
  refreshing: boolean;
  refreshingAll: boolean;
  onClose: () => void;
  onRefreshSingle: (game: GameType) => Promise<void>;
  onRefreshAll: () => Promise<void>;
  onSaveManualDraw: (draw: DrawRecord) => void;
  onDeleteManualDraw: (game: GameType, issue: string) => void;
}

const PLACEHOLDERS: Record<GameType, string> = {
  ssq: '例如：10 13 27 30 31 32 + 08',
  dlt: '例如：01 04 21 25 28 + 06 10',
  fc3d: '例如：9 5 5 或 955（按百/十/个位顺序）',
  pl3: '例如：5 0 9 或 509（按百/十/个位顺序）',
  pl5: '例如：5 0 9 0 8 或 50908（按万/千/百/十/个位）',
  kl8: '输入 20 个 01~80 的号码，空格或逗号分隔',
};

export function ManualDrawModal({
  open,
  initialGame,
  drawsByGame,
  manualDraws,
  refreshing,
  refreshingAll,
  onClose,
  onRefreshSingle,
  onRefreshAll,
  onSaveManualDraw,
  onDeleteManualDraw,
}: ManualDrawModalProps) {
  const [selectedGame, setSelectedGame] = useState<GameType>(initialGame);
  const cfg = GAME_CONFIGS[selectedGame];
  const latestDraw = drawsByGame[selectedGame]?.[0];

  const [issue, setIssue] = useState<string>('');
  const [date, setDate] = useState<string>(() => getBeijingNow().dateStr);
  const [numbersInput, setNumbersInput] = useState<string>('');
  const [poolYi, setPoolYi] = useState<string>(selectedGame === 'dlt' ? '8.5' : '');
  const [submitMsg, setSubmitMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setSelectedGame(initialGame);
    setSubmitMsg(null);
  }, [open, initialGame]);

  useEffect(() => {
    if (!open) return;
    const latest = drawsByGame[selectedGame]?.[0];
    setIssue(guessNextIssue(latest?.issue) || latest?.issue || '');
    setDate(getBeijingNow().dateStr);
    setNumbersInput('');
    setPoolYi(selectedGame === 'dlt' ? '8.5' : '');
    setSubmitMsg(null);
  }, [open, selectedGame, drawsByGame]);

  const parsed = useMemo(
    () => (numbersInput.trim() ? parseManualDrawInput(selectedGame, numbersInput) : null),
    [selectedGame, numbersInput]
  );

  if (!open) return null;

  const gameManualList = manualDraws[selectedGame] ?? [];
  const isDigits = cfg.category === 'digits';
  const isLotto = cfg.category === 'lotto';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = parseManualDrawInput(selectedGame, numbersInput);
    if (res.error) return;
    const trimmedIssue = issue.trim();
    if (!/^\d{5,8}$/.test(trimmedIssue)) {
      setSubmitMsg('期号格式不正确，请输入 5~8 位数字期号（如 2026145 或 26336）');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setSubmitMsg('请选择正确的开奖日期');
      return;
    }

    const record = buildManualDrawRecord({
      game: selectedGame,
      issue: trimmedIssue,
      date,
      front: res.front,
      back: res.back,
      poolYi: poolYi ? Number(poolYi) : undefined,
    });
    onSaveManualDraw(record);
    setNumbersInput('');
    setSubmitMsg(`已补录 ${cfg.shortName} 第 ${record.issue} 期！号篮、历史核对与复盘账本已立即生效。`);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-3 sm:p-5 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="开奖数据手动更新与保险补录"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl rounded-2xl border border-[#E2DFD6] bg-white shadow-xl overflow-hidden my-auto">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[#EFECE5] bg-[#FAF9F6] px-5 py-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-[#D92D20]" />
            <div>
              <h2 className="text-base font-bold text-[#14171F]">
                开奖数据更新中心 & 保险补录
              </h2>
              <p className="text-[11px] text-[#666E7D]">
                主源：乐彩网（data.17500.cn） · 每日 22:00 / 22:30 自动同步 · 支持随时手动强刷或补录
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#666E7D] hover:bg-[#ECEAE3] hover:text-[#14171F] cursor-pointer"
            aria-label="关闭弹窗"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 max-h-[80vh] overflow-y-auto">
          {/* Section 1: One-Click Live Sync from Lecai 17500 */}
          <div className="rounded-xl border border-[#E6E4DD] bg-[#FAF9F6] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#14171F]">
                <Clock className="h-3.5 w-3.5 text-emerald-600" />
                第一步：从乐彩网强制拉取最新开奖（跳过缓存）
              </div>
              {latestDraw && (
                <span className="font-num text-[11px] text-[#666E7D]">
                  当前{cfg.shortName}最新：第 {latestDraw.issue} 期（{latestDraw.date}）
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={refreshing || refreshingAll}
                onClick={() => void onRefreshSingle(selectedGame)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#14171F] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#2A2F3D] disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                {refreshing ? `正在拉取${cfg.shortName}…` : `立即更新${cfg.shortName}`}
              </button>

              <button
                type="button"
                disabled={refreshing || refreshingAll}
                onClick={() => void onRefreshAll()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#D8D5CA] bg-white px-3.5 py-2 text-xs font-semibold text-[#14171F] transition hover:border-[#14171F] disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${refreshingAll ? 'animate-spin' : ''}`} />
                {refreshingAll ? '正在同步全部 6 彩种…' : '一键更新全部 6 彩种'}
              </button>
            </div>
          </div>

          {/* Section 2: Manual Insurance Override */}
          <div className="space-y-3.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#14171F]">
              <PenLine className="h-3.5 w-3.5 text-[#D92D20]" />
              第二步：保险手动补录（刚开完奖上游暂未出公告时应急使用）
            </div>

            {/* Game pills */}
            <div className="flex flex-wrap gap-1.5">
              {GAME_LIST.map((g) => {
                const gCfg = GAME_CONFIGS[g];
                const active = selectedGame === g;
                const mCount = manualDraws[g]?.length ?? 0;
                return (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setSelectedGame(g)}
                    className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition cursor-pointer ${
                      active
                        ? 'bg-[#D92D20] text-white'
                        : 'bg-[#F2F1EC] text-[#565E6D] hover:text-[#14171F]'
                    }`}
                  >
                    {gCfg.shortName}
                    {mCount > 0 && (
                      <span className="ml-1 rounded-full bg-black/15 px-1.5 py-0.5 text-[10px]">
                        {mCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <form onSubmit={handleSubmit} className="space-y-3 rounded-xl border border-[#E6E4DD] p-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="space-y-1">
                  <span className="text-[11px] font-semibold text-[#5A6270]">
                    期号（自动推测下期）
                  </span>
                  <input
                    type="text"
                    value={issue}
                    onChange={(e) => setIssue(e.target.value)}
                    placeholder={selectedGame === 'dlt' || selectedGame === 'pl3' || selectedGame === 'pl5' ? '如 26336' : '如 2026336'}
                    className="w-full rounded-lg border border-[#DCD9CE] bg-white px-3 py-2 font-num text-xs text-[#14171F] focus:border-[#14171F] focus:outline-none"
                    required
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-[11px] font-semibold text-[#5A6270]">开奖日期</span>
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full rounded-lg border border-[#DCD9CE] bg-white px-3 py-2 font-num text-xs text-[#14171F] focus:border-[#14171F] focus:outline-none"
                    required
                  />
                </label>

                {isLotto && (
                  <label className="space-y-1">
                    <span className="text-[11px] font-semibold text-[#5A6270]">
                      奖池（亿元 · 可选）
                    </span>
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      value={poolYi}
                      onChange={(e) => setPoolYi(e.target.value)}
                      placeholder={selectedGame === 'dlt' ? '≥8 触发加奖' : '例如 13.2'}
                      className="w-full rounded-lg border border-[#DCD9CE] bg-white px-3 py-2 font-num text-xs text-[#14171F] focus:border-[#14171F] focus:outline-none"
                    />
                  </label>
                )}
              </div>

              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-[#5A6270]">
                  开奖号码（{cfg.name}）
                </span>
                <input
                  type="text"
                  value={numbersInput}
                  onChange={(e) => {
                    setNumbersInput(e.target.value);
                    setSubmitMsg(null);
                  }}
                  placeholder={PLACEHOLDERS[selectedGame]}
                  className="w-full rounded-lg border border-[#DCD9CE] bg-white px-3 py-2 font-num text-sm text-[#14171F] focus:border-[#14171F] focus:outline-none"
                />
              </label>

              {/* Live preview or validation feedback */}
              {parsed && parsed.error && (
                <p className="text-xs text-[#B42318]">{parsed.error}</p>
              )}

              {parsed && !parsed.error && (
                <div className="rounded-lg bg-[#FAF9F6] border border-[#ECEAE3] p-3 space-y-1.5">
                  <div className="text-[11px] font-medium text-emerald-700 flex items-center gap-1">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    号码格式已校验通过，预览效果：
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {parsed.front.map((n, idx) => (
                      <Ball
                        key={`p-f-${idx}-${n}`}
                        num={n}
                        zone="front"
                        size="sm"
                        digit={isDigits}
                      />
                    ))}
                    {parsed.back.length > 0 && (
                      <>
                        <span className="mx-0.5 text-[#C4C0B5]">+</span>
                        {parsed.back.map((n, idx) => (
                          <Ball key={`p-b-${idx}-${n}`} num={n} zone="back" size="sm" />
                        ))}
                      </>
                    )}
                  </div>
                </div>
              )}

              {submitMsg && (
                <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-800">
                  {submitMsg}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-[11px] text-[#7B8392]">
                  保存在本机浏览器，待乐彩网同步到同期公告后自动无缝替换。
                </span>
                <button
                  type="submit"
                  disabled={!parsed || Boolean(parsed.error)}
                  className="rounded-xl bg-[#D92D20] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#B42318] disabled:opacity-40 cursor-pointer"
                >
                  保存补录并立即核对
                </button>
              </div>
            </form>

            {/* Existing Manual Entries for Selected Game */}
            {gameManualList.length > 0 && (
              <div className="space-y-2">
                <div className="text-[11px] font-semibold text-[#5A6270]">
                  当前{cfg.shortName}本机补录记录（{gameManualList.length} 期）
                </div>
                <div className="divide-y divide-[#EFECE5] rounded-xl border border-[#E6E4DD]">
                  {gameManualList.map((m) => (
                    <div
                      key={m.issue}
                      className="flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-num font-bold text-[#14171F]">
                          第 {m.issue} 期
                        </span>
                        <span className="font-num text-[#666E7D]">{m.date}</span>
                        <span className="font-num text-[#B42318] font-semibold">
                          {m.front.join(' ')}
                          {m.back.length > 0 ? ` + ${m.back.join(' ')}` : ''}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onDeleteManualDraw(selectedGame, m.issue)}
                        className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-medium text-[#B42318] hover:bg-red-100 cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" />
                        移除
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
