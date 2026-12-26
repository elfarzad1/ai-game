import { RotateCcw, Play, History } from 'lucide-react';
import { DISCOVERY_CHANNEL_LABELS } from '../engine/truthGraph';
import type { GameSession } from '../engine/types';

interface EndingModalProps {
  mode: 'paused' | 'ended';
  session: GameSession;
  onResume: () => void;
  onRestart: () => void;
  onBackToTitle: () => void;
  onOpenReplay: () => void;
}

export function EndingModal({
  mode,
  session,
  onResume,
  onRestart,
  onBackToTitle,
  onOpenReplay,
}: EndingModalProps) {
  const ending =
    session.endings.find((e) => e.id === session.activeEndingId) ?? session.endings[0];
  const completedTasks = session.tasks.filter((t) => t.status === 'COMPLETED').length;
  const discoveredClues = session.evidence.filter((e) => e.discoveredBy.length > 0).length;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={mode === 'paused' ? 'توقف بازی' : 'پایان سناریو'}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70"
    >
      <div className="tone-surface max-w-lg w-full p-6 flex flex-col gap-5">
        <div>
          <p className="text-xs text-[var(--text-muted)]">
            {mode === 'paused' ? 'بازی متوقف شده است' : ending?.kind === 'victory' ? 'پایان موفق' : 'گزارش پایان سناریو'}
          </p>
          <h2 className="tone-heading text-3xl font-bold text-[var(--text-primary)] mt-1">
            {mode === 'paused' ? session.scenarioTitle : ending?.title}
          </h2>
        </div>

        <p className="text-sm text-[var(--text-secondary)] leading-7">
          {mode === 'paused'
            ? 'ساعت بازی متوقف شده و آخرین وضعیت به‌صورت خودکار در حافظه محلی مرورگر ذخیره شده است.'
            : ending?.epilogueByTone[session.tone]}
        </p>

        {mode === 'ended' && session.lastHypothesisEvaluation && (
          <div
            data-testid="ending-truth-graph-summary"
            className="tone-subtle p-3.5 flex flex-col gap-1.5 text-xs border border-[var(--border-strong)]"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-[var(--accent)]">
                {session.lastHypothesisEvaluation.resolutionStyleLabel}
              </span>
              <span className="font-mono tabular-nums text-[11px] text-[var(--text-secondary)]">
                وزن اثبات: {session.lastHypothesisEvaluation.totalProofScore}/
                {session.lastHypothesisEvaluation.requiredTotalScore}
              </span>
            </div>
            {session.lastHypothesisEvaluation.channelDiversity.length > 0 && (
              <p className="text-[11px] text-[var(--text-secondary)] leading-6">
                کانال‌های راستی‌آزمایی‌شده:{' '}
                {session.lastHypothesisEvaluation.channelDiversity
                  .map((c) => DISCOVERY_CHANNEL_LABELS[c])
                  .join(' · ')}
              </p>
            )}
            {session.lastHypothesisEvaluation.ethicsPenalty > 0 && (
              <p className="text-[11px] text-[var(--warning)]">
                جریمه روش‌های پرریسک یا غیررسمی: {session.lastHypothesisEvaluation.ethicsPenalty}
              </p>
            )}
          </div>
        )}

        <div className="grid grid-cols-3 gap-3 text-center">
          <div className="tone-subtle p-3">
            <div className="font-mono tabular-nums text-lg font-semibold text-[var(--text-primary)]">
              {session.turn}
            </div>
            <div className="text-xs text-[var(--text-muted)]">نوبت</div>
          </div>
          <div className="tone-subtle p-3">
            <div className="font-mono tabular-nums text-lg font-semibold text-[var(--text-primary)]">
              {completedTasks}/{session.tasks.length}
            </div>
            <div className="text-xs text-[var(--text-muted)]">مأموریت</div>
          </div>
          <div className="tone-subtle p-3">
            <div className="font-mono tabular-nums text-lg font-semibold text-[var(--text-primary)]">
              {discoveredClues}
            </div>
            <div className="text-xs text-[var(--text-muted)]">مدرک کشف‌شده</div>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          {mode === 'paused' ? (
            <button
              type="button"
              onClick={onResume}
              className="flex-1 py-2.5 px-4 text-sm font-semibold bg-[var(--accent)] text-[var(--accent-ink)] rounded-lg flex items-center justify-center gap-2 cursor-pointer"
            >
              <Play size={15} />
              <span>ادامه بازی</span>
            </button>
          ) : (
            <button
              type="button"
              data-start="true"
              onClick={onRestart}
              className="flex-1 py-2.5 px-4 text-sm font-semibold bg-[var(--accent)] text-[var(--accent-ink)] rounded-lg flex items-center justify-center gap-2 cursor-pointer"
            >
              <RotateCcw size={15} />
              <span>شروع دوباره</span>
            </button>
          )}
          <button
            type="button"
            onClick={onOpenReplay}
            className="py-2.5 px-4 text-sm tone-subtle hover:border-[var(--border-strong)] flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <History size={15} />
            <span>بازپخش پرونده</span>
          </button>
          <button
            type="button"
            onClick={onBackToTitle}
            className="py-2.5 px-4 text-sm tone-subtle hover:border-[var(--border-strong)] cursor-pointer"
          >
            صفحه اصلی
          </button>
        </div>
      </div>
    </div>
  );
}
