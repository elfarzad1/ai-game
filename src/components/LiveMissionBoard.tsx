import { useMemo, useState } from 'react';
import {
  BellRing,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Hourglass,
  ListOrdered,
  Ban,
  Clock,
} from 'lucide-react';
import { sortDirectivesForBoard } from '../engine/directives';
import type { DirectiveItem, DirectiveStatus } from '../engine/types';

interface LiveMissionBoardProps {
  directives: DirectiveItem[];
  onAcknowledgeDirective: (directiveId: string) => void;
  defaultOpen?: boolean;
}

const STATUS_META: Record<
  DirectiveStatus,
  { label: string; colorClass: string }
> = {
  IN_PROGRESS: { label: 'در حال اجرا', colorClass: 'text-[var(--warning)]' },
  PRELIMINARY: { label: 'نتیجه اولیه', colorClass: 'text-[var(--accent)]' },
  WAITING: { label: 'در انتظار', colorClass: 'text-[var(--text-muted)]' },
  COMPLETED: { label: 'تکمیل‌شده', colorClass: 'text-[var(--positive)]' },
  BLOCKED: { label: 'متوقف‌شده', colorClass: 'text-[var(--danger)]' },
  UNPARSED: { label: 'تفسیرنشده', colorClass: 'text-[var(--warning)]' },
  NEEDS_CLARIFICATION: { label: 'نیازمند شفاف‌سازی', colorClass: 'text-[var(--warning)]' },
  READY: { label: 'آماده اجرا', colorClass: 'text-[var(--accent)]' },
  FAILED: { label: 'ناموفق', colorClass: 'text-[var(--danger)]' },
};

const DIFF_STYLE_BY_KIND: Record<
  NonNullable<DirectiveItem['lastUpdateKind']>,
  { card: string; badge: string; label: string; bar: string }
> = {
  completed: {
    card: 'bg-[var(--positive)]/10 border-[var(--positive)]/80',
    badge: 'bg-[var(--positive)] text-[var(--bg-canvas)]',
    label: 'تکمیل ۱۰۰٪ این نوبت',
    bar: 'bg-[var(--positive)]',
  },
  progress: {
    card: 'bg-[var(--accent)]/10 border-[var(--accent)]',
    badge: 'bg-[var(--accent)] text-[var(--accent-ink)]',
    label: 'پیشرفت این نوبت',
    bar: 'bg-[var(--accent)]',
  },
  new: {
    card: 'bg-[var(--accent)]/10 border-[var(--accent)]',
    badge: 'bg-[var(--accent)] text-[var(--accent-ink)]',
    label: 'ثبت جدید این نوبت',
    bar: 'bg-[var(--accent)]',
  },
  resisted: {
    card: 'bg-[var(--warning)]/12 border-[var(--warning)]/80',
    badge: 'bg-[var(--warning)] text-[var(--bg-canvas)]',
    label: 'مقاومت این نوبت',
    bar: 'bg-[var(--warning)]',
  },
  backfired: {
    card: 'bg-[var(--danger)]/12 border-[var(--danger)]/85',
    badge: 'bg-[var(--danger)] text-white',
    label: 'اثر معکوس این نوبت',
    bar: 'bg-[var(--danger)]',
  },
  blocked: {
    card: 'bg-[var(--danger)]/10 border-[var(--danger)]/75',
    badge: 'bg-[var(--danger)] text-white',
    label: 'توقف در این نوبت',
    bar: 'bg-[var(--danger)]',
  },
  pending: {
    card: 'bg-[var(--bg-subtle)] border-[var(--border-hairline)]',
    badge: 'bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)]',
    label: 'در انتظار اجرا',
    bar: 'bg-[var(--text-muted)]',
  },
  unparsed: {
    card: 'bg-[var(--warning)]/10 border-[var(--warning)]/65',
    badge: 'bg-[var(--warning)] text-[var(--bg-canvas)]',
    label: 'تفسیرنشده · ۰٪',
    bar: 'bg-[var(--warning)]',
  },
  waiting: {
    card: 'bg-[var(--warning)]/10 border-[var(--border-strong)]',
    badge: 'bg-[var(--bg-surface-elevated)] text-[var(--warning)]',
    label: 'در صف ظرفیت/زمان',
    bar: 'bg-[var(--warning)]',
  },
};

export function LiveMissionBoard({
  directives,
  onAcknowledgeDirective,
  defaultOpen = true,
}: LiveMissionBoardProps) {
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [collapsed, setCollapsed] = useState(!defaultOpen);

  const sorted = useMemo(() => sortDirectivesForBoard(directives), [directives]);
  const newCount = sorted.filter((d) => d.hasNewUpdate).length;

  const toggleExpand = (item: DirectiveItem) => {
    const nextOpen = !expandedIds[item.id];
    setExpandedIds((prev) => ({ ...prev, [item.id]: nextOpen }));
    if (nextOpen && item.hasNewUpdate) {
      onAcknowledgeDirective(item.id);
    }
  };

  return (
    <section
      aria-label="دفتر زنده مأموریت‌های شماره‌گذاری‌شده"
      data-testid="live-mission-board"
      className="detective-desk-surface p-3.5 flex flex-col gap-2.5"
    >
      <header className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--border-hairline)]">
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          aria-expanded={!collapsed}
          className="flex items-center gap-2 text-right cursor-pointer min-w-0 flex-1"
        >
          <ListOrdered size={15} className="text-[var(--accent)] shrink-0" />
          <span className="text-xs font-bold text-[var(--text-primary)] truncate">
            مأموریت‌های زنده ({sorted.length})
          </span>
          {newCount > 0 && (
            <span
              data-testid="new-finding-counter"
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-[var(--accent)] text-[var(--accent-ink)] shrink-0"
            >
              <BellRing size={10} />
              <span>{newCount} یافته جدید</span>
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          aria-label={collapsed ? 'باز کردن دفتر مأموریت‌ها' : 'بستن دفتر مأموریت‌ها'}
          className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          {collapsed ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
        </button>
      </header>

      {!collapsed && (
        <div className="flex flex-col gap-2 max-h-[420px] overflow-y-auto pe-0.5">
          {sorted.length === 0 ? (
            <p className="text-[11px] leading-5 text-[var(--text-muted)] py-2">
              با ارسال اولین دستور (یا دستورهای چندبخشی)، زیرمأموریت‌ها به‌صورت شماره‌گذاری‌شده اینجا ساخته و به‌روزرسانی می‌شوند.
            </p>
          ) : (
            sorted.map((item) => {
              const meta = STATUS_META[item.status];
              const isOpen = expandedIds[item.id] ?? (item.hasNewUpdate || Boolean(item.updatedInCurrentTurn));
              const progressPct =
                typeof item.progressPercent === 'number'
                  ? item.progressPercent
                  : item.status === 'COMPLETED'
                    ? 100
                    : item.status === 'IN_PROGRESS'
                      ? 35
                      : 0;
              const diffKind = item.lastUpdateKind ?? (item.status === 'COMPLETED' ? 'completed' : 'progress');
              const diffStyle = DIFF_STYLE_BY_KIND[diffKind];
              const isHighlighted = Boolean(item.updatedInCurrentTurn);
              const isPartialOrResisted =
                item.lastUpdateKind === 'resisted' ||
                item.lastUpdateKind === 'backfired' ||
                (item.status === 'COMPLETED' && progressPct < 100);
              const statusLabel =
                item.lastUpdateKind === 'backfired'
                  ? 'نتیجه معکوس'
                  : item.lastUpdateKind === 'resisted' && progressPct < 100
                    ? 'مقاومت / نیمه‌تمام'
                    : item.status === 'COMPLETED' && progressPct < 100
                      ? 'نتیجه جزئی'
                      : `${meta.label}${
                          item.status === 'IN_PROGRESS' && item.turnsRemaining > 0
                            ? ` (${item.turnsRemaining} نوبت)`
                            : ''
                        }`;
              const statusColorClass =
                item.lastUpdateKind === 'backfired'
                  ? 'text-[var(--danger)]'
                  : isPartialOrResisted
                    ? 'text-[var(--warning)]'
                    : meta.colorClass;
              const StatusIcon =
                item.lastUpdateKind === 'backfired'
                  ? Ban
                  : item.lastUpdateKind === 'resisted' && progressPct < 100
                    ? Hourglass
                    : item.status === 'COMPLETED'
                      ? CheckCircle2
                      : item.status === 'BLOCKED'
                        ? Ban
                        : item.status === 'IN_PROGRESS'
                          ? Hourglass
                          : Clock;

              return (
                <article
                  key={item.id}
                  data-testid="mission-directive-item"
                  data-has-new={item.hasNewUpdate ? 'true' : 'false'}
                  data-updated-turn={isHighlighted ? 'true' : 'false'}
                  data-progress={progressPct}
                  className={`rounded-md border p-2.5 flex flex-col gap-1.5 transition-colors ${
                    isHighlighted
                      ? diffStyle.card
                      : item.hasNewUpdate
                        ? 'bg-[var(--bg-surface-elevated)] border-[var(--accent)]'
                        : 'bg-[var(--bg-subtle)] border-[var(--border-hairline)]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => toggleExpand(item)}
                    aria-expanded={isOpen}
                    className="w-full text-right flex flex-col gap-1 cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2 text-[10px]">
                      <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                        <span className="font-mono tabular-nums font-bold text-[var(--accent)]">
                          #{String(item.number).padStart(2, '0')}
                        </span>
                        {isHighlighted && (
                          <span
                            data-testid="directive-turn-diff-badge"
                            className={`px-1.5 py-0.5 rounded font-bold ${diffStyle.badge}`}
                          >
                            {item.lastProgressDelta && item.lastProgressDelta > 0
                              ? `+${item.lastProgressDelta}% این نوبت`
                              : diffStyle.label}
                          </span>
                        )}
                        {!isHighlighted && item.hasNewUpdate && (
                          <span className="px-1.5 py-0.5 rounded bg-[var(--accent)] text-[var(--accent-ink)] font-bold">
                            یافته جدید
                          </span>
                        )}
                        <span className="text-[var(--text-muted)] truncate">
                          {item.categoryLabel}
                        </span>
                      </div>

                      <span className={`flex items-center gap-1 font-semibold shrink-0 ${statusColorClass}`}>
                        <StatusIcon size={11} />
                        <span>{statusLabel}</span>
                      </span>
                    </div>

                    <p className="text-xs font-semibold text-[var(--text-primary)] leading-5">
                      {item.title}
                    </p>

                    {/* 0-100% Progress Track */}
                    <div className="w-full flex items-center gap-2 pt-0.5">
                      <div
                        role="progressbar"
                        aria-valuenow={progressPct}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        className="flex-1 h-1.5 rounded-full bg-[var(--bg-canvas)] overflow-hidden"
                      >
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            item.status === 'COMPLETED' &&
                            progressPct >= 100 &&
                            item.lastUpdateKind !== 'backfired'
                              ? 'bg-[var(--positive)]'
                              : diffStyle.bar
                          }`}
                          style={{ width: `${progressPct}%` }}
                        />
                      </div>
                      <span
                        data-testid="directive-progress-percent"
                        className="text-[10px] font-mono tabular-nums font-bold text-[var(--text-secondary)] shrink-0"
                      >
                        {progressPct}%
                      </span>
                    </div>
                  </button>

                  {isOpen && (
                    <div className="pt-1.5 mt-0.5 border-t border-[var(--border-hairline)] flex flex-col gap-1.5 text-[11px] leading-5">
                      {item.updates.map((upd) => {
                        const isNewTurnLine = Boolean(upd.isUpdatedThisTurn);
                        return (
                          <div
                            key={upd.id}
                            data-updated-line={isNewTurnLine ? 'true' : 'false'}
                            className={`ps-2 pe-1.5 py-1 rounded-sm border-r-2 ${
                              isNewTurnLine
                                ? 'border-r-[var(--accent)] bg-[var(--accent)]/10 text-[var(--text-primary)] font-medium'
                                : 'border-r-[var(--border-hairline)] text-[var(--text-muted)]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1 text-[10px] mb-0.5">
                              <span className="tabular-nums text-[var(--text-muted)]">
                                نوبت {upd.turn}
                                {typeof upd.progressPercent === 'number'
                                  ? ` · ${upd.progressPercent}%`
                                  : ''}
                              </span>
                              {isNewTurnLine && (
                                <span className="text-[var(--accent)] font-bold">
                                  بخش جدید این نوبت
                                </span>
                              )}
                            </div>
                            <span>{upd.text}</span>
                          </div>
                        );
                      })}

                      {item.subChecks && item.subChecks.length > 1 && (
                        <ul className="flex flex-col gap-1 pt-1 border-t border-[var(--border-hairline)]">
                          {item.subChecks.map((sc) => (
                            <li
                              key={sc.id}
                              className={`text-[10px] px-1.5 py-0.5 rounded ${
                                sc.updatedThisTurn
                                  ? 'bg-[var(--positive)]/10 text-[var(--text-primary)]'
                                  : 'text-[var(--text-muted)]'
                              }`}
                            >
                              {sc.done ? '✓ ' : '• '}
                              {sc.label}
                              {typeof sc.reliabilityPercent === 'number' && sc.reliabilityPercent > 0
                                ? ` (اعتبار ${sc.reliabilityPercent}%)`
                                : ''}
                            </li>
                          ))}
                        </ul>
                      )}

                      {item.status === 'IN_PROGRESS' && item.etaTurn !== undefined && (
                        <p className="text-[10px] text-[var(--warning)]">
                          نتیجه کامل تا نوبت {item.etaTurn} آماده و در ادامه خط داستان هم درج می‌شود.
                        </p>
                      )}

                      {item.hasNewUpdate && (
                        <button
                          type="button"
                          onClick={() => onAcknowledgeDirective(item.id)}
                          className="self-start text-[10px] text-[var(--accent)] hover:underline cursor-pointer mt-0.5"
                        >
                          علامت خوانده‌شده
                        </button>
                      )}
                    </div>
                  )}
                </article>
              );
            })
          )}
        </div>
      )}
    </section>
  );
}
