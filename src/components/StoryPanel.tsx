import { useState, useEffect, useMemo, useRef } from 'react';
import {
  Send,
  ChevronDown,
  ChevronUp,
  AlertCircle,
  Users,
  Terminal,
  FileText,
  ListChecks,
  Gauge,
  CheckCircle2,
  Hourglass,
  Ban,
} from 'lucide-react';
import {
  getVisibleActorsForPlayer,
  getVisibleEventsForPlayer,
  getVisibleTasksForFaction,
} from '../engine/knowledge';
import { parseActionCommand } from '../engine/actionResolver';
import { buildRuleBasedActionPlan } from '../engine/actionPlanner';
import { extractProhibitions } from '../engine/constraintGate';
import { detectReadOnlyQueryKind } from '../engine/readOnlyQueries';
import {
  buildActionPreview,
  getActiveAssignedCrewCount,
  shouldRequireActionPreview,
} from '../engine/processEngine';
import { getAvailableAmount } from '../engine/resources';
import { TONE_META } from '../engine/tone';
import type {
  ActionPreviewReport,
  CommandExecutionMode,
  CommandExecutionRecord,
  GameEvent,
  GameSession,
  InterpretedStepOutcome,
  TurnDecisionTrace,
  VisibilityScope,
} from '../engine/types';
import { buildTurnTimelineGroups } from '../utils/storyTimeline';
import { CharacterRosterBox } from './CharacterRosterBox';
import { LiveMissionBoard } from './LiveMissionBoard';
import { StoryHelperDrawer, type HelperDrawerTab } from './StoryHelperDrawer';

interface StoryPanelProps {
  session: GameSession;
  onSubmitAction: (params: {
    rawCommand: string;
    targetId?: string;
    targetLocationId?: string;
    visibility: VisibilityScope;
  }) => Promise<void>;
  onSwitchFaction: (factionId: string) => void;
  onGoToAdvisor: () => void;
  onGoToAI: () => void;
  onOpenCharacterRef: () => void;
  onSelectCharacter: (actorId: string) => void;
  onAcknowledgeDirective: (directiveId: string) => void;
  isSubmitting: boolean;
  aiError?: string;
  onDismissAiError: () => void;
  onSwitchToRuleEngine: () => void;
  activeDefaultProvider: string;
  readOnlyEntries?: GameEvent[];
}

const EVENT_TYPE_LABELS: Partial<Record<GameEvent['eventType'], string>> = {
  OPPONENT_ACTION: 'تحرک حریف AI',
  NPC_ACTION: 'واکنش شخصیت مستقل',
  DELAYED_ACTION: 'اجرای اقدام معوق',
  COMMAND_COMPLETED: 'تکمیل عملیات چندنوبته',
  DIRECTIVE_UPDATE: 'یافته جدید · مأموریت',
  HIDDEN_ACTOR_ACTIVATED: 'ورود شخصیت تازه',
  BETRAYAL: 'خیانت',
  AFTERMATH_EVENT: 'پیامد تأخیری',
  SCHEDULED_EVENT: 'رویداد زمان‌محور',
};

const STATUS_LABELS: Record<GameEvent['resultStatus'], string> = {
  SUCCESS: 'موفق',
  PARTIAL_SUCCESS: 'موفق جزئی',
  FAILURE: 'ناموفق',
  BLOCKED: 'متوقف توسط قوانین',
  DELAYED: 'معوق در صف',
  NEEDS_CLARIFICATION: 'نیاز به شفاف‌سازی',
  NEEDS_APPROVAL: 'نیازمند مجوز',
};

const VISIBILITY_LABELS: Record<VisibilityScope, string> = {
  ACTOR_ONLY: 'فقط خودم',
  TEAM_ONLY: 'تیمی',
  TARGETED: 'هدفمند',
  PUBLIC: 'عمومی',
  GM_ONLY: 'مدیر بازی',
};

const CMD_STATUS_META: Record<
  CommandExecutionRecord['status'],
  { label: string; toneClass: string }
> = {
  IN_PROGRESS: { label: 'در حال اجرا', toneClass: 'text-[var(--warning)]' },
  COMPLETED: { label: 'تکمیل‌شده', toneClass: 'text-[var(--positive)]' },
  BLOCKED: { label: 'متوقف‌شده', toneClass: 'text-[var(--danger)]' },
  NEEDS_APPROVAL: { label: 'نیازمند مجوز', toneClass: 'text-[var(--warning)]' },
  DELAYED: { label: 'در صف زمان‌بندی', toneClass: 'text-[var(--warning)]' },
};

const MODE_LABELS_FA: Record<CommandExecutionMode, string> = {
  READ_ONLY: 'گزارش فقط‌خواندنی',
  OBSERVE_EXTERNAL: 'مشاهده بیرونی',
  DIALOGUE: 'گفت‌وگو',
  ACTION: 'تک‌اقدام',
  COMPOUND: 'چندبخشی',
  CLARIFICATION_REQUIRED: 'نیازمند شفاف‌سازی',
};

const PARSER_LABELS_FA: Record<TurnDecisionTrace['parserSource'], string> = {
  ai_plan: 'برنامه هوشمند (AI)',
  rule_engine: 'موتور قواعد',
  rule_engine_fallback: 'بازگشت به قواعد',
};

const STEP_OUTCOME_META: Record<
  InterpretedStepOutcome['status'],
  { label: string; toneClass: string }
> = {
  COMPLETED: { label: 'اجراشده', toneClass: 'text-[var(--positive)]' },
  IN_PROGRESS: { label: 'در حال انجام', toneClass: 'text-[var(--warning)]' },
  VETOED: { label: 'وتوشده', toneClass: 'text-[var(--warning)]' },
  BLOCKED: { label: 'مسدود', toneClass: 'text-[var(--danger)]' },
  UNPARSED: { label: 'تفسیرنشده', toneClass: 'text-[var(--warning)]' },
};

function CommandBreakdownBox({
  trace,
  actors,
}: {
  trace?: TurnDecisionTrace;
  actors: GameSession['actors'];
}) {
  if (!trace) return null;
  const modeLabel = MODE_LABELS_FA[trace.detectedMode] ?? trace.detectedMode;
  const parserLabel = PARSER_LABELS_FA[trace.parserSource] ?? trace.parserSource;
  const prohibitions = trace.prohibitionLabels?.length
    ? trace.prohibitionLabels
    : trace.extractedProhibitions;
  const softConstraints = trace.softConstraints ?? [];
  const stepOutcomes = trace.stepOutcomes ?? [];
  const mutatedActorNames = trace.mutatedActorIds
    .map((id) => actors.find((a) => a.id === id)?.name ?? id)
    .slice(0, 4);
  const zeroWorldMutation =
    trace.timeDeltaMinutes === 0 &&
    trace.resourceDeltaCount === 0 &&
    trace.mutatedActorIds.length === 0;

  return (
    <div
      data-testid="command-interpretation-breakdown"
      className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/70 p-2.5 flex flex-col gap-2 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px]">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[var(--text-secondary)]">
          <span className="font-semibold text-[var(--text-primary)]">
            برداشت موتور: <span className="text-[var(--accent)]">{modeLabel}</span>
          </span>
          <span>· مفسر: {parserLabel}</span>
          <span className="font-mono text-[var(--text-muted)]" dir="ltr">
            {trace.modelLabel}
          </span>
        </div>
        <span className="tabular-nums text-[11px] text-[var(--text-muted)]">
          {zeroWorldMutation
            ? 'بدون تغییر جهان'
            : [
                trace.timeDeltaMinutes > 0 ? `+${trace.timeDeltaMinutes}د` : null,
                trace.resourceDeltaCount > 0 ? `${trace.resourceDeltaCount} تغییر منبع` : null,
                mutatedActorNames.length > 0 ? `اثر روی: ${mutatedActorNames.join('، ')}` : null,
              ]
                .filter(Boolean)
                .join(' · ')}
        </span>
      </div>

      {(trace.primaryObjective || trace.dialogueUtterance) && (
        <div className="text-[11.5px] leading-5 text-[var(--text-secondary)] flex flex-col gap-0.5">
          {trace.primaryObjective && (
            <p>
              <strong className="text-[var(--text-primary)] font-medium">هدف تشخیص‌داده‌شده: </strong>
              {trace.primaryObjective}
            </p>
          )}
          {trace.dialogueUtterance && (
            <p>
              <strong className="text-[var(--text-primary)] font-medium">پیام مستقیم گفت‌وگو: </strong>
              «{trace.dialogueUtterance}»
            </p>
          )}
        </div>
      )}

      {(prohibitions.length > 0 || softConstraints.length > 0) && (
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[var(--text-secondary)]">
          {prohibitions.length > 0 && (
            <span>
              <strong className="text-[var(--warning)] font-medium">قیود منفی: </strong>
              {prohibitions.join('، ')}
            </span>
          )}
          {softConstraints.length > 0 && (
            <span>
              <strong className="text-[var(--text-primary)] font-medium">قیود نرم: </strong>
              {softConstraints.join(' · ')}
            </span>
          )}
        </div>
      )}

      {trace.aiFallbackReason && (
        <p className="text-[11px] text-[var(--warning)]">
          علت بازگشت به موتور داخلی: {trace.aiFallbackReason}
        </p>
      )}

      {stepOutcomes.length > 0 && (
        <div className="pt-1.5 border-t border-[var(--border-hairline)] flex flex-col gap-1.5">
          <span className="text-[11px] font-medium text-[var(--text-muted)]">
            تسک‌های شناسایی‌شده و نتیجه هر بخش ({stepOutcomes.length})
          </span>
          <ol className="flex flex-col gap-1.5">
            {stepOutcomes.map((step, idx) => {
              const meta = STEP_OUTCOME_META[step.status];
              return (
                <li
                  key={step.id}
                  data-testid="interpreted-step-outcome"
                  className="text-[11.5px] leading-5 flex flex-col gap-0.5 pr-2 border-r-2 border-r-[var(--border-strong)]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[var(--text-primary)] font-medium">
                      <span className="font-mono tabular-nums text-[var(--text-muted)] ml-1">
                        {idx + 1}.
                      </span>
                      {step.label}
                      {step.targetLabel && (
                        <span className="text-[var(--text-muted)] font-normal">
                          {' '}· هدف: {step.targetLabel}
                        </span>
                      )}
                      {step.channelLabel && (
                        <span className="text-[var(--text-muted)] font-normal">
                          {' '}· روش: {step.channelLabel}
                        </span>
                      )}
                    </span>
                    <span className={`text-[11px] font-semibold ${meta.toneClass}`}>
                      {meta.label}
                      {step.vetoRule ? ` (${step.vetoRule})` : ''}
                    </span>
                  </div>
                  <p className="text-[var(--text-secondary)]">{step.resultSummary}</p>
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </div>
  );
}

export function StoryPanel({
  session,
  onSubmitAction,
  onSwitchFaction,
  onGoToAdvisor,
  onGoToAI,
  onOpenCharacterRef,
  onSelectCharacter,
  onAcknowledgeDirective,
  isSubmitting,
  aiError,
  onDismissAiError,
  onSwitchToRuleEngine,
  activeDefaultProvider,
  readOnlyEntries = [],
}: StoryPanelProps) {
  const [command, setCommand] = useState('');
  const [targetId, setTargetId] = useState('');
  const [targetLocationId, setTargetLocationId] = useState('');
  const [visibility, setVisibility] = useState<VisibilityScope>('TEAM_ONLY');
  const [expandedEventId, setExpandedEventId] = useState<string | null>(null);
  const [helperOpen, setHelperOpen] = useState(false);
  const [helperTab, setHelperTab] = useState<HelperDrawerTab>('summary');
  const [mobileSideTab, setMobileSideTab] = useState<'none' | 'missions' | 'characters'>('none');
  const [pendingPreview, setPendingPreview] = useState<ActionPreviewReport | null>(null);
  const mobileDrawerRef = useRef<HTMLDivElement | null>(null);
  const timelineEndRef = useRef<HTMLDivElement | null>(null);
  const prevTurnRef = useRef(session.turn);

  const activeActor =
    session.actors.find((a) => a.id === session.activeActorId) ?? session.actors[0];
  const activeFaction =
    session.factions.find((f) => f.id === session.activeFactionId) ?? session.factions[0];
  const visibleEvents = getVisibleEventsForPlayer(
    session,
    activeActor.id,
    activeFaction.id
  );
  const visibleActors = getVisibleActorsForPlayer(session);
  const visibleTasks = getVisibleTasksForFaction(
    session,
    activeFaction.id,
    activeActor.id
  );
  const myResources = session.resources.filter((r) => r.ownerId === activeFaction.id);
  const currentLocation = session.locations.find((l) => l.id === activeActor.locationId);
  const primaryAdvisor = session.advisors.find((a) => a.factionId === activeFaction.id);
  const commandHistory = session.commandHistory ?? [];
  const summaryLog = session.summaryLog ?? [];
  const remainingMinutes = Math.max(0, session.totalTimeMinutes - session.gameTimeMinutes);

  const inProgressCmds = commandHistory.filter((c) => c.status === 'IN_PROGRESS');
  const activeProcesses = (session.activeProcesses ?? []).filter(
    (p) =>
      p.factionId === activeFaction.id &&
      (p.status === 'IN_PROGRESS' ||
        p.status === 'PARTIAL_RESULT' ||
        p.status === 'WAITING_FOR_MINIMUM_TIME' ||
        p.status === 'WAITING_FOR_CAPACITY' ||
        p.status === 'WAITING_FOR_RESOURCES')
  );
  const assignedCrewTotal = getActiveAssignedCrewCount(session, activeFaction.id);
  const manpowerRes = myResources.find((r) => r.category === 'human');
  const freeManpower = manpowerRes
    ? Math.max(0, getAvailableAmount(manpowerRes) - assignedCrewTotal)
    : undefined;

  const timelineGroups = useMemo(
    () => buildTurnTimelineGroups(visibleEvents, commandHistory, readOnlyEntries),
    [visibleEvents, commandHistory, readOnlyEntries]
  );

  // Scroll the newly appended turn result into clear view whenever turn advances or entries append
  useEffect(() => {
    if (
      session.turn !== prevTurnRef.current ||
      commandHistory.length > 0 ||
      readOnlyEntries.length > 0
    ) {
      prevTurnRef.current = session.turn;
      timelineEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [session.turn, commandHistory.length, readOnlyEntries.length]);

  const openHelper = (tab: HelperDrawerTab) => {
    setHelperTab(tab);
    setHelperOpen(true);
  };

  const commitCommand = async (rawText: string, overrideTargetId?: string, overrideTargetLocId?: string, overrideVis?: VisibilityScope) => {
    setPendingPreview(null);
    setCommand('');
    await onSubmitAction({
      rawCommand: rawText,
      targetId: overrideTargetId,
      targetLocationId: overrideTargetLocId,
      visibility: overrideVis ?? visibility,
    });
  };

  const handleSend = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!command.trim() || isSubmitting) return;
    const text = command.trim();
    const readOnlyKind = detectReadOnlyQueryKind(
      text,
      extractProhibitions(text, session).prohibitions
    );
    if (readOnlyKind !== null) {
      await commitCommand(text, targetId || undefined, targetLocationId || undefined, visibility);
      return;
    }
    const parsed = parseActionCommand(text, session, activeActor.id);
    const plan = buildRuleBasedActionPlan(text, session, activeActor.id);
    const targetLocObj = (targetLocationId || parsed.targetLocationId)
      ? session.locations.find((l) => l.id === (targetLocationId || parsed.targetLocationId))
      : undefined;
    const preview = buildActionPreview(session, activeActor, parsed.intent, text, {
      targetId: targetId || parsed.targetActorId,
      targetLocation: targetLocObj,
      requestedManpower: parsed.requestedManpower,
      visibility,
      plan,
    });

    // Selective Preview: confirm ONLY heavy, multi-step, or resource/manpower-allocating commands
    if (shouldRequireActionPreview(preview)) {
      setPendingPreview(preview);
      return;
    }

    await commitCommand(text, targetId || undefined, targetLocationId || undefined, visibility);
  };

  const playerCommandIndexById = useMemo(() => {
    const map = new Map<string, number>();
    commandHistory.forEach((cmd, idx) => {
      map.set(cmd.id, idx + 1);
    });
    return map;
  }, [commandHistory]);

  const directives = session.directives ?? [];
  const newFindingCount = directives.filter((d) => d.hasNewUpdate).length;

  return (
    <div className="max-w-[1360px] w-full mx-auto flex flex-col gap-4">
      {/* 1. COMPACT TOP BAR: Case Context + Separate Helper Triggers */}
      <section
        aria-label="وضعیت پرونده و ابزارهای کمکی"
        className="detective-desk-surface px-4 py-3 flex flex-wrap items-center justify-between gap-3"
      >
        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-xs">
          <span className="dossier-stamp px-2.5 py-0.5 rounded tabular-nums font-semibold">
            فصل {session.chapter} · نوبت {session.turn}
          </span>
          <span className="tabular-nums text-[var(--text-primary)] font-medium">
            {session.currentClockTime ? `ساعت ${session.currentClockTime} · ` : ''}
            {remainingMinutes} دقیقه مانده
          </span>
          <span className="text-[var(--text-secondary)]">
            سال <span className="tabular-nums">{session.storyYear ?? 2026}</span> ·{' '}
            <span className="text-[var(--text-primary)] font-medium">
              {activeActor.name}
            </span>{' '}
            ({currentLocation?.name ?? 'نامشخص'})
          </span>
          {manpowerRes && freeManpower !== undefined && (
            <span className="text-[var(--text-muted)] tabular-nums">
              {manpowerRes.name}: {freeManpower}/{manpowerRes.maxCapacity}
              {assignedCrewTotal > 0 ? ` (${assignedCrewTotal} در عملیات)` : ''}
            </span>
          )}
        </div>

        {/* Separated Helper Panel Triggers (Outside Main Timeline) */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => openHelper('summary')}
            className="px-3 py-1.5 text-xs font-medium tone-elevated hover:border-[var(--accent)] text-[var(--text-primary)] flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
          >
            <FileText size={13} className="text-[var(--accent)]" />
            <span>خلاصه روند ({summaryLog.length})</span>
          </button>

          <button
            type="button"
            onClick={() => openHelper('tasks')}
            className="px-3 py-1.5 text-xs font-medium tone-elevated hover:border-[var(--accent)] text-[var(--text-primary)] flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
          >
            <ListChecks size={13} className="text-[var(--accent)]" />
            <span>
              مأموریت و صف ({visibleTasks.length + inProgressCmds.length})
            </span>
          </button>

          <button
            type="button"
            onClick={() => openHelper('world')}
            className="px-3 py-1.5 text-xs font-medium tone-elevated hover:border-[var(--accent)] text-[var(--text-primary)] flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
          >
            <Gauge size={13} className="text-[var(--accent)]" />
            <span>ظرفیت‌ها و صحنه</span>
          </button>

          <button
            type="button"
            onClick={onOpenCharacterRef}
            className="px-3 py-1.5 text-xs font-medium tone-elevated hover:border-[var(--accent)] text-[var(--text-primary)] flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
          >
            <Users size={13} className="text-[var(--accent)]" />
            <span>شخصیت‌ها ({visibleActors.length})</span>
          </button>

          <button
            type="button"
            onClick={onGoToAI}
            className="px-2.5 py-1.5 text-xs tone-subtle text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer whitespace-nowrap"
          >
            {activeDefaultProvider}
          </button>
        </div>
      </section>

      {aiError && (
        <div
          role="alert"
          className="tone-surface p-4 border-[var(--danger)] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2.5 text-sm text-[var(--text-primary)]">
            <AlertCircle size={18} className="text-[var(--danger)] shrink-0 mt-0.5" />
            <span>{aiError}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onSwitchToRuleEngine}
              className="px-3 py-1.5 text-xs font-medium bg-[var(--accent)] text-[var(--accent-ink)] rounded-md cursor-pointer whitespace-nowrap"
            >
              سوئیچ به موتور قوانین داخلی
            </button>
            <button
              type="button"
              onClick={onDismissAiError}
              className="px-2.5 py-1.5 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              بستن
            </button>
          </div>
        </div>
      )}

      {/* Mobile Quick Toggles for Live Missions & Character Roster */}
      <div ref={mobileDrawerRef} className="flex lg:hidden items-center gap-2 scroll-mt-4">
        <button
          type="button"
          onClick={() =>
            setMobileSideTab((t) => {
              const next = t === 'missions' ? 'none' : 'missions';
              if (next !== 'none') {
                setTimeout(() => {
                  mobileDrawerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }, 40);
              }
              return next;
            })
          }
          className={`flex-1 py-2 px-3 text-xs font-semibold rounded-md border cursor-pointer ${
            mobileSideTab === 'missions'
              ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]'
              : 'tone-elevated text-[var(--text-primary)] border-[var(--border-hairline)]'
          }`}
        >
          مأموریت‌های زنده ({directives.length}){newFindingCount > 0 ? ` · ${newFindingCount} جدید` : ''}
        </button>
        <button
          type="button"
          onClick={() =>
            setMobileSideTab((t) => {
              const next = t === 'characters' ? 'none' : 'characters';
              if (next !== 'none') {
                setTimeout(() => {
                  mobileDrawerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }, 40);
              }
              return next;
            })
          }
          className={`flex-1 py-2 px-3 text-xs font-semibold rounded-md border cursor-pointer ${
            mobileSideTab === 'characters'
              ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]'
              : 'tone-elevated text-[var(--text-primary)] border-[var(--border-hairline)]'
          }`}
        >
          اسامی شخصیت‌ها ({visibleActors.length})
        </button>
      </div>

      {mobileSideTab === 'missions' && (
        <div className="lg:hidden">
          <LiveMissionBoard
            directives={directives}
            onAcknowledgeDirective={onAcknowledgeDirective}
          />
        </div>
      )}
      {mobileSideTab === 'characters' && (
        <div className="lg:hidden">
          <CharacterRosterBox
            session={session}
            visibleActors={visibleActors}
            activeActorId={activeActor.id}
            onSelectCharacter={onSelectCharacter}
          />
        </div>
      )}

      {/* 2. SPLIT DETECTIVE ROOM WORKSPACE */}
      <div className="flex flex-col lg:flex-row items-start gap-4">
        {/* Main Column: Chronological Stream + Bottom Composer */}
        <div className="flex-1 min-w-0 w-full flex flex-col gap-4">
          <section
            aria-label="روند دستورات و نتایج بازی"
            className="tone-surface p-4 sm:p-5 flex flex-col gap-4"
          >
            <header className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--border-hairline)]">
              <div className="flex items-center gap-2">
                <Terminal size={16} className="text-[var(--accent)]" />
                <div>
                  <h2 className="tone-heading text-xl sm:text-2xl font-bold text-[var(--text-primary)]">
                    {session.chapters.find((c) => c.number === session.chapter)?.title ??
                      session.scenarioTitle}
                  </h2>
                  <p className="text-xs text-[var(--text-muted)]">
                    {session.eraLabel ?? session.storyYear} · لحن {TONE_META[session.tone].shortLabel} ·{' '}
                    {currentLocation?.environmentalCondition ?? 'وضعیت عادی'}
                  </p>
                </div>
              </div>

              <span className="text-xs text-[var(--text-muted)] tabular-nums">
                {commandHistory.length} دستور صادرشده · نمایش پیوسته از آغاز تا الان
              </span>
            </header>

            {/* Linear Chronological Feed */}
            <div className="flex flex-col gap-5">
          {timelineGroups.map((group) => (
            <div key={group.turn} className="flex flex-col gap-2.5">
              {/* Clear Turn Separator */}
              <div className="flex items-center gap-3 text-[11px] tabular-nums text-[var(--text-muted)]">
                <span className="px-2 py-0.5 rounded bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[var(--text-primary)] font-semibold">
                  {group.turn === 0 ? 'نوبت ۰ · آغاز پرونده' : `نوبت ${group.turn}`}
                </span>
                <span>دقیقه {group.gameTimeMinutes}</span>
                <div className="flex-1 h-px bg-[var(--border-hairline)]" />
              </div>

              {group.entries.map(({ event: ev, commandRecord, isReadOnlyOrGate }) => {
                const expanded = expandedEventId === ev.id;
                const isBlocked = ev.resultStatus === 'BLOCKED' || ev.resultStatus === 'FAILURE';

                if (isReadOnlyOrGate) {
                  const isGateBlocked =
                    ev.decisionTrace?.detectedMode === 'CLARIFICATION_REQUIRED' ||
                    ev.resultStatus === 'BLOCKED' ||
                    ev.resultStatus === 'NEEDS_CLARIFICATION';
                  return (
                    <article
                      key={ev.id}
                      data-readonly-entry={isGateBlocked ? undefined : 'true'}
                      data-gate-blocked-entry={isGateBlocked ? 'true' : undefined}
                      className={`tone-subtle p-3.5 rounded-md border ${
                        isGateBlocked
                          ? 'border-[var(--warning)]/60 bg-[var(--bg-surface-elevated)]'
                          : 'border-[var(--accent)]/45 bg-[var(--bg-surface-elevated)]'
                      } flex flex-col gap-2.5`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
                        <span className="font-semibold text-[var(--text-primary)]">
                          {ev.decisionTrace?.detectedMode === 'OBSERVE_EXTERNAL'
                            ? 'مشاهده بیرونی'
                            : isGateBlocked
                              ? 'توقف در گیت شفاف‌سازی/محدودیت'
                              : 'گزارش وضعیت'}
                          {' · '}
                          نوبت {ev.turn}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded bg-[var(--bg-canvas)] border font-medium ${
                            isGateBlocked
                              ? 'border-[var(--warning)]/50 text-[var(--warning)]'
                              : 'border-[var(--accent)]/40 text-[var(--accent)]'
                          }`}
                        >
                          {isGateBlocked
                            ? 'بدون تغییر جهان · متوقف شد'
                            : 'فقط‌خواندنی · بدون تغییر جهان'}
                        </span>
                      </div>

                      {ev.rawCommand && (
                        <p className="text-sm font-semibold text-[var(--text-primary)]">
                          &gt; {ev.rawCommand}
                        </p>
                      )}

                      <CommandBreakdownBox trace={ev.decisionTrace} actors={session.actors} />

                      <div className="text-[13.5px] leading-7 text-[var(--text-primary)] whitespace-pre-line">
                        {ev.narrativeText}
                      </div>
                    </article>
                  );
                }

                if (commandRecord) {
                  const cmdNum = playerCommandIndexById.get(commandRecord.id) ?? 1;
                  const statusMeta = CMD_STATUS_META[commandRecord.status];
                  const isPending = commandRecord.status === 'IN_PROGRESS';
                  const displayResult =
                    ev.narrativeText?.trim() || commandRecord.preliminaryResult;

                  return (
                    <article
                      key={ev.id}
                      data-testid="turn-command-result"
                      className={`typewriter-line detective-desk-surface p-4 flex flex-col gap-2.5 border ${
                        isBlocked
                          ? 'border-[var(--danger)]/55'
                          : isPending
                            ? 'border-[var(--border-strong)]'
                            : 'border-[var(--border-hairline)]'
                      }`}
                    >
                      {/* Command Header */}
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono tabular-nums text-[var(--text-muted)]">
                            #{String(cmdNum).padStart(2, '0')}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-[var(--bg-surface-elevated)] text-[var(--text-primary)] border border-[var(--border-hairline)] font-medium">
                            {commandRecord.categoryLabel}
                          </span>
                          <span className="text-[var(--text-muted)]">
                            {commandRecord.locationName} · {VISIBILITY_LABELS[ev.visibility]}
                          </span>
                        </div>

                        <span className={`flex items-center gap-1 font-semibold ${statusMeta.toneClass}`}>
                          {isPending ? (
                            <Hourglass size={13} />
                          ) : isBlocked ? (
                            <Ban size={13} />
                          ) : (
                            <CheckCircle2 size={13} />
                          )}
                          <span>
                            {statusMeta.label}
                            {isPending
                              ? ` · تکمیل تا ${commandRecord.turnsRemaining} نوبت دیگر`
                              : commandRecord.turnsTotal > 1 && commandRecord.status === 'COMPLETED'
                                ? ` (نوبت ${commandRecord.completesAtTurn})`
                                : ''}
                          </span>
                        </span>
                      </div>

                      {/* Exact Command */}
                      <p className="text-sm font-semibold text-[var(--text-primary)]">
                        &gt; {commandRecord.rawCommand}
                      </p>

                      {/* Always-Visible Engine Interpretation & Per-Task Outcomes */}
                      <CommandBreakdownBox trace={ev.decisionTrace} actors={session.actors} />

                      {/* Single Authoritative Result Block (no duplicate narrative paragraphs) */}
                      <div className="tone-subtle p-3 rounded-md flex flex-col gap-2 border-r-2 border-r-[var(--accent)]">
                        <p className="text-[14px] leading-7 text-[var(--text-primary)] whitespace-pre-line">
                          <strong className="text-[var(--accent)] font-semibold">
                            {commandRecord.turnsTotal > 1 ? 'نتیجه اولیه: ' : 'نتیجه دستور: '}
                          </strong>
                          {displayResult}
                        </p>

                        {commandRecord.turnsTotal > 1 && (
                          <p
                            className={`text-xs leading-6 pt-1.5 border-t border-[var(--border-hairline)] ${
                              commandRecord.status === 'COMPLETED'
                                ? 'text-[var(--positive)] font-medium'
                                : 'text-[var(--text-secondary)]'
                            }`}
                          >
                            <strong>نتیجه کامل: </strong>
                            {commandRecord.status === 'COMPLETED' && commandRecord.finalResult
                              ? commandRecord.finalResult
                              : `عملیات در حال انجام است و تا ${commandRecord.turnsRemaining} نوبت دیگر تکمیل می‌شود.`}
                          </p>
                        )}
                      </div>

                      {ev.probability && (
                        <div
                          data-testid="action-probability-badge"
                          className="px-3 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/60 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px]"
                        >
                          <span
                            className={`tabular-nums font-semibold ${
                              ev.probability.band === 'clean_success'
                                ? 'text-[var(--positive)]'
                                : ev.probability.band === 'partial_with_cost'
                                  ? 'text-[var(--warning)]'
                                  : 'text-[var(--danger)]'
                            }`}
                          >
                            احتمال منطقی ({ev.probability.domainLabel}): {ev.probability.score}%
                          </span>
                          {ev.probability.factors.length > 0 && (
                            <span className="text-[var(--text-muted)]">
                              ·{' '}
                              {ev.probability.factors
                                .slice(0, 2)
                                .map(
                                  (f) =>
                                    `${f.label} (${f.delta > 0 ? `+${f.delta}` : f.delta})`
                                )
                                .join('، ')}
                            </span>
                          )}
                        </div>
                      )}

                      {ev.structuredNpcResponse?.scoreFactors &&
                        ev.structuredNpcResponse.scoreFactors.length > 0 && (
                          <div
                            data-testid="npc-score-factors"
                            className="px-3 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/60 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[var(--text-secondary)]"
                          >
                            <span className="font-medium text-[var(--text-primary)]">
                              عوامل ارزیابی واکنش:
                            </span>
                            <span className="tabular-nums">
                              {ev.structuredNpcResponse.scoreFactors
                                .slice(0, 3)
                                .map(
                                  (f) =>
                                    `${f.label} (${f.delta > 0 ? `+${f.delta}` : f.delta})`
                                )
                                .join(' · ')}
                            </span>
                            {ev.structuredNpcResponse.withheldDueToTrust &&
                              ev.structuredNpcResponse.withheldReason && (
                                <span className="text-[var(--warning)]">
                                  · ({ev.structuredNpcResponse.withheldReason})
                                </span>
                              )}
                          </div>
                        )}

                      {/* Consequences & Resource Deltas */}
                      {(ev.consequences.length > 0 || ev.resourceChanges.length > 0) && (
                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--text-secondary)]">
                          {ev.resourceChanges.map((rc, idx) => (
                            <span key={idx} className="tabular-nums">
                              {rc.label}:{' '}
                              <span
                                className={
                                  rc.delta >= 0 ? 'text-[var(--positive)]' : 'text-[var(--warning)]'
                                }
                              >
                                {rc.delta > 0 ? `+${rc.delta}` : rc.delta}
                              </span>
                            </span>
                          ))}
                          {ev.consequences.slice(0, 3).map((c, idx) => (
                            <span key={`c-${idx}`}>· {c}</span>
                          ))}
                        </div>
                      )}

                      {ev.resolutionSteps.length > 0 && (
                        <div>
                          <button
                            type="button"
                            onClick={() => setExpandedEventId(expanded ? null : ev.id)}
                            aria-expanded={expanded}
                            className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] flex items-center gap-1 cursor-pointer"
                          >
                            {expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                            <span>
                              جزئیات چرخه ۱۴ مرحله‌ای موتور ({ev.aiProviderUsed ?? 'rule_engine'})
                            </span>
                          </button>

                          {expanded && (
                            <div className="mt-2 pt-2 border-t border-[var(--border-hairline)] flex flex-col gap-2 text-xs">
                              {ev.decisionTrace && (
                                <div className="p-2 rounded bg-[var(--bg-canvas)]/70 border border-[var(--border-hairline)] flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[var(--text-secondary)]">
                                  <span>
                                    مفسر:{' '}
                                    <strong className="font-mono text-[var(--text-primary)]">
                                      {ev.decisionTrace.parserSource}
                                    </strong>
                                  </span>
                                  <span>
                                    مدل:{' '}
                                    <strong className="font-mono text-[var(--text-primary)]">
                                      {ev.decisionTrace.modelLabel}
                                    </strong>
                                  </span>
                                  <span>
                                    حالت:{' '}
                                    <strong className="font-mono text-[var(--text-primary)]">
                                      {ev.decisionTrace.detectedMode}
                                    </strong>
                                  </span>
                                  <span className="tabular-nums">
                                    تغییر زمان: {ev.decisionTrace.timeDeltaMinutes}د
                                  </span>
                                  <span className="tabular-nums">
                                    تغییر منبع: {ev.decisionTrace.resourceDeltaCount}
                                  </span>
                                  {ev.decisionTrace.extractedProhibitions.length > 0 && (
                                    <span>
                                      قیود: {ev.decisionTrace.extractedProhibitions.join('، ')}
                                    </span>
                                  )}
                                  {ev.decisionTrace.vetoedSteps.length > 0 && (
                                    <span className="text-[var(--warning)]">
                                      وتو: {ev.decisionTrace.vetoedSteps.map((v) => v.rule).join('، ')}
                                    </span>
                                  )}
                                  {ev.decisionTrace.aiFallbackReason && (
                                    <span className="text-[var(--warning)] w-full">
                                      علت بازگشت به موتور داخلی: {ev.decisionTrace.aiFallbackReason}
                                    </span>
                                  )}
                                </div>
                              )}
                              <ol className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                                {ev.resolutionSteps.map((st) => (
                                  <li key={st.step} className="text-[var(--text-secondary)] leading-5">
                                    <span className="font-mono tabular-nums text-[var(--text-muted)]">
                                      {st.step}.
                                    </span>{' '}
                                    <strong className="text-[var(--text-primary)] font-medium">
                                      {st.label}:
                                    </strong>{' '}
                                    {st.detail}
                                  </li>
                                ))}
                              </ol>
                            </div>
                          )}
                        </div>
                      )}
                    </article>
                  );
                }

                // Autonomous reaction, turn-0 intro, or multi-turn completion event in this turn
                const evBadge = EVENT_TYPE_LABELS[ev.eventType] ?? 'رویداد پرونده';
                const linkedDir = ev.linkedDirectiveId
                  ? directives.find((d) => d.id === ev.linkedDirectiveId)
                  : undefined;
                const isCurrentTurnUpdate =
                  ev.turn === session.turn &&
                  (ev.eventType === 'DIRECTIVE_UPDATE' ||
                    ev.eventType === 'COMMAND_COMPLETED' ||
                    ev.eventType === 'AFTERMATH_EVENT');

                return (
                  <article
                    key={ev.id}
                    data-current-turn-update={isCurrentTurnUpdate ? 'true' : 'false'}
                    className={`tone-subtle p-3.5 rounded-md border ${
                      ev.eventType === 'AFTERMATH_EVENT'
                        ? isCurrentTurnUpdate
                          ? 'border-[var(--warning)] bg-[var(--warning)]/10'
                          : 'border-[var(--warning)]/45 bg-[var(--bg-surface-elevated)]'
                        : ev.eventType === 'DIRECTIVE_UPDATE'
                          ? isCurrentTurnUpdate
                            ? 'border-[var(--accent)] bg-[var(--accent)]/10'
                            : 'border-[var(--accent)]/50 bg-[var(--bg-surface-elevated)]'
                          : ev.eventType === 'COMMAND_COMPLETED'
                            ? isCurrentTurnUpdate
                              ? 'border-[var(--positive)] bg-[var(--positive)]/10'
                              : 'border-[var(--positive)]/50'
                            : isBlocked
                              ? 'border-[var(--danger)]/45'
                              : 'border-[var(--border-hairline)]'
                    } flex flex-col gap-1.5`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
                      <span className="font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                        <span>
                          {evBadge} · {ev.actorName}
                        </span>
                        {linkedDir && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-mono tabular-nums bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--accent)]">
                            {linkedDir.progressPercent}%
                          </span>
                        )}
                      </span>
                      <span
                        className={
                          isBlocked || (ev.eventType === 'AFTERMATH_EVENT' && ev.resultStatus !== 'SUCCESS')
                            ? 'text-[var(--warning)] font-medium'
                            : ev.resultStatus === 'SUCCESS'
                              ? 'text-[var(--positive)] font-medium'
                              : 'text-[var(--warning)] font-medium'
                        }
                      >
                        {(() => {
                          const label =
                            ev.eventType === 'AFTERMATH_EVENT'
                              ? ev.aiProviderUsed === 'specialist_report'
                                ? 'گزارش متخصص'
                                : ev.resultStatus === 'SUCCESS'
                                  ? 'همکاری داوطلبانه'
                                  : 'بازتاب منفی'
                              : STATUS_LABELS[ev.resultStatus];
                          return isCurrentTurnUpdate ? `تازه در این نوبت · ${label}` : label;
                        })()}
                      </span>
                    </div>
                    <p className="text-[14px] leading-7 text-[var(--text-primary)]">
                      {ev.narrativeText}
                    </p>
                    {(ev.consequences.length > 0 || ev.resourceChanges.length > 0) && (
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--text-secondary)] pt-1">
                        {ev.resourceChanges.map((rc, idx) => (
                          <span key={idx} className="tabular-nums">
                            {rc.label}:{' '}
                            <span
                              className={
                                rc.delta >= 0 ? 'text-[var(--positive)]' : 'text-[var(--warning)]'
                              }
                            >
                              {rc.delta > 0 ? `+${rc.delta}` : rc.delta}
                            </span>
                          </span>
                        ))}
                        {ev.consequences.slice(0, 2).map((c, idx) => (
                          <span key={`c-${idx}`}>· {c}</span>
                        ))}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          ))}
          <div ref={timelineEndRef} />
        </div>
      </section>

      {/* 3. BOTTOM COMMAND COMPOSER (Always immediately below latest result) */}
      <form
        onSubmit={handleSend}
        aria-label="فرم صدور دستور"
        className="detective-desk-surface p-4 flex flex-col gap-3"
      >
        {(activeProcesses.length > 0 || inProgressCmds.length > 0 || session.delayedActions.length > 0) && (
          <div className="flex flex-col gap-2">
            {activeProcesses.slice(0, 2).map((proc) => (
              <div
                key={proc.id}
                data-testid="active-process-gauge"
                className="p-2.5 tone-subtle border border-[var(--border-hairline)] rounded-md flex flex-col gap-2 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                    <Hourglass size={12} className="text-[var(--warning)]" />
                    <span>{proc.title}</span>
                  </span>
                  <span className="text-[11px] text-[var(--text-secondary)] tabular-nums">
                    {proc.locationName} · {proc.assignedCrew} نفر مستقر
                    {proc.status === 'WAITING_FOR_MINIMUM_TIME'
                      ? ' · در انتظار زمان فیزیکی'
                      : proc.status === 'PARTIAL_RESULT'
                        ? ' · گزارش اولیه آماده'
                        : ''}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {([proc.gauges.work, proc.gauges.elapsed_time, proc.gauges.integrity, proc.gauges.capacity] as const).map(
                    (g) => (
                      <div key={g.type} className="flex flex-col gap-1">
                        <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)] tabular-nums">
                          <span>{g.label}</span>
                          <span>
                            {g.currentValue}/{g.targetValue}
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded bg-[var(--bg-canvas)] overflow-hidden">
                          <div
                            className="h-full rounded bg-[var(--accent)] transition-all"
                            style={{ width: `${g.percent}%` }}
                          />
                        </div>
                      </div>
                    )
                  )}
                </div>
              </div>
            ))}

            {(inProgressCmds.length > 0 || session.delayedActions.length > 0) && (
              <button
                type="button"
                onClick={() => openHelper('tasks')}
                className="w-full text-right px-3 py-2 text-xs tone-subtle border border-[var(--border-strong)]/60 hover:border-[var(--accent)] rounded-md flex flex-wrap items-center justify-between gap-2 cursor-pointer"
              >
                <span className="flex items-center gap-1.5 text-[var(--warning)] font-medium">
                  <Hourglass size={13} />
                  <span>
                    {inProgressCmds.length > 0
                      ? `${inProgressCmds.length} عملیات چندنوبته در حال اجرا است (${inProgressCmds[0].categoryLabel} · ${inProgressCmds[0].turnsRemaining} نوبت مانده)`
                      : `${session.delayedActions.length} اقدام در صف زمان‌دار است`}
                  </span>
                </span>
                <span className="text-[var(--text-muted)] underline">مشاهده در بخش کمکی</span>
              </button>
            )}
          </div>
        )}

        {pendingPreview && (
          <div
            role="region"
            aria-label="پیش‌نمایش عملیات سنگین"
            data-testid="action-preview-card"
            className="p-3.5 tone-elevated border border-[var(--accent)]/70 rounded-lg flex flex-col gap-2.5 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className="text-[var(--accent)] font-semibold">
                پیش‌نمایش عملیات قبل از اجرا
              </strong>
              <span className="text-[var(--text-muted)] tabular-nums">
                {pendingPreview.targetLocationName} · پایان تخمینی ساعت {pendingPreview.estimatedClockFinish}
              </span>
            </div>
            <p className="text-[var(--text-primary)] leading-6">
              {pendingPreview.explanation}
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] tabular-nums">
              <div className="p-2 tone-subtle rounded border border-[var(--border-hairline)]">
                <div className="text-[var(--text-muted)]">نیروی درخواستی / مؤثر</div>
                <div className="font-semibold text-[var(--text-primary)] mt-0.5">
                  {pendingPreview.requestedCrew} ← {pendingPreview.allocatableCrew} نفر
                </div>
              </div>
              <div className="p-2 tone-subtle rounded border border-[var(--border-hairline)]">
                <div className="text-[var(--text-muted)]">ظرفیت مکان</div>
                <div className="font-semibold text-[var(--text-primary)] mt-0.5">
                  {pendingPreview.locationCurrentCrew}/{pendingPreview.locationMaxCrew} نفر
                </div>
              </div>
              <div className="p-2 tone-subtle rounded border border-[var(--border-hairline)]">
                <div className="text-[var(--text-muted)]">زمان کار / حداقلی</div>
                <div className="font-semibold text-[var(--text-primary)] mt-0.5">
                  {pendingPreview.workDurationMinutes} / {pendingPreview.minimumElapsedMinutes} دقیقه
                </div>
              </div>
              <div className="p-2 tone-subtle rounded border border-[var(--border-hairline)]">
                <div className="text-[var(--text-muted)]">گلوگاه اصلی</div>
                <div className="font-semibold text-[var(--warning)] mt-0.5">
                  {pendingPreview.primaryConstraint}
                </div>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPendingPreview(null)}
                className="px-3 py-1.5 rounded-md tone-subtle text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                انصراف و اصلاح
              </button>
              <button
                type="button"
                data-testid="confirm-action-preview"
                disabled={isSubmitting}
                onClick={() =>
                  void commitCommand(
                    pendingPreview.rawCommand,
                    pendingPreview.targetId,
                    pendingPreview.targetLocationId,
                    pendingPreview.visibility
                  )
                }
                className="px-4 py-1.5 rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] font-semibold cursor-pointer"
              >
                تأیید و اجرای عملیات
              </button>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          {session.quickActions.map((qa, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => setCommand(qa.command)}
              className="px-3 py-1.5 text-xs tone-subtle text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] transition-colors cursor-pointer whitespace-nowrap"
            >
              {qa.label}
            </button>
          ))}
        </div>

        <label htmlFor="player-command-input" className="sr-only">
          دستور یا اقدام به زبان طبیعی
        </label>
        <textarea
          id="player-command-input"
          value={command}
          onChange={(e) => setCommand(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void handleSend();
            }
          }}
          rows={2}
          placeholder="دستور خود را آزادانه بنویسید... (نتیجه دقیق آن بلافاصله در کادر بالا ثبت می‌شود)"
          className="w-full p-3 text-sm leading-6 bg-[var(--bg-canvas)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] border border-[var(--border-hairline)] rounded-lg focus:border-[var(--border-strong)] resize-none min-h-[72px]"
        />

        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <label className="sr-only" htmlFor="action-target-actor">
              شخصیت هدف
            </label>
            <select
              id="action-target-actor"
              value={targetId}
              onChange={(e) => setTargetId(e.target.value)}
              className="pe-3 ps-7 py-1.5 text-xs bg-[var(--bg-subtle)] text-[var(--text-primary)] border border-[var(--border-hairline)] rounded-md"
            >
              <option value="">هدف: محیط یا خودکار</option>
              {visibleActors
                .filter((a) => a.id !== activeActor.id)
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
            </select>

            <label className="sr-only" htmlFor="action-target-location">
              مکان هدف
            </label>
            <select
              id="action-target-location"
              value={targetLocationId}
              onChange={(e) => setTargetLocationId(e.target.value)}
              className="pe-3 ps-7 py-1.5 text-xs bg-[var(--bg-subtle)] text-[var(--text-primary)] border border-[var(--border-hairline)] rounded-md"
            >
              <option value="">مکان: فعلی یا خودکار</option>
              {session.locations.map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {loc.name}
                </option>
              ))}
            </select>

            <label className="sr-only" htmlFor="action-visibility">
              سطح دید
            </label>
            <select
              id="action-visibility"
              value={visibility}
              onChange={(e) => setVisibility(e.target.value as VisibilityScope)}
              className="pe-3 ps-7 py-1.5 text-xs bg-[var(--bg-subtle)] text-[var(--text-primary)] border border-[var(--border-hairline)] rounded-md"
            >
              <option value="ACTOR_ONLY">مخفی (فقط خودم)</option>
              <option value="TEAM_ONLY">تیمی</option>
              <option value="PUBLIC">عمومی</option>
            </select>
          </div>

          <button
            type="submit"
            disabled={!command.trim() || isSubmitting}
            className="px-5 py-2 text-sm font-semibold rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-[var(--accent-ink)] flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Send size={15} />
            <span>{isSubmitting ? 'در حال ارزیابی...' : 'اجرای دستور'}</span>
          </button>
        </div>
      </form>
        </div>

        {/* Sticky Desktop Right Rail: Live Numbered Missions + Clickable Character Roster */}
        <aside
          aria-label="پنل زنده مأموریت‌ها و شخصیت‌ها"
          className="hidden lg:flex flex-col gap-4 w-[320px] xl:w-[350px] shrink-0 sticky top-20"
        >
          <LiveMissionBoard
            directives={directives}
            onAcknowledgeDirective={onAcknowledgeDirective}
          />
          <CharacterRosterBox
            session={session}
            visibleActors={visibleActors}
            activeActorId={activeActor.id}
            onSelectCharacter={onSelectCharacter}
          />
        </aside>
      </div>

      {/* 4. SEPARATED HELPER DRAWER (Summary, Tasks/Queue, Capacities/Opponent/Advisor) */}
      <StoryHelperDrawer
        isOpen={helperOpen}
        activeTab={helperTab}
        onSelectTab={setHelperTab}
        onClose={() => setHelperOpen(false)}
        session={session}
        activeActor={activeActor}
        activeFaction={activeFaction}
        visibleTasks={visibleTasks}
        visibleActors={visibleActors}
        myResources={myResources}
        primaryAdvisor={primaryAdvisor}
        onSwitchFaction={onSwitchFaction}
        onGoToAdvisor={onGoToAdvisor}
      />
    </div>
  );
}
