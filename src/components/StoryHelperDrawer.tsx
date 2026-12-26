import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  FileText,
  ListChecks,
  Gauge,
  Bot,
  Clock,
  Hourglass,
  Sparkles,
} from 'lucide-react';
import { MOOD_LABELS } from '../engine/actors';
import { getAvailableAmount } from '../engine/resources';
import type {
  ActorState,
  AdvisorProfile,
  FactionDef,
  GameSession,
  ResourceDef,
  TaskDef,
} from '../engine/types';

export type HelperDrawerTab = 'summary' | 'tasks' | 'world';

interface StoryHelperDrawerProps {
  isOpen: boolean;
  activeTab: HelperDrawerTab;
  onSelectTab: (tab: HelperDrawerTab) => void;
  onClose: () => void;
  session: GameSession;
  activeActor: ActorState;
  activeFaction: FactionDef;
  visibleTasks: TaskDef[];
  visibleActors: ActorState[];
  myResources: ResourceDef[];
  primaryAdvisor?: AdvisorProfile;
  onSwitchFaction: (factionId: string) => void;
  onGoToAdvisor: () => void;
}

const SUMMARY_KIND_LABELS: Record<
  GameSession['summaryLog'][number]['kind'],
  { label: string; accentClass: string }
> = {
  player: { label: 'دستور', accentClass: 'text-[var(--accent)]' },
  completion: { label: 'نتیجه نهایی', accentClass: 'text-[var(--positive)]' },
  opponent: { label: 'تحرک حریف', accentClass: 'text-[var(--warning)]' },
  npc: { label: 'شخصیت', accentClass: 'text-[var(--text-primary)]' },
  world: { label: 'پرونده', accentClass: 'text-[var(--text-secondary)]' },
};

export function StoryHelperDrawer({
  isOpen,
  activeTab,
  onSelectTab,
  onClose,
  session,
  activeActor,
  activeFaction,
  visibleTasks,
  visibleActors,
  myResources,
  primaryAdvisor,
  onSwitchFaction,
  onGoToAdvisor,
}: StoryHelperDrawerProps) {
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const summaryLog = session.summaryLog ?? [];
  const inProgressCmds = (session.commandHistory ?? []).filter((c) => c.status === 'IN_PROGRESS');
  const aiFactions = session.factions.filter((f) => f.controller === 'ai');
  const autonomousNpcs = visibleActors.filter(
    (a) =>
      a.active &&
      a.id !== activeActor.id &&
      a.kind !== 'player' &&
      a.kind !== 'ai_opponent'
  );

  const drawerContent = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="پنل کمکی و خلاصه پرونده"
      className="fixed inset-0 z-50 bg-black/70 flex justify-end"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="w-full max-w-lg h-full bg-[var(--bg-canvas)] border-r border-[var(--border-strong)] flex flex-col shadow-2xl">
        {/* Header */}
        <header className="px-5 py-4 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] flex items-center justify-between gap-3">
          <div>
            <p className="text-[11px] text-[var(--text-muted)]">
              بخش کمکی جداگانه (برای مرور آزادانه خارج از خط دستورات)
            </p>
            <h2 className="tone-heading text-xl font-bold text-[var(--text-primary)] mt-0.5">
              جزوه کمکی و گزارش‌های پرونده
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن پنل کمکی"
            className="p-2 rounded-md tone-elevated text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
          >
            <X size={18} />
          </button>
        </header>

        {/* Segmented Helper Tabs */}
        <div
          role="tablist"
          aria-label="بخش‌های کمکی"
          className="px-5 py-2.5 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] grid grid-cols-3 gap-2"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'summary'}
            onClick={() => onSelectTab('summary')}
            className={`px-2.5 py-2 text-xs font-medium rounded-md flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
              activeTab === 'summary'
                ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                : 'tone-surface text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <FileText size={13} />
            <span>خلاصه روند ({summaryLog.length})</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'tasks'}
            onClick={() => onSelectTab('tasks')}
            className={`px-2.5 py-2 text-xs font-medium rounded-md flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
              activeTab === 'tasks'
                ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                : 'tone-surface text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <ListChecks size={13} />
            <span>
              مأموریت ({visibleTasks.length + inProgressCmds.length})
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'world'}
            onClick={() => onSelectTab('world')}
            className={`px-2.5 py-2 text-xs font-medium rounded-md flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
              activeTab === 'world'
                ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                : 'tone-surface text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Gauge size={13} />
            <span>ظرفیت‌ها و صحنه</span>
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 flex flex-col gap-5">
          {activeTab === 'summary' && (
            <section aria-label="خلاصه وقایع پرونده" className="flex flex-col gap-3">
              <p className="text-xs text-[var(--text-secondary)] leading-6">
                مرور فشرده از آنچه تا این لحظه در پرونده رخ داده تا زنجیره علت و معلول همیشه در ذهن شما روشن بماند:
              </p>
              {summaryLog.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)]">
                  هنوز گزارشی ثبت نشده است.
                </p>
              ) : (
                <ul className="flex flex-col gap-2.5">
                  {[...summaryLog].reverse().map((item) => {
                    const kindMeta = SUMMARY_KIND_LABELS[item.kind];
                    return (
                      <li
                        key={item.id}
                        className="tone-surface p-3 text-xs flex flex-col gap-1.5"
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className={`font-semibold ${kindMeta.accentClass}`}>
                            {kindMeta.label} · {item.categoryLabel}
                          </span>
                          <span className="tabular-nums text-[var(--text-muted)]">
                            نوبت {item.turn} · {item.gameTimeMinutes} دق
                          </span>
                        </div>
                        <p className="text-[var(--text-primary)] leading-6">{item.summary}</p>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          )}

          {activeTab === 'tasks' && (
            <div className="flex flex-col gap-5">
              {/* Multi-turn Operations In Progress */}
              <section className="tone-surface p-4 flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--border-hairline)]">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                    <Hourglass size={14} className="text-[var(--warning)]" />
                    <span>عملیات چندنوبته در جریان</span>
                  </div>
                  <span className="text-[11px] font-mono tabular-nums text-[var(--text-muted)]">
                    {inProgressCmds.length} مورد
                  </span>
                </div>
                {inProgressCmds.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)]">
                    در حال حاضر عملیات معلقی در انتظار تکمیل نوبت نیست.
                  </p>
                ) : (
                  <ul className="flex flex-col gap-2">
                    {inProgressCmds.map((cmd) => (
                      <li key={cmd.id} className="tone-subtle p-3 text-xs flex flex-col gap-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-[var(--text-primary)]">
                            {cmd.categoryLabel}
                          </span>
                          <span className="text-[var(--warning)] font-medium tabular-nums">
                            تکمیل تا {cmd.turnsRemaining} نوبت دیگر
                          </span>
                        </div>
                        <p className="text-[var(--text-secondary)]">{cmd.rawCommand}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {/* Delayed Action Queue */}
              {session.delayedActions.length > 0 && (
                <section className="tone-surface p-4 flex flex-col gap-2.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
                    <Clock size={14} className="text-[var(--warning)]" />
                    <span>صف اقدامات زمان‌دار ({session.delayedActions.length})</span>
                  </div>
                  <ul className="flex flex-col gap-1.5">
                    {session.delayedActions.map((item) => {
                      const eta = Math.max(0, item.executeAtMinutes - session.gameTimeMinutes);
                      return (
                        <li
                          key={item.id}
                          className="tone-subtle p-2.5 text-xs flex justify-between gap-2"
                        >
                          <span className="text-[var(--text-primary)] truncate">{item.command}</span>
                          <span className="font-mono tabular-nums text-[var(--text-muted)] shrink-0">
                            {eta === 0 ? 'آماده اجرا' : `${eta} دق`}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              )}

              {/* Active Faction Tasks */}
              <section className="tone-surface p-4 flex flex-col gap-3">
                <h3 className="text-sm font-semibold text-[var(--text-primary)] pb-2 border-b border-[var(--border-hairline)]">
                  مأموریت‌های پرونده شما
                </h3>
                <ul className="flex flex-col gap-3">
                  {visibleTasks.map((t) => (
                    <li
                      key={t.id}
                      className="pb-3 border-b border-[var(--border-hairline)] last:border-b-0 last:pb-0 text-xs"
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="font-medium text-[var(--text-primary)]">{t.title}</span>
                        <span className="tabular-nums text-[var(--text-muted)] shrink-0">
                          {t.status === 'COMPLETED'
                            ? 'تکمیل شد'
                            : t.status === 'LOCKED'
                              ? 'قفل'
                              : `${t.progress}%`}
                        </span>
                      </div>
                      <p className="text-[var(--text-muted)] mt-1 leading-5">{t.description}</p>
                    </li>
                  ))}
                </ul>
              </section>
            </div>
          )}

          {activeTab === 'world' && (
            <div className="flex flex-col gap-5">
              {/* All 7 Faction Capacities */}
              <section className="tone-surface p-4 flex flex-col gap-3">
                <h3 className="text-sm font-semibold text-[var(--text-primary)] pb-2 border-b border-[var(--border-hairline)]">
                  ظرفیت‌ها و منابع گروه ({activeFaction.name})
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {myResources.map((res) => {
                    const pct =
                      res.maxCapacity > 0
                        ? Math.round((res.currentAmount / res.maxCapacity) * 100)
                        : 0;
                    const free = getAvailableAmount(res);
                    return (
                      <div
                        key={res.id}
                        className="tone-subtle px-3 py-2.5 flex flex-col justify-between gap-1.5"
                      >
                        <div className="flex items-baseline justify-between gap-1.5 text-xs">
                          <span className="text-[var(--text-secondary)] truncate" title={res.name}>
                            {res.name}
                          </span>
                          <span className="font-mono tabular-nums text-[var(--text-primary)] shrink-0">
                            {free}/{res.maxCapacity}
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-[var(--bg-canvas)] overflow-hidden">
                          <div
                            className="h-full bg-[var(--accent)] transition-transform origin-right"
                            style={{ transform: `scaleX(${Math.max(0.03, pct / 100)})` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* AI Opponent & Living NPCs */}
              {(aiFactions.length > 0 || autonomousNpcs.length > 0) && (
                <section className="tone-surface p-4 flex flex-col gap-3">
                  <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)] pb-2 border-b border-[var(--border-hairline)]">
                    <Bot size={15} className="text-[var(--accent)]" />
                    <span>حریف هوشمند و شخصیت‌های حاضر</span>
                  </div>

                  {aiFactions.map((fac) => {
                    const oppState = session.opponentStates?.find((s) => s.factionId === fac.id);
                    const oppActor = visibleActors.find((a) => a.id === fac.playerActorId);
                    return (
                      <div
                        key={fac.id}
                        className="tone-subtle p-3 text-xs flex flex-col gap-1.5 border border-[var(--border-hairline)]"
                      >
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="font-semibold text-[var(--text-primary)]">
                            {oppActor?.name ?? fac.name}
                          </span>
                          <span className="text-[var(--text-muted)]">
                            {fac.name} · نوبت{' '}
                            <span className="tabular-nums">{oppState?.lastActionTurn ?? 0}</span>
                          </span>
                        </div>
                        <p className="text-[var(--text-secondary)] leading-5">
                          وضعیت: {oppState?.lastGoalSummary ?? 'در حال رصد صحنه'}
                        </p>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[var(--text-muted)] tabular-nums">
                          <span>مأموریت پویا: {oppState?.tasksCreated ?? 0}</span>
                          <span>مذاکره: {oppState?.negotiationsAttempted ?? 0}</span>
                          <span>خطای قضاوت: {oppState?.mistakesMade ?? 0}</span>
                        </div>
                      </div>
                    );
                  })}

                  {autonomousNpcs.length > 0 && (
                    <ul className="flex flex-col gap-2">
                      {autonomousNpcs.map((npc) => {
                        const locName =
                          session.locations.find((l) => l.id === npc.locationId)?.name ?? 'نامشخص';
                        return (
                          <li
                            key={npc.id}
                            className="tone-subtle px-3 py-2 flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0">
                              <span className="font-medium text-[var(--text-primary)]">
                                {npc.name}
                              </span>
                              <span className="text-[var(--text-muted)]"> · {locName}</span>
                            </div>
                            <span className="text-[var(--text-secondary)] shrink-0">
                              {MOOD_LABELS[npc.mood]}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              )}

              {/* Hot-seat Debug Mode Switcher */}
              {session.gameMode === 'hot_seat_debug' && session.factions.length > 1 && (
                <section className="tone-surface p-4 flex flex-col gap-2">
                  <div className="text-xs font-medium text-[var(--warning)]">
                    حالت آزمایش Hot-seat فعال است
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {session.factions.map((fac) => (
                      <button
                        key={fac.id}
                        type="button"
                        onClick={() => onSwitchFaction(fac.id)}
                        className={`px-2.5 py-1 text-xs rounded cursor-pointer border ${
                          fac.id === activeFaction.id
                            ? 'bg-[var(--accent-soft)] border-[var(--border-strong)] text-[var(--text-primary)]'
                            : 'border-[var(--border-hairline)] text-[var(--text-muted)]'
                        }`}
                      >
                        {fac.name}
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {/* Opt-in Advisor Link */}
              {primaryAdvisor && (
                <section className="tone-surface p-4 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[var(--text-primary)]">
                      مشاور پرونده: <span>{primaryAdvisor.name}</span>
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                      بدون راهنمایی خودکار؛ فقط هنگام درخواست شما
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onGoToAdvisor();
                    }}
                    className="px-3 py-2 text-xs font-medium tone-elevated text-[var(--text-primary)] hover:border-[var(--accent)] flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    <Sparkles size={13} className="text-[var(--accent)]" />
                    <span>باز کردن مشاور</span>
                  </button>
                </section>
              )}
            </div>
          )}
        </div>
      </aside>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(drawerContent, document.body) : drawerContent;
}
