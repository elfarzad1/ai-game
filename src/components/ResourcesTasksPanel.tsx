import { useState } from 'react';
import { Plus, Lock, Unlock, ArrowLeftRight } from 'lucide-react';
import {
  RESOURCE_CATEGORY_LABELS,
  getAvailableAmount,
} from '../engine/resources';
import type { GameSession, TaskDef } from '../engine/types';

interface ResourcesTasksPanelProps {
  session: GameSession;
  onReserveResource: (resourceId: string, amount: number) => void;
  onReleaseResource: (resourceId: string, amount: number) => void;
  onTransferResource: (fromId: string, toId: string, amount: number) => void;
  onCreateTask: (input: {
    title: string;
    description: string;
    priority: TaskDef['priority'];
    durationMinutes: number;
  }) => void;
}

const TASK_STATUS_LABELS: Record<TaskDef['status'], string> = {
  LOCKED: 'قفل (نیازمند پیش‌نیاز)',
  AVAILABLE: 'آماده اجرا',
  IN_PROGRESS: 'در حال اجرا',
  COMPLETED: 'تکمیل شده',
  FAILED: 'شکست خورده',
};

const LEDGER_KIND_LABELS = {
  consume: 'مصرف',
  gain: 'دریافت',
  reserve: 'رزرو',
  release: 'آزادسازی',
  transfer: 'انتقال',
  maintenance: 'نگهداری',
};

export function ResourcesTasksPanel({
  session,
  onReserveResource,
  onReleaseResource,
  onTransferResource,
  onCreateTask,
}: ResourcesTasksPanelProps) {
  const [xferFrom, setXferFrom] = useState(session.resources[0]?.id ?? '');
  const [xferTo, setXferTo] = useState(session.resources[1]?.id ?? '');
  const [xferAmount, setXferAmount] = useState(5);
  const [taskTitle, setTaskTitle] = useState('');
  const [taskDesc, setTaskDesc] = useState('');
  const [taskPriority, setTaskPriority] = useState<TaskDef['priority']>('normal');
  const [taskDuration, setTaskDuration] = useState(25);

  const myFactionId = session.activeFactionId;
  const visibleResources = session.resources.filter(
    (r) => r.ownerId === myFactionId || r.visibility === 'PUBLIC'
  );
  const transferable = session.resources.filter((r) => r.transferable);

  const handleAddTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskTitle.trim()) return;
    onCreateTask({
      title: taskTitle,
      description: taskDesc || 'مأموریت پویا ثبت‌شده توسط بازیکن',
      priority: taskPriority,
      durationMinutes: taskDuration,
    });
    setTaskTitle('');
    setTaskDesc('');
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Resource Accounts */}
      <section className="tone-surface p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4 pb-3 border-b border-[var(--border-hairline)]">
          <h2 className="tone-heading text-2xl font-bold text-[var(--text-primary)]">
            مدیریت منابع و ظرفیت‌ها
          </h2>
          <span className="text-xs text-[var(--text-muted)]">
            قانون بقای منابع فعال · جمعیت کل برابر نیروی قابل استفاده نیست
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {visibleResources.map((res) => {
            const free = getAvailableAmount(res);
            const pct = res.maxCapacity > 0 ? Math.round((res.currentAmount / res.maxCapacity) * 100) : 0;
            return (
              <div key={res.id} className="tone-subtle p-4 flex flex-col gap-3">
                <div>
                  <p className="text-xs text-[var(--text-muted)]">
                    {RESOURCE_CATEGORY_LABELS[res.category]} · {res.availability}
                  </p>
                  <h3 className="text-sm font-semibold text-[var(--text-primary)] mt-0.5">
                    {res.name}
                  </h3>
                </div>

                <div className="flex items-baseline justify-between font-mono tabular-nums text-sm">
                  <span className="text-[var(--text-primary)] font-semibold">
                    آزاد: {free} {res.unit}
                  </span>
                  <span className="text-xs text-[var(--text-muted)]">
                    کل {res.currentAmount}/{res.maxCapacity} · رزرو {res.reservedAmount}
                  </span>
                </div>

                <div className="h-2 w-full rounded-full bg-[var(--bg-canvas)] overflow-hidden">
                  <div
                    className="h-full bg-[var(--accent)] transition-transform origin-right"
                    style={{ transform: `scaleX(${Math.max(0.02, pct / 100)})` }}
                  />
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={free < 1}
                    onClick={() => onReserveResource(res.id, 1)}
                    className="flex-1 py-1.5 px-2 text-xs tone-surface hover:border-[var(--border-strong)] disabled:opacity-40 flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Lock size={12} />
                    <span>رزرو ۱</span>
                  </button>
                  <button
                    type="button"
                    disabled={res.reservedAmount < 1}
                    onClick={() => onReleaseResource(res.id, 1)}
                    className="flex-1 py-1.5 px-2 text-xs tone-surface hover:border-[var(--border-strong)] disabled:opacity-40 flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Unlock size={12} />
                    <span>آزادسازی ۱</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Transfer bar */}
        {transferable.length >= 2 && (
          <div className="mt-5 pt-4 border-t border-[var(--border-hairline)] flex flex-wrap items-end gap-3">
            <div className="flex flex-col gap-1 min-w-[180px] flex-1">
              <label htmlFor="xfer-from" className="text-xs text-[var(--text-muted)]">
                مبدأ انتقال
              </label>
              <select
                id="xfer-from"
                value={xferFrom}
                onChange={(e) => setXferFrom(e.target.value)}
                className="px-3 py-2 text-xs bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded-md text-[var(--text-primary)]"
              >
                {transferable.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({getAvailableAmount(r)} {r.unit})
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1 min-w-[180px] flex-1">
              <label htmlFor="xfer-to" className="text-xs text-[var(--text-muted)]">
                مقصد انتقال
              </label>
              <select
                id="xfer-to"
                value={xferTo}
                onChange={(e) => setXferTo(e.target.value)}
                className="px-3 py-2 text-xs bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded-md text-[var(--text-primary)]"
              >
                {transferable.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1 w-24">
              <label htmlFor="xfer-amt" className="text-xs text-[var(--text-muted)]">
                مقدار
              </label>
              <input
                id="xfer-amt"
                type="number"
                min={1}
                value={xferAmount}
                onChange={(e) => setXferAmount(Number(e.target.value))}
                className="px-3 py-2 text-xs font-mono tabular-nums bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded-md text-[var(--text-primary)]"
              />
            </div>
            <button
              type="button"
              onClick={() => onTransferResource(xferFrom, xferTo, xferAmount)}
              className="px-4 py-2 text-xs font-semibold bg-[var(--accent)] text-[var(--accent-ink)] rounded-md flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <ArrowLeftRight size={14} />
              <span>ثبت انتقال</span>
            </button>
          </div>
        )}
      </section>

      {/* Task & Mission Engine */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 tone-surface p-5">
          <h2 className="tone-heading text-2xl font-bold text-[var(--text-primary)] mb-4">
            نمودار مأموریت‌ها و وابستگی‌ها
          </h2>
          <div className="flex flex-col gap-3">
            {session.tasks.map((t) => (
              <div key={t.id} className="tone-subtle p-4 flex flex-col gap-2">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                    {t.title}
                  </h3>
                  <span className="text-xs text-[var(--text-muted)] tabular-nums">
                    {TASK_STATUS_LABELS[t.status]} · {t.type} · {t.progress}%
                  </span>
                </div>
                <p className="text-xs text-[var(--text-secondary)] leading-5">
                  {t.description}
                </p>
                <div className="text-xs text-[var(--text-muted)]">
                  شرط وابستگی: {t.dependencies.mode}
                  {t.dependencies.taskIds.length > 0
                    ? ` (${t.dependencies.taskIds.join('، ')})`
                    : ' (بدون پیش‌نیاز)'}{' '}
                  · مدت: <span className="tabular-nums">{t.durationMinutes}</span> دقیقه
                  {t.deadlineMinutes !== undefined && (
                    <> · مهلت: دقیقه <span className="tabular-nums">{t.deadlineMinutes}</span></>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="lg:col-span-5 tone-surface p-5 flex flex-col gap-5">
          <div>
            <h2 className="tone-heading text-2xl font-bold text-[var(--text-primary)] mb-3">
              تعریف مأموریت پویا
            </h2>
            <form onSubmit={handleAddTask} className="flex flex-col gap-3">
              <input
                type="text"
                value={taskTitle}
                onChange={(e) => setTaskTitle(e.target.value)}
                placeholder="عنوان مأموریت جدید"
                className="px-3 py-2 text-sm bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded-md text-[var(--text-primary)]"
              />
              <textarea
                rows={2}
                value={taskDesc}
                onChange={(e) => setTaskDesc(e.target.value)}
                placeholder="توضیح هدف و شرط موفقیت"
                className="px-3 py-2 text-sm bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded-md text-[var(--text-primary)] resize-none"
              />
              <div className="grid grid-cols-2 gap-3">
                <select
                  value={taskPriority}
                  onChange={(e) => setTaskPriority(e.target.value as TaskDef['priority'])}
                  className="px-3 py-2 text-xs bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded-md text-[var(--text-primary)]"
                >
                  <option value="critical">بحرانی</option>
                  <option value="high">بالا</option>
                  <option value="normal">عادی</option>
                  <option value="low">پایین</option>
                </select>
                <input
                  type="number"
                  min={10}
                  max={120}
                  value={taskDuration}
                  onChange={(e) => setTaskDuration(Number(e.target.value))}
                  aria-label="مدت زمان به دقیقه"
                  className="px-3 py-2 text-xs font-mono tabular-nums bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded-md text-[var(--text-primary)]"
                />
              </div>
              <button
                type="submit"
                className="py-2.5 px-4 text-sm font-semibold bg-[var(--accent)] text-[var(--accent-ink)] rounded-md flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Plus size={15} />
                <span>ثبت مأموریت در نمودار</span>
              </button>
            </form>
          </div>

          <div className="pt-4 border-t border-[var(--border-hairline)]">
            <h3 className="text-sm font-semibold text-[var(--text-primary)] mb-2">
              دفتر کل منابع (Conservation Ledger)
            </h3>
            {session.resourceLedger.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
                هنوز تراکنش منبعی ثبت نشده است. با اجرای اولین دستور یا رزرو، هر تغییر اینجا بایگانی می‌شود.
              </p>
            ) : (
              <div className="overflow-x-auto max-h-56 overflow-y-auto">
                <table className="w-full text-xs text-right">
                  <thead className="text-[var(--text-muted)] border-b border-[var(--border-hairline)]">
                    <tr>
                      <th className="py-1.5 font-medium">منبع</th>
                      <th className="py-1.5 font-medium">نوع</th>
                      <th className="py-1.5 font-medium text-left">تغییر</th>
                      <th className="py-1.5 font-medium text-left">مانده</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...session.resourceLedger].reverse().slice(0, 16).map((entry) => (
                      <tr key={entry.id} className="border-b border-[var(--border-hairline)]/60">
                        <td className="py-1.5 text-[var(--text-primary)]">{entry.resourceName}</td>
                        <td className="py-1.5 text-[var(--text-muted)]">
                          {LEDGER_KIND_LABELS[entry.kind]}
                        </td>
                        <td className="py-1.5 text-left font-mono tabular-nums">
                          {entry.delta > 0 ? `+${entry.delta}` : entry.delta}
                        </td>
                        <td className="py-1.5 text-left font-mono tabular-nums text-[var(--text-secondary)]">
                          {entry.balanceAfter}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
