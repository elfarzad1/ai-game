import { useState } from 'react';
import { Send, Lightbulb, Compass } from 'lucide-react';
import {
  HINT_CHANNEL_LABELS,
  HINT_LEVEL_LABELS,
  monitorPlayerTrajectory,
} from '../engine/advisorHints';
import type { GameSession, HintLevel } from '../engine/types';

interface AdvisorHintsPanelProps {
  session: GameSession;
  onSendAdvisorMessage: (advisorId: string, message: string) => Promise<void>;
  onRequestHint: (level?: HintLevel) => Promise<void>;
  isBusy: boolean;
}

const HEALTH_LABELS = {
  on_track: 'در مسیر اصلی',
  drifting: 'انحراف خفیف',
  warning: 'نیازمند بازنگری',
  critical: 'وضعیت بحرانی',
};

export function AdvisorHintsPanel({
  session,
  onSendAdvisorMessage,
  onRequestHint,
  isBusy,
}: AdvisorHintsPanelProps) {
  const advisor =
    session.advisors.find((a) => a.factionId === session.activeFactionId) ??
    session.advisors[0];
  const [message, setMessage] = useState('');
  const [hintLevel, setHintLevel] = useState<HintLevel>(1);

  const trajectory = monitorPlayerTrajectory(
    session,
    session.activeActorId,
    session.activeFactionId
  );
  const turnsSinceHint = session.turn - session.lastHintTurn;
  const cooldownLeft =
    session.lastHintTurn >= 0
      ? Math.max(0, session.hintConfig.cooldownTurns - turnsSinceHint)
      : 0;

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!advisor || !message.trim() || isBusy) return;
    const text = message;
    setMessage('');
    await onSendAdvisorMessage(advisor.id, text);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Anchor Advisor Chat */}
      <section className="lg:col-span-7 tone-surface p-5 flex flex-col gap-4">
        {advisor ? (
          <>
            <div className="pb-3 border-b border-[var(--border-hairline)]">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="tone-heading text-2xl font-bold text-[var(--text-primary)]">
                  مشاور: {advisor.name}
                </h2>
                <span className="text-xs text-[var(--text-muted)]">
                  {advisor.kind === 'near' ? 'حضوری / نزدیک' : 'دور / غیرحضوری'} ·{' '}
                  {advisor.channel}
                </span>
              </div>
              <p className="text-xs text-[var(--text-secondary)] mt-1">
                سبک: {advisor.adviceStyle} · اعتماد{' '}
                <span className="tabular-nums">{advisor.trustLevel}%</span> · قابلیت اطمینان{' '}
                <span className="tabular-nums">{advisor.reliability}%</span> · وفاداری{' '}
                <span className="tabular-nums">{advisor.loyalty}%</span>
              </p>
              <p className="text-xs text-[var(--text-muted)] mt-1">
                توجه: مشاور همه‌چیزدان نیست و فقط بر اساس محدوده دانایی و انگیزه‌های خودش مشورت می‌دهد.
              </p>
            </div>

            <div className="flex flex-col gap-3 max-h-[42vh] overflow-y-auto pl-1">
              {advisor.messages.map((m) => (
                <div
                  key={m.id}
                  className={`p-3.5 text-sm leading-7 ${
                    m.sender === 'player'
                      ? 'bg-[var(--accent-soft)] border border-[var(--border-strong)] rounded-lg mr-8 text-[var(--text-primary)]'
                      : 'tone-subtle ml-8 text-[var(--text-primary)]'
                  }`}
                >
                  <div className="text-xs text-[var(--text-muted)] mb-1">
                    {m.sender === 'player' ? 'شما' : advisor.name} · نوبت{' '}
                    <span className="tabular-nums">{m.turn}</span>
                    {m.delayed ? ' · پاسخ با تأخیر ارتباطی' : ''}
                    {m.providerUsed ? ` · ${m.providerUsed}` : ''}
                  </div>
                  <p>{m.text}</p>
                </div>
              ))}
            </div>

            <form onSubmit={handleSend} className="flex gap-2 pt-2 border-t border-[var(--border-hairline)]">
              <label htmlFor="advisor-input" className="sr-only">
                پیام به مشاور
              </label>
              <input
                id="advisor-input"
                type="text"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="درباره سرنخ‌ها، مصرف منابع یا گام بعدی مشورت بگیرید..."
                className="flex-1 px-3 py-2.5 text-sm bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded-lg text-[var(--text-primary)]"
              />
              <button
                type="submit"
                disabled={!message.trim() || isBusy}
                className="px-4 py-2.5 text-sm font-semibold bg-[var(--accent)] text-[var(--accent-ink)] rounded-lg flex items-center gap-1.5 disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                <Send size={15} />
                <span>ارسال</span>
              </button>
            </form>
          </>
        ) : (
          <p className="text-sm text-[var(--text-muted)]">
            برای گروه فعال شما مشاوری تعریف نشده است.
          </p>
        )}
      </section>

      {/* Trajectory Monitor + Dynamic Hints */}
      <aside className="lg:col-span-5 flex flex-col gap-6">
        <section className="tone-surface p-5 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h2 className="tone-heading text-xl font-bold text-[var(--text-primary)] flex items-center gap-2">
              <Compass size={18} />
              <span>پایش مسیر بازیکن</span>
            </h2>
            <span
              className={`text-xs font-medium ${
                trajectory.health === 'on_track'
                  ? 'text-[var(--positive)]'
                  : trajectory.health === 'critical'
                    ? 'text-[var(--danger)]'
                    : 'text-[var(--warning)]'
              }`}
            >
              {HEALTH_LABELS[trajectory.health]}
            </span>
          </div>

          <div className="flex items-center gap-4 text-xs font-mono tabular-nums text-[var(--text-muted)]">
            <span>شکست پیاپی: {trajectory.recentFailureStreak}</span>
            <span>مصرف منابع: {trajectory.resourceBurnPercent}%</span>
          </div>

          {trajectory.issues.length === 0 ? (
            <p className="text-xs text-[var(--text-secondary)] leading-6">
              روند تصمیم‌گیری شما متعادل است. پیشنهاد مسیر: {trajectory.suggestedAction}.
            </p>
          ) : (
            <ul className="flex flex-col gap-2 text-xs text-[var(--text-secondary)]">
              {trajectory.issues.map((issue, i) => (
                <li key={i} className="tone-subtle p-2.5 leading-5">
                  {issue.message}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="tone-surface p-5 flex flex-col gap-4">
          <div className="flex items-baseline justify-between">
            <h2 className="tone-heading text-xl font-bold text-[var(--text-primary)] flex items-center gap-2">
              <Lightbulb size={18} />
              <span>راهنمایی پویا (۵ سطح)</span>
            </h2>
            <span className="text-xs text-[var(--text-muted)] tabular-nums">
              {session.hintHistory.length}/{session.hintConfig.maxHints} استفاده‌شده
            </span>
          </div>

          <div className="flex flex-col gap-2">
            <label htmlFor="hint-level-select" className="text-xs text-[var(--text-secondary)]">
              شدت راهنمایی درخواستی
            </label>
            <select
              id="hint-level-select"
              value={hintLevel}
              onChange={(e) => setHintLevel(Number(e.target.value) as HintLevel)}
              className="px-3 py-2 text-xs bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded-md text-[var(--text-primary)]"
            >
              {([0, 1, 2, 3, 4] as HintLevel[]).map((lvl) => (
                <option key={lvl} value={lvl}>
                  {HINT_LEVEL_LABELS[lvl]}
                </option>
              ))}
            </select>

            <button
              type="button"
              disabled={isBusy || cooldownLeft > 0 || session.hintHistory.length >= session.hintConfig.maxHints}
              onClick={() => onRequestHint(hintLevel)}
              className="mt-1 py-2.5 px-4 text-sm font-semibold bg-[var(--accent)] text-[var(--accent-ink)] rounded-md disabled:opacity-45 cursor-pointer"
            >
              {cooldownLeft > 0
                ? `فاصله زمانی باقی‌مانده: ${cooldownLeft} نوبت`
                : 'دریافت راهنمایی متناسب با داستان'}
            </button>
          </div>

          <div className="pt-3 border-t border-[var(--border-hairline)] flex flex-col gap-2">
            <h3 className="text-xs font-semibold text-[var(--text-secondary)]">
              تاریخچه راهنمایی‌ها
            </h3>
            {session.hintHistory.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
                هنوز راهنمایی‌ای درخواست نشده است.
              </p>
            ) : (
              <ul className="flex flex-col gap-2 max-h-48 overflow-y-auto">
                {[...session.hintHistory].reverse().map((h) => (
                  <li key={h.id} className="tone-subtle p-3 text-xs leading-6">
                    <div className="text-[var(--text-muted)] mb-1">
                      {HINT_LEVEL_LABELS[h.level]} · {HINT_CHANNEL_LABELS[h.channel]} · نوبت{' '}
                      <span className="tabular-nums">{h.turn}</span>
                    </div>
                    <p className="text-[var(--text-primary)]">{h.text}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </aside>
    </div>
  );
}
