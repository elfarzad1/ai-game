import { useState } from 'react';
import { Eye, EyeOff, Play, CheckCircle2, AlertTriangle, XCircle, Wand2, Pencil } from 'lucide-react';
import { generateAuditReport, reconstructStateAtEventIndex } from '../engine/audit';
import { runScenarioSimulation, validateScenario } from '../engine/validator';
import type {
  GameSession,
  ScenarioBlueprint,
  SimulationReport,
  ValidationReport,
} from '../engine/types';

interface GameMasterPanelProps {
  session: GameSession;
  activeScenario: ScenarioBlueprint;
  onActivateHiddenActor: (actorId: string) => void;
  onOpenNewScenarioStudio: () => void;
  onEditActiveScenarioInStudio: (scenario: ScenarioBlueprint) => void;
  onToggleHotSeatDebug?: (enabled: boolean) => void;
  onSwitchFaction?: (factionId: string) => void;
}

export function GameMasterPanel({
  session,
  activeScenario,
  onActivateHiddenActor,
  onOpenNewScenarioStudio,
  onEditActiveScenarioInStudio,
  onToggleHotSeatDebug,
  onSwitchFaction,
}: GameMasterPanelProps) {
  const [revealCanon, setRevealCanon] = useState(false);
  const [validation, setValidation] = useState<ValidationReport | null>(null);
  const [simulation, setSimulation] = useState<SimulationReport | null>(null);
  const [replayIndex, setReplayIndex] = useState<number>(
    Math.max(0, session.eventLog.length - 1)
  );

  const audit = generateAuditReport(session);
  const replay = reconstructStateAtEventIndex(
    session,
    Math.min(replayIndex, Math.max(0, session.eventLog.length - 1))
  );
  const hiddenActors = session.actors.filter((a) => a.isHidden);

  const handleRunValidator = () => {
    setValidation(validateScenario(activeScenario));
  };

  const handleRunSimulation = () => {
    setSimulation(runScenarioSimulation(activeScenario));
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Audit Overview */}
      <section className="tone-surface p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2 pb-3 mb-4 border-b border-[var(--border-hairline)]">
          <h2 className="tone-heading text-2xl font-bold text-[var(--text-primary)]">
            میز مدیر بازی، اعتبارسنجی و بازپخش
          </h2>
          <span className="text-xs text-[var(--text-muted)]">
            کلیدهای حقیقت مرجع (Canon) فقط با تأیید صریح شما آشکار می‌شوند
          </span>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-center">
          <div className="tone-subtle p-3">
            <div className="font-mono tabular-nums text-xl font-semibold text-[var(--text-primary)]">
              {audit.totalEvents}
            </div>
            <div className="text-xs text-[var(--text-muted)] mt-0.5">کل رویدادهای تغییرناپذیر</div>
          </div>
          <div className="tone-subtle p-3">
            <div className="font-mono tabular-nums text-xl font-semibold text-[var(--text-primary)]">
              {audit.ledgerEntries}
            </div>
            <div className="text-xs text-[var(--text-muted)] mt-0.5">سند دفتر کل منابع</div>
          </div>
          <div className="tone-subtle p-3">
            <div className="font-mono tabular-nums text-xl font-semibold text-[var(--text-primary)]">
              {audit.rejectedCount}
            </div>
            <div className="text-xs text-[var(--text-muted)] mt-0.5">دستور متوقف یا ردشده</div>
          </div>
          <div className="tone-subtle p-3">
            <div className="font-mono tabular-nums text-xl font-semibold text-[var(--text-primary)]">
              {audit.hiddenActorsActivated}/{hiddenActors.length}
            </div>
            <div className="text-xs text-[var(--text-muted)] mt-0.5">شخصیت پنهان فعال‌شده</div>
          </div>
        </div>
      </section>

      {/* Time-Travel Replay Scrubber */}
      <section className="tone-surface p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="tone-heading text-xl font-bold text-[var(--text-primary)]">
            بازپخش لحظه‌ای تاریخچه (Audit & Replay)
          </h3>
          <span className="text-xs font-mono tabular-nums text-[var(--text-muted)]">
            رویداد {Math.min(replayIndex + 1, session.eventLog.length)} از {session.eventLog.length}
          </span>
        </div>

        <label htmlFor="replay-slider" className="sr-only">
          انتخاب نقطه بازپخش تاریخچه
        </label>
        <input
          id="replay-slider"
          type="range"
          min={0}
          max={Math.max(0, session.eventLog.length - 1)}
          value={Math.min(replayIndex, Math.max(0, session.eventLog.length - 1))}
          onChange={(e) => setReplayIndex(Number(e.target.value))}
          className="w-full accent-[var(--accent)] cursor-pointer"
        />

        {replay && (
          <div className="tone-subtle p-4 flex flex-col gap-2 text-xs">
            <div className="flex flex-wrap items-baseline justify-between gap-2 text-[var(--text-muted)]">
              <span>
                نوبت <span className="tabular-nums">{replay.snapshot.turn}</span> · دقیقه{' '}
                <span className="tabular-nums">{replay.snapshot.gameTimeMinutes}</span> · فصل{' '}
                <span className="tabular-nums">{replay.snapshot.chapter}</span>
              </span>
              <span className="font-mono">{replay.event.id}</span>
            </div>
            <p className="text-sm text-[var(--text-primary)] leading-6">
              {replay.event.narrativeText}
            </p>
            <div className="pt-2 border-t border-[var(--border-hairline)] flex flex-wrap gap-x-4 gap-y-1 font-mono tabular-nums text-[var(--text-secondary)]">
              {Object.entries(replay.snapshot.resourceBalances)
                .slice(0, 5)
                .map(([rid, val]) => (
                  <span key={rid}>
                    {session.resources.find((r) => r.id === rid)?.name ?? rid}: {val}
                  </span>
                ))}
            </div>
          </div>
        )}
      </section>

      {/* Validator & Simulator */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="tone-surface p-5 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="tone-heading text-xl font-bold text-[var(--text-primary)]">
              اعتبارسنج سناریو (۱۰ آزمون)
            </h3>
            <button
              type="button"
              onClick={handleRunValidator}
              className="px-3.5 py-2 text-xs font-semibold bg-[var(--accent)] text-[var(--accent-ink)] rounded-md cursor-pointer whitespace-nowrap"
            >
              اجرای اعتبارسنجی
            </button>
          </div>

          {validation ? (
            <div className="flex flex-col gap-2">
              <div className="text-xs text-[var(--text-secondary)]">
                وضعیت: {validation.valid ? 'معتبر برای انتشار' : 'دارای خطای ساختاری'} · امتیاز:{' '}
                <span className="font-mono tabular-nums">{validation.score}%</span>
              </div>
              <ul className="flex flex-col gap-1.5 max-h-64 overflow-y-auto">
                {validation.issues.map((item) => (
                  <li key={item.code} className="tone-subtle p-2.5 text-xs flex items-start gap-2">
                    {item.severity === 'pass' ? (
                      <CheckCircle2 size={14} className="text-[var(--positive)] shrink-0 mt-0.5" />
                    ) : item.severity === 'warn' ? (
                      <AlertTriangle size={14} className="text-[var(--warning)] shrink-0 mt-0.5" />
                    ) : (
                      <XCircle size={14} className="text-[var(--danger)] shrink-0 mt-0.5" />
                    )}
                    <div>
                      <strong className="text-[var(--text-primary)] font-medium">
                        {item.check}:
                      </strong>{' '}
                      <span className="text-[var(--text-secondary)]">{item.message}</span>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="text-xs text-[var(--text-muted)] leading-6">
              بررسی حلقه‌های وابستگی، منابع، زمان، قابلیت کشف سرنخ‌ها، انگیزه شخصیت‌ها و عدم نشت محرمانه‌ها.
            </p>
          )}
        </section>

        <section className="tone-surface p-5 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="tone-heading text-xl font-bold text-[var(--text-primary)]">
              شبیه‌ساز خودکار (۳ عامل آزمایشی)
            </h3>
            <button
              type="button"
              onClick={handleRunSimulation}
              className="px-3.5 py-2 text-xs font-semibold bg-[var(--accent)] text-[var(--accent-ink)] rounded-md flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Play size={13} />
              <span>اجرای شبیه‌سازی</span>
            </button>
          </div>

          {simulation ? (
            <div className="flex flex-col gap-3">
              <p className="text-xs text-[var(--text-secondary)] leading-6">
                {simulation.summary}
              </p>
              <div className="flex flex-col gap-2">
                {simulation.runs.map((run) => (
                  <div key={run.botArchetype} className="tone-subtle p-3 text-xs">
                    <div className="flex items-baseline justify-between gap-2 font-medium text-[var(--text-primary)]">
                      <span>{run.botLabel}</span>
                      <span className="tabular-nums">
                        {run.turnsTaken} نوبت · منابع {run.resourcesRemainingPercent}%
                      </span>
                    </div>
                    <p className="text-[var(--text-muted)] mt-1">
                      نتیجه: {run.endingTitle} · مأموریت: {run.tasksCompleted}/{run.totalTasks} ·
                      سرنخ: {run.cluesFound} · ردشده: {run.blockedActions} · نوبت حریف AI:{' '}
                      {run.opponentTurnsTaken}
                      {run.delayedActionsExecuted > 0
                        ? ` · معوق اجراشده: ${run.delayedActionsExecuted}`
                        : ''}
                    </p>
                    <p className="text-[var(--text-secondary)] mt-0.5">{run.fairnessNote}</p>
                    {run.actionTrace.length > 0 && (
                      <details className="mt-2">
                        <summary className="cursor-pointer text-[var(--text-muted)] hover:text-[var(--text-primary)]">
                          مشاهده مسیر واقعی اجراشده ({run.actionTrace.length} گام)
                        </summary>
                        <ol className="mt-1.5 pr-4 list-decimal text-[11px] leading-5 text-[var(--text-secondary)]">
                          {run.actionTrace.map((line, i) => (
                            <li key={i}>{line}</li>
                          ))}
                        </ol>
                      </details>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <p className="text-xs text-[var(--text-muted)] leading-6">
              سناریو را به‌صورت واقعی با ۳ عامل مستقل (محتاط، متعادل، پرریسک) از آغاز تا پایان روی موتور اصلی بازی و حریف AI اجرا می‌کند.
            </p>
          )}
        </section>
      </div>

      {/* Spoiler-Gated Canon & Hidden Characters */}
      <section className="tone-surface p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="tone-heading text-xl font-bold text-[var(--text-primary)]">
            حقیقت مرجع (Canon) و شخصیت‌های پنهان
          </h3>
          <button
            type="button"
            onClick={() => setRevealCanon((prev) => !prev)}
            className="px-3.5 py-2 text-xs font-medium tone-subtle hover:border-[var(--border-strong)] flex items-center gap-1.5 cursor-pointer"
          >
            {revealCanon ? <EyeOff size={14} /> : <Eye size={14} />}
            <span>{revealCanon ? 'مخفی کردن اسپویلرها' : 'آشکارسازی فقط برای مدیر بازی'}</span>
          </button>
        </div>

        {revealCanon ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="flex flex-col gap-2">
              {session.canon.map((fact) => (
                <div key={fact.id} className="tone-subtle p-3 text-xs leading-6">
                  <strong className="text-[var(--text-primary)]">{fact.title}:</strong>{' '}
                  <span className="text-[var(--text-secondary)]">{fact.truth}</span>
                </div>
              ))}
            </div>
            <div className="flex flex-col gap-2">
              {hiddenActors.map((ha) => (
                <div key={ha.id} className="tone-subtle p-3 text-xs flex items-center justify-between gap-2">
                  <div>
                    <strong className="text-[var(--text-primary)]">{ha.name}</strong> ({ha.roleTitle})
                    <p className="text-[var(--text-muted)] mt-0.5">
                      شرط فعال‌سازی: {ha.activationTrigger?.conditionLabel}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={ha.active}
                    onClick={() => onActivateHiddenActor(ha.id)}
                    className="px-2.5 py-1.5 rounded tone-surface text-xs disabled:opacity-45 cursor-pointer whitespace-nowrap"
                  >
                    {ha.active ? 'فعال است' : 'فعال‌سازی دستی'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <p className="text-xs text-[var(--text-muted)]">
            برای حفظ لذت کشف داستان، حقیقت مرجع Canon پنهان است. فقط در صورت نیاز به مدیریت یا تست سناریو آن را باز کنید.
          </p>
        )}

        {session.factions.length > 1 && onToggleHotSeatDebug && (
          <div className="pt-3 border-t border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-[var(--text-secondary)]">
              حالت آزمایش ایزوله‌سازی دانایی (Hot-seat): برای دیدن دیدگاه جناح مقابل به‌صورت دستی.
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onToggleHotSeatDebug(session.gameMode !== 'hot_seat_debug')}
                className="px-3 py-1.5 tone-subtle hover:border-[var(--border-strong)] cursor-pointer"
              >
                {session.gameMode === 'hot_seat_debug'
                  ? 'بازگشت به تک‌نفره استاندارد'
                  : 'فعال‌سازی Hot-seat آزمایشی'}
              </button>
              {session.gameMode === 'hot_seat_debug' &&
                onSwitchFaction &&
                session.factions.map((fac) => (
                  <button
                    key={fac.id}
                    type="button"
                    onClick={() => onSwitchFaction(fac.id)}
                    className={`px-2.5 py-1.5 rounded border cursor-pointer ${
                      fac.id === session.activeFactionId
                        ? 'border-[var(--border-strong)] text-[var(--text-primary)]'
                        : 'border-[var(--border-hairline)] text-[var(--text-muted)]'
                    }`}
                  >
                    {fac.name}
                  </button>
                ))}
            </div>
          </div>
        )}
      </section>

      {/* Scenario Co-Creation Studio Launcher */}
      <section className="tone-surface p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="tone-heading text-xl font-bold text-[var(--text-primary)]">
            استودیوی طراحی، بارگذاری و ویرایش سناریو
          </h3>
          <p className="text-xs text-[var(--text-muted)] mt-1">
            ساخت سناریوی تازه با هم‌افزایی هوش مصنوعی (تعیین ژانر، سال، خط روند، حقیقت پنهان، کاراکترها و ماتریس دانایی) یا ویرایش و تست این سناریو.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => onEditActiveScenarioInStudio(activeScenario)}
            className="px-4 py-2 text-xs font-medium tone-elevated hover:border-[var(--border-strong)] rounded-md flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Pencil size={14} />
            <span>ویرایش این سناریو در استودیو</span>
          </button>
          <button
            type="button"
            onClick={onOpenNewScenarioStudio}
            className="px-4 py-2 text-xs font-semibold bg-[var(--accent)] text-[var(--accent-ink)] rounded-md flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Wand2 size={14} />
            <span>ساخت یا بارگذاری سناریوی جدید</span>
          </button>
        </div>
      </section>
    </div>
  );
}
