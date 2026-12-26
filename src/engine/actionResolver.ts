import { initLiving } from './living';
import {
  checkAndActivateHiddenCharacters,
  clampMetric,
  ensureActorDeepProfile,
  ensureAllActorDeepProfiles,
  evaluateBetrayalRisk,
  revealProfileTraitsFromObservation,
  updateActorMood,
  updateRelationship,
} from './actors';
import {
  applyCognitiveFeedbackFromEvent,
  ensureAllActorsCognitiveStack,
  evaluateL0ActorGate,
  generateNpcOpenQuestions,
} from './cognitiveStack';
import {
  appendActorMemory,
  chooseAutonomousNpcActions,
  chooseOpponentAction,
  type ProposedOpponentAction,
} from './aiOpponent';
import {
  evaluateCausalGate,
  findTargetKnownSecrets,
  findTargetUnrevealedTestimonies,
} from './causalGate';
import { enqueueAftermathSeeds, tickPendingAftermaths } from './aftermathEngine';
import {
  buildSpecialistFollowupSeed,
  generateSpecialistReport,
  inferSpecialistDomain,
  spawnOrReuseSpecialist,
} from './entitySpawner';
import { captureCompactSnapshot } from './audit';
import {
  extractDialogueAndSoftConstraints,
  resolveCommandEnvelope,
} from './actionPlanner';
import { syncDiscoveredActorsFromEvents, transferKnowledge } from './knowledge';
import {
  applyResourceDelta,
  runResourceMaintenanceTickDetailed,
} from './resources';
import { evaluateDomainRules } from './rules';
import {
  createProcessRuntime,
  deriveOutcomeDimensions,
  ensureSessionCapacityAndClock,
  estimateOperation,
  extractNumberToken,
  releaseOperationAssignments,
  tickWorldScheduler,
} from './processEngine';
import {
  advanceTaskProgress,
  createDynamicTask,
  findSemanticallyLinkedTask,
  refreshTaskStatuses,
  triggerDueScheduledEvents,
} from './tasks';
import {
  buildDefaultRegistriesForScenario,
  classifyTestimonySourceKind,
  ensureSessionRegistries,
  formatAlibiTimelineAnswer,
  formatCameraMapAnswer,
  formatDocumentMotiveAnswer,
  formatEntryRoutesAnswer,
  formatForensicLockFingerprintAnswer,
  formatKeyholdersAnswer,
  formatLastSeenAnswer,
  labelTestimonySourceKindFa,
  pickBestNpcTestimony,
} from './caseRegistries';
import {
  decomposeCompoundCommand,
  detectActorReferenceAmbiguity,
  detectInterrogationTone,
  findMentionedActorId,
  findMentionedLocationId,
  isDirectDialogueRequest,
  isProfileLookupRequest,
  isSummonRequest,
  reconcileParsedIntent,
  type DecomposedSubTask,
} from './commandDecomposer';
import {
  beginTurnDirectiveDiff,
  syncCommandToDirectives,
  syncDirectiveCompletion,
  type SubTaskResolutionResult,
} from './directives';
import { styleEventTextForTone } from './tone';
import {
  applyPlayerCharacterProfileToSession,
  buildPlayerCharacterProfile,
  createDefaultCharacterSelection,
} from './characterCreation';
import { evaluateActionProbability } from './probabilityEngine';
import { runControlledSocialPropagation } from './socialPropagation';
import { evaluateAndApplyPacingDirector } from './pacingDirector';
import {
  buildTruthGraphFromCanon,
  evaluateHypothesis,
} from './truthGraph';
import type {
  ActionIntent,
  ActionResultStatus,
  ActorState,
  CaseSummaryEntry,
  CharacterReactionProposal,
  CommandCategoryId,
  CommandEnvelope,
  CommandExecutionMode,
  CommandExecutionRecord,
  DirectiveItem,
  DirectiveStatus,
  EventInitiator,
  EventStateDelta,
  FactionDef,
  GameEvent,
  GameSession,
  InterpretedStepOutcome,
  InterrogationTone,
  KnowledgeRecord,
  KnowledgeTransferRecord,
  MoodType,
  NpcTestimonyDef,
  OpponentRuntimeState,
  ParsedActionIntent,
  PlannedActionStep,
  PlayerCharacterProfile,
  ResolutionStep,
  ResolvedStepEffect,
  ScenarioBlueprint,
  StoryTone,
  StructuredNpcResponse,
  TurnDecisionTrace,
  VisibilityScope,
} from './types';
import {
  enforceCommandConstraints,
  extractProhibitions,
  hasAnyStandalonePersianToken,
  isDialogueOnlyCommand,
  stripNonActionClauses,
} from './constraintGate.js';
import {
  detectReadOnlyQueryKind,
  ensureActorPresenceDefaults,
  executeActorStateQuery,
  executeEventLogReport,
  executeExternalObservation,
  executeSingleEventAudit,
  executeStateValidationAudit,
  executeWorldStateReport,
  getEffectiveActorPresence,
  isActorOffSite,
} from './readOnlyQueries.js';

function stampActorLocationMove(
  actor: ActorState,
  targetLocationId: string,
  eventId: string,
  gameTimeMinutes: number
): void {
  if (actor.locationId === targetLocationId) return;
  actor.priorLocationId = actor.locationId;
  actor.locationId = targetLocationId;
  actor.lastLocationChangeEventId = eventId;
  actor.lastLocationChangeTime = gameTimeMinutes;
}

function deepClone<T>(obj: T): T {
  return JSON.parse(JSON.stringify(obj)) as T;
}

const PERSIAN_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
function toPersianNumeral(n: number): string {
  return String(n).replace(/\d/g, (d) => PERSIAN_DIGITS[Number(d)] ?? d);
}

export const COMMAND_CATEGORY_LABELS: Record<CommandCategoryId, string> = {
  investigation_forensic: 'تحلیل فنی و آزمایشگاهی',
  investigation_scene: 'بررسی میدانی صحنه',
  interrogation: 'بازجویی و مذاکره',
  summon_order: 'احضار و هماهنگی',
  team_briefing: 'گزارش داخلی تیم',
  logistics_staff: 'تخصیص نیرو و تدارکات',
  clearance_permit: 'اخذ مجوز و هماهنگی',
  movement: 'جابه‌جایی تاکتیکی',
  stealth_ops: 'عملیات مخفیانه',
  intel_sharing: 'انتقال و اشتراک‌گذاری سند',
  planning_task: 'برنامه‌ریزی مأموریت',
  recovery: 'استراحت و بازیابی',
  accusation: 'اتهام و جمع‌بندی نهایی',
  sabotage: 'اقدام تقابلی پرریسک',
  advisor_consult: 'مشورت کارشناسی',
  custom_directive: 'فرمان عمومی پرونده',
};

export function classifyCommandCategory(
  intent: ActionIntent,
  rawCommand: string
): { category: CommandCategoryId; label: string } {
  let category: CommandCategoryId = 'custom_directive';
  if (intent === 'INVESTIGATE') {
    category = /فنی|قفل|گاوصندوق|لاگ|ترمینال|آزمایش|تحلیل|رمز|روغن|دوربین|ساعت|کلید/.test(rawCommand)
      ? 'investigation_forensic'
      : 'investigation_scene';
  } else if (intent === 'NEGOTIATE') category = 'interrogation';
  else if (intent === 'SUMMON_ACTOR') category = 'summon_order';
  else if (intent === 'TEAM_BRIEF') category = 'team_briefing';
  else if (intent === 'ALLOCATE_RESOURCE') category = 'logistics_staff';
  else if (intent === 'REQUEST_APPROVAL') category = 'clearance_permit';
  else if (intent === 'MOVE') category = 'movement';
  else if (intent === 'STEALTH_ACT') category = 'stealth_ops';
  else if (intent === 'SHARE_KNOWLEDGE') category = 'intel_sharing';
  else if (intent === 'CREATE_TASK') category = 'planning_task';
  else if (intent === 'REST_RECOVER') category = 'recovery';
  else if (intent === 'ACCUSE') category = 'accusation';
  else if (intent === 'SABOTAGE_BETRAY') category = 'sabotage';
  else if (intent === 'CONSULT_ADVISOR') category = 'advisor_consult';

  return { category, label: COMMAND_CATEGORY_LABELS[category] };
}

function appendSummaryLog(
  session: GameSession,
  entry: Omit<CaseSummaryEntry, 'id'>
): void {
  if (!session.summaryLog) session.summaryLog = [];
  session.summaryLog.push({
    id: `sum_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    ...entry,
  });
  if (session.summaryLog.length > 60) {
    session.summaryLog = session.summaryLog.slice(session.summaryLog.length - 60);
  }
}

export function createSessionFromScenario(
  scenario: ScenarioBlueprint,
  toneOverride?: StoryTone,
  playerCharacterProfile?: PlayerCharacterProfile
): GameSession {
  const tone = toneOverride ?? scenario.defaultTone;
  const primaryFaction =
    scenario.factions.find((f) => f.controller !== 'ai') ?? scenario.factions[0];

  const opponentStates: OpponentRuntimeState[] = scenario.factions
    .filter((f) => f.controller === 'ai')
    .map((f) => ({
      factionId: f.id,
      actorId: f.playerActorId,
      persona: f.aiPersona ?? 'opportunistic',
      lastActionTurn: 0,
      lastGoalSummary: f.goal,
      mistakesMade: 0,
      tasksCreated: 0,
      negotiationsAttempted: 0,
    }));

  const session: GameSession = {
    id: `sess_${scenario.id}_${Date.now().toString(36)}`,
    scenarioId: scenario.id,
    living: initLiving(scenario),
    scenarioTitle: scenario.title,
    storyYear: scenario.storyYear ?? 2026,
    eraLabel: scenario.eraLabel ?? `${scenario.storyYear ?? 2026}`,
    tone,
    status: 'active',
    activeFactionId: primaryFaction.id,
    activeActorId: primaryFaction.playerActorId,
    turn: 0,
    chapter: 1,
    gameTimeMinutes: 0,
    totalTimeMinutes: scenario.totalTimeMinutes,
    startedAtIso: new Date().toISOString(),
    lastSavedAtIso: new Date().toISOString(),
    locations: deepClone(scenario.locations),
    organizations: deepClone(scenario.organizations),
    worldObjects: deepClone(scenario.worldObjects),
    factions: deepClone(scenario.factions),
    actors: deepClone(scenario.actors),
    relationships: deepClone(scenario.relationships),
    resources: deepClone(scenario.resources),
    resourceLedger: [],
    knowledge: deepClone(scenario.knowledge),
    beliefs: deepClone(scenario.beliefs),
    evidence: deepClone(scenario.evidence),
    tasks: deepClone(scenario.tasks),
    chapters: deepClone(scenario.chapters),
    advisors: deepClone(scenario.advisors),
    hintRules: deepClone(scenario.hintRules),
    hintHistory: [],
    lastHintTurn: -99,
    scheduledEvents: deepClone(scenario.scheduledEvents),
    delayedActions: [],
    commandHistory: [],
    directives: [],
    directiveSeq: 0,
    registries: buildDefaultRegistriesForScenario(scenario),
    pendingAftermathSeeds: [],
    pendingAftermaths: [],
    summaryLog: [
      {
        id: `sum_init_${Date.now().toString(36)}`,
        turn: 0,
        gameTimeMinutes: 0,
        kind: 'world',
        categoryLabel: 'گشایش پرونده',
        summary: `پرونده «${scenario.title}» (سال ${scenario.storyYear ?? 2026}) بدون راهنمایی پیش‌فرض گشوده شد.`,
      },
    ],
    domainRules: deepClone(scenario.domainRules),
    hintConfig: deepClone(scenario.hintConfig),
    canon: deepClone(scenario.canon),
    ...(() => {
      const built =
        scenario.truthNodes && scenario.truthNodes.length > 0
          ? {
              nodes: deepClone(scenario.truthNodes),
              edges: deepClone(scenario.truthEdges ?? []),
            }
          : buildTruthGraphFromCanon(scenario.canon);
      return {
        truthNodes: built.nodes,
        truthEdges: built.edges,
        provenClaimLinks: [],
      };
    })(),
    endings: deepClone(scenario.endings),
    stateVersion: 1,
    lastStateChangeAt: new Date().toISOString(),
    eventLog: [],
    aiDecisionLog: [],
    failedActionStreak: 0,
    consecutiveSameIntent: 0,
    gameMode: 'single_player',
    opponentStates,
    npcLastActionTurn: {},
    quickActions: deepClone(scenario.quickActions),
  };

  ensureActorPresenceDefaults(session);

  const introEvent: GameEvent = {
    id: `ev_intro_${Date.now().toString(36)}`,
    sessionId: session.id,
    turn: 0,
    gameTimeMinutes: 0,
    realTimestamp: new Date().toISOString(),
    actorId: 'system',
    actorName: 'روایت آغازین',
    factionId: primaryFaction.id,
    eventType: 'CHAPTER_CHANGE',
    resultStatus: 'SUCCESS',
    narrativeText: scenario.introByTone[tone],
    toneAtCreation: tone,
    visibility: 'PUBLIC',
    allowedFactionIds: session.factions.map((f) => f.id),
    allowedActorIds: session.actors.map((a) => a.id),
    deliveredToActorIds: session.actors.filter((a) => a.active).map((a) => a.id),
    resourceChanges: [],
    knowledgeUnlockedIds: [],
    evidenceUnlockedIds: [],
    triggeredEventIds: [],
    consequences: [
      `سال وقوع پرونده: ${scenario.storyYear ?? 2026} · تمام قوانین دوره تاریخی و منابع فعال هستند.`,
    ],
    resolutionSteps: [],
    snapshotState: captureCompactSnapshot(session),
  };
  session.lastStateChangeEventId = introEvent.id;
  session.eventLog.push(introEvent);
  ensureSessionRegistries(session);
  ensureAllActorDeepProfiles(session);
  ensureAllActorsCognitiveStack(session);
  if (scenario.characterCreation?.enabled) {
    const profileToApply =
      playerCharacterProfile ??
      buildPlayerCharacterProfile(
        scenario.characterCreation,
        createDefaultCharacterSelection(scenario.characterCreation)
      );
    applyPlayerCharacterProfileToSession(session, profileToApply);
  }
  refreshTaskStatuses(session);
  syncDiscoveredActorsFromEvents(session);
  ensureSessionCapacityAndClock(session);
  return session;
}

export function parseIntentFromCommand(raw: string): ActionIntent {
  const affirmativeRaw = stripNonActionClauses(raw) || raw;
  const text = affirmativeRaw.toLowerCase();
  if (/مخفی|پنهان|دزدکی|بی‌صدا|بی‌سروصدا|بی سروصدا|آهسته|stealth|sneak/.test(text))
    return 'STEALTH_ACT';
  if (/خیانت|خرابکاری|لو بده|بفروش|betray|sabotage/.test(text)) return 'SABOTAGE_BETRAY';
  if (/خلاصه|وضعیت فعلی|جمع‌بندی تیم|چیا پیدا کردین|گزارش تیم|چی کشف شد|وضعیت پرونده/.test(text)) return 'TEAM_BRIEF';
  if (/متهم|اتهام|بازداشت|دستگیر|مقصر|گزارش نهایی|accuse/.test(text)) return 'ACCUSE';
  if (isSummonRequest(affirmativeRaw)) return 'SUMMON_ACTOR';
  if (isDirectDialogueRequest(affirmativeRaw)) return 'NEGOTIATE';
  if (
    hasAnyStandalonePersianToken(text, [
      'مست',
      'مستش',
      'مستی',
      'مشروب',
      'الکل',
      'نوشیدنی',
      'کافه',
      'بار',
      'شراب',
      'رشوه',
      'تطمیع',
      'پافشاری',
    ]) &&
    !/دزدکی|مخفیانه|move|go to/.test(text)
  ) {
    return 'CUSTOM';
  }
  if (/انتقال|برو(?:م|ید)?(?![\u0600-\u06FF])|حرکت|وارد|خارج|سر بزن|بیا به|move|go to/.test(text)) return 'MOVE';
  if (/مذاکره|گفت\s*و?\s*گو|صحبت|سوال|بپرس|می‌پرسم|می پرسم|بازجویی|حرف بزن|قانع|negotiat|talk|ask/.test(text))
    return 'NEGOTIATE';
  if (/اشتراک|بفرست برای|منتقل کن به|به اشتراک|share/.test(text)) return 'SHARE_KNOWLEDGE';
  if (/تخصیص|نیرو|بسیج|اعزام|رزرو|مراقب|allocate|assign/.test(text)) return 'ALLOCATE_RESOURCE';
  if (/مجوز|تأیید|تایید|حکم|approval|permit/.test(text)) return 'REQUEST_APPROVAL';
  if (/استراحت|ریکاوری|آرام (?:بگیر|باش)|نفس تازه|تجدید قوا|\brest\b/.test(text)) return 'REST_RECOVER';
  if (/مشورت|مشاور|راهنما|advisor/.test(text)) return 'CONSULT_ADVISOR';
  if (/مأموریت جدید|ماموریت جدید|ساخت مأموریت|تسک|create task/.test(text)) return 'CREATE_TASK';
  if (
    /بررسی|جستجو|جست‌وجو|جستوجو|بگرد|سرنخ|قفل|گاوصندوق|مدرک|پرونده|تحلیل|لاگ|دوربین|ساعت|جعبه|شواهد|کلید|(?:^|\s)شاهد(?:\s|$)|investigat|search|inspect/.test(
      text
    )
  )
    return 'INVESTIGATE';
  return 'CUSTOM';
}

function normalizePersianToken(str: string): string {
  return str
    .toLowerCase()
    .replace(/[ي]/g, 'ی')
    .replace(/[ك]/g, 'ک')
    .replace(/[\u200c]/g, ' ')
    .trim();
}


export function parseActionCommand(
  raw: string,
  session?: GameSession,
  actorId?: string
): ParsedActionIntent {
  const norm = normalizePersianToken(raw);
  const intent = parseIntentFromCommand(norm);
  let targetActorId: string | undefined;
  let targetLocationId: string | undefined;
  let requestedManpower: number | undefined;
  let visibilityHint: VisibilityScope | undefined;

  const hasManpowerCue = /نفر|نیرو|مامور|مأمور|تیم|پرسنل/.test(norm) || intent === 'ALLOCATE_RESOURCE';
  requestedManpower = hasManpowerCue ? extractNumberToken(raw, true) : undefined;
  if (/مخفی|فقط خودم|بی‌سروصدا|دزدکی/.test(norm)) visibilityHint = 'ACTOR_ONLY';
  else if (/عمومی|علنی|همه ببینن/.test(norm)) visibilityHint = 'PUBLIC';

  if (session) {
    targetActorId = findMentionedActorId(raw, session, actorId);
    targetLocationId = findMentionedLocationId(raw, session);
  }

  const resolvedIntent: ActionIntent =
    isProfileLookupRequest(norm) && targetActorId && !isDirectDialogueRequest(norm)
      ? 'TEAM_BRIEF'
      : intent;

  const ambiguousActorTokens = session
    ? detectActorReferenceAmbiguity(raw, session, actorId)
    : [];

  return {
    intent: resolvedIntent,
    targetActorId,
    targetLocationId,
    requestedManpower,
    visibilityHint,
    confidence: resolvedIntent === 'CUSTOM' ? 0.4 : 0.82,
    source: 'rule_engine',
    ambiguousActorTokens:
      ambiguousActorTokens.length > 0 ? ambiguousActorTokens : undefined,
  };
}

function scoreEvidenceMatch(command: string, title: string, summary: string): number {
  const stopWords = new Set(['اتاق', 'بررسی', 'شماره', 'داخلی', 'برای', 'کشف', 'فنی', 'دقیق', 'محل']);
  const tokens = normalizePersianToken(command)
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !stopWords.has(t));
  const haystack = normalizePersianToken(`${title} ${summary}`);
  let score = 0;
  for (const tk of tokens) {
    if (haystack.includes(tk)) score += 1;
  }
  return score;
}

export interface ActionSubmission {
  rawCommand: string;
  actorId?: string;
  targetId?: string;
  targetLocationId?: string;
  intentOverride?: ActionIntent;
  parsedIntentOverride?: ParsedActionIntent;
  actionPlanOverride?: unknown;
  commandEnvelopeOverride?: Partial<CommandEnvelope>;
  visibility?: VisibilityScope;
  requestedManpower?: number;
  aiNarrationOverride?: string;
  aiProviderUsed?: string;
  aiParserModelLabel?: string;
  aiFallbackReason?: string;
  isAutonomous?: boolean;
  skipSubTurns?: boolean;
  skipDelayedActions?: boolean;
  eventTypeOverride?: GameEvent['eventType'];
  opponentProposalOverrides?: Record<string, ProposedOpponentAction>;
  opponentFallbackFactions?: Record<string, boolean>;
  characterProposalOverrides?: Record<string, CharacterReactionProposal>;
}

/**
 * Executes any queued delayed actions whose executeAtMinutes <= session.gameTimeMinutes.
 * Mutates the supplied cloned session in place.
 */
export function executeDueDelayedActions(session: GameSession): GameEvent[] {
  const executedEvents: GameEvent[] = [];
  if (!session.delayedActions || session.delayedActions.length === 0) {
    return executedEvents;
  }

  const due = session.delayedActions.filter(
    (item) => item.executeAtMinutes <= session.gameTimeMinutes
  );
  if (due.length === 0) return executedEvents;

  session.delayedActions = session.delayedActions.filter(
    (item) => item.executeAtMinutes > session.gameTimeMinutes
  );

  for (const item of due) {
    const res = resolveAction(session, {
      rawCommand: item.command,
      actorId: item.actorId,
      targetId: item.targetId,
      targetLocationId: item.targetLocationId,
      intentOverride: item.intent,
      visibility: item.visibility,
      requestedManpower: item.requestedManpower,
      isAutonomous: true,
      skipSubTurns: true,
      skipDelayedActions: true,
      eventTypeOverride: 'DELAYED_ACTION',
    });

    Object.assign(session, res.session);
    const addedEv = session.eventLog.find((e) => e.id === res.event.id);
    if (addedEv) {
      addedEv.eventType = 'DELAYED_ACTION';
      addedEv.initiator = 'scheduler';
      addedEv.narrativeText = `[اجرای خودکار اقدام معوق] ${addedEv.narrativeText}`;
      addedEv.consequences.unshift('این اقدام از صف زمان‌بندی به‌صورت خودکار اجرا شد.');
      executedEvents.push(addedEv);
    } else {
      executedEvents.push(res.event);
    }
  }

  return executedEvents;
}

/**
 * Advances active multi-turn commands when the player's turn progresses.
 * Unlocks pending evidence/knowledge and emits a COMMAND_COMPLETED event when turnsRemaining reaches 0.
 */
export function tickMultiTurnCommands(session: GameSession): GameEvent[] {
  const completedEvents: GameEvent[] = [];
  if (!session.commandHistory || session.commandHistory.length === 0) return completedEvents;

  const activeActor =
    session.actors.find((a) => a.id === session.activeActorId) ?? session.actors[0];
  const faction =
    session.factions.find((f) => f.id === session.activeFactionId) ?? session.factions[0];

  for (const rec of session.commandHistory) {
    if (rec.status !== 'IN_PROGRESS') continue;
    // Skip records governed directly by an active ProcessRuntime until scheduler clears min elapsed time
    const linkedProc = rec.processId
      ? session.activeProcesses?.find((p) => p.id === rec.processId)
      : undefined;
    if (linkedProc) {
      if (linkedProc.status === 'EXPIRED' || linkedProc.status === 'FAILED') {
        rec.status = 'BLOCKED';
        rec.executionStatus = linkedProc.status;
        rec.turnsRemaining = 0;
        rec.notes.push(
          `نوبت ${session.turn}: فرآیند مرتبط با وضعیت ${linkedProc.status} متوقف شد.`
        );
        syncDirectiveCompletion(session, rec);
        continue;
      }
      if (linkedProc.status !== 'COMPLETED') {
        rec.executionStatus = linkedProc.status;
        rec.turnsRemaining = Math.max(
          1,
          Math.ceil(Math.max(0, linkedProc.finalResultMinute - session.gameTimeMinutes) / 15)
        );
        rec.notes.push(
          `نوبت ${session.turn}: عملیات متصل به ساعت واقعی در وضعیت ${linkedProc.status} است (کار ${linkedProc.workProgress}% · زمان ${linkedProc.elapsedMinutes}/${linkedProc.minimumElapsedMinutes} دقیقه).`
        );
        syncDirectiveCompletion(session, rec);
        continue;
      }
      // ProcessRuntime is authoritative when linked: sync state without emitting a duplicate COMMAND_COMPLETED event
      rec.status = 'COMPLETED';
      rec.executionStatus = 'COMPLETED';
      rec.turnsRemaining = 0;

      const unlockedEvTitles: string[] = [];
      const unlockedKnTitles: string[] = [];
      if (rec.pendingEvidenceId) {
        const ev = session.evidence.find((e) => e.id === rec.pendingEvidenceId);
        if (ev && ev.discoveredBy.includes(faction.id)) {
          if (!rec.revealedEvidenceIds.includes(ev.id)) {
            rec.revealedEvidenceIds.push(ev.id);
          }
          unlockedEvTitles.push(`«${ev.title}»: ${ev.summary}`);
          if (ev.linkedKnowledgeId) {
            const kn = session.knowledge.find((k) => k.id === ev.linkedKnowledgeId);
            if (kn && kn.discoveredBy.includes(faction.id)) {
              if (!rec.revealedKnowledgeIds.includes(kn.id)) {
                rec.revealedKnowledgeIds.push(kn.id);
              }
              unlockedKnTitles.push(kn.title);
            }
          }
        }
      }

      const activeTask = rec.targetTaskId
        ? session.tasks.find(
            (t) =>
              t.id === rec.targetTaskId &&
              t.ownerFactionId === faction.id &&
              (t.status === 'AVAILABLE' || t.status === 'IN_PROGRESS')
          )
        : undefined;
      let taskNote = '';
      if (activeTask && rec.pendingTaskProgress) {
        const progressed = advanceTaskProgress(session, activeTask.id, rec.pendingTaskProgress);
        taskNote = progressed.completed
          ? ` مأموریت «${activeTask.title}» تکمیل شد.`
          : progressed.unmetCriteria && progressed.unmetCriteria.length > 0
            ? ` پیشرفت مأموریت «${activeTask.title}» به ${activeTask.progress}% رسید (معوق: ${progressed.unmetCriteria[0]}).`
            : ` پیشرفت مأموریت «${activeTask.title}» به ${activeTask.progress}% رسید.`;
      }

      if (unlockedEvTitles.length > 0) {
        rec.finalResult = `نتیجه نهایی عملیات آماده شد — مدرک ${unlockedEvTitles.join(' و ')} به پرونده افزوده شد.${taskNote}`;
      } else if (rec.intent === 'ALLOCATE_RESOURCE') {
        rec.finalResult = `استقرار و پشتیبانی نیروها در «${rec.locationName}» کامل شد.${taskNote}`;
      } else {
        rec.finalResult = `تکمیل عملیات «${rec.rawCommand}» در «${rec.locationName}» ثبت شد.${taskNote}`;
      }

      rec.notes.push(`نوبت ${session.turn}: هماهنگ‌سازی با فرآیند تکمیل‌شده ${linkedProc.id}.`);

      const authoritativeEv = [...session.eventLog]
        .reverse()
        .find((e) => e.processId === linkedProc.id && e.eventType === 'COMMAND_COMPLETED');

      const opsRes = session.resources.find(
        (r) => r.ownerId === faction.id && r.category === 'operational'
      );
      if (opsRes && opsRes.currentAmount < opsRes.maxCapacity) {
        const beforeOps = opsRes.currentAmount;
        const relApplied = applyResourceDelta(
          session,
          opsRes.id,
          1,
          authoritativeEv?.id ?? rec.eventId,
          `آزادسازی ظرفیت پس از تکمیل «${rec.categoryLabel}»`,
          'gain'
        );
        if (relApplied.ok && relApplied.appliedDelta !== 0 && authoritativeEv) {
          const rc = {
            resourceId: opsRes.id,
            delta: relApplied.appliedDelta,
            label: opsRes.name,
          };
          authoritativeEv.resourceChanges.push(rc);
          authoritativeEv.actualResourceChanges = [
            ...(authoritativeEv.actualResourceChanges ?? []),
            rc,
          ];
          authoritativeEv.stateDeltas = [
            ...(authoritativeEv.stateDeltas ?? []),
            {
              field: `resource.${opsRes.id}`,
              entityId: opsRes.id,
              before: beforeOps,
              after: opsRes.currentAmount,
            },
          ];
        }
      }

      syncDirectiveCompletion(session, rec, authoritativeEv);

      appendSummaryLog(session, {
        turn: session.turn,
        gameTimeMinutes: session.gameTimeMinutes,
        kind: 'completion',
        categoryLabel: rec.categoryLabel,
        summary: rec.finalResult,
      });
      continue;
    } else {
      if (
        rec.minimumCompletionMinute !== undefined &&
        session.gameTimeMinutes < rec.minimumCompletionMinute
      ) {
        rec.executionStatus = 'WAITING_FOR_MINIMUM_TIME';
        rec.turnsRemaining = Math.max(1, rec.completesAtTurn - session.turn);
        rec.notes.push(
          `نوبت ${session.turn}: کار عملیاتی پیش رفته اما زمان فیزیکی حداقلی تا دقیقه ${rec.minimumCompletionMinute} کامل نشده است.`
        );
        syncDirectiveCompletion(session, rec);
        continue;
      }

      rec.turnsRemaining = Math.max(0, rec.completesAtTurn - session.turn);

      if (rec.turnsRemaining > 0) {
        rec.notes.push(
          `نوبت ${session.turn}: بررسی در جریان است (${rec.turnsRemaining} نوبت تا نتیجه نهایی).`
        );
        syncDirectiveCompletion(session, rec);
        continue;
      }
    }

    rec.status = 'COMPLETED';
    rec.executionStatus = 'COMPLETED';
    if (rec.processId) {
      releaseOperationAssignments(session, rec.processId, 'تکمیل فرمان مرتبط');
    }
    const unlockedEvTitles: string[] = [];
    const unlockedKnTitles: string[] = [];

    if (rec.pendingEvidenceId) {
      const ev = session.evidence.find((e) => e.id === rec.pendingEvidenceId);
      if (ev) {
        if (!ev.discoveredBy.includes(activeActor.id)) ev.discoveredBy.push(activeActor.id);
        if (!ev.discoveredBy.includes(faction.id)) ev.discoveredBy.push(faction.id);
        if (!rec.revealedEvidenceIds.includes(ev.id)) {
          rec.revealedEvidenceIds.push(ev.id);
        }
        unlockedEvTitles.push(`«${ev.title}»: ${ev.summary}`);

        if (ev.linkedKnowledgeId) {
          const kn = session.knowledge.find((k) => k.id === ev.linkedKnowledgeId);
          if (kn) {
            if (!kn.discoveredBy.includes(activeActor.id)) kn.discoveredBy.push(activeActor.id);
            if (!kn.discoveredBy.includes(faction.id)) kn.discoveredBy.push(faction.id);
            kn.discoveryTime = session.gameTimeMinutes;
            if (!rec.revealedKnowledgeIds.includes(kn.id)) {
              rec.revealedKnowledgeIds.push(kn.id);
            }
            unlockedKnTitles.push(kn.title);
          }
        }
      }
    }

    if (rec.pendingKnowledgeId && !rec.revealedKnowledgeIds.includes(rec.pendingKnowledgeId)) {
      const kn = session.knowledge.find((k) => k.id === rec.pendingKnowledgeId);
      if (kn && !kn.discoveredBy.includes(faction.id)) {
        kn.discoveredBy.push(activeActor.id, faction.id);
        kn.discoveryTime = session.gameTimeMinutes;
        rec.revealedKnowledgeIds.push(kn.id);
        unlockedKnTitles.push(kn.title);
      }
    }

    const compResourceChanges: GameEvent['resourceChanges'] = [];
    const compStateDeltas: EventStateDelta[] = [];
    const compEventId = `cmd_done_${rec.id}_${session.turn}`;

    if (rec.intent === 'REQUEST_APPROVAL') {
      const social = session.resources.find(
        (r) => r.ownerId === faction.id && r.category === 'social_political'
      );
      if (social) {
        const beforeSoc = social.currentAmount;
        const socApplied = applyResourceDelta(
          session,
          social.id,
          12,
          compEventId,
          'تکمیل مجوز و تأیید رسمی',
          'gain'
        );
        if (socApplied.ok && socApplied.appliedDelta !== 0) {
          compResourceChanges.push({
            resourceId: social.id,
            delta: socApplied.appliedDelta,
            label: social.name,
          });
          compStateDeltas.push({
            field: `resource.${social.id}`,
            entityId: social.id,
            before: beforeSoc,
            after: social.currentAmount,
          });
        }
      }
    }

    // Advance ONLY the linked targetTaskId (if specified), never an arbitrary unrelated task!
    const activeTask = rec.targetTaskId
      ? session.tasks.find(
          (t) =>
            t.id === rec.targetTaskId &&
            t.ownerFactionId === faction.id &&
            (t.status === 'AVAILABLE' || t.status === 'IN_PROGRESS')
        )
      : undefined;
    let taskNote = '';
    if (activeTask && rec.pendingTaskProgress) {
      const progressed = advanceTaskProgress(session, activeTask.id, rec.pendingTaskProgress);
      taskNote = progressed.completed
        ? ` مأموریت «${activeTask.title}» تکمیل شد.`
        : progressed.unmetCriteria && progressed.unmetCriteria.length > 0
          ? ` پیشرفت مأموریت «${activeTask.title}» به ${activeTask.progress}% رسید (معوق: ${progressed.unmetCriteria[0]}).`
          : ` پیشرفت مأموریت «${activeTask.title}» به ${activeTask.progress}% رسید.`;
    }

    if (unlockedEvTitles.length > 0) {
      rec.finalResult = `نتیجه نهایی پس از ${rec.turnsTotal} نوبت آماده شد — مدرک ${unlockedEvTitles.join(' و ')} به پرونده افزوده شد.${taskNote}`;
    } else if (rec.intent === 'ALLOCATE_RESOURCE') {
      rec.finalResult = `استقرار و پشتیبانی نیروها در «${rec.locationName}» پس از ${rec.turnsTotal} نوبت کامل شد.${taskNote}`;
    } else if (rec.intent === 'REQUEST_APPROVAL') {
      rec.finalResult = `مجوز رسمی سلسله‌مراتب پس از ${rec.turnsTotal} نوبت صادر شد و اعتبار گروه (+۱۲) افزایش یافت.`;
    } else {
      rec.finalResult = `تکمیل عملیات «${rec.rawCommand}» در «${rec.locationName}» نشان داد نکته پنهان جدیدی فراتر از گزارش اولیه باقی نمانده است.${taskNote}`;
    }

    rec.notes.push(`نوبت ${session.turn}: تکمیل و ثبت نتیجه نهایی.`);

    // Release 1 concurrent operational slot back to the faction when a multi-turn command finishes
    const opsRes = session.resources.find(
      (r) => r.ownerId === faction.id && r.category === 'operational'
    );
    if (opsRes && opsRes.currentAmount < opsRes.maxCapacity) {
      const beforeOps = opsRes.currentAmount;
      const opsApplied = applyResourceDelta(
        session,
        opsRes.id,
        1,
        compEventId,
        `آزادسازی ظرفیت پس از تکمیل «${rec.categoryLabel}»`,
        'gain'
      );
      if (opsApplied.ok && opsApplied.appliedDelta !== 0) {
        compResourceChanges.push({
          resourceId: opsRes.id,
          delta: opsApplied.appliedDelta,
          label: opsRes.name,
        });
        compStateDeltas.push({
          field: `resource.${opsRes.id}`,
          entityId: opsRes.id,
          before: beforeOps,
          after: opsRes.currentAmount,
        });
      }
    }

    const compEv: GameEvent = {
      id: compEventId,
      sessionId: session.id,
      turn: session.turn,
      gameTimeMinutes: session.gameTimeMinutes,
      realTimestamp: new Date().toISOString(),
      actorId: activeActor.id,
      actorName: activeActor.name,
      factionId: faction.id,
      eventType: 'COMMAND_COMPLETED',
      intent: rec.intent,
      rawCommand: rec.rawCommand,
      resultStatus: 'SUCCESS',
      narrativeText: styleEventTextForTone(rec.finalResult, session.tone, 'success'),
      toneAtCreation: session.tone,
      visibility: 'TEAM_ONLY',
      allowedFactionIds: [faction.id],
      allowedActorIds: [activeActor.id],
      resourceChanges: compResourceChanges,
      actualResourceChanges: [...compResourceChanges],
      stateDeltas: compStateDeltas,
      knowledgeUnlockedIds: [...rec.revealedKnowledgeIds],
      evidenceUnlockedIds: [...rec.revealedEvidenceIds],
      triggeredEventIds: [],
      consequences: [
        ...(unlockedEvTitles.length > 0 ? [`ثبت مدرک جدید در پرونده`] : []),
        ...(unlockedKnTitles.length > 0 ? [`افزودن به دانایی: ${unlockedKnTitles.join('، ')}`] : []),
      ],
      resolutionSteps: [],
      snapshotState: captureCompactSnapshot(session),
    };
    session.eventLog.push(compEv);
    completedEvents.push(compEv);
    syncDirectiveCompletion(session, rec, compEv);

    appendSummaryLog(session, {
      turn: session.turn,
      gameTimeMinutes: session.gameTimeMinutes,
      kind: 'completion',
      categoryLabel: rec.categoryLabel,
      summary: rec.finalResult,
    });
  }

  return completedEvents;
}

function applyCausalGateOutcome(
  session: GameSession,
  actor: ActorState,
  faction: FactionDef,
  target: ActorState,
  step: PlannedActionStep,
  consequences: string[],
  actionEventId?: string
): {
  text: string;
  statusOverride: DirectiveStatus;
  updateKind: DirectiveItem['lastUpdateKind'];
  progressPercent: number;
  reliabilityPercent?: number;
} {
  const dp = ensureActorDeepProfile(target);
  const rel =
    session.relationships.find((r) => r.fromId === target.id && r.toId === actor.id) ??
    updateRelationship(session, target.id, actor.id, {}, 'ثبت رابطه پایه پیش از ارزیابی علّی');
  const channel = step.leverageChannel ?? 'logical_evidence';
  const priorAttempts = dp.resistanceState[channel]?.attempts ?? 0;
  const knownSecrets = findTargetKnownSecrets(session, target.id, faction.id);

  const decision = evaluateCausalGate({
    session,
    actor,
    target,
    step,
    relationship: rel,
    targetKnownSecrets: knownSecrets,
    priorResistanceAttempts: priorAttempts,
  });

  if (!decision.feasible) {
    consequences.push(decision.feasibilityReason);
    return {
      text: decision.playerFacingReasoning.join(' '),
      statusOverride: 'BLOCKED',
      updateKind: 'blocked',
      progressPercent: 0,
    };
  }

  // Apply escalation deltas deterministically
  const d = decision.escalationDelta;
  target.stress = clampMetric(target.stress + d.stress);
  dp.physicalSocial.currentCondition.sobriety = clampMetric(
    dp.physicalSocial.currentCondition.sobriety + d.sobriety
  );
  dp.physicalSocial.currentCondition.patience = clampMetric(
    dp.physicalSocial.currentCondition.patience + d.patience
  );
  dp.physicalSocial.currentCondition.defiance = clampMetric(
    dp.physicalSocial.currentCondition.defiance + d.defiance
  );
  dp.physicalSocial.currentCondition.egoSatisfaction = clampMetric(
    dp.physicalSocial.currentCondition.egoSatisfaction + d.egoSatisfaction
  );
  dp.physicalSocial.currentCondition.paranoia = clampMetric(
    dp.physicalSocial.currentCondition.paranoia + d.paranoia
  );

  updateRelationship(
    session,
    target.id,
    actor.id,
    {
      trust: d.trust,
      suspicion: d.suspicion,
      anger: d.anger,
      respect: d.respect,
      fear: d.fear,
    },
    `گیت علّی (${channel}: ${decision.consentOutcome})`
  );

  const nextMood: MoodType =
    decision.consentOutcome === 'immune_amused'
      ? 'CONFIDENT'
      : decision.consentOutcome === 'walked_out' || d.anger >= 12
        ? 'ANGRY'
        : decision.consentOutcome === 'backfired'
          ? 'DEFENSIVE'
          : decision.consentOutcome === 'resisted'
            ? 'SUSPICIOUS'
            : target.stress >= 70
              ? 'ANXIOUS'
              : channel === 'empathy_safety'
                ? 'HOPEFUL'
                : target.mood;

  updateActorMood(
    target,
    nextMood,
    session.turn,
    `واکنش رفتاری به ${step.label} (${decision.consentOutcome})`,
    actor.id
  );

  appendActorMemory(
    target,
    session.turn,
    `در نوبت ${session.turn} با اقدام «${step.label}» مواجه شد (نتیجه: ${decision.consentOutcome}).`,
    actor.id
  );

  // Track resistanceState for Layer 4 persistence & escalation
  const mappedOutcome: CharacterDeepProfileOutcome =
    decision.consentOutcome === 'walked_out'
      ? 'walked_out'
      : decision.consentOutcome === 'accepted'
        ? 'complied'
        : decision.consentOutcome === 'conditional'
          ? 'conditional'
          : decision.consentOutcome === 'backfired' || decision.consentOutcome === 'immune_amused'
            ? 'refused'
            : 'refused';

  dp.resistanceState[channel] = {
    attempts: priorAttempts + 1,
    lastTurn: session.turn,
    lastOutcome: mappedOutcome,
  };

  revealProfileTraitsFromObservation(
    target,
    channel === 'social_intoxication' ? ['sensitivities', 'habits'] : ['sensitivities']
  );

  // Queue aftermathSeeds cleanly for Phase 4
  if (decision.aftermathSeeds.length > 0) {
    if (!session.pendingAftermathSeeds) session.pendingAftermathSeeds = [];
    for (const seed of decision.aftermathSeeds) {
      session.pendingAftermathSeeds.push({
        ...seed,
        sourceEventId: actionEventId,
        createdAtTurn: session.turn,
      });
    }
    enqueueAftermathSeeds(
      session,
      decision.aftermathSeeds,
      actor.id,
      actionEventId ?? `act_${session.turn}`
    );
  }

  // Record yielded statements / unlocked low-or-medium reliability knowledge
  if (!target.statements) target.statements = [];
  const yieldedSecret =
    decision.intelYield.canYieldUsefulInfo && knownSecrets.length > 0
      ? knownSecrets[0]
      : undefined;

  if (yieldedSecret) {
    if (!yieldedSecret.discoveredBy.includes(actor.id)) yieldedSecret.discoveredBy.push(actor.id);
    if (!yieldedSecret.discoveredBy.includes(faction.id)) yieldedSecret.discoveredBy.push(faction.id);
    yieldedSecret.distortionMode = decision.intelYield.distortionMode;
    yieldedSecret.reliability = Math.min(
      yieldedSecret.reliability,
      decision.intelYield.reliabilityPercent
    );
  }

  const primarySummary =
    yieldedSecret
      ? `${decision.intelYield.explanation} سرنخ اشاره‌شده: «${yieldedSecret.title}» (ضریب اعتبار ${decision.intelYield.reliabilityPercent}%).`
      : decision.intelYield.explanation;

  const reasoningNotes =
    decision.utilityScore < 35 && decision.utilityReason
      ? `${decision.utilityReason} ${primarySummary}`
      : primarySummary;

  const hasStatementCredibility = decision.intelYield.reliabilityPercent > 0;
  if (
    decision.consentOutcome === 'immune_amused' ||
    decision.consentOutcome === 'walked_out' ||
    decision.consentOutcome === 'backfired' ||
    decision.consentOutcome === 'resisted' ||
    yieldedSecret ||
    channel === 'psychological_pressure'
  ) {
    target.statements.push({
      turn: session.turn,
      text: primarySummary,
      mood: nextMood,
      tone: channel === 'psychological_pressure' || channel === 'intimidation_threat' ? 'pressuring' : 'neutral',
      reliabilityPercent: hasStatementCredibility ? decision.intelYield.reliabilityPercent : undefined,
      distortionMode: decision.intelYield.distortionMode,
    });
  }

  consequences.push(primarySummary);

  if (decision.consentOutcome === 'walked_out') {
    return {
      text: reasoningNotes,
      statusOverride: 'BLOCKED',
      updateKind: 'backfired',
      progressPercent: 100,
    };
  }
  if (
    decision.consentOutcome === 'immune_amused' ||
    decision.consentOutcome === 'backfired'
  ) {
    return {
      text: reasoningNotes,
      statusOverride: 'COMPLETED',
      updateKind: 'backfired',
      progressPercent: 100,
      reliabilityPercent: hasStatementCredibility ? decision.intelYield.reliabilityPercent : undefined,
    };
  }
  if (decision.consentOutcome === 'resisted') {
    return {
      text: reasoningNotes,
      statusOverride: 'COMPLETED',
      updateKind: 'resisted',
      progressPercent: 45,
    };
  }
  if (decision.consentOutcome === 'conditional') {
    return {
      text: reasoningNotes,
      statusOverride: 'COMPLETED',
      updateKind: 'progress',
      progressPercent: 65,
      reliabilityPercent: decision.intelYield.reliabilityPercent,
    };
  }

  return {
    text: reasoningNotes,
    statusOverride: 'COMPLETED',
    updateKind: 'completed',
    progressPercent: 100,
    reliabilityPercent: decision.intelYield.reliabilityPercent,
  };
}

type CharacterDeepProfileOutcome = 'refused' | 'stalled' | 'conditional' | 'complied' | 'walked_out';

function executeProfileAwarePsychPressure(
  session: GameSession,
  actor: ActorState,
  faction: FactionDef,
  pressureTarget: ActorState,
  consequences: string[],
  actionEventId?: string
): {
  text: string;
  statusOverride: DirectiveStatus;
  updateKind: DirectiveItem['lastUpdateKind'];
  progressPercent: number;
} {
  const step: PlannedActionStep = {
    id: `pressure_${pressureTarget.id}`,
    order: 1,
    label: `اعمال فشار محیطی و روانی بر ${pressureTarget.name}`,
    rawClause: `فشار محیطی و اتاق سرد روی ${pressureTarget.name}`,
    actionType: 'pressure_tactic',
    subTaskKind: 'psych_pressure',
    leverageChannel: 'psychological_pressure',
    targetActorRefs: [pressureTarget.id],
    intensity: 70,
    isPersistenceAttempt: false,
    desiredGoal: 'افزایش فشار روانی و شکستن مقاومت',
    estimatedTurns: 1,
  };
  const out = applyCausalGateOutcome(
    session,
    actor,
    faction,
    pressureTarget,
    step,
    consequences,
    actionEventId
  );
  return {
    text: out.text,
    statusOverride: out.statusOverride,
    updateKind: out.updateKind,
    progressPercent: out.progressPercent,
  };
}

function executeSpecialistRecruitmentStep(
  session: GameSession,
  actor: ActorState,
  faction: FactionDef,
  roleLabel: string,
  rawClause: string,
  target: ActorState | undefined,
  consequences: string[],
  actionEventId?: string,
  resourceChangesOut?: GameEvent['resourceChanges'],
  knowledgeUnlockedOut?: string[]
): {
  text: string;
  statusOverride?: DirectiveStatus;
  updateKind: DirectiveItem['lastUpdateKind'];
  progressPercent: number;
  reliabilityPercent?: number;
} {
  const domain = inferSpecialistDomain(`${roleLabel} ${rawClause}`);
  const spawnRes = spawnOrReuseSpecialist(session, actor, faction, {
    domain,
    customRoleLabel: roleLabel,
    rawText: `${roleLabel} ${rawClause}`,
    eventId: actionEventId,
    locationId: actor.locationId,
  });

  if (!spawnRes.ok || !spawnRes.specialist) {
    consequences.push(spawnRes.message);
    return {
      text: spawnRes.message,
      statusOverride: 'BLOCKED',
      updateKind: 'blocked',
      progressPercent: 100,
    };
  }

  if (resourceChangesOut && spawnRes.resourceChanges.length > 0) {
    resourceChangesOut.push(...spawnRes.resourceChanges);
  }

  const specialist = spawnRes.specialist;
  const report = generateSpecialistReport(session, specialist, target, { isFollowup: false });
  if (knowledgeUnlockedOut && report.discoveredFactIds.length > 0) {
    knowledgeUnlockedOut.push(...report.discoveredFactIds);
  }

  // Queue an independent follow-up report from this exact specialist 1 turn later
  const alreadyQueued = (session.pendingAftermaths ?? []).some(
    (p) => !p.resolved && p.kind === 'specialist_followup' && p.specialistActorId === specialist.id
  );
  if (!alreadyQueued) {
    enqueueAftermathSeeds(
      session,
      [buildSpecialistFollowupSeed(specialist, target, 1)],
      actor.id,
      actionEventId ?? `spec_${session.turn}`
    );
  }

  if (!spawnRes.reused) {
    consequences.push(`شخصیت متخصص جدید به پرونده اضافه شد: ${specialist.name} (${specialist.roleTitle}).`);
  }
  consequences.push(
    `گزارش ${specialist.name} (${specialist.expertise?.domainLabel ?? roleLabel}) با اعتبار ${report.reliabilityPercent}% ثبت شد.`
  );

  return {
    text: `${spawnRes.reused ? '' : `${spawnRes.message} `}${report.reportText}`,
    statusOverride: 'COMPLETED',
    updateKind: 'completed',
    progressPercent: 100,
    reliabilityPercent: report.reliabilityPercent,
  };
}

function executeCreativeActionPlanStep(
  session: GameSession,
  actor: ActorState,
  faction: FactionDef,
  step: PlannedActionStep,
  fallbackTargetActor: ActorState | undefined,
  consequences: string[],
  actionEventId?: string,
  resourceChangesOut?: GameEvent['resourceChanges'],
  knowledgeUnlockedOut?: string[]
): {
  text: string;
  statusOverride?: DirectiveStatus;
  updateKind: DirectiveItem['lastUpdateKind'];
  progressPercent: number;
  reliabilityPercent?: number;
} {
  const targetId = step.targetActorRefs[0] ?? fallbackTargetActor?.id;
  const target = targetId ? session.actors.find((a) => a.id === targetId) : undefined;

  if (step.actionType === 'recruit_specialist' || step.specialistRole) {
    const roleLabel = step.specialistRole ?? 'متخصص پرونده';
    return executeSpecialistRecruitmentStep(
      session,
      actor,
      faction,
      roleLabel,
      step.rawClause,
      target,
      consequences,
      actionEventId,
      resourceChangesOut,
      knowledgeUnlockedOut
    );
  }

  if (target && step.leverageChannel) {
    return applyCausalGateOutcome(
      session,
      actor,
      faction,
      target,
      step,
      consequences,
      actionEventId
    );
  }

  consequences.push(
    `بخش «${step.label}» به یک عملیات اجرایی معتبر نگاشت نشد و در وضعیت نیازمند شفاف‌سازی/تفسیر نشده (UNPARSED) باقی ماند.`
  );
  return {
    text: `بخش «${step.rawClause}» هنوز به عملیات واقعی موتور نگاشت نشده است؛ به‌جای ثبت تکمیل صوری، در وضعیت تفسیرنشده (۰٪) نگه داشته شد. لطفاً این بخش را دقیق‌تر با مشخص کردن هدف، شخص یا مکان بیان کنید.`,
    statusOverride: 'UNPARSED',
    updateKind: 'unparsed',
    progressPercent: 0,
  };
}

function recordKnowledgeTransfer(
  session: GameSession,
  params: Omit<KnowledgeTransferRecord, 'id' | 'timestamp'>
): void {
  if (!session.knowledgeTransfers) session.knowledgeTransfers = [];
  const dup = session.knowledgeTransfers.some(
    (k) =>
      k.turn === params.turn &&
      k.fromActorId === params.fromActorId &&
      k.toActorId === params.toActorId &&
      k.channel === params.channel &&
      ((params.testimonyId && k.testimonyId === params.testimonyId) ||
        (params.knowledgeId && k.knowledgeId === params.knowledgeId) ||
        (!params.testimonyId && !params.knowledgeId && k.factSummary === params.factSummary))
  );
  if (dup) return;
  session.knowledgeTransfers.push({
    ...params,
    id: `ktr_${params.turn}_${params.fromActorId}_${params.toActorId}_${session.knowledgeTransfers.length + 1}`,
    timestamp: new Date().toISOString(),
  });
  if (session.knowledgeTransfers.length > 120) {
    session.knowledgeTransfers = session.knowledgeTransfers.slice(-120);
  }
}

function normalizeNpcFirstPersonPersian(text: string): string {
  return text
    .replace(/من\s+نامطمئن\s+است/g, 'مطمئن نیستم')
    .replace(/نامطمئن\s+است\s*\/\s*مشاهده\s+مستقیمی\s+نداشت[هه‌]*[‌ ]*ام/g, 'مطمئن نیستم / مشاهده مستقیمی نداشته‌ام')
    .replace(/نامطمئن\s+است(?=\s|$|[.،/])/g, 'مطمئن نیستم');
}

function isUncertaintyDenialHint(text: string): boolean {
  return /مطمئن\s+نیستم|نامطمئن|اطلاعی\s+ندارم|مشاهده\s+مستقیمی\s+نداشت|خبر\s+ندارم|نمی[‌ ]?دانم/.test(
    text
  );
}

function buildStructuredNpcResponse(params: {
  session: GameSession;
  npc: ActorState;
  actor: ActorState;
  tone: InterrogationTone;
  trustBefore: number;
  trustAfter: number;
  testimony?: NpcTestimonyDef;
  secretFact?: KnowledgeRecord;
  reactionProposal?: CharacterReactionProposal;
  dialogueUtterance?: string;
  softConstraints: string[];
  chosenQuestion?: string;
}): StructuredNpcResponse {
  const {
    session,
    npc,
    tone,
    trustBefore,
    trustAfter,
    testimony,
    secretFact,
    reactionProposal,
    softConstraints,
    chosenQuestion,
  } = params;

  const remainingUnrevealed = findTargetUnrevealedTestimonies(session, npc.id);
  const withheldDueToTrust = Boolean(
    reactionProposal?.willingToShareSecret === false ||
      (!testimony && !secretFact && (remainingUnrevealed.length > 0 || trustAfter < 50)) ||
      (remainingUnrevealed.length > 0 && trustAfter < 55)
  );

  const toneDelta =
    tone === 'friendly' ? 11 : tone === 'accusing' ? -12 : tone === 'pressuring' ? -5 : 4;
  const securityPenalty = -Math.max(5, Math.round(npc.stress * 0.3));
  const rawScoreFactors: Array<{ label: string; delta: number }> = [
    { label: `اعتماد پایه (${trustBefore}%)`, delta: trustBefore - 50 },
    {
      label:
        tone === 'friendly'
          ? 'لحن آرام و حمایتی'
          : tone === 'accusing'
            ? 'لحن اتهام‌زننده'
            : tone === 'pressuring'
              ? 'فشار و تنش بازجویی'
              : 'پرس‌وجوی خنثی',
      delta: toneDelta,
    },
    { label: `احتیاط و ریسک امنیتی (استرس ${npc.stress}%)`, delta: securityPenalty },
  ].slice(0, 3);

  const directObservations: string[] = [];
  const indirectReports: string[] = [];
  const testimonySourceKind = testimony ? classifyTestimonySourceKind(testimony) : undefined;
  const allowProposalDirectObs =
    Boolean(reactionProposal?.directObservations && reactionProposal.directObservations.length > 0);
  const proposalSpokenRaw = reactionProposal?.spokenHint?.trim();
  const proposalSpokenClean = proposalSpokenRaw
    ? normalizeNpcFirstPersonPersian(proposalSpokenRaw)
    : undefined;
  const proposalIsUncertainty = Boolean(proposalSpokenClean && isUncertaintyDenialHint(proposalSpokenClean));
  const secretWithheld = reactionProposal?.willingToShareSecret === false;

  if (allowProposalDirectObs && reactionProposal?.directObservations) {
    directObservations.push(
      ...reactionProposal.directObservations.map((d) => normalizeNpcFirstPersonPersian(d))
    );
  } else {
    if (testimony && !secretWithheld) {
      if (testimonySourceKind === 'direct_observation') {
        directObservations.push(testimony.statement);
      } else if (testimonySourceKind) {
        indirectReports.push(
          `[${labelTestimonySourceKindFa(testimonySourceKind)}] ${testimony.statement}`
        );
      }
    }
    if (secretFact && !withheldDueToTrust && !secretWithheld) {
      directObservations.push(secretFact.content);
    }
    if (directObservations.length === 0 && indirectReports.length === 0) {
      const npcLocName =
        session.locations.find((l) => l.id === npc.locationId)?.name ?? 'محل حضور';
      directObservations.push(
        `${npc.name} حضور خود در «${npcLocName}» را تأیید می‌کند، اما تا این لحظه مشاهده مستقیم عینیِ تازه‌ای گزارش نکرده است.`
      );
    }
  }

  // If testimony was legitimately revealed and is non-direct while proposal supplied direct obs only, keep provenance explicit
  if (
    allowProposalDirectObs &&
    testimony &&
    !secretWithheld &&
    testimonySourceKind &&
    testimonySourceKind !== 'direct_observation' &&
    !indirectReports.some((r) => r.includes(testimony.statement))
  ) {
    indirectReports.push(
      `[${labelTestimonySourceKindFa(testimonySourceKind)}] ${testimony.statement}`
    );
  }

  const inferences: string[] =
    reactionProposal?.inferences && reactionProposal.inferences.length > 0
      ? reactionProposal.inferences.map((inf) => normalizeNpcFirstPersonPersian(inf))
      : [
          withheldDueToTrust
            ? `${npc.name} حدس می‌زند صحبت درباره جزئیات حساس بدون تضمین حفاظت ممکن است برایش خطر شغلی یا امنیتی ایجاد کند.`
            : `${npc.name} احتمال می‌دهد رخدادهای اخیر با جابه‌جایی غیرعادی زمان شیفت در ارتباط باشد.`,
        ];

  const unknowns: string[] =
    reactionProposal?.unknowns && reactionProposal.unknowns.length > 0
      ? reactionProposal.unknowns.map((u) => normalizeNpcFirstPersonPersian(u))
      : [
          `هویت قطعی طراح اصلی یا جزئیات خارج از محدوده دید مستقیم ${npc.name} در این لحظه برای او نامشخص است.`,
        ];

  const withheldReason = withheldDueToTrust
    ? reactionProposal?.withheldReason ??
      `${npc.name} به‌دلیل نگرانی از لو رفتن هویت و نبود تضمین کامل امنیت (اعتماد ${trustAfter}%) فعلاً از بیان بخش‌های حساس خودداری می‌کند.`
    : undefined;

  // Prevent internal contradiction: never emit an uncertainty denial in spokenReply
  // while simultaneously disclosing a testimony or secret in directObservations/indirectReports!
  let spokenReply: string;
  if (testimony && !secretWithheld && (!proposalSpokenClean || proposalIsUncertainty)) {
    const sourceLabel = labelTestimonySourceKindFa(testimonySourceKind ?? 'indirect_report');
    if (testimonySourceKind === 'direct_observation') {
      spokenReply = testimony.statement;
    } else if (testimony.statement.startsWith(npc.name)) {
      spokenReply = `بر اساس ${sourceLabel} (نه مشاهده عینی مستقیم) — ${testimony.statement}`;
    } else {
      spokenReply = `${npc.name} (بر اساس ${sourceLabel}، نه مشاهده عینی مستقیم) می‌گوید: ${testimony.statement}`;
    }
  } else if (proposalSpokenClean) {
    spokenReply = proposalSpokenClean;
  } else if (testimony && !secretWithheld) {
    spokenReply = testimony.statement;
  } else if (withheldDueToTrust) {
    spokenReply = `${npc.name} با احتیاط مکث می‌کند: «فقط درباره چیزی که مطمئنم صحبت می‌کنم؛ تا وقتی امنیتم تضمین نشود نمی‌توانم فراتر از این ریسک کنم.»`;
  } else {
    spokenReply = `${npc.name} با لحن متعادل توضیح می‌دهد مشاهداتش را در همین چارچوب محدود در اختیارتان می‌گذارد.`;
  }

  const finalReply =
    chosenQuestion && !spokenReply.includes(chosenQuestion)
      ? `${spokenReply}\n[پرسش ${npc.name}: «${chosenQuestion}»]`
      : spokenReply;

  // Keep references to softConstraints meaningful for downstream callers
  void softConstraints;

  return {
    actorId: npc.id,
    actorName: npc.name,
    spokenReply: finalReply,
    directObservations,
    indirectReports: indirectReports.length > 0 ? indirectReports : undefined,
    inferences,
    unknowns,
    withheldDueToTrust,
    withheldReason,
    scoreFactors: rawScoreFactors,
  };
}

function formatStructuredNpcNarrative(res: StructuredNpcResponse, tone: InterrogationTone): string {
  const toneBadge =
    tone === 'friendly'
      ? ' (فضای آرام و مطمئن)'
      : tone === 'accusing'
        ? ' (برخورد تند و اتهام‌زننده)'
        : '';
  const sections: string[] = [
    `گفت‌وگو با ${res.actorName}${toneBadge}: ${res.spokenReply}`,
  ];
  if (res.directObservations.length > 0) {
    sections.push(
      `• مشاهدات مستقیم عینی:\n${res.directObservations.map((d) => `  - ${d}`).join('\n')}`
    );
  }
  if (res.indirectReports && res.indirectReports.length > 0) {
    sections.push(
      `• بازخوانی سند / شنیده‌های غیرمستقیم:\n${res.indirectReports.map((r) => `  - ${r}`).join('\n')}`
    );
  }
  sections.push(
    `• استنباط و حدس شخصیت:\n${res.inferences.map((inf) => `  - ${inf}`).join('\n')}`
  );
  sections.push(
    `• نادانسته‌ها:\n${res.unknowns.map((u) => `  - ${u}`).join('\n')}`
  );
  if (res.withheldDueToTrust && res.withheldReason) {
    sections.push(`• دلیل احتیاط: ${res.withheldReason}`);
  }
  return sections.join('\n');
}

const PROHIBITION_LABELS_FA: Record<string, string> = {
  read_only: 'فقط‌خواندنی (بدون تغییر جهان)',
  no_summon: 'احضار ممنوع',
  no_report_request: 'درخواست گزارش ممنوع',
  no_new_task: 'ایجاد تسک جدید ممنوع',
  no_npc_activation: 'فعال‌سازی NPC ممنوع',
  no_npc_movement: 'جابه‌جایی NPC ممنوع',
  no_new_event: 'ایجاد رویداد جدید ممنوع',
  no_time_advance: 'پیشروی زمان ممنوع',
  no_search: 'جست‌وجو/بازرسی ممنوع',
  no_enter: 'ورود به مکان ممنوع',
  no_touch_evidence: 'دست‌زدن به مدرک ممنوع',
  no_allocate_crew: 'تخصیص نیرو ممنوع',
  no_resource_spend: 'مصرف منبع/بودجه ممنوع',
  no_threat_or_pressure: 'فشار یا تهدید ممنوع',
  no_unverified_assumption: 'حدس تاییدنشده ممنوع',
};

function labelProhibitionFa(type: string): string {
  return PROHIBITION_LABELS_FA[type] ?? type;
}

function summarizeStepText(text: string, maxLen = 190): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (flat.length <= maxLen) return flat;
  return `${flat.slice(0, maxLen - 1).trimEnd()}…`;
}

const CHANNEL_LABELS_FA: Record<string, string> = {
  empathy_safety: 'همدلی و ایجاد امنیت',
  logical_evidence: 'استدلال و سند',
  psychological_pressure: 'فشار روانی',
  intimidation_threat: 'تهدید',
  bribery_incentive: 'مشوق مالی',
  flattery_ego: 'تمجید و اعتبار',
  social_intoxication: 'نرم‌سازی اجتماعی',
  bluff_deception: 'بلوف',
  peer_pressure: 'فشار جمعی',
  authority_order: 'دستور سلسله‌مراتبی',
};

export function resolveAction(
  currentSession: GameSession,
  submission: ActionSubmission
): { session: GameSession; event: GameEvent; triggeredEvents: GameEvent[] } {
  const session = deepClone(currentSession);
  ensureSessionCapacityAndClock(session);
  const gameTimeBeforeTurn = session.gameTimeMinutes;
  const chapterBeforeTurn = session.chapter;
  ensureAllActorDeepProfiles(session);
  ensureAllActorsCognitiveStack(session);
  const rawCommand = submission.rawCommand.trim();
  const isAutonomous = Boolean(submission.isAutonomous);
  const actor =
    session.actors.find((a) => a.id === (submission.actorId ?? session.activeActorId)) ??
    session.actors[0];
  const actorLocBeforeTurn = actor.locationId;
  const actorStressBeforeTurn = actor.stress;
  const actorFatigueBeforeTurn = actor.fatigue;
  const faction = session.factions.find((f) => f.id === actor.factionId) ?? session.factions[0];
  const targetTrustBeforeMap = new Map<string, number>();
  const targetMoodBeforeMap = new Map<string, string>();
  const targetStressBeforeMap = new Map<string, number>();
  const targetLocBeforeMap = new Map<string, string>();
  for (const a of session.actors) {
    targetMoodBeforeMap.set(a.id, a.mood);
    targetStressBeforeMap.set(a.id, a.stress);
    targetLocBeforeMap.set(a.id, a.locationId);
  }
  for (const r of session.relationships) {
    if (r.toId === actor.id) targetTrustBeforeMap.set(r.fromId, r.trust);
  }
  const eventId = `ev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;

  const resolvedModelLabel =
    submission.aiParserModelLabel ??
    submission.aiProviderUsed ??
    (submission.parsedIntentOverride?.source === 'ai_parser' ? 'ai_parser_unknown' : 'rule_engine');
  const parserSourceForTrace: TurnDecisionTrace['parserSource'] = submission.aiFallbackReason
    ? 'rule_engine_fallback'
    : submission.parsedIntentOverride?.source === 'ai_parser' ||
        Boolean(submission.actionPlanOverride) ||
        Boolean(submission.commandEnvelopeOverride)
      ? 'ai_plan'
      : 'rule_engine';

  // Phase 1: Hard READ_ONLY / EXTERNAL_OBSERVATION short-circuit BEFORE any mutation,
  // clock advancement, resource cost, scheduler tick, opponent turn, or NPC autonomous loop!
  const extractedConstraints = isAutonomous
    ? { prohibitions: [], affirmativeClauses: [rawCommand], negatedClauses: [], metaClauses: [] }
    : extractProhibitions(rawCommand, session);
  const dialogueMeta = isAutonomous
    ? { dialogueUtterance: undefined, softConstraints: [], expectedOutputShape: [] }
    : extractDialogueAndSoftConstraints(rawCommand);

  const commandEnvelope: CommandEnvelope | null = isAutonomous
    ? null
    : resolveCommandEnvelope({
        rawCommand,
        aiPlanRaw: submission.actionPlanOverride,
        envelopeOverride: submission.commandEnvelopeOverride,
        session,
        excludeActorId: actor.id,
        localProhibitions: extractedConstraints.prohibitions,
      });
  const effectiveProhibitions = commandEnvelope?.prohibitions ?? extractedConstraints.prohibitions;

  const readOnlyKind = isAutonomous
    ? null
    : detectReadOnlyQueryKind(rawCommand, effectiveProhibitions);
  if (readOnlyKind && rawCommand) {
    const pureSnapshot = deepClone(currentSession);
    const queryResult =
      readOnlyKind === 'SINGLE_EVENT_AUDIT'
        ? executeSingleEventAudit(pureSnapshot, rawCommand)
        : readOnlyKind === 'ACTOR_STATE_QUERY'
          ? executeActorStateQuery(pureSnapshot, rawCommand)
          : readOnlyKind === 'STATE_VALIDATION_AUDIT'
            ? executeStateValidationAudit(pureSnapshot, actor.id, rawCommand)
            : readOnlyKind === 'EVENT_LOG_REPORT'
              ? executeEventLogReport(pureSnapshot, rawCommand)
              : readOnlyKind === 'EXTERNAL_OBSERVATION'
                ? executeExternalObservation(
                    pureSnapshot,
                    actor.id,
                    submission.targetLocationId,
                    rawCommand
                  )
                : executeWorldStateReport(pureSnapshot, actor.id);
    const detectedMode: CommandExecutionMode =
      readOnlyKind === 'EXTERNAL_OBSERVATION' ? 'OBSERVE_EXTERNAL' : 'READ_ONLY';
    const roObjective =
      detectedMode === 'OBSERVE_EXTERNAL'
        ? `مشاهده بیرونی ${queryResult.targetLocationId ? (pureSnapshot.locations.find((l) => l.id === queryResult.targetLocationId)?.name ?? 'محیط') : 'صحنه'} بدون ورود`
        : readOnlyKind === 'SINGLE_EVENT_AUDIT'
          ? 'ممیزی فقط‌خواندنی تک‌رویداد با شناسه'
          : readOnlyKind === 'ACTOR_STATE_QUERY'
            ? 'استعلام فقط‌خواندنی فیلدهای وضعیت شخصیت'
            : readOnlyKind === 'STATE_VALIDATION_AUDIT'
              ? 'ممیزی و تطبیق گزارش با وضعیت واقعی State'
              : readOnlyKind === 'EVENT_LOG_REPORT'
                ? 'گزارش خواندنی از رویدادهای ثبت‌شده پرونده'
                : 'گزارش خواندنی از وضعیت فعلی جهان';
    const rawEnvObj = commandEnvelope?.primaryObjective?.trim();
    const isTruncatedRawEcho =
      !rawEnvObj ||
      (rawCommand.length > 40 && rawCommand.startsWith(rawEnvObj.slice(0, 24)));
    const cleanSoftConstraints = (
      commandEnvelope?.softConstraints ?? dialogueMeta.softConstraints
    ).filter((sc) => sc.trim().length > 0 && sc.trim() !== rawCommand && sc.trim().length <= 85);
    const trace: TurnDecisionTrace = {
      parserSource: parserSourceForTrace,
      modelLabel: resolvedModelLabel,
      aiFallbackReason: submission.aiFallbackReason,
      detectedMode,
      primaryObjective: isTruncatedRawEcho ? roObjective : rawEnvObj,
      extractedProhibitions: effectiveProhibitions.map((p) => p.type),
      prohibitionLabels: Array.from(new Set(effectiveProhibitions.map((p) => labelProhibitionFa(p.type)))),
      softConstraints: cleanSoftConstraints,
      acceptedStepIds: [],
      vetoedSteps: [],
      unparsedFragments: [],
      stepOutcomes: [
        {
          id: 'step_readonly',
          label: roObjective,
          actionKind: detectedMode.toLowerCase(),
          targetLabel: queryResult.targetLocationId
            ? pureSnapshot.locations.find((l) => l.id === queryResult.targetLocationId)?.name
            : undefined,
          status: 'COMPLETED',
          resultSummary:
            detectedMode === 'OBSERVE_EXTERNAL'
              ? 'مشاهده بیرونی بدون ورود و بدون هیچ تغییری در جهان ثبت شد.'
              : 'گزارش بدون پیشروی زمان، بدون مصرف منبع و بدون تغییر NPCها تولید شد.',
        },
      ],
      timeDeltaMinutes: 0,
      resourceDeltaCount: 0,
      mutatedActorIds: [],
      preActionReasoningUsed: false,
    };
    const roEvent: GameEvent = {
      id: `ev_ro_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      sessionId: pureSnapshot.id,
      turn: pureSnapshot.turn,
      gameTimeMinutes: pureSnapshot.gameTimeMinutes,
      realTimestamp: new Date().toISOString(),
      actorId: actor.id,
      actorName: actor.name,
      factionId: faction.id,
      targetLocationId: queryResult.targetLocationId,
      eventType: 'ACTION',
      intent: 'TEAM_BRIEF',
      rawCommand,
      resultStatus: 'SUCCESS',
      narrativeText: queryResult.narrativeText,
      toneAtCreation: pureSnapshot.tone,
      visibility: 'ACTOR_ONLY',
      allowedFactionIds: [faction.id],
      allowedActorIds: [actor.id],
      deliveredToActorIds: [actor.id],
      resourceChanges: [],
      estimatedDurationMinutes: 0,
      actualTimeDeltaMinutes: 0,
      estimatedResourceCosts: [],
      actualResourceChanges: [],
      knowledgeUnlockedIds: [],
      evidenceUnlockedIds: [],
      triggeredEventIds: [],
      consequences: queryResult.consequences,
      resolutionSteps: [
        {
          step: 1,
          label: 'حالت اجرا',
          status: 'info',
          detail:
            detectedMode === 'OBSERVE_EXTERNAL'
              ? 'مشاهده بیرونی بدون ورود و بدون تغییر وضعیت جهان'
              : 'گزارش فقط‌خواندنی (READ ONLY) بدون تغییر زمان، منابع یا NPCها',
        },
      ],
      aiProviderUsed: resolvedModelLabel,
      executionStatus: 'COMPLETED',
      decisionTrace: trace,
      initiator: 'player',
      involvedActorIds: [actor.id],
      stateDeltas: [],
    };
    return { session: pureSnapshot, event: roEvent, triggeredEvents: [] };
  }

  const localParsed = parseActionCommand(rawCommand, session, actor.id);
  const parsed = isAutonomous
    ? (submission.parsedIntentOverride ?? localParsed)
    : reconcileParsedIntent(rawCommand, localParsed, submission.parsedIntentOverride, session, actor.id);

  // Phase 3: Build decomposedSubTasks cleanly from CommandEnvelope without blind Regex+AI Union!
  // When AI returned valid actions, ONLY AI actions run; local regex steps are NEVER injected on top.
  const decomposedSubTasks: DecomposedSubTask[] = [];
  const getSubKey = (st: DecomposedSubTask) =>
    st.id ?? `${st.kind}_${st.targetActorId ?? ''}_${st.title}`;
  const planStepBySubTaskId = new Map<string, PlannedActionStep>();

  if (!isAutonomous && commandEnvelope) {
    for (const pStep of commandEnvelope.actions) {
      const cat = classifyCommandCategory(pStep.stepIntent ?? parsed.intent, pStep.rawClause);
      const createdSub: DecomposedSubTask = {
        id: `sub_${pStep.id}`,
        kind: pStep.subTaskKind,
        title: pStep.label,
        rawSnippet: pStep.rawClause,
        category: cat.category,
        categoryLabel: cat.label,
        targetActorId: pStep.targetActorRefs[0],
        targetLocationId: pStep.targetLocationRef,
        requiresMultiTurn: false,
        etaTurns: Math.max(1, pStep.estimatedTurns),
        clauseTone: pStep.clauseTone,
        requestedManpower: pStep.requestedManpower,
        stepIntent: pStep.stepIntent,
        sequenceIndex: pStep.sequenceIndex ?? pStep.order,
      };
      decomposedSubTasks.push(createdSub);
      planStepBySubTaskId.set(getSubKey(createdSub), pStep);
    }
  }

  const dialogueOnly =
    !isAutonomous && isDialogueOnlyCommand(rawCommand, effectiveProhibitions);
  const constraintGate = isAutonomous
    ? {
        allowedSubTasks: decomposedSubTasks,
        vetoedSteps: [],
        vetoedPrimaryIntent: false,
        blockEnterLocation: false,
        blockSearch: false,
        blockSummon: false,
        blockTimeAdvance: false,
        blockResourceSpend: false,
        toneOverride: undefined,
        blockedAllByUnparsed: false,
        unparsedFragments: [],
      }
    : enforceCommandConstraints({
        rawCommand,
        primaryIntent: submission.intentOverride ?? parsed.intent,
        targetActorId: submission.targetId ?? parsed.targetActorId,
        subTasks: decomposedSubTasks,
        prohibitions: effectiveProhibitions,
        unparsedFragments: commandEnvelope?.unparsedFragments ?? [],
        isReadOnlyQuery: false,
        dialogueOnly,
      });

  // Replace decomposedSubTasks strictly with gate-approved tasks so vetoed LLM/regex steps NEVER run!
  decomposedSubTasks.splice(0, decomposedSubTasks.length, ...constraintGate.allowedSubTasks);

  const isUnclearAiPlan =
    !isAutonomous &&
    !dialogueOnly &&
    commandEnvelope?.source === 'ai_plan' &&
    ((commandEnvelope.mode === 'CLARIFICATION_REQUIRED' && decomposedSubTasks.length === 0) ||
      (/نامفهوم|نامشخص|بی\s*معن|نامعتبر|گنگ/.test(commandEnvelope.primaryObjective ?? '') &&
        decomposedSubTasks.every((s) => s.kind === 'general')));

  if (
    !isAutonomous &&
    (constraintGate.vetoedPrimaryIntent || constraintGate.blockedAllByUnparsed || isUnclearAiPlan)
  ) {
    const pureSnapshot = deepClone(currentSession);
    const gateUnparsedFragments =
      constraintGate.unparsedFragments.length > 0
        ? constraintGate.unparsedFragments
        : isUnclearAiPlan && rawCommand
          ? [rawCommand]
          : [];
    const gateStepOutcomes: InterpretedStepOutcome[] = [
      ...constraintGate.vetoedSteps.map((v, idx) => ({
        id: `veto_${idx + 1}`,
        label: v.stepLabel,
        actionKind: 'vetoed',
        status: 'VETOED' as const,
        vetoRule: labelProhibitionFa(v.rule),
        resultSummary: v.reason,
      })),
      ...gateUnparsedFragments.map((frag, idx) => ({
        id: `unparsed_${idx + 1}`,
        label: frag,
        actionKind: 'unparsed',
        status: 'UNPARSED' as const,
        resultSummary: 'به هیچ عملیات اجرایی قطعی نگاشت نشد و تغییری ایجاد نکرد.',
      })),
    ];
    const trace: TurnDecisionTrace = {
      parserSource: parserSourceForTrace,
      modelLabel: resolvedModelLabel,
      aiFallbackReason: submission.aiFallbackReason,
      detectedMode: 'CLARIFICATION_REQUIRED',
      primaryObjective: commandEnvelope?.primaryObjective || undefined,
      dialogueUtterance: commandEnvelope?.dialogueUtterance ?? dialogueMeta.dialogueUtterance,
      extractedProhibitions: effectiveProhibitions.map((p) => p.type),
      prohibitionLabels: Array.from(new Set(effectiveProhibitions.map((p) => labelProhibitionFa(p.type)))),
      softConstraints: commandEnvelope?.softConstraints ?? dialogueMeta.softConstraints,
      acceptedStepIds: [],
      vetoedSteps: constraintGate.vetoedSteps,
      unparsedFragments: gateUnparsedFragments,
      stepOutcomes: gateStepOutcomes,
      timeDeltaMinutes: 0,
      resourceDeltaCount: 0,
      mutatedActorIds: [],
      preActionReasoningUsed: false,
    };
    const isVeto = constraintGate.vetoedPrimaryIntent;
    const msg = isVeto
      ? constraintGate.vetoedPrimaryReason ?? 'این دستور به‌دلیل تضاد با محدودیت‌های صریح شما متوقف شد.'
      : `دستور قابل نگاشت قطعی به یک عملیات اجرایی معتبر نبود؛ هیچ زمان یا منبعی مصرف نشد. لطفاً هدف، شخص یا مکان را دقیق‌تر بنویسید.\nبخش‌های نامفهوم: ${gateUnparsedFragments.slice(0, 3).join(' · ')}`;
    const blockedEv: GameEvent = {
      id: `ev_gate_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      sessionId: pureSnapshot.id,
      turn: pureSnapshot.turn,
      gameTimeMinutes: pureSnapshot.gameTimeMinutes,
      realTimestamp: new Date().toISOString(),
      actorId: actor.id,
      actorName: actor.name,
      factionId: faction.id,
      eventType: 'ACTION',
      intent: submission.intentOverride ?? parsed.intent,
      rawCommand,
      resultStatus: isVeto ? 'BLOCKED' : 'NEEDS_CLARIFICATION',
      narrativeText: msg,
      toneAtCreation: pureSnapshot.tone,
      visibility: 'ACTOR_ONLY',
      allowedFactionIds: [faction.id],
      allowedActorIds: [actor.id],
      resourceChanges: [],
      knowledgeUnlockedIds: [],
      evidenceUnlockedIds: [],
      triggeredEventIds: [],
      consequences: [
        ...constraintGate.vetoedSteps.map((v) => `وتو (${v.rule}): ${v.stepLabel}`),
        ...(isVeto ? [msg] : ['هیچ تغییری در وضعیت جهان یا منابع ایجاد نشد.']),
      ],
      resolutionSteps: [
        {
          step: 1,
          label: 'گیت محدودیت و شفاف‌سازی',
          status: 'warn',
          detail: isVeto ? 'عملیات متناقض با محدودیت‌های صریح رد شد.' : 'دستور پیش از اجرا متوقف شد (UNPARSED).',
        },
      ],
      aiProviderUsed: resolvedModelLabel,
      executionStatus: 'BLOCKED',
      decisionTrace: trace,
      initiator: 'player',
      involvedActorIds: [actor.id],
      stateDeltas: [],
    };
    return { session: pureSnapshot, event: blockedEv, triggeredEvents: [] };
  }

  const subTaskResults: SubTaskResolutionResult[] = [];
  const primarySubTaskActorId =
    decomposedSubTasks.find((s) => s.kind === 'profile_lookup' && s.targetActorId)?.targetActorId ??
    (decomposedSubTasks.length > 0 ? decomposedSubTasks[0]?.targetActorId : undefined);
  const aiPrimaryActorId =
    commandEnvelope?.source === 'ai_plan'
      ? (commandEnvelope.actions.find((a) => a.subTaskKind === 'profile_lookup' && a.targetActorRefs[0])?.targetActorRefs[0] ??
          commandEnvelope.actions[0]?.targetActorRefs[0])
      : undefined;
  const aiExplicitlyHasNoActorTarget =
    !isAutonomous &&
    commandEnvelope?.source === 'ai_plan' &&
    commandEnvelope.actions.length > 0 &&
    commandEnvelope.actions.every((a) => a.targetActorRefs.length === 0) &&
    !submission.targetId &&
    submission.parsedIntentOverride?.targetActorId === undefined;
  const resolvedTargetActorId =
    submission.targetId ??
    (commandEnvelope?.source === 'ai_plan'
      ? (aiPrimaryActorId ?? (aiExplicitlyHasNoActorTarget ? undefined : parsed.targetActorId))
      : (primarySubTaskActorId ?? parsed.targetActorId));
  const resolvedTargetLocId = submission.targetLocationId ?? parsed.targetLocationId;

  const targetActor = resolvedTargetActorId
    ? session.actors.find((a) => a.id === resolvedTargetActorId)
    : undefined;
  const targetLocation = resolvedTargetLocId
    ? session.locations.find((l) => l.id === resolvedTargetLocId)
    : undefined;

  const visibility: VisibilityScope =
    submission.visibility ?? parsed.visibilityHint ?? 'TEAM_ONLY';
  const steps: ResolutionStep[] = [];
  const triggeredEvents: GameEvent[] = [];
  let structuredNpcResponse: StructuredNpcResponse | undefined;

  if (!rawCommand) {
    const emptyEvent: GameEvent = {
      id: eventId,
      sessionId: session.id,
      turn: session.turn,
      gameTimeMinutes: session.gameTimeMinutes,
      realTimestamp: new Date().toISOString(),
      actorId: actor.id,
      actorName: actor.name,
      factionId: faction.id,
      eventType: 'ACTION',
      resultStatus: 'NEEDS_CLARIFICATION',
      narrativeText: 'لطفاً دستور یا اقدام مورد نظرتان را وارد کنید.',
      toneAtCreation: session.tone,
      visibility: 'ACTOR_ONLY',
      allowedFactionIds: [faction.id],
      allowedActorIds: [actor.id],
      resourceChanges: [],
      knowledgeUnlockedIds: [],
      evidenceUnlockedIds: [],
      triggeredEventIds: [],
      consequences: [],
      resolutionSteps: [],
      snapshotState: captureCompactSnapshot(session),
    };
    return { session, event: emptyEvent, triggeredEvents };
  }

  if (!isAutonomous && !submission.targetId) {
    const actorAmbiguities = detectActorReferenceAmbiguity(rawCommand, session, actor.id);
    if (actorAmbiguities.length > 0) {
      const firstAmb = actorAmbiguities[0];
      const candNames = firstAmb.candidateIds
        .map((id) => session.actors.find((a) => a.id === id)?.name)
        .filter((n): n is string => Boolean(n));
      const clarifyEvent: GameEvent = {
        id: eventId,
        sessionId: session.id,
        turn: session.turn,
        gameTimeMinutes: session.gameTimeMinutes,
        realTimestamp: new Date().toISOString(),
        actorId: actor.id,
        actorName: actor.name,
        factionId: faction.id,
        eventType: 'ACTION',
        intent: parsed.intent,
        rawCommand,
        resultStatus: 'NEEDS_CLARIFICATION',
        narrativeText: `نام «${firstAmb.token}» بین بیش از یک نفر مشترک است (${candNames.join(' یا ')}). لطفاً با نام کامل مشخص کنید منظورتان کدام‌یک است.`,
        toneAtCreation: session.tone,
        visibility: 'ACTOR_ONLY',
        allowedFactionIds: [faction.id],
        allowedActorIds: [actor.id],
        resourceChanges: [],
        knowledgeUnlockedIds: [],
        evidenceUnlockedIds: [],
        triggeredEventIds: [],
        consequences: ['نیازمند شفاف‌سازی نام دقیق شخصیت هدف پیش از اجرا.'],
        resolutionSteps: [
          { step: 1, label: 'دریافت دستور', status: 'pass', detail: rawCommand },
          {
            step: 2,
            label: 'تشخیص ابهام در نام شخصیت',
            status: 'warn',
            detail: `چند گزینه هم‌نام برای «${firstAmb.token}»: ${candNames.join('، ')}`,
          },
        ],
        snapshotState: captureCompactSnapshot(session),
      };
      session.eventLog.push(clarifyEvent);
      return { session, event: clarifyEvent, triggeredEvents };
    }
  }

  // Step 1: Receive command
  steps.push({ step: 1, label: 'دریافت دستور', status: 'pass', detail: rawCommand });

  // Step 2: Extract Intent (supports AI parser override or local deterministic parser)
  const rawSelectedIntent = submission.intentOverride ?? parsed.intent;
  const intent =
    dialogueOnly &&
    resolvedTargetActorId &&
    (rawSelectedIntent === 'INVESTIGATE' ||
      rawSelectedIntent === 'SUMMON_ACTOR' ||
      rawSelectedIntent === 'MOVE' ||
      rawSelectedIntent === 'CUSTOM')
      ? 'NEGOTIATE'
      : rawSelectedIntent;
  const step2ParserLabel =
    parserSourceForTrace === 'ai_plan'
      ? `مفسر هوش مصنوعی (${resolvedModelLabel})`
      : parserSourceForTrace === 'rule_engine_fallback'
        ? `مفسر قوانین داخلی (بازگشت از هوش مصنوعی${submission.aiFallbackReason ? `: ${submission.aiFallbackReason}` : ''})`
        : parsed.source === 'ai_parser'
          ? `مفسر هوش مصنوعی (${resolvedModelLabel})`
          : 'مفسر قوانین داخلی (rule_engine)';
  steps.push({
    step: 2,
    label: 'استخراج نیت (Intent)',
    status: parserSourceForTrace === 'ai_plan' || parsed.source === 'ai_parser' ? 'pass' : 'info',
    detail: `${intent} · منبع: ${step2ParserLabel}${parsed.reasoning ? ` (${parsed.reasoning})` : ''}`,
  });

  // Step 3: Actor & Target
  steps.push({
    step: 3,
    label: 'شناسایی بازیگر و هدف',
    status: 'pass',
    detail: `بازیگر: ${actor.name} · هدف: ${targetActor?.name ?? targetLocation?.name ?? 'محیط صحنه'}`,
  });

  // Step 4: Access Level & L0 Physical/Era/Authority Gate (supports partial execution in multi-part turns!)
  const actorLoc = session.locations.find((l) => l.id === actor.locationId);
  const isMultiPartTurn = !isAutonomous && decomposedSubTasks.length >= 2;
  const l0Global = evaluateL0ActorGate(
    session,
    actor,
    intent,
    rawCommand,
    targetLocation,
    targetActor
  );
  // In compound turns, global check only validates actor capability; era/authority/access are evaluated per step!
  let accessOk = isMultiPartTurn
    ? actor.active
    : actor.active && l0Global.eraOk && l0Global.authorityOk;
  let accessFailReason = !actor.active
    ? `شخصیت «${actor.name}» در حال حاضر فعال نیست.`
    : !isMultiPartTurn && (!l0Global.eraOk || !l0Global.authorityOk)
      ? l0Global.reasons[0] ?? 'محدودیت بنیادین (L0) مانع اجرای دستور است.'
      : '';

  if (accessOk && !l0Global.physicalOk && ((actor.cognitive?.l3State.injury ?? 0) >= 85 || actor.fatigue >= 95)) {
    accessOk = false;
    accessFailReason = l0Global.reasons[0] ?? 'محدودیت فیزیکی مانع انجام این دستور است.';
  } else if (accessOk && isMultiPartTurn) {
    // Check whether at least one sub-task has valid access; if some fail, they will be blocked per-step!
    const hasExplicitMoveToLoc = (locId?: string) =>
      Boolean(
        locId &&
          decomposedSubTasks.some(
            (s) =>
              s.kind === 'move' &&
              s.targetLocationId === locId &&
              session.locations.find((l) => l.id === locId)?.accessible
          )
      );
    const anyViableStep = decomposedSubTasks.some((st) => {
      const stLoc = st.targetLocationId
        ? session.locations.find((l) => l.id === st.targetLocationId)
        : undefined;
      const stActor = st.targetActorId
        ? session.actors.find((a) => a.id === st.targetActorId)
        : undefined;
      if (stLoc && !stLoc.accessible && st.kind !== 'stealth_act') return false;
      if (stActor && !stActor.active) return false;
      if (
        (st.kind === 'scene_search' || st.kind === 'stealth_act') &&
        stLoc &&
        stLoc.id !== actor.locationId &&
        !actorLoc?.connectedTo.includes(stLoc.id) &&
        !hasExplicitMoveToLoc(stLoc.id)
      ) {
        return false;
      }
      const stepL0 = evaluateL0ActorGate(
        session,
        actor,
        st.stepIntent ?? intent,
        st.rawSnippet,
        stLoc,
        stActor
      );
      return stepL0.allowed;
    });
    if (!anyViableStep) {
      accessOk = false;
      const firstBlockedLoc = decomposedSubTasks
        .map((s) => session.locations.find((l) => l.id === s.targetLocationId))
        .find((l) => l && !l.accessible);
      let firstL0Reason: string | undefined;
      for (const st of decomposedSubTasks) {
        const stLoc = st.targetLocationId
          ? session.locations.find((l) => l.id === st.targetLocationId)
          : undefined;
        const stActor = st.targetActorId
          ? session.actors.find((a) => a.id === st.targetActorId)
          : undefined;
        const check = evaluateL0ActorGate(
          session,
          actor,
          st.stepIntent ?? intent,
          st.rawSnippet,
          stLoc,
          stActor
        );
        if (!check.allowed && check.reasons[0]) {
          firstL0Reason = check.reasons[0];
          break;
        }
      }
      accessFailReason = firstBlockedLoc
        ? `دسترسی مستقیم به «${firstBlockedLoc.name}» مسدود است.`
        : firstL0Reason ?? l0Global.reasons[0] ?? 'هیچ‌یک از بخش‌های دستور دسترسی یا شرایط مجاز (L0) را ندارند.';
    }
  } else if (accessOk) {
    if (targetLocation && !targetLocation.accessible && intent !== 'STEALTH_ACT') {
      accessOk = false;
      accessFailReason = `دسترسی مستقیم به «${targetLocation.name}» مسدود است.`;
    } else if (
      targetActor &&
      (!targetActor.active || (targetActor.isHidden && !targetActor.active))
    ) {
      accessOk = false;
      accessFailReason = `شخصیت «${targetActor.name}» در حال حاضر در دسترس نیست.`;
    } else if (
      targetActor &&
      (intent === 'NEGOTIATE' || intent === 'SABOTAGE_BETRAY') &&
      targetActor.locationId !== actor.locationId &&
      !actorLoc?.connectedTo.includes(targetActor.locationId) &&
      !(
        intent === 'NEGOTIATE' &&
        (targetActor.availabilityStatus === 'phone_only' || isActorOffSite(session, targetActor))
      )
    ) {
      accessOk = false;
      const targetActorLoc = session.locations.find((l) => l.id === targetActor.locationId);
      accessFailReason = `برای ${intent === 'NEGOTIATE' ? 'مذاکره با' : 'اقدام علیه'} «${targetActor.name}» در «${targetActorLoc?.name ?? 'مکان دیگر'}» ابتدا باید به آن محدوده یا اتاق مجاور بروید.`;
    } else if (
      (intent === 'INVESTIGATE' || intent === 'STEALTH_ACT') &&
      targetLocation &&
      targetLocation.id !== actor.locationId &&
      !actorLoc?.connectedTo.includes(targetLocation.id)
    ) {
      accessOk = false;
      accessFailReason = `شما در «${actorLoc?.name ?? 'نامشخص'}» هستید و دسترسی مستقیم به «${targetLocation.name}» ندارید؛ ابتدا حرکت کنید.`;
    } else if (!l0Global.allowed) {
      accessOk = false;
      accessFailReason = l0Global.reasons[0] ?? 'شرایط پایه منطق جهان (L0) برای این اقدام برقرار نیست.';
    }
  }

  steps.push({
    step: 4,
    label: 'بررسی سطح دسترسی و منطق پایه (L0)',
    status: accessOk ? 'pass' : 'fail',
    detail: accessOk
      ? 'دسترسی بازیگر و شرایط منطقی پایه تأیید شد.'
      : accessFailReason,
  });

  // Step 5: Knowledge Scope (distinguishes player-visible scope vs target actor scope without leaking SECRET titles)
  const playerKnownRecords = session.knowledge.filter(
    (k) =>
      k.type === 'PUBLIC' ||
      k.ownerIds.includes(actor.id) ||
      k.ownerIds.includes(faction.id) ||
      k.discoveredBy.includes(actor.id) ||
      k.discoveredBy.includes(faction.id)
  );
  const targetKnownRecords = targetActor
    ? session.knowledge.filter(
        (k) =>
          k.ownerIds.includes(targetActor.id) || k.discoveredBy.includes(targetActor.id)
      )
    : [];
  const safePlayerKnownIds = playerKnownRecords.slice(0, 6).map((k) => k.id).join('، ');
  steps.push({
    step: 5,
    label: 'بررسی محدوده دانایی',
    status: 'info',
    detail: targetActor
      ? `بازیکن (${actor.name}): ${playerKnownRecords.length} رکورد مجاز${safePlayerKnownIds ? ` [${safePlayerKnownIds}]` : ''} · هدف (${targetActor.name}): ${targetKnownRecords.length} رکورد داخلی ثبت‌شده (بدون افشای اسرار).`
      : `بازیکن (${actor.name}): ${playerKnownRecords.length} رکورد دانایی مجاز${safePlayerKnownIds ? ` [${safePlayerKnownIds}]` : ''} لحاظ شد.`,
  });

  // Steps 6-9: Resources, Time, Domain Rules, Cost/Risk
  const effectiveManpower = submission.requestedManpower ?? parsed.requestedManpower;
  const domainRuleTargetLoc =
    isMultiPartTurn && targetLocation && !targetLocation.accessible
      ? (decomposedSubTasks
          .map((s) => session.locations.find((l) => l.id === s.targetLocationId))
          .find((l) => l && l.accessible) ?? actorLoc)
      : targetLocation;
  const evalResult = evaluateDomainRules(
    session,
    actor,
    intent,
    rawCommand,
    domainRuleTargetLoc,
    effectiveManpower
  );

  // Access failure strictly overrides rule approval!
  if (!accessOk) {
    evalResult.decision = 'REJECTED';
    evalResult.summary = accessFailReason;
  }

  steps.push({
    step: 6,
    label: 'بررسی منابع و ظرفیت',
    status:
      evalResult.decision === 'REJECTED'
        ? 'fail'
        : evalResult.decision === 'PARTIALLY_ACCEPTED'
          ? 'warn'
          : 'pass',
    detail:
      Object.keys(evalResult.resourceCosts).length > 0
        ? `هزینه‌های برآوردی: ${Object.entries(evalResult.resourceCosts)
            .map(([id, amt]) => `${session.resources.find((r) => r.id === id)?.name ?? id}: ${amt}`)
            .join('، ')}`
        : 'مصرف مستقیم منابع ثبت نشد.',
  });
  steps.push({
    step: 7,
    label: 'بررسی محدودیت زمان',
    status:
      evalResult.estimatedDurationMinutes > session.totalTimeMinutes - session.gameTimeMinutes
        ? 'fail'
        : 'pass',
    detail: `زمان لازم: ${evalResult.estimatedDurationMinutes} دقیقه · باقی‌مانده: ${Math.max(0, session.totalTimeMinutes - session.gameTimeMinutes)} دقیقه`,
  });
  steps.push({
    step: 8,
    label: 'اعتبارسنجی قوانین تخصصی',
    status:
      evalResult.decision === 'REJECTED'
        ? 'fail'
        : evalResult.decision === 'ACCEPTED'
          ? 'pass'
          : 'warn',
    detail: evalResult.summary,
  });
  const actionProbability = evaluateActionProbability({
    session,
    actor,
    intent,
    rawCommand,
    targetActor,
    location: targetLocation,
  });

  steps.push({
    step: 9,
    label: 'محاسبه هزینه، ریسک و احتمال بدون تاس',
    status:
      actionProbability.band === 'blocked_or_backfire' || evalResult.riskScore >= 60
        ? 'warn'
        : 'info',
    detail: `شاخص ریسک: ${evalResult.riskScore}% · ${actionProbability.summary}`,
  });

  // Advance turn counter and clear previous turn diff markers.
  // CRITICAL (H4): Do NOT tick active multi-turn operations or World Scheduler before verifying
  // that this turn's command is valid and actually advances game time!
  if (!isAutonomous) {
    session.turn += 1;
    beginTurnDirectiveDiff(session);
    if (session.lastIntent === intent) {
      session.consecutiveSameIntent += 1;
    } else {
      session.consecutiveSameIntent = 1;
      session.lastIntent = intent;
    }
  }

  const profileSubTaskForLookup = decomposedSubTasks.find((s) => s.kind === 'profile_lookup');
  const alignedProfileActor = profileSubTaskForLookup?.targetActorId
    ? session.actors.find((a) => a.id === profileSubTaskForLookup.targetActorId)
    : commandEnvelope?.source === 'ai_plan' &&
        commandEnvelope.actions.length > 0 &&
        commandEnvelope.actions.every((a) => a.targetActorRefs.length === 0)
      ? undefined
      : targetActor;
  const isProfileLookupOnly =
    !isAutonomous &&
    intent === 'TEAM_BRIEF' &&
    Boolean(
      alignedProfileActor &&
        (Boolean(profileSubTaskForLookup) ||
          (commandEnvelope?.source !== 'ai_plan' && isProfileLookupRequest(rawCommand)))
    ) &&
    !decomposedSubTasks.some((s) => s.kind !== 'team_brief' && s.kind !== 'profile_lookup');

  let resultStatus: ActionResultStatus = 'SUCCESS';
  const resourceChanges: GameEvent['resourceChanges'] = [];
  const knowledgeUnlockedIds: string[] = [];
  const evidenceUnlockedIds: string[] = [];
  const resolvedStepEffects: ResolvedStepEffect[] = [];
  const consequences: string[] = [];
  let observableEffect: string | undefined;
  let coreNarrative = '';

  if (!accessOk || evalResult.decision === 'REJECTED') {
    resultStatus = 'BLOCKED';
    if (!isAutonomous) session.failedActionStreak += 1;
    const failedReason = !accessOk
      ? accessFailReason
      : evalResult.ruleChecks.find((c) => c.status === 'fail')?.detail ?? evalResult.summary;
    coreNarrative = styleEventTextForTone(
      `دستور «${rawCommand}» متوقف شد. دلیل: ${failedReason}`,
      session.tone,
      'blocked'
    );
    consequences.push(failedReason);
    actor.stress = Math.min(100, actor.stress + 3);
  } else if (evalResult.decision === 'REQUIRES_APPROVAL') {
    resultStatus = 'NEEDS_APPROVAL';
    if (!isAutonomous) session.failedActionStreak += 1;
    coreNarrative = styleEventTextForTone(
      `اقدام «${rawCommand}» نیازمند مجوز یا اعتبار بیشتر است. می‌توانید ابتدا دستور «درخواست مجوز» صادر کنید یا مسیر جایگزین انتخاب نمایید.`,
      session.tone,
      'blocked'
    );
    consequences.push('نیازمند تأیید سازمانی یا افزایش اعتبار گروه.');
  } else if (evalResult.decision === 'DELAYED') {
    resultStatus = 'DELAYED';
    const halfStep = Math.min(15, Math.round(evalResult.estimatedDurationMinutes * 0.4));
    if (!isAutonomous) {
      session.gameTimeMinutes = Math.min(session.totalTimeMinutes, session.gameTimeMinutes + halfStep);
      ensureSessionCapacityAndClock(session);
    }
    const execAt = Math.min(
      session.totalTimeMinutes,
      session.gameTimeMinutes + Math.max(15, Math.round(evalResult.estimatedDurationMinutes * 0.6))
    );
    session.delayedActions.push({
      id: `dly_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 4)}`,
      command: rawCommand,
      actorId: actor.id,
      targetId: targetActor?.id,
      targetLocationId: targetLocation?.id,
      intent,
      visibility,
      executeAtMinutes: execAt,
      requestedManpower: effectiveManpower,
      description: `اجرای معوق: ${rawCommand}`,
    });
    coreNarrative = styleEventTextForTone(
      `دستور «${rawCommand}» معتبر است اما به‌دلیل محدودیت ظرفیت یا مسیر در صف اجرا قرار گرفت و در دقیقه ${execAt} به‌صورت خودکار اجرا می‌شود.`,
      session.tone,
      'delayed'
    );
    consequences.push(`اقدام در صف زمان‌بندی ثبت شد (زمان اجرای خودکار: دقیقه ${execAt}).`);
  } else {
    // 1) Validate and deduct ALL resource costs BEFORE mutating clock or advancing World Scheduler (P0-15)
    let costBlocked = false;
    const deductedResources: Array<{ id: string; amount: number; label: string }> = [];
    if (!constraintGate.blockResourceSpend && !dialogueOnly) {
      for (const [resId, cost] of Object.entries(evalResult.resourceCosts)) {
        const applied = applyResourceDelta(session, resId, -cost, eventId, rawCommand, 'consume');
        if (!applied.ok) {
          costBlocked = true;
          // Roll back any earlier deductions from this same failed transaction
          for (const prev of deductedResources) {
            applyResourceDelta(
              session,
              prev.id,
              Math.abs(prev.amount),
              eventId,
              `لغو تراکنش ناموفق: ${rawCommand}`,
              'gain'
            );
          }
          resourceChanges.length = 0;
          resultStatus = 'BLOCKED';
          if (!isAutonomous) session.failedActionStreak += 1;
          coreNarrative = styleEventTextForTone(
            `دستور «${rawCommand}» به‌دلیل حفاظت از منابع رزروشده اجرا نشد. ${applied.error ?? ''}`,
            session.tone,
            'blocked'
          );
          consequences.push(applied.error ?? 'موجودی آزاد کافی نبود.');
          break;
        }
        if (applied.appliedDelta !== 0) {
          const resName = session.resources.find((r) => r.id === resId)?.name ?? resId;
          deductedResources.push({ id: resId, amount: applied.appliedDelta, label: resName });
          resourceChanges.push({
            resourceId: resId,
            delta: applied.appliedDelta,
            label: resName,
          });
        }
      }
    }

    if (!costBlocked) {
      // 2) Resource transaction succeeded — NOW advance game clock & tick prior processes cleanly!
      if (!isAutonomous && !constraintGate.blockTimeAdvance) {
        const effectiveDuration = dialogueOnly
          ? Math.min(5, evalResult.estimatedDurationMinutes)
          : evalResult.estimatedDurationMinutes;
        session.gameTimeMinutes = Math.min(
          session.totalTimeMinutes,
          session.gameTimeMinutes + effectiveDuration
        );
        const deltaMinutes = Math.max(0, session.gameTimeMinutes - gameTimeBeforeTurn);
        ensureSessionCapacityAndClock(session);
        if (deltaMinutes > 0) {
          const scheduledNow = tickWorldScheduler(session, deltaMinutes);
          triggeredEvents.push(...scheduledNow);
          const completedNow = tickMultiTurnCommands(session);
          triggeredEvents.push(...completedNow);
        }
        session.failedActionStreak = 0;
      }

      if (evalResult.decision === 'PARTIALLY_ACCEPTED') {
        resultStatus = 'PARTIAL_SUCCESS';
      } else if (evalResult.decision === 'ACCEPTED_WITH_COST') {
        resultStatus = 'PARTIAL_SUCCESS';
        actor.fatigue = Math.min(100, actor.fatigue + 6);
      } else {
        resultStatus = 'SUCCESS';
      }

      // Determine whether this player command requires multi-turn execution (2 turns)
      const { category: cmdCategory, label: cmdCategoryLabel } = classifyCommandCategory(
        intent,
        rawCommand
      );
      let multiTurnQueued = false;
      let queuedRecord: CommandExecutionRecord | undefined;

      // Apply intent-specific simulation effects; allow SUMMON_ACTOR/TEAM_BRIEF with distinct sibling clauses to run compound flow
      const summonHasForeignSiblings =
        intent === 'SUMMON_ACTOR' &&
        decomposedSubTasks.some(
          (s) =>
            (s.kind !== 'summon_actor' &&
              s.kind !== 'psychologist_eval' &&
              s.kind !== 'interrogate') ||
            (s.targetActorId && targetActor && s.targetActorId !== targetActor.id)
        );
      const briefHasForeignSiblings =
        intent === 'TEAM_BRIEF' &&
        decomposedSubTasks.some((s) => s.kind !== 'team_brief' && s.kind !== 'profile_lookup');

      const runMultiPartCompound =
        !isAutonomous &&
        decomposedSubTasks.length >= 2 &&
        intent !== 'ACCUSE' &&
        intent !== 'SABOTAGE_BETRAY' &&
        (intent !== 'SUMMON_ACTOR' || summonHasForeignSiblings) &&
        (intent !== 'TEAM_BRIEF' || briefHasForeignSiblings);

      if (intent === 'MOVE' && targetLocation && !runMultiPartCompound) {
        stampActorLocationMove(actor, targetLocation.id, eventId, session.gameTimeMinutes);
        coreNarrative = `شخصیت ${actor.name} به «${targetLocation.name}» منتقل شد. وضعیت محیط: ${targetLocation.environmentalCondition}.`;
        consequences.push(`موقعیت جدید ${actor.name}: ${targetLocation.name}`);
        observableEffect =
          visibility === 'PUBLIC'
            ? `تردد ${actor.name} در ${targetLocation.name} دیده شد.`
            : undefined;
      } else if (intent === 'REST_RECOVER' && !runMultiPartCompound) {
        actor.fatigue = Math.max(0, actor.fatigue - 28);
        actor.stress = Math.max(0, actor.stress - 18);
        actor.readiness = Math.min(100, actor.readiness + 20);
        const opsRes = session.resources.find(
          (r) => r.ownerId === faction.id && r.category === 'operational'
        );
        if (opsRes) {
          const gained = applyResourceDelta(
            session,
            opsRes.id,
            1,
            eventId,
            'استراحت و بازیابی ظرفیت',
            'gain'
          );
          if (gained.appliedDelta > 0) {
            resourceChanges.push({
              resourceId: opsRes.id,
              delta: gained.appliedDelta,
              label: opsRes.name,
            });
          }
        }
        coreNarrative = `${actor.name} برای مدت کوتاه استراحت کرد و تمرکز و آمادگی گروه بازیابی شد.`;
        consequences.push('کاهش خستگی و استرس، بازیابی بخشی از ظرفیت عملیاتی.');
      } else if (intent === 'INVESTIGATE' || intent === 'CUSTOM' || runMultiPartCompound) {
        const hasSceneSearch = decomposedSubTasks.some((s) => s.kind === 'scene_search');
        const hasMoveStep = decomposedSubTasks.some((s) => s.kind === 'move');
        const isPureCompoundQueries =
          !isAutonomous && decomposedSubTasks.length > 0 && !hasSceneSearch && !runMultiPartCompound;

        // If an earlier 'move' step targets an accessible location BEFORE 'scene_search', move first so scene_search inspects the destination!
        const firstMoveBeforeScene = decomposedSubTasks.find(
          (s, idx) =>
            s.kind === 'move' &&
            (!hasSceneSearch || idx < decomposedSubTasks.findIndex((x) => x.kind === 'scene_search'))
        );
        let preMovedLocId: string | undefined;
        let preMoveBlockedReason: string | undefined;
        if (firstMoveBeforeScene && firstMoveBeforeScene.targetLocationId) {
          const mLoc = session.locations.find(
            (l) => l.id === firstMoveBeforeScene.targetLocationId
          );
          const mGate = evaluateL0ActorGate(
            session,
            actor,
            'MOVE',
            firstMoveBeforeScene.rawSnippet,
            mLoc
          );
          if (mLoc && mGate.allowed) {
            stampActorLocationMove(actor, mLoc.id, eventId, session.gameTimeMinutes);
            preMovedLocId = mLoc.id;
            consequences.push(`موقعیت جدید ${actor.name}: ${mLoc.name}`);
          } else {
            preMoveBlockedReason =
              mGate.reasons[0] ?? `دسترسی به «${mLoc?.name ?? firstMoveBeforeScene.targetLocationName ?? 'مقصد'}» مسدود است.`;
          }
        }

        // Strict location-scoped evidence discovery (NO cross-room leak, NO adjacent room spoilers!)
        const activeSceneStep = decomposedSubTasks.find((s) => s.kind === 'scene_search');
        const sceneTargetLocId = activeSceneStep?.targetLocationId ?? targetLocation?.id;
        const sceneTargetLocObj = sceneTargetLocId
          ? session.locations.find((l) => l.id === sceneTargetLocId)
          : undefined;
        const curActorLocNow = session.locations.find((l) => l.id === actor.locationId);
        const searchLocationId =
          sceneTargetLocObj &&
          sceneTargetLocObj.accessible &&
          (sceneTargetLocObj.id === actor.locationId ||
            curActorLocNow?.connectedTo.includes(sceneTargetLocObj.id))
            ? sceneTargetLocObj.id
            : actor.locationId;

        if (
          hasSceneSearch &&
          !constraintGate.blockEnterLocation &&
          !constraintGate.blockSearch &&
          !isPureCompoundQueries &&
          searchLocationId !== actor.locationId &&
          sceneTargetLocObj &&
          sceneTargetLocObj.accessible &&
          !hasMoveStep
        ) {
          stampActorLocationMove(actor, searchLocationId, eventId, session.gameTimeMinutes);
          consequences.push(`${actor.name} وارد «${sceneTargetLocObj.name}» شد.`);
        }

        const reservedPendingIds = new Set(
          (session.commandHistory ?? [])
            .filter((c) => c.status === 'IN_PROGRESS' && c.pendingEvidenceId)
            .map((c) => c.pendingEvidenceId!)
        );

        const localUndiscovered = session.evidence
          .filter(
            (e) =>
              e.locationId === actor.locationId &&
              !e.discoveredBy.includes(faction.id) &&
              !e.discoveredBy.includes(actor.id) &&
              !reservedPendingIds.has(e.id)
          )
          .map((e) => ({
            record: e,
            score: scoreEvidenceMatch(rawCommand, e.title, e.summary),
          }))
          .sort((a, b) => b.score - a.score);

        const shouldRunSceneSearch =
          !constraintGate.blockSearch &&
          !dialogueOnly &&
          (hasSceneSearch ||
            (!runMultiPartCompound && intent === 'INVESTIGATE' && decomposedSubTasks.length === 0));
        const matching =
          !isPureCompoundQueries && shouldRunSceneSearch
            ? localUndiscovered[0]?.record
            : undefined;
        const curLocObj = session.locations.find((l) => l.id === actor.locationId);
        const curLocName = curLocObj?.name ?? 'محل فعلی';

        const requiresDeepTime =
          !isAutonomous &&
          !constraintGate.blockSearch &&
          !constraintGate.blockTimeAdvance &&
          !dialogueOnly &&
          !isPureCompoundQueries &&
          shouldRunSceneSearch &&
          (Boolean(matching) ||
            cmdCategory === 'investigation_forensic' ||
            intent === 'INVESTIGATE');

        // Refund the concurrent operational slot for synchronous multi-part query/dialogue turns
        // so asking questions or interviewing NPCs never permanently exhausts factionOps!
        if (isPureCompoundQueries || (runMultiPartCompound && !hasSceneSearch && !decomposedSubTasks.some((s) => s.kind === 'allocate_crew' || s.kind === 'request_approval'))) {
          const opsRes = session.resources.find(
            (r) => r.ownerId === faction.id && r.category === 'operational'
          );
          if (opsRes && evalResult.resourceCosts[opsRes.id]) {
            applyResourceDelta(
              session,
              opsRes.id,
              evalResult.resourceCosts[opsRes.id],
              eventId,
              'پاسخ‌گویی هم‌زمان بدون اشغال اسلات عملیات چندنوبته',
              'gain'
            );
            const rcIdx = resourceChanges.findIndex((rc) => rc.resourceId === opsRes.id);
            if (rcIdx >= 0) resourceChanges.splice(rcIdx, 1);
          }
        }

        if (requiresDeepTime && !isAutonomous) {
          multiTurnQueued = true;
          const targetTask = findSemanticallyLinkedTask(session, faction.id, {
            rawCommand,
            evidenceIds: matching ? [matching.id] : undefined,
            knowledgeIds: matching?.linkedKnowledgeId ? [matching.linkedKnowledgeId] : undefined,
          });
          const cmdId = `cmd_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
          const invEstimate =
            evalResult.operationEstimate ??
            estimateOperation(session, {
              factionId: faction.id,
              intent: 'INVESTIGATE',
              rawCommand,
              targetLocation: curLocObj,
              requestedManpower: effectiveManpower ?? 1,
              linkedTask: targetTask,
              fatigue: actor.fatigue,
            });
          const proc = createProcessRuntime(session, {
            commandRecordId: cmdId,
            targetTaskId: targetTask?.id,
            actorId: actor.id,
            factionId: faction.id,
            locationId: actor.locationId,
            locationName: curLocName,
            title: activeSceneStep?.title ?? rawCommand.slice(0, 48),
            intent: 'INVESTIGATE',
            estimate: invEstimate,
            pendingEvidenceId: matching?.id,
            pendingKnowledgeId: matching?.linkedKnowledgeId,
            deadlineMinute: matching ? undefined : targetTask?.deadlineMinutes,
          });
          const prelim = matching
            ? `بررسی صحنه در «${curLocName}» آغاز شد؛ گزارش اولیه حاکی از وجود یک نشانه قابل پیگیری در محل است، اما زمان فیزیکی/آزمایشگاهی تکمیل نهایی حداقل ${invEstimate.minimumElapsedMinutes} دقیقه واقعی (حدود ۲ نوبت) است.`
            : `بررسی تخصصی در «${curLocName}» آغاز شد؛ پایش اولیه محیط ثبت شد و جمع‌بندی نهایی حداقل ${invEstimate.minimumElapsedMinutes} دقیقه واقعی زمان می‌برد.`;

          coreNarrative = prelim;
          consequences.push(
            `عملیات در حال اجراست (زمان حداقلی: ${invEstimate.minimumElapsedMinutes} دقیقه${proc.assignedCrew > 0 ? ` · ${proc.assignedCrew} نفر مستقر` : ''}).`
          );

          queuedRecord = {
            id: cmdId,
            eventId,
            turnIssued: session.turn,
            completesAtTurn: session.turn + 2,
            turnsTotal: 2,
            turnsRemaining: 2,
            rawCommand,
            intent,
            category: cmdCategory,
            categoryLabel: cmdCategoryLabel,
            status: 'IN_PROGRESS',
            resultStatus,
            preliminaryResult: prelim,
            locationId: actor.locationId,
            locationName: curLocName,
            pendingEvidenceId: matching?.id,
            pendingKnowledgeId: matching?.linkedKnowledgeId,
            pendingTaskProgress: matching && targetTask ? 35 : 0,
            revealedEvidenceIds: [],
            revealedKnowledgeIds: [],
            notes: [
              `نوبت ${session.turn}: فرآیند با زمان حداقلی ${invEstimate.minimumElapsedMinutes} دقیقه ثبت شد.`,
            ],
            targetTaskId: targetTask?.id,
            processId: proc.id,
            assignmentIds: [...proc.assignmentIds],
            executionStatus: proc.status,
            minimumCompletionMinute: proc.startMinute + proc.minimumElapsedMinutes,
          };
        } else if (isPureCompoundQueries || runMultiPartCompound) {
          coreNarrative = '';
        } else if (matching) {
          matching.discoveredBy.push(actor.id, faction.id);
          evidenceUnlockedIds.push(matching.id);
          if (matching.linkedKnowledgeId) {
            const k = session.knowledge.find((item) => item.id === matching.linkedKnowledgeId);
            if (k && !k.discoveredBy.includes(faction.id)) {
              k.discoveredBy.push(actor.id, faction.id);
              k.discoveryTime = session.gameTimeMinutes;
              knowledgeUnlockedIds.push(k.id);
            }
          }
          coreNarrative = `بررسی صحنه در «${curLocName}» نتیجه داد! مدرک «${matching.title}» کشف شد: ${matching.summary}`;
          consequences.push(`افزوده شدن مدرک «${matching.title}» به پرونده گروه.`);
        } else if (intent === 'CUSTOM' && decomposedSubTasks.every((s) => s.kind === 'general')) {
          resultStatus = 'NEEDS_CLARIFICATION';
          coreNarrative = 'این اقدام اثری روی پرونده نداشت. منظورتان را روشن‌تر بنویسید.';
        } else {
          coreNarrative = `بررسی دقیق صحنه در «${curLocName}» نشان داد سرنخ فیزیکی جدیدی در این بخش باقی نمانده است.`;
          consequences.push('در این بخش مدرک جدیدی یافت نشد؛ تغییر مکان یا گفتگو با افراد می‌تواند راهگشا باشد.');
        }

        if (!multiTurnQueued && !isPureCompoundQueries && shouldRunSceneSearch && matching) {
          const activeTask = findSemanticallyLinkedTask(session, faction.id, {
            rawCommand,
            evidenceIds: [matching.id],
            knowledgeIds: matching.linkedKnowledgeId ? [matching.linkedKnowledgeId] : undefined,
          });
          if (activeTask) {
            const progressed = advanceTaskProgress(session, activeTask.id, 35);
            if (progressed.completed) {
              consequences.push(`مأموریت «${activeTask.title}» تکمیل شد!`);
            } else {
              consequences.push(
                `پیشرفت مأموریت «${activeTask.title}» به ${activeTask.progress}% رسید.`
              );
            }
          }
        }

        // Handle ALL compound sub-tasks in strict causal order so ZERO clauses are dropped or leaked!
        if (!isAutonomous && decomposedSubTasks.length > 0) {
          const reg = ensureSessionRegistries(session);
          const numberedSections: string[] = [];
          const hasReassurance = /احساس امنیت|دوستانه|ارام|آرام|با کیفیت بهتر|اعتماد|نترس|جای امن/.test(
            rawCommand
          );
          let hasPartialBlockedStep = false;
          let hasSuccessfulStep = false;

          for (let i = 0; i < decomposedSubTasks.length; i++) {
            const st = decomposedSubTasks[i];
            const numPrefix = decomposedSubTasks.length > 1 ? `${toPersianNumeral(i + 1)}. ` : '';
            const stepLocObj = st.targetLocationId
              ? session.locations.find((l) => l.id === st.targetLocationId)
              : undefined;
            const stepActorObj = st.targetActorId
              ? session.actors.find((a) => a.id === st.targetActorId)
              : undefined;

            // Per-step L0 gate check (prevents whole-turn lockouts while blocking invalid individual steps)
            const skipMoveReGate =
              st.kind === 'move' &&
              Boolean(preMovedLocId && st.targetLocationId === preMovedLocId);
            if (!skipMoveReGate) {
              const stepL0 = evaluateL0ActorGate(
                session,
                actor,
                st.stepIntent ?? intent,
                st.rawSnippet,
                stepLocObj,
                stepActorObj
              );
              if (!stepL0.allowed) {
                hasPartialBlockedStep = true;
                const blockReason = stepL0.reasons[0] ?? 'شرایط مجاز برای اجرای این بند برقرار نیست.';
                const blockText = `${st.title}: متوقف شد — ${blockReason}`;
                numberedSections.push(`${numPrefix}${blockText}`);
                consequences.push(blockReason);
                subTaskResults.push({
                  subTask: st,
                  status: 'BLOCKED',
                  text: blockText,
                  progressPercent: 0,
                  updateKind: 'blocked',
                });
                continue;
              }
            }

            if (st.kind === 'move') {
              if (preMoveBlockedReason && firstMoveBeforeScene === st) {
                hasPartialBlockedStep = true;
                const bTxt = `${st.title}: متوقف شد — ${preMoveBlockedReason}`;
                numberedSections.push(`${numPrefix}${bTxt}`);
                consequences.push(preMoveBlockedReason);
                subTaskResults.push({
                  subTask: st,
                  status: 'BLOCKED',
                  text: bTxt,
                  progressPercent: 0,
                  updateKind: 'blocked',
                });
              } else if (stepLocObj) {
                if (actor.locationId !== stepLocObj.id) {
                  stampActorLocationMove(actor, stepLocObj.id, eventId, session.gameTimeMinutes);
                  consequences.push(`موقعیت جدید ${actor.name}: ${stepLocObj.name}`);
                }
                hasSuccessfulStep = true;
                const mTxt = `شخصیت ${actor.name} به «${stepLocObj.name}» منتقل شد. وضعیت محیط: ${stepLocObj.environmentalCondition}.`;
                numberedSections.push(`${numPrefix}${mTxt}`);
                subTaskResults.push({
                  subTask: st,
                  status: 'COMPLETED',
                  text: mTxt,
                  progressPercent: 100,
                });
              } else {
                const mTxt = `مقصد دقیق جابه‌جایی در این بند مشخص نشد (موقعیت فعلی: «${curLocName}»).`;
                numberedSections.push(`${numPrefix}${mTxt}`);
                subTaskResults.push({
                  subTask: st,
                  status: 'COMPLETED',
                  text: mTxt,
                  progressPercent: 100,
                });
              }
            } else if (st.kind === 'stealth_act') {
              const targetStealthLoc = stepLocObj ?? session.locations.find((l) => l.id === actor.locationId);
              const detectRisk = session.domainRules.stealthDetectionBase + actor.fatigue * 0.3;
              const hidden = detectRisk < 55;
              if (targetStealthLoc && targetStealthLoc.id !== actor.locationId) {
                stampActorLocationMove(actor, targetStealthLoc.id, eventId, session.gameTimeMinutes);
              }
              hasSuccessfulStep = true;
              const sTxt = hidden
                ? `نفوذ بی‌صدا در «${targetStealthLoc?.name ?? curLocName}» بدون بر جا گذاشتن اثر آشکار انجام شد.`
                : `ورود مخفیانه در «${targetStealthLoc?.name ?? curLocName}» انجام شد ولی لرزش یا ردپای جزئی ثبت گردید.`;
              if (!hidden) {
                observableEffect = 'اثر جابه‌جایی غیرعادی در صحنه گزارش شده است.';
              }
              numberedSections.push(`${numPrefix}${sTxt}`);
              consequences.push(sTxt);
              subTaskResults.push({ subTask: st, status: 'COMPLETED', text: sTxt, progressPercent: 100 });
            } else if (st.kind === 'allocate_crew') {
              const crewCount = st.requestedManpower ?? 1;
              const targetCrewLoc = stepLocObj ?? session.locations.find((l) => l.id === actor.locationId);
              const est = estimateOperation(session, {
                factionId: faction.id,
                intent: 'ALLOCATE_RESOURCE',
                rawCommand: st.rawSnippet,
                targetLocation: targetCrewLoc,
                requestedManpower: crewCount,
                fatigue: actor.fatigue,
              });
              hasSuccessfulStep = true;
              const cTxt =
                est.manpower.allocatableCrew > 0
                  ? `تخصیص ${est.manpower.allocatableCrew} نیروی عملیاتی در «${targetCrewLoc?.name ?? curLocName}» ثبت شد (زمان تخمینی: ${est.minimumElapsedMinutes} دقیقه).`
                  : `درخواست ${crewCount} نیرو به‌دلیل تکمیل ظرفیت یا نبود نیروی آزاد در صف انتظار ماند.`;
              numberedSections.push(`${numPrefix}${cTxt}`);
              consequences.push(cTxt);
              subTaskResults.push({ subTask: st, status: 'COMPLETED', text: cTxt, progressPercent: 100 });
            } else if (st.kind === 'rest_recover') {
              actor.fatigue = Math.max(0, actor.fatigue - 22);
              actor.stress = Math.max(0, actor.stress - 14);
              actor.readiness = Math.min(100, actor.readiness + 15);
              hasSuccessfulStep = true;
              const rTxt = `${actor.name} استراحت کوتاهی انجام داد (خستگی ${actor.fatigue}% · آمادگی ${actor.readiness}%).`;
              numberedSections.push(`${numPrefix}${rTxt}`);
              consequences.push('کاهش خستگی و بازیابی بخشی از تمرکز.');
              subTaskResults.push({ subTask: st, status: 'COMPLETED', text: rTxt, progressPercent: 100 });
            } else if (st.kind === 'share_knowledge') {
              const toShare = session.knowledge.find(
                (k) => k.discoveredBy.includes(faction.id) && k.type !== 'PUBLIC'
              );
              const recipient =
                stepActorObj ??
                session.actors.find((a) => a.id !== actor.id && a.active && a.factionId !== faction.id);
              const tRes =
                toShare && recipient
                  ? transferKnowledge(session, toShare.id, actor.id, recipient.id, recipient.factionId)
                  : { ok: false, message: 'اطلاعات یا گیرنده مجاز برای اشتراک‌گذاری یافت نشد.' };
              hasSuccessfulStep = hasSuccessfulStep || tRes.ok;
              numberedSections.push(`${numPrefix}${tRes.message}`);
              consequences.push(tRes.message);
              subTaskResults.push({
                subTask: st,
                status: tRes.ok ? 'COMPLETED' : 'BLOCKED',
                text: tRes.message,
                progressPercent: tRes.ok ? 100 : 0,
              });
            } else if (st.kind === 'request_approval') {
              hasSuccessfulStep = true;
              const aTxt = 'درخواست مجوز رسمی در دبیرخانه ثبت و پیگیری اداری آن فعال شد.';
              numberedSections.push(`${numPrefix}${aTxt}`);
              consequences.push(aTxt);
              subTaskResults.push({ subTask: st, status: 'COMPLETED', text: aTxt, progressPercent: 100 });
            } else if (st.kind === 'create_task') {
              const newT = createDynamicTask(session, {
                title: st.rawSnippet.slice(0, 48),
                description: `مأموریت پویا در نوبت ${session.turn}`,
                ownerFactionId: faction.id,
                assignedActorId: actor.id,
                priority: 'normal',
                durationMinutes: 20,
              });
              hasSuccessfulStep = true;
              const tTxt = `مأموریت «${newT.title}» به فهرست عملیات اضافه شد.`;
              numberedSections.push(`${numPrefix}${tTxt}`);
              consequences.push(tTxt);
              subTaskResults.push({ subTask: st, status: 'COMPLETED', text: tTxt, progressPercent: 100 });
            } else if (st.kind === 'scene_search') {
              hasSuccessfulStep = true;
              const sceneText =
                coreNarrative ||
                `بررسی صحنه در «${session.locations.find((l) => l.id === actor.locationId)?.name ?? curLocName}» ثبت شد.`;
              subTaskResults.push({
                subTask: st,
                status: multiTurnQueued ? 'IN_PROGRESS' : 'COMPLETED',
                text: sceneText,
                linkedEvidenceIds: [...evidenceUnlockedIds],
                progressPercent: multiTurnQueued ? 35 : 100,
                updateKind: multiTurnQueued ? 'new' : 'completed',
              });
              numberedSections.push(`${numPrefix}${st.title}:\n${sceneText}`);
            } else if (st.kind === 'camera_map') {
              hasSuccessfulStep = true;
              const ans = formatCameraMapAnswer(session);
              numberedSections.push(`${numPrefix}${ans}`);
              consequences.push('نقشه پوشش دوربین‌های ساختمان در دفتر پرونده ثبت شد.');
              subTaskResults.push({ subTask: st, status: 'COMPLETED', text: ans });
            } else if (st.kind === 'keyholders') {
              hasSuccessfulStep = true;
              const ans = formatKeyholdersAnswer(session);
              numberedSections.push(`${numPrefix}${ans}`);
              consequences.push('فهرست دارندگان کلید گاوصندوق استخراج شد.');
              subTaskResults.push({ subTask: st, status: 'COMPLETED', text: ans });
            } else if (st.kind === 'last_seen_witness') {
              hasSuccessfulStep = true;
              const ans = formatLastSeenAnswer(session);
              numberedSections.push(`${numPrefix}${ans}`);
              consequences.push('گزارش آخرین مشاهده اسناد و وضعیت شاهد ثبت شد.');
              subTaskResults.push({ subTask: st, status: 'COMPLETED', text: ans });
            } else if (st.kind === 'alibi_timeline') {
              hasSuccessfulStep = true;
              const ans = formatAlibiTimelineAnswer(session);
              numberedSections.push(`${numPrefix}${ans}`);
              consequences.push('گزارش ساعت خروج و استعلام اضافه‌کاری ثبت شد.');
              subTaskResults.push({ subTask: st, status: 'COMPLETED', text: ans });
            } else if (st.kind === 'forensic_lock_fingerprint') {
              hasSuccessfulStep = true;
              const ans = formatForensicLockFingerprintAnswer(session);
              numberedSections.push(`${numPrefix}${ans}`);
              consequences.push('گزارش فنی سلامت قفل و انگشت‌نگاری ثبت شد.');
              subTaskResults.push({ subTask: st, status: 'COMPLETED', text: ans });
            } else if (st.kind === 'entry_routes_ducts') {
              hasSuccessfulStep = true;
              const ans = formatEntryRoutesAnswer(session);
              numberedSections.push(`${numPrefix}${ans}`);
              consequences.push('بررسی پنجره‌ها و کانال‌های هوا انجام شد.');
              subTaskResults.push({ subTask: st, status: 'COMPLETED', text: ans });
            } else if (st.kind === 'document_motive') {
              hasSuccessfulStep = true;
              const ans = formatDocumentMotiveAnswer(session);
              numberedSections.push(`${numPrefix}${ans}`);
              consequences.push('ماهیت اسناد مفقودی و انگیزه‌های محتمل ثبت شد.');
              subTaskResults.push({ subTask: st, status: 'COMPLETED', text: ans });
            } else if (st.kind === 'psych_pressure') {
              const pressureTarget =
                (st.targetActorId
                  ? session.actors.find((a) => a.id === st.targetActorId)
                  : undefined) ??
                session.actors.find(
                  (a) => a.id !== actor.id && a.active && a.kind === 'npc' && a.factionId !== faction.id
                );
              if (pressureTarget) {
                hasSuccessfulStep = true;
                const pressRes = executeProfileAwarePsychPressure(
                  session,
                  actor,
                  faction,
                  pressureTarget,
                  consequences,
                  eventId
                );
                numberedSections.push(`${numPrefix}${pressRes.text}`);
                subTaskResults.push({
                  subTask: st,
                  status: pressRes.statusOverride,
                  text: pressRes.text,
                  progressPercent: pressRes.progressPercent,
                  updateKind: pressRes.updateKind,
                });
              } else {
                const ans = 'شرایط اتاق بازجویی برای فشار روانی تنظیم شد، اما فرد هدف حاضر در ساختمان مشخص نیست.';
                numberedSections.push(`${numPrefix}${ans}`);
                subTaskResults.push({ subTask: st, status: 'COMPLETED', text: ans, progressPercent: 100 });
              }
            } else if (st.kind === 'summon_actor') {
              hasSuccessfulStep = true;
              if (st.targetActorId) {
                const sActor = session.actors.find((a) => a.id === st.targetActorId);
                const kh = sActor ? reg.keyholders.find((k) => k.actorId === sActor.id) : undefined;
                if (!sActor || !sActor.active) {
                  const ans = `${st.targetActorName ?? 'شخصیت مورد نظر'} در حال حاضر در ساختمان یا در فهرست افراد فعال نیست.`;
                  numberedSections.push(`${numPrefix}${ans}`);
                  subTaskResults.push({ subTask: st, status: 'COMPLETED', text: ans });
                } else if (kh && kh.status === 'off_site') {
                  sActor.stress = Math.min(100, sActor.stress + 4);
                  appendActorMemory(
                    sActor,
                    session.turn,
                    `در نوبت ${session.turn} تماس تلفنی برای هماهنگی از خارج ساختمان دریافت کرد.`,
                    actor.id
                  );
                  const ans = `${sActor.name} خارج از ساختمان است؛ تماس تلفنی برای هماهنگی با او ثبت شد.`;
                  numberedSections.push(`${numPrefix}${ans}`);
                  consequences.push(`ثبت تماس تلفنی با ${sActor.name}.`);
                  subTaskResults.push({ subTask: st, status: 'COMPLETED', text: ans });
                } else {
                  if (sActor.locationId !== actor.locationId) {
                    stampActorLocationMove(sActor, actor.locationId, eventId, session.gameTimeMinutes);
                  }
                  sActor.stress = Math.min(100, sActor.stress + 8);
                  updateActorMood(
                    sActor,
                    sActor.stress >= 70 ? 'DEFENSIVE' : 'ANXIOUS',
                    session.turn,
                    'احضار فوری توسط بازرس',
                    actor.id
                  );
                  appendActorMemory(
                    sActor,
                    session.turn,
                    `احضار به «${curLocName}» توسط ${actor.name}`,
                    actor.id
                  );
                  if (kh) kh.status = 'summoned';
                  const ans = `${sActor.name} به «${curLocName}» احضار شد و آماده پاسخ‌گویی است.`;
                  numberedSections.push(`${numPrefix}${ans}`);
                  consequences.push(`احضار ${sActor.name} به «${curLocName}».`);
                  subTaskResults.push({ subTask: st, status: 'COMPLETED', text: ans });
                }
              } else {
                const onSiteKeys = reg.keyholders.filter(
                  (k) => k.status === 'on_site' || k.status === 'summoned'
                );
                onSiteKeys.forEach((k) => {
                  k.status = 'summoned';
                  if (k.actorId) {
                    const keyActor = session.actors.find((a) => a.id === k.actorId && a.active);
                    if (keyActor) {
                      if (keyActor.locationId !== actor.locationId) {
                        stampActorLocationMove(keyActor, actor.locationId, eventId, session.gameTimeMinutes);
                      }
                      keyActor.stress = Math.min(100, keyActor.stress + 8);
                      updateActorMood(keyActor, 'DEFENSIVE', session.turn, 'احضار فوری توسط بازرس', actor.id);
                      appendActorMemory(
                        keyActor,
                        session.turn,
                        `احضار به «${curLocName}» توسط ${actor.name}`,
                        actor.id
                      );
                    }
                  }
                });
                const offSiteNames = reg.keyholders
                  .filter((k) => k.status === 'off_site')
                  .map((k) => k.name);
                const verb = onSiteKeys.length === 1 ? 'احضار شد' : 'فراخوانده شدند';
                const sumText =
                  onSiteKeys.length > 0
                    ? `احضار ارسال شد: ${onSiteKeys.map((k) => k.name).join('، ')} به «${curLocName}» ${verb}${
                        offSiteNames.length > 0 ? ` (${offSiteNames.join('، ')} خارج از ساختمان است)` : ''
                      }.`
                    : 'فراخوان عمومی صادر شد و افراد در دسترس مطلع گردیدند.';
                numberedSections.push(`${numPrefix}${sumText}`);
                consequences.push('فرمان احضار دارندگان کلید صادر شد.');
                subTaskResults.push({ subTask: st, status: 'COMPLETED', text: sumText });
              }
            } else if (st.kind === 'interrogate') {
              const npc = st.targetActorId
                ? session.actors.find((a) => a.id === st.targetActorId)
                : session.actors.find(
                    (a) => a.id !== actor.id && a.active && a.kind !== 'player'
                  );
              if (npc) {
                if (!npc.active && npc.isHidden) {
                  const ans = `${npc.name} هنوز وارد صحنه اصلی نشده یا در دسترس مستقیم نیست؛ پس از آشکار شدن شاهد شیفت شب می‌توان با او گفت‌وگو کرد.`;
                  numberedSections.push(`${numPrefix}${ans}`);
                  subTaskResults.push({ subTask: st, status: 'COMPLETED', text: ans });
                } else {
                  hasSuccessfulStep = true;
                  const npcFirstName = npc.name.split(' ')[0];
                  const isNpcReassured =
                    hasReassurance &&
                    (new RegExp(`${npcFirstName}.{0,45}(امنیت|دوستانه|آرام|ارام|نترس|جای امن|اعتماد)`).test(
                      st.rawSnippet
                    ) ||
                      (npc.id === 'act_hidden_witness' &&
                        /مایا.{0,45}(امنیت|دوستانه|آرام|ارام|نترس|جای امن|اعتماد)/.test(st.rawSnippet)));
                  // Use PER-CLAUSE tone so friendly dialogue in clause 1 never gets polluted by accusing tone in clause 2!
                  const baseTone =
                    constraintGate.toneOverride ??
                    st.clauseTone ??
                    detectInterrogationTone(st.rawSnippet);
                  const effectiveTone = isNpcReassured
                    ? 'friendly'
                    : baseTone === 'pressuring' && npc.factionId === faction.id
                      ? 'neutral'
                      : baseTone;
                  const relBefore = session.relationships.find(
                    (r) => r.fromId === npc.id && r.toId === actor.id
                  );
                  const trustBefore = relBefore?.trust ?? 50;
                  let trustDelta = 5;
                  let suspicionDelta = -3;
                  let angerDelta = 0;
                  let stressDelta = -2;
                  let nextMood: typeof npc.mood = npc.stress >= 60 ? 'ANXIOUS' : 'CALM';
                  if (effectiveTone === 'friendly') {
                    trustDelta = 10;
                    suspicionDelta = -7;
                    angerDelta = -4;
                    stressDelta = -12;
                    nextMood = npc.stress > 55 ? 'CALM' : 'HOPEFUL';
                  } else if (effectiveTone === 'accusing') {
                    trustDelta = -10;
                    suspicionDelta = 14;
                    angerDelta = 12;
                    stressDelta = 15;
                    nextMood = npc.personality.deception >= 60 ? 'DEFENSIVE' : 'ANGRY';
                  } else if (effectiveTone === 'pressuring') {
                    trustDelta = -5;
                    suspicionDelta = 8;
                    angerDelta = 6;
                    stressDelta = 12;
                    nextMood = npc.stress >= 55 ? 'ANXIOUS' : 'DEFENSIVE';
                  }
                  const subProposal = submission.characterProposalOverrides?.[npc.id];
                  if (subProposal) {
                    trustDelta = Math.max(-20, Math.min(20, subProposal.trustDelta ?? trustDelta));
                    suspicionDelta = Math.max(-20, Math.min(20, subProposal.suspicionDelta ?? suspicionDelta));
                    stressDelta = Math.max(-20, Math.min(20, subProposal.stressDelta ?? stressDelta));
                    angerDelta = Math.max(-15, Math.min(20, subProposal.angerDelta ?? angerDelta));
                    if (subProposal.stance === 'cooperate') {
                      nextMood = 'HOPEFUL';
                    } else if (subProposal.stance === 'escalate') {
                      nextMood = 'ANGRY';
                    } else if (subProposal.stance === 'refuse' || subProposal.stance === 'deflect') {
                      nextMood = 'DEFENSIVE';
                    } else if (subProposal.stance === 'conditional' || subProposal.stance === 'counter_question') {
                      nextMood = 'SUSPICIOUS';
                    }
                    if (subProposal.internalReasoning) {
                      consequences.push(`برآورد داخلی ${npc.name}: ${subProposal.internalReasoning}`);
                    }
                  }
                  const updatedRel = updateRelationship(
                    session,
                    npc.id,
                    actor.id,
                    { trust: trustDelta, suspicion: suspicionDelta, anger: angerDelta },
                    effectiveTone === 'friendly'
                      ? 'ایجاد حس امنیت و گفت‌وگوی حمایتی'
                      : effectiveTone === 'accusing'
                        ? 'برخورد و اتهام مستقیم در گفت‌وگو'
                        : 'پرس‌وجوی مستقیم در جریان تحقیق'
                  );
                  npc.stress = Math.max(0, Math.min(100, npc.stress + stressDelta));
                  updateActorMood(
                    npc,
                    nextMood,
                    session.turn,
                    `واکنش در گفت‌وگوی چندبخشی (${effectiveTone})`,
                    actor.id
                  );
                  appendActorMemory(
                    npc,
                    session.turn,
                    `در نوبت ${session.turn} با لحن «${effectiveTone}» مورد پرسش قرار گرفت.`,
                    actor.id
                  );

                  const testimony = pickBestNpcTestimony(
                    session,
                    npc.id,
                    effectiveTone,
                    Math.max(trustBefore, updatedRel.trust),
                    npc.stress
                  );
                  const openQs = generateNpcOpenQuestions(session, npc, actor.id);
                  const unaskedQ = openQs.find((q) => q.askedAtTurn === undefined);
                  const subQuestion = subProposal?.questionToAsk?.trim() || unaskedQ?.question;
                  let stmtText = '';
                  if (testimony) {
                    testimony.revealed = true;
                    testimony.revealedAtTurn = session.turn;
                    stmtText = testimony.statement;
                    if (!npc.statements) npc.statements = [];
                    npc.statements.push({
                      turn: session.turn,
                      text: stmtText,
                      mood: nextMood,
                      tone: effectiveTone,
                      isContradiction: testimony.revealsContradiction,
                    });
                    consequences.push(`ثبت اظهارات جدید از ${npc.name}: «${testimony.title}».`);
                    recordKnowledgeTransfer(session, {
                      turn: session.turn,
                      eventId,
                      testimonyId: testimony.id,
                      knowledgeId: testimony.linkedKnowledgeId,
                      sourceKind: classifyTestimonySourceKind(testimony),
                      factSummary: testimony.title,
                      fromActorId: npc.id,
                      fromActorName: npc.name,
                      toActorId: actor.id,
                      toActorName: actor.name,
                      channel: 'dialogue',
                      mode: 'testimony',
                      visibility,
                    });
                    if (testimony.revealsContradiction) {
                      consequences.push(`تناقض کلامی در گفته ${npc.name} ثبت شد!`);
                    }
                  } else {
                    stmtText = `${npc.name} (${nextMood} · استرس ${npc.stress}% · اعتماد ${updatedRel.trust}%): در حال حاضر نکته تازه‌ای فراتر از اظهارات قبلی‌اش به یاد نمی‌آورد.`;
                  }
                  if (unaskedQ && !stmtText.includes(unaskedQ.question)) {
                    unaskedQ.askedAtTurn = session.turn;
                    stmtText = `${stmtText}\n[پرسش ${npc.name}: «${unaskedQ.question}»]`;
                  }
                  const builtSubResp = buildStructuredNpcResponse({
                    session,
                    npc,
                    actor,
                    tone: effectiveTone,
                    trustBefore,
                    trustAfter: updatedRel.trust,
                    testimony,
                    reactionProposal: subProposal,
                    dialogueUtterance: commandEnvelope?.dialogueUtterance ?? dialogueMeta.dialogueUtterance,
                    softConstraints: commandEnvelope?.softConstraints ?? dialogueMeta.softConstraints,
                    chosenQuestion: subQuestion,
                  });
                  structuredNpcResponse = builtSubResp;
                  const wantsEpistemicSeparation =
                    Boolean(commandEnvelope?.expectedOutputShape?.length) ||
                    dialogueMeta.expectedOutputShape.length > 0;
                  const fullAns = wantsEpistemicSeparation
                    ? formatStructuredNpcNarrative(builtSubResp, effectiveTone)
                    : `گفت‌وگو با ${npc.name}${
                        effectiveTone === 'friendly'
                          ? ' (فضای آرام و مطمئن)'
                          : effectiveTone === 'accusing'
                            ? ' (برخورد تند و اتهام‌زننده)'
                            : ''
                      }: ${stmtText}`;
                  numberedSections.push(`${numPrefix}${fullAns}`);
                  subTaskResults.push({ subTask: st, status: 'COMPLETED', text: fullAns });
                }
              }
            } else if (st.kind === 'psychologist_eval') {
              hasSuccessfulStep = true;
              const pTarget = st.targetActorId
                ? session.actors.find((a) => a.id === st.targetActorId)
                : targetActor;
              const pRes = executeSpecialistRecruitmentStep(
                session,
                actor,
                faction,
                planStepBySubTaskId.get(getSubKey(st))?.specialistRole ?? 'روانشناس جنایی',
                st.rawSnippet || rawCommand,
                pTarget,
                consequences,
                eventId,
                resourceChanges,
                knowledgeUnlockedIds
              );
              numberedSections.push(`${numPrefix}${pRes.text}`);
              subTaskResults.push({
                subTask: st,
                status: pRes.statusOverride ?? 'COMPLETED',
                text: pRes.text,
                progressPercent: pRes.progressPercent,
                updateKind: pRes.updateKind,
                reliabilityPercent: pRes.reliabilityPercent,
              });
            } else if (st.kind === 'profile_lookup' && st.targetActorId) {
              hasSuccessfulStep = true;
              const pActor = session.actors.find((a) => a.id === st.targetActorId);
              if (pActor) {
                const pPresence = getEffectiveActorPresence(session, pActor);
                const pAns = `سوابق ${pActor.name} (${pActor.roleTitle}): وضعیت حضور ${pPresence.locationLabel}، استرس ${pActor.stress}%، حالت ${pActor.mood}. پیشینه: ${pActor.backstory}`;
                numberedSections.push(`${numPrefix}${pAns}`);
                subTaskResults.push({ subTask: st, status: 'COMPLETED', text: pAns, progressPercent: 100 });
              }
            } else if (st.kind === 'team_brief') {
              hasSuccessfulStep = true;
              const foundEv = session.evidence.filter(
                (e) => e.discoveredBy.includes(faction.id) || e.discoveredBy.includes(actor.id)
              );
              const bAns =
                foundEv.length > 0
                  ? `گزارش تیمی: تا الان ${foundEv.length} مدرک کشف شده (${foundEv.map((e) => `«${e.title}»`).join('، ')}).`
                  : 'گزارش تیمی: هنوز مدرک آزمایشگاهی قطعی در پرونده ثبت نشده است.';
              numberedSections.push(`${numPrefix}${bAns}`);
              subTaskResults.push({ subTask: st, status: 'COMPLETED', text: bAns, progressPercent: 100 });
            } else if (st.kind === 'general') {
              const stKey = getSubKey(st);
              const pStep = planStepBySubTaskId.get(stKey) ?? {
                id: stKey,
                order: i + 1,
                label: st.title,
                rawClause: st.rawSnippet,
                actionType: 'intel_synthesis',
                subTaskKind: 'general',
                targetActorRefs: st.targetActorId ? [st.targetActorId] : [],
                intensity: 60,
                isPersistenceAttempt: false,
                desiredGoal: st.rawSnippet,
                estimatedTurns: 1,
              };
              const stepRes = executeCreativeActionPlanStep(
                session,
                actor,
                faction,
                pStep,
                targetActor,
                consequences,
                eventId,
                resourceChanges,
                knowledgeUnlockedIds
              );
              if (stepRes.statusOverride !== 'UNPARSED' && stepRes.statusOverride !== 'BLOCKED') {
                hasSuccessfulStep = true;
              }
              numberedSections.push(`${numPrefix}${stepRes.text}`);
              subTaskResults.push({
                subTask: st,
                status: stepRes.statusOverride ?? 'COMPLETED',
                text: stepRes.text,
                progressPercent: stepRes.progressPercent,
                updateKind: stepRes.updateKind,
                reliabilityPercent: stepRes.reliabilityPercent,
              });
            }
          }

          if (hasPartialBlockedStep && hasSuccessfulStep) {
            resultStatus = 'PARTIAL_SUCCESS';
          } else if (hasPartialBlockedStep && !hasSuccessfulStep) {
            resultStatus = 'BLOCKED';
          }

          // Record exact per-step resolved effects for Cognitive Stack L1-L10 feedback (P0-06)
          for (let sIdx = 0; sIdx < subTaskResults.length; sIdx++) {
            const sr = subTaskResults[sIdx];
            const st = sr.subTask;
            const stTone: InterrogationTone =
              constraintGate.toneOverride ??
              st.clauseTone ??
              detectInterrogationTone(st.rawSnippet);
            const mappedStatus: ActionResultStatus =
              sr.status === 'BLOCKED' || sr.status === 'FAILED'
                ? 'BLOCKED'
                : sr.status === 'IN_PROGRESS'
                  ? 'PARTIAL_SUCCESS'
                  : 'SUCCESS';
            resolvedStepEffects.push({
              stepId: st.id ?? `step_${sIdx + 1}`,
              order: sIdx + 1,
              actorId: actor.id,
              targetId: st.targetActorId,
              targetLocationId: st.targetLocationId,
              actionKind: st.kind,
              stepIntent: st.stepIntent ?? intent,
              tone: stTone,
              resultStatus: mappedStatus,
              actualEffects: [sr.text.slice(0, 140)],
              visibility,
              knowledgeTransferredIds: [],
              evidenceUnlockedIds: sr.linkedEvidenceIds ?? [],
              isHostile:
                stTone === 'accusing' ||
                stTone === 'pressuring' ||
                st.kind === 'psych_pressure' ||
                st.kind === 'sabotage',
              isSupportive: stTone === 'friendly',
            });
          }

          if (numberedSections.length > 0) {
            coreNarrative = numberedSections.join('\n\n');
          }
        }
      } else if (intent === 'SUMMON_ACTOR') {
        const reg = ensureSessionRegistries(session);
        const curLocName =
          session.locations.find((l) => l.id === actor.locationId)?.name ?? 'اتاق بازجویی';
        const wantsPsychologist = /روانشناس|روانکاو|استرس|تحلیل رفتار/.test(rawCommand);
        const wantsSeparate = /جداگانه|تنها|تک به تک/.test(rawCommand);

        const summonedNames: string[] = [];
        const offSiteCalledNames: string[] = [];
        const notesList: string[] = [];
        const targets = targetActor
          ? [targetActor]
          : reg.keyholders
              .map((k) => (k.actorId ? session.actors.find((a) => a.id === k.actorId && a.active) : undefined))
              .filter((a): a is NonNullable<typeof a> => Boolean(a));

        for (const tActor of targets) {
          const kh = reg.keyholders.find((k) => k.actorId === tActor.id);
          if (kh && kh.status === 'off_site') {
            offSiteCalledNames.push(tActor.name);
            tActor.stress = Math.min(100, tActor.stress + 4);
            appendActorMemory(
              tActor,
              session.turn,
              `در نوبت ${session.turn} برای هماهنگی از خارج ساختمان با او تماس گرفته شد.`,
              actor.id
            );
            notesList.push(`${tActor.name} خارج از ساختمان است و تماس تلفنی برای هماهنگی با او ثبت شد.`);
            continue;
          }

          if (tActor.locationId !== actor.locationId) {
            stampActorLocationMove(tActor, actor.locationId, eventId, session.gameTimeMinutes);
          }
          const stressBump = wantsSeparate ? 14 : 9;
          tActor.stress = Math.min(100, tActor.stress + stressBump);
          updateRelationship(
            session,
            tActor.id,
            actor.id,
            { trust: wantsSeparate ? -6 : -2, suspicion: wantsSeparate ? 10 : 4, fear: 6 },
            wantsSeparate ? 'احضار برای بازجویی جداگانه' : 'احضار به اتاق تحقیق'
          );
          const nextMood = tActor.stress >= 70 ? 'DEFENSIVE' : 'ANXIOUS';
          updateActorMood(tActor, nextMood, session.turn, 'احضار توسط بازرس', actor.id);
          appendActorMemory(
            tActor,
            session.turn,
            `در نوبت ${session.turn} برای ${wantsSeparate ? 'بازجویی جداگانه' : 'پرس‌وجو'} به «${curLocName}» احضار شد.`,
            actor.id
          );
          if (kh) kh.status = 'summoned';
          summonedNames.push(tActor.name);

          if (wantsPsychologist) {
            const pRes = executeSpecialistRecruitmentStep(
              session,
              actor,
              faction,
              'روانشناس جنایی',
              rawCommand,
              tActor,
              consequences,
              eventId,
              resourceChanges,
              knowledgeUnlockedIds
            );
            notesList.push(pRes.text);
          }
        }

        // Propagate subtle NPC-to-NPC tension if an ally sees aggressive summoning
        for (const other of session.actors) {
          if (
            other.id !== actor.id &&
            other.active &&
            other.kind === 'npc' &&
            other.factionId === faction.id &&
            wantsSeparate
          ) {
            appendActorMemory(
              other,
              session.turn,
              `متوجه احضار جداگانه ${summonedNames.join('، ')} شد و پرونده را دقیق‌تر زیر نظر گرفت.`,
              actor.id
            );
          }
        }

        if (summonedNames.length > 0 || offSiteCalledNames.length > 0) {
          const summonVerb = summonedNames.length === 1 ? 'احضار شد' : 'احضار شدند';
          const readyClause = wantsSeparate
            ? summonedNames.length === 1
              ? ' و در اتاق بازجویی جداگانه آماده پاسخ‌گویی است'
              : ' و در اتاق بازجویی جداگانه آماده پاسخ‌گویی هستند'
            : '';
          const baseText =
            summonedNames.length > 0
              ? `${summonedNames.join('، ')} به «${curLocName}» ${summonVerb}${readyClause}.`
              : `هماهنگی تلفنی با ${offSiteCalledNames.join('، ')} (خارج از ساختمان) انجام شد.`;
          coreNarrative = `${baseText}${notesList.length > 0 ? ` ${notesList.join(' ')}` : ''}`;
          if (summonedNames.length > 0) {
            consequences.push(`حضور ${summonedNames.join('، ')} در «${curLocName}».`);
          }
          if (offSiteCalledNames.length > 0) {
            consequences.push(`ثبت تماس تلفنی با ${offSiteCalledNames.join('، ')}.`);
          }
          for (const st of decomposedSubTasks) {
            subTaskResults.push({
              subTask: st,
              status: 'COMPLETED',
              text:
                st.kind === 'psychologist_eval' && notesList.length > 0
                  ? notesList.join(' ')
                  : coreNarrative,
            });
          }
        } else {
          coreNarrative = 'فرد مورد نظر برای احضار در حال حاضر فعال یا داخل ساختمان نیست.';
          consequences.push('احضار نتیجه‌ای نداشت.');
        }
      } else if (intent === 'TEAM_BRIEF') {
        const reg = ensureSessionRegistries(session);
        const foundEv = session.evidence.filter(
          (e) => e.discoveredBy.includes(faction.id) || e.discoveredBy.includes(actor.id)
        );
        const pendingCmds = (session.commandHistory ?? []).filter((c) => c.status === 'IN_PROGRESS');

        const profileTarget = alignedProfileActor;
        const shouldRunProfileLookup = Boolean(
          profileTarget &&
            (Boolean(profileSubTaskForLookup) ||
              (commandEnvelope?.source !== 'ai_plan' && isProfileLookupRequest(rawCommand)))
        );
        if (shouldRunProfileLookup && profileTarget) {
          const presence = getEffectiveActorPresence(session, profileTarget);
          const rel = session.relationships.find(
            (r) => r.fromId === profileTarget.id && r.toId === actor.id
          );
          const tFacts = session.knowledge.filter(
            (k) =>
              (k.discoveredBy.includes(faction.id) || k.type === 'PUBLIC') &&
              (k.title + k.content).toLowerCase().includes(profileTarget.name.split(' ')[0].toLowerCase())
          );
          const tStmts = profileTarget.statements ?? [];
          coreNarrative =
            `گزارش پرونده ${profileTarget.name} (${profileTarget.roleTitle}): وضعیت حضور ${presence.locationLabel}، وضعیت روحی ${profileTarget.mood} (استرس ${profileTarget.stress}%). ` +
            `پیشینه: ${profileTarget.backstory}` +
            (rel ? ` · اعتماد به شما: ${rel.trust}%، ظن: ${rel.suspicion}%.` : '') +
            (tFacts.length > 0
              ? ` · نکات ثبت‌شده: ${tFacts.map((f) => f.title).join('، ')}.`
              : '') +
            (tStmts.length > 0
              ? ` · آخرین گفته: «${tStmts[tStmts.length - 1].text.slice(0, 120)}»`
              : ' · هنوز اظهارات رسمی مستقیمی از او ثبت نشده است.');
          consequences.push(`مرور پرونده ${profileTarget.name} (بدون مصرف منابع).`);
        } else {
          const discoveredCams = reg.cameras.filter((c) => c.discovered).length;
          const discoveredKeys = reg.keyholders.filter((k) => k.discovered).length;
          const activeLead = session.actors.find(
            (a) => a.factionId === faction.id && a.id !== actor.id && a.kind === 'npc'
          );
          const leadName = activeLead?.name ?? 'تیم بازرسی';
          const evPart =
            foundEv.length > 0
              ? `مدارک کشف‌شده (${foundEv.length}): ${foundEv.map((e) => `«${e.title}»`).join('، ')}.`
              : 'هنوز مدرک قطعی کشف نشده است.';
          const pendingPart =
            pendingCmds.length > 0
              ? ` عملیات در حال اجرا (${pendingCmds.length}): ${pendingCmds
                  .map((c) => `${c.categoryLabel} (${c.turnsRemaining} نوبت مانده)`)
                  .join('، ')}.`
              : ' هیچ عملیات معوقی در صف نیست.';
          const regPart =
            discoveredCams > 0 || discoveredKeys > 0
              ? ` گزارش‌های ثبت‌شده: ${discoveredCams > 0 ? 'نقشه دوربین‌ها' : ''}${
                  discoveredCams > 0 && discoveredKeys > 0 ? ' و ' : ''
                }${discoveredKeys > 0 ? `فهرست ${reg.keyholders.length} دارنده کلید` : ''}.`
              : '';
          coreNarrative = `خلاصه گزارش داخلی از ${leadName} (نوبت ${session.turn}، دقیقه ${session.gameTimeMinutes}): ${evPart}${pendingPart}${regPart}`;
          consequences.push('گزارش وضعیت داخلی تیم ارائه شد.');
        }
        for (const st of decomposedSubTasks) {
          subTaskResults.push({ subTask: st, status: 'COMPLETED', text: coreNarrative });
        }
      } else if (intent === 'NEGOTIATE') {
        const npc =
          targetActor ??
          session.actors.find(
            (a) =>
              a.id !== actor.id &&
              a.active &&
              a.kind !== 'player' &&
              (a.locationId === actor.locationId ||
                Boolean(actorLoc?.connectedTo.includes(a.locationId)))
          );
        if (npc) {
          const dialogTone =
            constraintGate.toneOverride ?? detectInterrogationTone(rawCommand);
          // Move player gently to adjacent room if talking to someone right next door (unless no_enter prohibits entry or NPC is off-site)
          if (
            !constraintGate.blockEnterLocation &&
            !isActorOffSite(session, npc) &&
            npc.locationId !== actor.locationId &&
            actorLoc?.connectedTo.includes(npc.locationId)
          ) {
            stampActorLocationMove(actor, npc.locationId, eventId, session.gameTimeMinutes);
          }

          const relBefore = session.relationships.find(
            (r) => r.fromId === npc.id && r.toId === actor.id
          );
          const trustBefore = relBefore?.trust ?? 50;

          let trustDelta = 4;
          let suspicionDelta = -2;
          let affinityDelta = 3;
          let angerDelta = 0;
          let stressDelta = 2;
          let nextMood: typeof npc.mood = npc.mood;

          if (dialogTone === 'friendly') {
            trustDelta = 11;
            suspicionDelta = -7;
            affinityDelta = 9;
            stressDelta = -8;
            nextMood = npc.stress > 55 ? 'CALM' : 'HOPEFUL';
          } else if (dialogTone === 'accusing') {
            trustDelta = -12;
            suspicionDelta = 16;
            affinityDelta = -10;
            angerDelta = 14;
            stressDelta = 18;
            nextMood = npc.personality.deception >= 60 ? 'DEFENSIVE' : 'ANGRY';
          } else if (dialogTone === 'pressuring') {
            trustDelta = -5;
            suspicionDelta = 9;
            affinityDelta = -4;
            angerDelta = 6;
            stressDelta = 14;
            nextMood = npc.stress >= 50 ? 'ANXIOUS' : 'DEFENSIVE';
          } else if (dialogTone === 'psychologist') {
            trustDelta = 2;
            suspicionDelta = 1;
            affinityDelta = 1;
            stressDelta = 6;
            nextMood = npc.personality.deception >= 60 ? 'ANXIOUS' : 'CALM';
          } else {
            trustDelta = 5;
            suspicionDelta = -3;
            affinityDelta = 4;
            stressDelta = -2;
            nextMood = npc.stress >= 60 ? 'ANXIOUS' : 'CALM';
          }

          // Apply validated pre-action CharacterReactionProposal (P0-01) before committing mood/relationship/secret outcomes
          const reactionProposal = submission.characterProposalOverrides?.[npc.id];
          if (reactionProposal) {
            trustDelta = Math.max(-20, Math.min(20, reactionProposal.trustDelta ?? trustDelta));
            suspicionDelta = Math.max(-20, Math.min(20, reactionProposal.suspicionDelta ?? suspicionDelta));
            stressDelta = Math.max(-20, Math.min(20, reactionProposal.stressDelta ?? stressDelta));
            angerDelta = Math.max(-15, Math.min(20, reactionProposal.angerDelta ?? angerDelta));
            if (reactionProposal.stance === 'cooperate') {
              nextMood = 'HOPEFUL';
            } else if (reactionProposal.stance === 'escalate') {
              nextMood = 'ANGRY';
            } else if (reactionProposal.stance === 'refuse' || reactionProposal.stance === 'deflect') {
              nextMood = 'DEFENSIVE';
            } else if (reactionProposal.stance === 'conditional' || reactionProposal.stance === 'counter_question') {
              nextMood = 'SUSPICIOUS';
            }
            if (reactionProposal.internalReasoning) {
              consequences.push(`برآورد داخلی ${npc.name}: ${reactionProposal.internalReasoning}`);
            }
          }

          const updatedRel = updateRelationship(
            session,
            npc.id,
            actor.id,
            {
              trust: trustDelta,
              suspicion: suspicionDelta,
              affinity: affinityDelta,
              anger: angerDelta,
            },
            dialogTone === 'accusing'
              ? 'بازجویی با اتهام مستقیم'
              : dialogTone === 'pressuring'
                ? 'بازجویی پرفشار'
                : dialogTone === 'psychologist'
                  ? 'ارزیابی رفتاری با روانشناس'
                  : 'گفت‌وگوی مستقیم'
          );
          npc.stress = Math.min(100, Math.max(0, npc.stress + stressDelta));
          updateActorMood(
            npc,
            nextMood,
            session.turn,
            `واکنش به لحن ${dialogTone}`,
            actor.id
          );
          appendActorMemory(
            npc,
            session.turn,
            `در نوبت ${session.turn} با لحن «${dialogTone}» مورد پرسش قرار گرفت: «${rawCommand.slice(0, 36)}».`,
            actor.id
          );

          // Two-way NPC-to-NPC mood ripple when pressuring/accusing a key character
          if (dialogTone === 'accusing' || dialogTone === 'pressuring') {
            for (const other of session.actors) {
              if (other.id === npc.id || other.id === actor.id || !other.active || other.kind === 'player') {
                continue;
              }
              if (other.factionId === npc.factionId) {
                updateRelationship(
                  session,
                  other.id,
                  actor.id,
                  { suspicion: 5, trust: -4 },
                  `فشار بر ${npc.name}`
                );
                updateRelationship(
                  session,
                  other.id,
                  npc.id,
                  { suspicion: 4 },
                  `نگرانی از واکنش ${npc.name} زیر بازجویی`
                );
              }
            }
          }

          const testimony = pickBestNpcTestimony(
            session,
            npc.id,
            dialogTone,
            Math.max(trustBefore, updatedRel.trust),
            npc.stress
          );
          const secretFact =
            reactionProposal?.willingToShareSecret === false
              ? undefined
              : session.knowledge.find(
                  (k) =>
                    k.discoveredBy.includes(npc.id) &&
                    !k.discoveredBy.includes(faction.id) &&
                    k.type !== 'PUBLIC'
                );

          if (dialogTone === 'psychologist') {
            revealProfileTraitsFromObservation(npc, ['archetype', 'sensitivities', 'triggers']);
          } else if (testimony?.revealsContradiction) {
            revealProfileTraitsFromObservation(npc, ['triggers']);
          }

          const psychReadout =
            dialogTone === 'psychologist'
              ? (() => {
                  const dp = ensureActorDeepProfile(npc);
                  return ` [تحلیل روانشناس: استرس ${npc.stress}% · الگو «${dp.archetypeLabel}» · ${
                    dp.channelSensitivities.psychological_pressure.susceptibility <= -30
                      ? 'فشار روانی روی او اثر معکوس دارد'
                      : npc.personality.deception >= 65
                        ? 'نشانه قوی پنهان‌کاری و اجتناب از تماس چشمی'
                        : 'واکنش‌ها هم‌خوان و بدون علامت بارز دروغ‌گویی'
                  }]`;
                })()
              : '';

          let statementText = '';
          const openQs = generateNpcOpenQuestions(session, npc, actor.id);
          const unaskedQ = openQs.find((q) => q.askedAtTurn === undefined);
          const proposalQuestion = reactionProposal?.questionToAsk?.trim();
          const chosenQuestion = proposalQuestion || unaskedQ?.question;
          const negStructured = buildStructuredNpcResponse({
            session,
            npc,
            actor,
            tone: dialogTone,
            trustBefore,
            trustAfter: updatedRel.trust,
            testimony,
            secretFact,
            reactionProposal,
            dialogueUtterance: commandEnvelope?.dialogueUtterance ?? dialogueMeta.dialogueUtterance,
            softConstraints: commandEnvelope?.softConstraints ?? dialogueMeta.softConstraints,
            chosenQuestion,
          });
          structuredNpcResponse = negStructured;

          const wantsSeparatedFormat =
            Boolean(commandEnvelope?.expectedOutputShape?.length) ||
            dialogueMeta.expectedOutputShape.length > 0;

          if (testimony) {
            testimony.revealed = true;
            testimony.revealedAtTurn = session.turn;
            statementText = wantsSeparatedFormat
              ? `${formatStructuredNpcNarrative(negStructured, dialogTone)}${psychReadout}`
              : `${testimony.statement}${psychReadout}`;
            if (!wantsSeparatedFormat && chosenQuestion && !statementText.includes(chosenQuestion)) {
              if (!proposalQuestion && unaskedQ) unaskedQ.askedAtTurn = session.turn;
              statementText = `${statementText}\n[پرسش ${npc.name}: «${chosenQuestion}»]`;
            }
            if (!npc.statements) npc.statements = [];
            npc.statements.push({
              turn: session.turn,
              text: testimony.statement,
              mood: nextMood,
              tone: dialogTone,
              isContradiction: testimony.revealsContradiction,
            });
            coreNarrative = statementText;
            consequences.push(`ثبت اظهارات جدید از ${npc.name}: «${testimony.title}».`);
            recordKnowledgeTransfer(session, {
              turn: session.turn,
              eventId,
              testimonyId: testimony.id,
              knowledgeId: testimony.linkedKnowledgeId,
              sourceKind: classifyTestimonySourceKind(testimony),
              factSummary: testimony.title,
              fromActorId: npc.id,
              fromActorName: npc.name,
              toActorId: actor.id,
              toActorName: actor.name,
              channel: 'dialogue',
              mode: 'testimony',
              visibility,
            });
            if (testimony.revealsContradiction) {
              consequences.push(`تناقض کلامی در گفته ${npc.name} ثبت شد!`);
            }
          } else if (secretFact) {
            secretFact.discoveredBy.push(actor.id, faction.id);
            knowledgeUnlockedIds.push(secretFact.id);
            statementText = wantsSeparatedFormat
              ? `${formatStructuredNpcNarrative(negStructured, dialogTone)}${psychReadout}`
              : `${npc.name} پس از گفت‌وگو بخشی از آنچه می‌دانست را فاش کرد: «${secretFact.title}».${psychReadout}`;
            if (!wantsSeparatedFormat && chosenQuestion && !statementText.includes(chosenQuestion)) {
              if (!proposalQuestion && unaskedQ) unaskedQ.askedAtTurn = session.turn;
              statementText = `${statementText}\n[پرسش ${npc.name}: «${chosenQuestion}»]`;
            }
            if (!npc.statements) npc.statements = [];
            npc.statements.push({
              turn: session.turn,
              text: statementText,
              mood: nextMood,
              tone: dialogTone,
            });
            coreNarrative = statementText;
            consequences.push(`کشف اطلاعات «${secretFact.title}» از طریق گفت‌وگو با ${npc.name}.`);
            recordKnowledgeTransfer(session, {
              turn: session.turn,
              eventId,
              knowledgeId: secretFact.id,
              sourceKind: 'indirect_report',
              factSummary: secretFact.title,
              fromActorId: npc.id,
              fromActorName: npc.name,
              toActorId: actor.id,
              toActorName: actor.name,
              channel: 'dialogue',
              mode: 'secret_disclosure',
              visibility,
            });
          } else if (reactionProposal?.willingToShareSecret === false && reactionProposal.spokenHint) {
            const safeHint = normalizeNpcFirstPersonPersian(reactionProposal.spokenHint);
            statementText = wantsSeparatedFormat
              ? `${formatStructuredNpcNarrative(negStructured, dialogTone)}${psychReadout}`
              : `${npc.name}: «${safeHint}»${psychReadout}`;
            if (!wantsSeparatedFormat && chosenQuestion && !statementText.includes(chosenQuestion)) {
              if (!proposalQuestion && unaskedQ) unaskedQ.askedAtTurn = session.turn;
              statementText = `${statementText}\n[پرسش ${npc.name}: «${chosenQuestion}»]`;
            }
            coreNarrative = statementText;
            consequences.push(`${npc.name} از افشای جزئیات حساس خودداری کرد.`);
          } else {
            statementText = wantsSeparatedFormat
              ? `${formatStructuredNpcNarrative(negStructured, dialogTone)}${psychReadout}`
              : `${npc.name} (استرس ${npc.stress}% · اعتماد ${updatedRel.trust}%) پاسخ داد که نکته تازه‌ای فراتر از اظهارات قبلی در ذهن ندارد.${psychReadout}`;
            if (!wantsSeparatedFormat && chosenQuestion && !statementText.includes(chosenQuestion)) {
              if (!proposalQuestion && unaskedQ) unaskedQ.askedAtTurn = session.turn;
              statementText = `${statementText}\n[پرسش ${npc.name}: «${chosenQuestion}»]`;
            }
            coreNarrative = statementText;
            consequences.push(`وضعیت ${npc.name}: اعتماد ${updatedRel.trust}%، استرس ${npc.stress}%.`);
          }

          const negTask = findSemanticallyLinkedTask(session, faction.id, {
            rawCommand,
            targetActorId: npc.id,
            knowledgeIds: secretFact ? [secretFact.id] : undefined,
          });
          if (negTask && (testimony || secretFact)) {
            advanceTaskProgress(session, negTask.id, 30);
          }

          const extraSections: string[] = [];
          for (const st of decomposedSubTasks) {
            if (st.kind === 'general') {
              const stKey = getSubKey(st);
              const pStep = planStepBySubTaskId.get(stKey) ?? {
                id: stKey,
                order: subTaskResults.length + 1,
                label: st.title,
                rawClause: st.rawSnippet,
                actionType: 'intel_synthesis',
                subTaskKind: 'general',
                targetActorRefs: st.targetActorId ? [st.targetActorId] : [npc.id],
                intensity: 60,
                isPersistenceAttempt: false,
                desiredGoal: st.rawSnippet,
                estimatedTurns: 1,
              };
              const stepRes = executeCreativeActionPlanStep(
                session,
                actor,
                faction,
                pStep,
                npc,
                consequences,
                eventId
              );
              extraSections.push(stepRes.text);
              subTaskResults.push({
                subTask: st,
                status: stepRes.statusOverride ?? 'COMPLETED',
                text: stepRes.text,
                progressPercent: stepRes.progressPercent,
                updateKind: stepRes.updateKind,
                reliabilityPercent: stepRes.reliabilityPercent,
              });
            } else {
              subTaskResults.push({
                subTask: st,
                status: 'COMPLETED',
                text: coreNarrative,
                progressPercent: 100,
              });
            }
          }
          if (extraSections.length > 0) {
            coreNarrative = `${coreNarrative}\n\n${extraSections.join('\n\n')}`;
          }
        } else {
          coreNarrative = 'شخصیتی در مکان فعلی یا اتاق مجاور برای گفت‌وگو پیدا نشد. می‌توانید ابتدا او را احضار کنید یا به اتاقش بروید.';
          consequences.push('ابتدا به محل حضور یکی از شخصیت‌ها بروید یا فرمان احضار صادر کنید.');
        }
      } else if (intent === 'ALLOCATE_RESOURCE') {
        const allowed = evalResult.allowedManpower ?? 1;
        const curLocName =
          targetLocation?.name ??
          session.locations.find((l) => l.id === actor.locationId)?.name ??
          'موقعیت';
        if (!isAutonomous) {
          multiTurnQueued = true;
          const targetLocObj =
            targetLocation ?? session.locations.find((l) => l.id === actor.locationId);
          const targetTask = findSemanticallyLinkedTask(session, faction.id, {
            rawCommand,
          });
          const cmdId = `cmd_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
          const allocEstimate =
            evalResult.operationEstimate ??
            estimateOperation(session, {
              factionId: faction.id,
              intent,
              rawCommand,
              targetLocation: targetLocObj,
              requestedManpower: effectiveManpower ?? allowed,
              linkedTask: targetTask,
              fatigue: actor.fatigue,
            });
          const proc = createProcessRuntime(session, {
            commandRecordId: cmdId,
            targetTaskId: targetTask?.id,
            actorId: actor.id,
            factionId: faction.id,
            locationId: targetLocObj?.id ?? actor.locationId,
            locationName: curLocName,
            title: rawCommand.slice(0, 48),
            intent,
            estimate: allocEstimate,
            deadlineMinute: targetTask?.deadlineMinutes,
          });
          const overflowNote =
            allocEstimate.manpower.overflowCrew > 0
              ? ` (${allocEstimate.manpower.overflowCrew} نفر مازاد در صف انتظار)`
              : '';
          const prelim =
            evalResult.allowedManpower !== undefined && evalResult.decision === 'PARTIALLY_ACCEPTED'
              ? `به‌دلیل محدودیت ظرفیت فقط ${proc.assignedCrew} نفر نیرو در «${curLocName}» مستقر شد${overflowNote}؛ کار عملیاتی آغاز گردید و تکمیل نهایی حداقل ${allocEstimate.minimumElapsedMinutes} دقیقه واقعی زمان می‌برد.`
              : `تخصیص ${proc.assignedCrew} نفر نیرو در «${curLocName}» ثبت و عملیات آغاز شد؛ تکمیل نهایی حداقل ${allocEstimate.minimumElapsedMinutes} دقیقه واقعی زمان می‌برد.`;
          coreNarrative = prelim;
          consequences.push(
            `اعزام ${proc.assignedCrew} نفر نیرو فعال شد (زمان حداقلی: ${allocEstimate.minimumElapsedMinutes} دقیقه).`
          );
          queuedRecord = {
            id: cmdId,
            eventId,
            turnIssued: session.turn,
            completesAtTurn: session.turn + 2,
            turnsTotal: 2,
            turnsRemaining: 2,
            rawCommand,
            intent,
            category: cmdCategory,
            categoryLabel: cmdCategoryLabel,
            status: 'IN_PROGRESS',
            resultStatus,
            preliminaryResult: prelim,
            locationId: targetLocObj?.id ?? actor.locationId,
            locationName: curLocName,
            pendingTaskProgress: targetTask ? 40 : 0,
            revealedEvidenceIds: [],
            revealedKnowledgeIds: [],
            notes: [
              `نوبت ${session.turn}: اعزام ${proc.assignedCrew} نفر آغاز شد (زمان حداقلی ${allocEstimate.minimumElapsedMinutes} دقیقه).`,
            ],
            targetTaskId: targetTask?.id,
            processId: proc.id,
            assignmentIds: [...proc.assignmentIds],
            executionStatus: proc.status,
            minimumCompletionMinute: proc.startMinute + proc.minimumElapsedMinutes,
          };
        } else {
          coreNarrative =
            evalResult.allowedManpower !== undefined && evalResult.decision === 'PARTIALLY_ACCEPTED'
              ? `به دلیل سقف فرماندهی و نیروهای واقعی، فقط ${allowed} نفر تخصیص داده شد و عملیات با ظرفیت اصلاح‌شده آغاز گردید.`
              : `تخصیص ${allowed} واحد نیرو با موفقیت در دفتر منابع ثبت و مأموریت پشتیبانی شد.`;
          const task = findSemanticallyLinkedTask(session, faction.id, {
            rawCommand,
          });
          if (task) {
            const res = advanceTaskProgress(session, task.id, 40);
            if (res.completed)
              consequences.push(`مأموریت «${task.title}» با پشتیبانی نیروها تکمیل شد!`);
          }
        }
      } else if (intent === 'REQUEST_APPROVAL') {
        const curLocName =
          targetLocation?.name ??
          session.locations.find((l) => l.id === actor.locationId)?.name ??
          'واحد مرکزی';
        if (!isAutonomous) {
          multiTurnQueued = true;
          const prelim =
            'پرونده درخواست مجوز رسمی در دبیرخانه ثبت شد؛ تأییدیه اولیه صادر شده و حکم نهایی ۲ نوبت دیگر ابلاغ می‌شود.';
          coreNarrative = prelim;
          consequences.push('درخواست مجوز در دست بررسی اداری است (۲ نوبت).');
          queuedRecord = {
            id: `cmd_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
            eventId,
            turnIssued: session.turn,
            completesAtTurn: session.turn + 2,
            turnsTotal: 2,
            turnsRemaining: 2,
            rawCommand,
            intent,
            category: cmdCategory,
            categoryLabel: cmdCategoryLabel,
            status: 'IN_PROGRESS',
            resultStatus,
            preliminaryResult: prelim,
            locationId: targetLocation?.id ?? actor.locationId,
            locationName: curLocName,
            revealedEvidenceIds: [],
            revealedKnowledgeIds: [],
            notes: [`نوبت ${session.turn}: درخواست مجوز ثبت شد (۲ نوبت).`],
          };
        } else {
          const social = session.resources.find(
            (r) => r.ownerId === faction.id && r.category === 'social_political'
          );
          if (social) {
            const gained = applyResourceDelta(
              session,
              social.id,
              12,
              eventId,
              'اخذ مجوز و تقویت مشروعیت',
              'gain'
            );
            if (gained.appliedDelta > 0) {
              resourceChanges.push({
                resourceId: social.id,
                delta: gained.appliedDelta,
                label: social.name,
              });
            }
          }
          coreNarrative =
            'درخواست مجوز ثبت و تأیید اولیه صادر شد؛ اکنون اعتبار عملیاتی گروه برای ورود به بخش‌های محدودتر بیشتر شده است.';
          consequences.push('افزایش نفوذ و مجوز رسمی گروه.');
        }
      } else if (intent === 'SHARE_KNOWLEDGE') {
        const toShare = session.knowledge.find(
          (k) => k.discoveredBy.includes(faction.id) && k.type !== 'PUBLIC'
        );
        const otherFaction = session.factions.find((f) => f.id !== faction.id);
        if (toShare && otherFaction) {
          const transferred = transferKnowledge(
            session,
            toShare.id,
            actor.id,
            otherFaction.playerActorId,
            otherFaction.id
          );
          coreNarrative = transferred.message;
          consequences.push(transferred.message);
        } else {
          coreNarrative = 'اطلاعات تازه‌ای برای اشتراک‌گذاری با گروه دیگر در اختیار ندارید.';
        }
      } else if (intent === 'STEALTH_ACT') {
        const detectRisk = session.domainRules.stealthDetectionBase + actor.fatigue * 0.3;
        const hidden = detectRisk < 55;
        const stealthLocId =
          targetLocation && actorLoc?.connectedTo.includes(targetLocation.id)
            ? targetLocation.id
            : actor.locationId;
        if (stealthLocId !== actor.locationId && targetLocation) {
          stampActorLocationMove(actor, stealthLocId, eventId, session.gameTimeMinutes);
        }
        const reservedPendingIds = new Set(
          (session.commandHistory ?? [])
            .filter((c) => c.status === 'IN_PROGRESS' && c.pendingEvidenceId)
            .map((c) => c.pendingEvidenceId!)
        );
        const undiscovered = session.evidence.find(
          (e) =>
            e.locationId === actor.locationId &&
            !e.discoveredBy.includes(faction.id) &&
            !e.discoveredBy.includes(actor.id) &&
            !reservedPendingIds.has(e.id)
        );
        const curLocName =
          session.locations.find((l) => l.id === actor.locationId)?.name ?? 'محل';

        if (!isAutonomous && undiscovered) {
          multiTurnQueued = true;
          const prelim = hidden
            ? `نفوذ بی‌صدا به «${curLocName}» انجام شد؛ پایش مخفیانه آغاز شده و استخراج کامل سند ۲ نوبت زمان می‌برد.`
            : `ورود مخفیانه به «${curLocName}» انجام شد ولی لرزش جزئی در صحنه ثبت گردید؛ جمع‌آوری نهایی سرنخ ۲ نوبت طول می‌کشد.`;
          coreNarrative = prelim;
          observableEffect = hidden
            ? undefined
            : 'اثر جابه‌جایی غیرعادی یا ردپا در محل گزارش شده است (بدون افشای هویت قطعی).';
          consequences.push('عملیات مخفیانه در حال اجراست (تکمیل نتیجه نهایی تا ۲ نوبت دیگر).');
          queuedRecord = {
            id: `cmd_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
            eventId,
            turnIssued: session.turn,
            completesAtTurn: session.turn + 2,
            turnsTotal: 2,
            turnsRemaining: 2,
            rawCommand,
            intent,
            category: cmdCategory,
            categoryLabel: cmdCategoryLabel,
            status: 'IN_PROGRESS',
            resultStatus,
            preliminaryResult: prelim,
            locationId: actor.locationId,
            locationName: curLocName,
            pendingEvidenceId: undiscovered.id,
            pendingKnowledgeId: undiscovered.linkedKnowledgeId,
            pendingTaskProgress: 50,
            revealedEvidenceIds: [],
            revealedKnowledgeIds: [],
            notes: [`نوبت ${session.turn}: عملیات مخفیانه آغاز شد (۲ نوبت).`],
          };
        } else {
          if (undiscovered) {
            undiscovered.discoveredBy.push(actor.id, faction.id);
            evidenceUnlockedIds.push(undiscovered.id);
            if (undiscovered.linkedKnowledgeId) {
              const k = session.knowledge.find((item) => item.id === undiscovered.linkedKnowledgeId);
              if (k && !k.discoveredBy.includes(faction.id)) {
                k.discoveredBy.push(actor.id, faction.id);
                knowledgeUnlockedIds.push(k.id);
              }
            }
          }
          coreNarrative = hidden
            ? `عملیات مخفیانه بدون ایجاد سر و صدا انجام شد${
                undiscovered ? ` و مدرک «${undiscovered.title}» برداشته شد` : ''
              }.`
            : `عملیات مخفیانه انجام شد اما یک اثر قابل مشاهده در صحنه باقی ماند${
                undiscovered ? `؛ مدرک «${undiscovered.title}» در دست شماست` : ''
              }.`;
          observableEffect = hidden
            ? undefined
            : 'اثر جابه‌جایی غیرعادی یا ردپا در محل گزارش شده است (بدون افشای هویت قطعی).';
          consequences.push(
            hidden
              ? 'هیچ اثر قابل مشاهده‌ای برای گروه‌های دیگر ثبت نشد.'
              : 'ردپای جزئی برای دیگران قابل ردیابی شد.'
          );
        }
      } else if (intent === 'CREATE_TASK') {
        const task = createDynamicTask(session, {
          title: rawCommand.replace(/^ایجاد مأموریت جدید:\s*/, '').slice(0, 48),
          description: `مأموریت پویا ایجادشده توسط ${actor.name} در نوبت ${session.turn}.`,
          ownerFactionId: faction.id,
          assignedActorId: actor.id,
          priority: 'normal',
          durationMinutes: 25,
        });
        coreNarrative = `مأموریت پویا «${task.title}» به نمودار عملیات اضافه شد و از این لحظه قابل پیگیری است.`;
        consequences.push(`ایجاد مأموریت جدید: ${task.title}`);
      } else if (intent === 'SABOTAGE_BETRAY') {
        const npc =
          targetActor ??
          session.actors.find(
            (a) => a.id !== actor.id && a.active && a.locationId === actor.locationId
          );
        if (npc) {
          const proposal = submission.characterProposalOverrides?.[npc.id];
          updateRelationship(
            session,
            npc.id,
            actor.id,
            {
              trust: proposal ? Math.max(-35, Math.min(10, (proposal.trustDelta ?? -15) - 15)) : -30,
              suspicion: proposal ? Math.max(10, Math.min(40, (proposal.suspicionDelta ?? 15) + 20)) : 35,
              anger: proposal ? Math.max(5, Math.min(35, (proposal.angerDelta ?? 10) + 15)) : 25,
              resentment: 30,
            },
            'خیانت یا خرابکاری'
          );
          updateActorMood(
            npc,
            proposal?.stance === 'deflect' ? 'ANXIOUS' : 'ANGRY',
            session.turn,
            'احساس خیانت',
            actor.id
          );
          if (proposal?.internalReasoning) {
            consequences.push(`واکنش درونی ${npc.name}: ${proposal.internalReasoning}`);
          }
          appendActorMemory(
            npc,
            session.turn,
            `اقدام خصمانه از سمت ${actor.name} را به خاطر سپرد.`,
            actor.id
          );
          const social = session.resources.find(
            (r) => r.ownerId === faction.id && r.category === 'social_political'
          );
          if (social) {
            const socApplied = applyResourceDelta(
              session,
              social.id,
              -10,
              eventId,
              'پیامد اجتماعی خیانت',
              'consume',
              { allowReserved: true }
            );
            if (socApplied.ok && socApplied.appliedDelta !== 0) {
              resourceChanges.push({
                resourceId: social.id,
                delta: socApplied.appliedDelta,
                label: social.name,
              });
            }
          }
          coreNarrative = `حرکت پرریسک و پنهان‌کارانه علیه «${npc.name}» ساختار اعتماد را به‌شدت لرزاند.`;
          consequences.push(`کاهش شدید اعتماد و افزایش کینه ${npc.name}.`);
        } else {
          coreNarrative = 'هدفی در محدوده فعلی برای این اقدام وجود ندارد.';
        }
      } else if (intent === 'ACCUSE') {
        const evalHyp = evaluateHypothesis(session, faction.id);
        const isProven =
          evalHyp.verdict === 'proven_clean' || evalHyp.verdict === 'proven_contested';
        if (isProven) {
          const pendingMain = session.tasks.filter(
            (t) =>
              t.ownerFactionId === faction.id && t.type === 'MAIN' && t.status !== 'COMPLETED'
          );
          for (const mt of pendingMain) {
            mt.status = 'AVAILABLE';
            mt.successCriteria = {
              ...(mt.successCriteria ?? {}),
              allowSimpleCompletion: true,
            };
            advanceTaskProgress(session, mt.id, 100);
          }
          coreNarrative = evalHyp.reasoning;
          consequences.push(
            `مسیر حل پرونده: ${evalHyp.resolutionStyleLabel} (وزن اثبات ${evalHyp.totalProofScore}/${evalHyp.requiredTotalScore}).`
          );
          if (evalHyp.ethicsPenalty > 0) {
            consequences.push(
              `هزینه روش‌های غیررسمی/فشار در ارزیابی پایانی لحاظ شد (جریمه اعتبار: ${evalHyp.ethicsPenalty}).`
            );
          }
        } else {
          const social = session.resources.find(
            (r) => r.ownerId === faction.id && r.category === 'social_political'
          );
          const penalty = evalHyp.verdict === 'weak_unreliable' ? -12 : -8;
          if (social) {
            const socApplied = applyResourceDelta(
              session,
              social.id,
              penalty,
              eventId,
              evalHyp.verdict === 'weak_unreliable'
                ? 'اتهام متکی بر گفته کم‌اعتبار بدون راستی‌آزمایی'
                : 'اتهام بدون وزن اثبات کافی در گراف حقیقت',
              'consume',
              { allowReserved: true }
            );
            if (socApplied.ok && socApplied.appliedDelta !== 0) {
              resourceChanges.push({
                resourceId: social.id,
                delta: socApplied.appliedDelta,
                label: social.name,
              });
            }
          }
          coreNarrative = `${evalHyp.reasoning} (${penalty} اعتبار اجتماعی).`;
          consequences.push('کاهش اعتبار اجتماعی به‌دلیل اتهام بدون مدرک مستند.');
        }
      } else if (intent === 'CONSULT_ADVISOR') {
        coreNarrative =
          'درخواست مشورت ثبت شد. از بخش مشاور می‌توانید پاسخ تحلیلی بر اساس محدوده دانایی او را بررسی کنید.';
      }

      if (submission.aiNarrationOverride) {
        coreNarrative = submission.aiNarrationOverride;
      } else {
        coreNarrative = styleEventTextForTone(
          coreNarrative,
          session.tone,
          resultStatus === 'SUCCESS' ? 'success' : 'partial'
        );
      }

      if (!isAutonomous && queuedRecord) {
        queuedRecord.preliminaryResult = coreNarrative;
        if (!session.commandHistory) session.commandHistory = [];
        session.commandHistory.push(queuedRecord);
      }
    }
  }

  // Record non-queued player commands (instant 1-turn, blocked, needs_approval, or delayed) in commandHistory
  if (!isAutonomous) {
    if (!session.commandHistory) session.commandHistory = [];
    const alreadyRecorded = session.commandHistory.some((c) => c.eventId === eventId);
    const { category: cmdCat, label: cmdLabel } = classifyCommandCategory(intent, rawCommand);
    const curLocObj = session.locations.find((l) => l.id === actor.locationId);
    if (!alreadyRecorded) {
      const currentStatus = resultStatus as ActionResultStatus;
      const cmdStatus: CommandExecutionRecord['status'] =
        currentStatus === 'BLOCKED' || currentStatus === 'FAILURE'
          ? 'BLOCKED'
          : currentStatus === 'NEEDS_APPROVAL'
            ? 'NEEDS_APPROVAL'
            : currentStatus === 'DELAYED'
              ? 'DELAYED'
              : 'COMPLETED';
      session.commandHistory.push({
        id: `cmd_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        eventId,
        turnIssued: session.turn,
        completesAtTurn: session.turn,
        turnsTotal: 1,
        turnsRemaining: 0,
        rawCommand,
        intent,
        category: cmdCat,
        categoryLabel: cmdLabel,
        status: cmdStatus,
        resultStatus,
        preliminaryResult: coreNarrative,
        finalResult: cmdStatus === 'COMPLETED' ? coreNarrative : undefined,
        locationId: actor.locationId,
        locationName: curLocObj?.name ?? 'محل',
        targetActorId: targetActor?.id,
        targetActorName: targetActor?.name,
        revealedEvidenceIds: [...evidenceUnlockedIds],
        revealedKnowledgeIds: [...knowledgeUnlockedIds],
        notes: [
          cmdStatus === 'COMPLETED'
            ? `نوبت ${session.turn}: در همین نوبت اجرا و تکمیل شد.`
            : `نوبت ${session.turn}: وضعیت ثبت‌شده (${cmdStatus}).`,
        ],
      });
    }

    appendSummaryLog(session, {
      turn: session.turn,
      gameTimeMinutes: session.gameTimeMinutes,
      kind: 'player',
      categoryLabel: cmdLabel,
      summary: `${rawCommand} ← ${coreNarrative}`,
    });
  }

  // Step 10: Result
  const step10Status: ResolutionStep['status'] =
    resultStatus === 'BLOCKED' ? 'fail' : resultStatus === 'SUCCESS' ? 'pass' : 'warn';
  steps.push({ step: 10, label: 'تعیین نتیجه نهایی', status: step10Status, detail: resultStatus });

  // Step 11: Event recorded
  steps.push({ step: 11, label: 'ثبت رویداد تغییرناپذیر', status: 'pass', detail: eventId });

  // Step 12: Maintenance (recorded atomically in an explicit RESOURCE_MAINTENANCE event), task refresh, scheduled events, hidden actors, betrayal check
  let maintenanceEvent: GameEvent | undefined;
  let maintenanceResourceChanges: GameEvent['maintenanceResourceChanges'] = undefined;
  if (!isAutonomous && !isProfileLookupOnly) {
    const maintRes = runResourceMaintenanceTickDetailed(session, eventId);
    if (maintRes.notes.length > 0) consequences.push(...maintRes.notes);
    if (maintRes.changes.length > 0) {
      const maintEventId = `maint_${session.turn}_${eventId.slice(-5)}`;
      maintenanceResourceChanges = maintRes.changes.map((c) => ({
        resourceId: c.resourceId,
        delta: c.delta,
        label: c.label,
        kind: c.kind,
      }));
      maintenanceEvent = {
        id: maintEventId,
        sessionId: session.id,
        turn: session.turn,
        gameTimeMinutes: session.gameTimeMinutes,
        realTimestamp: new Date().toISOString(),
        actorId: 'rule_engine',
        actorName: 'دفترکل نگهداری منابع',
        factionId: faction.id,
        eventType: 'RESOURCE_MAINTENANCE',
        resultStatus: 'SUCCESS',
        narrativeText: `تسویه دوره‌ای منابع نوبت ${session.turn}: ${maintRes.notes.join(' ')}`,
        toneAtCreation: session.tone,
        visibility: 'TEAM_ONLY',
        allowedFactionIds: session.factions.map((f) => f.id),
        allowedActorIds: session.actors.filter((a) => a.active).map((a) => a.id),
        deliveredToActorIds: session.actors
          .filter((a) => a.active && a.factionId === faction.id)
          .map((a) => a.id),
        resourceChanges: maintRes.changes.map((c) => ({
          resourceId: c.resourceId,
          delta: c.delta,
          label: c.label,
        })),
        actualResourceChanges: maintRes.changes.map((c) => ({
          resourceId: c.resourceId,
          delta: c.delta,
          label: c.label,
        })),
        maintenanceResourceChanges,
        actualTimeDeltaMinutes: 0,
        knowledgeUnlockedIds: [],
        evidenceUnlockedIds: [],
        triggeredEventIds: [],
        consequences: [...maintRes.notes],
        resolutionSteps: [],
        snapshotState: captureCompactSnapshot(session),
        initiator: 'rule_engine',
        triggerCommandId: eventId,
        involvedActorIds: [actor.id],
        stateDeltas: maintRes.changes.map((c) => ({
          field: `resource.${c.resourceId}`,
          entityId: c.resourceId,
          before: c.beforeAmount,
          after: c.afterAmount,
        })),
      };
      session.eventLog.push(maintenanceEvent);
      triggeredEvents.push(maintenanceEvent);
    }
  }

  const newlyUnlockedTasks = refreshTaskStatuses(session);
  for (const ut of newlyUnlockedTasks) {
    consequences.push(`مأموریت جدید آزاد شد: ${ut.title}`);
  }

  const dueEvents = triggerDueScheduledEvents(session);
  for (const sev of dueEvents) {
    const sevEventId = `sev_${sev.id}_${session.turn}`;
    const sevResourceChanges: GameEvent['resourceChanges'] = [];
    const sevStateDeltas: EventStateDelta[] = [];
    if (sev.effectResourceDeltas) {
      for (const [rid, delta] of Object.entries(sev.effectResourceDeltas)) {
        const resObj = session.resources.find((r) => r.id === rid);
        const beforeAmt = resObj?.currentAmount ?? 0;
        const appliedSev = applyResourceDelta(
          session,
          rid,
          delta,
          sevEventId,
          sev.title,
          undefined,
          { allowReserved: true }
        );
        if (appliedSev.ok && appliedSev.appliedDelta !== 0) {
          sevResourceChanges.push({
            resourceId: rid,
            delta: appliedSev.appliedDelta,
            label: resObj?.name ?? rid,
          });
          sevStateDeltas.push({
            field: `resource.${rid}`,
            entityId: rid,
            before: beforeAmt,
            after: resObj?.currentAmount ?? beforeAmt + appliedSev.appliedDelta,
          });
        }
      }
    }
    if (sev.revealKnowledgeId) {
      const k = session.knowledge.find((item) => item.id === sev.revealKnowledgeId);
      if (k && !k.discoveredBy.includes(faction.id)) {
        k.discoveredBy.push(faction.id);
        sevStateDeltas.push({
          field: 'knowledge.discovered',
          entityId: sev.revealKnowledgeId,
          before: false,
          after: true,
        });
      }
    }
    const evObj: GameEvent = {
      id: sevEventId,
      sessionId: session.id,
      turn: session.turn,
      gameTimeMinutes: session.gameTimeMinutes,
      realTimestamp: new Date().toISOString(),
      actorId: 'director',
      actorName: 'رویداد زمان‌محور',
      factionId: faction.id,
      eventType: 'SCHEDULED_EVENT',
      resultStatus: 'SUCCESS',
      narrativeText: sev.descriptionByTone[session.tone],
      toneAtCreation: session.tone,
      visibility: sev.visibility,
      allowedFactionIds: session.factions.map((f) => f.id),
      allowedActorIds: session.actors.map((a) => a.id),
      resourceChanges: sevResourceChanges,
      actualResourceChanges: [...sevResourceChanges],
      knowledgeUnlockedIds: sev.revealKnowledgeId ? [sev.revealKnowledgeId] : [],
      evidenceUnlockedIds: [],
      triggeredEventIds: [],
      consequences: [`اجرای رویداد زمان‌بندی‌شده: ${sev.title}`],
      resolutionSteps: [],
      snapshotState: captureCompactSnapshot(session),
      initiator: 'scheduler',
      triggerCommandId: eventId,
      involvedActorIds: sev.activateHiddenActorId ? [sev.activateHiddenActorId] : [],
      stateDeltas: sevStateDeltas,
    };
    session.eventLog.push(evObj);
    triggeredEvents.push(evObj);
    if (sev.visibility === 'PUBLIC') {
      appendSummaryLog(session, {
        turn: session.turn,
        gameTimeMinutes: session.gameTimeMinutes,
        kind: 'world',
        categoryLabel: 'رویداد محیطی',
        summary: `${sev.title}: ${sev.descriptionByTone[session.tone]}`,
      });
    }
  }

  const activatedHidden = checkAndActivateHiddenCharacters(session);
  for (const hActor of activatedHidden) {
    const hEv: GameEvent = {
      id: `hid_${hActor.id}_${session.turn}`,
      sessionId: session.id,
      turn: session.turn,
      gameTimeMinutes: session.gameTimeMinutes,
      realTimestamp: new Date().toISOString(),
      actorId: hActor.id,
      actorName: hActor.name,
      factionId: hActor.factionId,
      eventType: 'HIDDEN_ACTOR_ACTIVATED',
      resultStatus: 'SUCCESS',
      narrativeText: styleEventTextForTone(
        `شخصیت پنهان «${hActor.name}» (${hActor.roleTitle}) با سابقه قبلی در ${
          session.locations.find((l) => l.id === hActor.priorLocationId)?.name ?? 'پشت صحنه'
        } وارد داستان شد.`,
        session.tone,
        'info'
      ),
      toneAtCreation: session.tone,
      visibility: 'PUBLIC',
      allowedFactionIds: session.factions.map((f) => f.id),
      allowedActorIds: session.actors.map((a) => a.id),
      resourceChanges: [],
      knowledgeUnlockedIds: [],
      evidenceUnlockedIds: [],
      triggeredEventIds: [],
      consequences: [`فعال‌سازی شخصیت: ${hActor.name}`],
      resolutionSteps: [],
      snapshotState: captureCompactSnapshot(session),
      initiator: 'rule_engine',
      triggerCommandId: eventId,
      involvedActorIds: [hActor.id],
      stateDeltas: [
        { field: 'actor.active', entityId: hActor.id, before: false, after: true },
      ],
    };
    session.eventLog.push(hEv);
    triggeredEvents.push(hEv);
    appendSummaryLog(session, {
      turn: session.turn,
      gameTimeMinutes: session.gameTimeMinutes,
      kind: 'world',
      categoryLabel: 'شخصیت تازه',
      summary: `${hActor.name} (${hActor.roleTitle}) در صحنه ظاهر شد.`,
    });
  }

  // Phase 4: Process due Delayed Aftermaths & NPC↔NPC Ripples before Betrayal & AI Opponent
  if (!isAutonomous) {
    const aftermathEvents = tickPendingAftermaths(session, {
      previousChapter: chapterBeforeTurn,
      onSummary: (entry) => appendSummaryLog(session, entry),
    });
    for (const aftEv of aftermathEvents) {
      triggeredEvents.push(aftEv);
      if (
        aftEv.visibility === 'PUBLIC' ||
        aftEv.allowedFactionIds.includes(faction.id)
      ) {
        consequences.push(
          aftEv.observableEffect ?? aftEv.consequences[0] ?? 'پیامد تأخیری پرونده فعال شد.'
        );
      }
    }
  }

  // Betrayal Engine deterministic check on non-player active actors in the same faction
  if (!isAutonomous) {
    for (const npc of session.actors) {
      if (npc.kind === 'player' || npc.kind === 'ai_opponent' || !npc.active || npc.factionId !== faction.id)
        continue;
      const betrayal = evaluateBetrayalRisk(session, npc, actor.id);
      if (
        betrayal.willBetray &&
        !session.eventLog.some((e) => e.eventType === 'BETRAYAL' && e.actorId === npc.id)
      ) {
        const bEv: GameEvent = {
          id: `bet_${npc.id}_${session.turn}`,
          sessionId: session.id,
          turn: session.turn,
          gameTimeMinutes: session.gameTimeMinutes,
          realTimestamp: new Date().toISOString(),
          actorId: npc.id,
          actorName: npc.name,
          factionId: npc.factionId,
          eventType: 'BETRAYAL',
          resultStatus: 'FAILURE',
          narrativeText: styleEventTextForTone(
            `${npc.name} به‌دلیل ${betrayal.factors.slice(0, 2).join(' و ')} مسیر خود را از گروه جدا کرد!`,
            session.tone,
            'failure'
          ),
          toneAtCreation: session.tone,
          visibility: 'TEAM_ONLY',
          allowedFactionIds: [faction.id],
          allowedActorIds: [actor.id],
          resourceChanges: [],
          knowledgeUnlockedIds: [],
          evidenceUnlockedIds: [],
          triggeredEventIds: [],
          consequences: [`ریسک خیانت به آستانه بحرانی رسید (${betrayal.score}%).`],
          resolutionSteps: [],
          snapshotState: captureCompactSnapshot(session),
        };
        session.eventLog.push(bEv);
        triggeredEvents.push(bEv);
      }
    }
  }

  const estimatedResourceCosts: NonNullable<GameEvent['estimatedResourceCosts']> = Object.entries(
    evalResult.resourceCosts
  ).map(([id, amount]) => ({
    resourceId: id,
    amount,
    label: session.resources.find((r) => r.id === id)?.name ?? id,
  }));
  const actualTimeDeltaMinutes = Math.max(0, session.gameTimeMinutes - gameTimeBeforeTurn);
  const deliveredToActorIds =
    visibility === 'ACTOR_ONLY'
      ? [actor.id]
      : visibility === 'PUBLIC'
        ? session.actors.filter((a) => a.active).map((a) => a.id)
        : visibility === 'TARGETED'
          ? Array.from(
              new Set([actor.id, targetActor?.id].filter((x): x is string => Boolean(x)))
            )
          : session.actors
              .filter(
                (a) =>
                  a.active &&
                  a.factionId === faction.id &&
                  (a.id === actor.id || !isActorOffSite(session, a))
              )
              .map((a) => a.id);

  // Sync Steps 6 & 7 with ACTUAL applied resource changes and time delta so estimates never masquerade as applied reality!
  const step6Idx = steps.findIndex((s) => s.step === 6);
  if (step6Idx >= 0) {
    const estText =
      estimatedResourceCosts.length > 0
        ? estimatedResourceCosts.map((c) => `${c.label}: ${c.amount}`).join('، ')
        : '0';
    const actText =
      resourceChanges.length > 0
        ? resourceChanges
            .map((r) => `${r.label}: ${r.delta > 0 ? `+${r.delta}` : r.delta}`)
            .join('، ')
        : 'بدون کسر/افزایش مستقیم';
    const maintSuffix =
      maintenanceResourceChanges && maintenanceResourceChanges.length > 0
        ? ` | تسویه دوره‌ای (رویداد ${maintenanceEvent?.id}): ${maintenanceResourceChanges
            .map((m) => `${m.label}: ${m.delta > 0 ? `+${m.delta}` : m.delta}`)
            .join('، ')}`
        : '';
    steps[step6Idx] = {
      ...steps[step6Idx],
      detail: `برآورد اولیه: ${estText} | واقعی اعمال‌شده: ${actText}${maintSuffix}`,
    };
  }
  const step7Idx = steps.findIndex((s) => s.step === 7);
  if (step7Idx >= 0) {
    steps[step7Idx] = {
      ...steps[step7Idx],
      detail: `برآورد اولیه: ${evalResult.estimatedDurationMinutes} دقیقه | واقعی اعمال‌شده: +${actualTimeDeltaMinutes} دقیقه · باقی‌مانده: ${Math.max(0, session.totalTimeMinutes - session.gameTimeMinutes)} دقیقه`,
    };
  }

  steps.push({
    step: 12,
    label: 'محاسبه پیامدها و واکنش جهان',
    status: 'pass',
    detail:
      consequences.length > 0
        ? `${consequences.length} پیامد ثبت شد.${maintenanceEvent ? ` (دفترکل نگهداری: ${maintenanceEvent.id})` : ''}`
        : 'تغییر جانبی ثبت نشد.',
  });

  steps.push({
    step: 13,
    label: 'کنترل سطح مشاهده‌پذیری',
    status: 'info',
    detail: observableEffect
      ? `اثر قابل مشاهده تولید شد (${visibility}).`
      : `محدوده نمایش: ${visibility}.`,
  });

  const deliveredNames = deliveredToActorIds
    .map((id) => session.actors.find((a) => a.id === id)?.name ?? id)
    .join('، ');
  steps.push({
    step: 14,
    label: 'ارسال مجاز به بازیکنان',
    status: 'pass',
    detail: `تحویل واقعی به ${deliveredToActorIds.length} نفر (${deliveredNames || '—'}) · سطح دسترسی: ${visibility}.`,
  });

  if (!isAutonomous && resultStatus !== 'BLOCKED' && resultStatus !== 'DELAYED') {
    const isChallengedIntent =
      intent === 'INVESTIGATE' ||
      intent === 'NEGOTIATE' ||
      intent === 'STEALTH_ACT' ||
      intent === 'ACCUSE' ||
      intent === 'SABOTAGE_BETRAY' ||
      intent === 'REQUEST_APPROVAL' ||
      intent === 'ALLOCATE_RESOURCE';

    if (actionProbability.band === 'clean_success') {
      actor.readiness = clampMetric(actor.readiness + 2);
    } else if (actionProbability.band === 'blocked_or_backfire' && isChallengedIntent) {
      actor.stress = clampMetric(actor.stress + 4);
      if (
        resultStatus === 'SUCCESS' &&
        evidenceUnlockedIds.length === 0 &&
        knowledgeUnlockedIds.length === 0
      ) {
        resultStatus = 'PARTIAL_SUCCESS';
        consequences.push(
          `احتمال پایین موفقیت (${actionProbability.score}%) باعث مقاومت صحنه و کاهش نتیجه به موفقیت ناقص شد.`
        );
      }
    } else if (actionProbability.band === 'partial_with_cost' && isChallengedIntent) {
      if (actionProbability.score < 56) {
        actor.stress = clampMetric(actor.stress + 2);
      } else {
        actor.fatigue = clampMetric(actor.fatigue + 2);
      }
    }
  }

  const linkedCmdForEvent = !isAutonomous
    ? session.commandHistory?.find((c) => c.eventId === eventId)
    : undefined;
  const linkedTaskForEvent = linkedCmdForEvent?.targetTaskId
    ? session.tasks.find((t) => t.id === linkedCmdForEvent.targetTaskId)
    : undefined;
  const outcomeDims = deriveOutcomeDimensions({
    resultStatus,
    executionStatusOverride: linkedCmdForEvent?.executionStatus,
    linkedTask: linkedTaskForEvent,
    evidenceQuality:
      evidenceUnlockedIds.length > 0
        ? session.evidence.find((e) => e.id === evidenceUnlockedIds[0])?.credibility
        : undefined,
    probabilityScore: actionProbability.score,
  });

  const playerStateDeltas: EventStateDelta[] = [];
  if (session.gameTimeMinutes !== gameTimeBeforeTurn) {
    playerStateDeltas.push({
      field: 'gameTimeMinutes',
      before: gameTimeBeforeTurn,
      after: session.gameTimeMinutes,
    });
  }
  if (actor.locationId !== actorLocBeforeTurn) {
    playerStateDeltas.push({
      field: 'actor.locationId',
      entityId: actor.id,
      before: actorLocBeforeTurn,
      after: actor.locationId,
    });
  }
  // Chain exact per-resource before -> after deltas without subtracting maintenance twice
  const actionNetDeltaByRes = new Map<string, number>();
  for (const rc of resourceChanges) {
    actionNetDeltaByRes.set(rc.resourceId, (actionNetDeltaByRes.get(rc.resourceId) ?? 0) + rc.delta);
  }
  const maintNetDeltaByRes = new Map<string, number>();
  for (const mc of maintenanceResourceChanges ?? []) {
    maintNetDeltaByRes.set(mc.resourceId, (maintNetDeltaByRes.get(mc.resourceId) ?? 0) + mc.delta);
  }
  const sevNetDeltaByRes = new Map<string, number>();
  for (const tev of triggeredEvents) {
    if (tev.eventType === 'SCHEDULED_EVENT') {
      for (const rc of tev.resourceChanges) {
        sevNetDeltaByRes.set(rc.resourceId, (sevNetDeltaByRes.get(rc.resourceId) ?? 0) + rc.delta);
      }
    }
  }
  for (const [resId, actionDelta] of actionNetDeltaByRes.entries()) {
    const curRes = session.resources.find((r) => r.id === resId);
    if (curRes && actionDelta !== 0) {
      const otherDelta = (maintNetDeltaByRes.get(resId) ?? 0) + (sevNetDeltaByRes.get(resId) ?? 0);
      const afterAction = Number((curRes.currentAmount - otherDelta).toFixed(2));
      const beforeAction = Number((afterAction - actionDelta).toFixed(2));
      playerStateDeltas.push({
        field: `resource.${resId}`,
        entityId: resId,
        before: beforeAction,
        after: afterAction,
      });
    }
  }
  for (const r of session.relationships) {
    if (r.toId === actor.id) {
      const beforeTrust = targetTrustBeforeMap.get(r.fromId);
      if (beforeTrust !== undefined && beforeTrust !== r.trust) {
        playerStateDeltas.push({
          field: 'relationship.trust',
          entityId: `${r.fromId}->${actor.id}`,
          before: beforeTrust,
          after: r.trust,
        });
      }
    }
  }

  const resolvedInitiator: EventInitiator = isAutonomous
    ? submission.eventTypeOverride === 'OPPONENT_ACTION'
      ? 'opponent'
      : submission.eventTypeOverride === 'DELAYED_ACTION'
        ? 'scheduler'
        : 'rule_engine'
    : 'player';

  const actionEvent: GameEvent = {
    id: eventId,
    sessionId: session.id,
    turn: session.turn,
    gameTimeMinutes: session.gameTimeMinutes,
    realTimestamp: new Date().toISOString(),
    actorId: actor.id,
    actorName: actor.name,
    factionId: faction.id,
    targetId: targetActor?.id,
    targetLocationId: targetLocation?.id,
    eventType: submission.eventTypeOverride ?? 'ACTION',
    intent,
    rawCommand,
    resultStatus,
    domainDecision: evalResult.decision,
    probability: actionProbability,
    narrativeText: coreNarrative,
    toneAtCreation: session.tone,
    visibility,
    allowedFactionIds:
      visibility === 'PUBLIC' ? session.factions.map((f) => f.id) : [faction.id],
    allowedActorIds:
      visibility === 'PUBLIC' ? session.actors.map((a) => a.id) : [actor.id],
    deliveredToActorIds,
    knowledgeSourceIds: knowledgeUnlockedIds.length > 0 ? [...knowledgeUnlockedIds] : undefined,
    resourceChanges,
    estimatedDurationMinutes: evalResult.estimatedDurationMinutes,
    actualTimeDeltaMinutes,
    estimatedResourceCosts,
    actualResourceChanges: [...resourceChanges],
    maintenanceResourceChanges,
    knowledgeUnlockedIds,
    evidenceUnlockedIds,
    observableEffect,
    triggeredEventIds: triggeredEvents.map((e) => e.id),
    consequences,
    resolutionSteps: steps,
    resolvedStepEffects:
      resolvedStepEffects.length > 0
        ? resolvedStepEffects
        : [
            {
              stepId: 'step_primary',
              order: 1,
              actorId: actor.id,
              targetId: targetActor?.id,
              targetLocationId: targetLocation?.id,
              actionKind: intent.toLowerCase(),
              stepIntent: intent,
              tone: constraintGate.toneOverride ?? detectInterrogationTone(rawCommand),
              resultStatus,
              actualEffects: [coreNarrative.slice(0, 140)],
              visibility,
              knowledgeTransferredIds: [...knowledgeUnlockedIds],
              evidenceUnlockedIds: [...evidenceUnlockedIds],
              isHostile:
                intent === 'ACCUSE' ||
                intent === 'SABOTAGE_BETRAY' ||
                (constraintGate.toneOverride ?? detectInterrogationTone(rawCommand)) === 'accusing' ||
                (constraintGate.toneOverride ?? detectInterrogationTone(rawCommand)) === 'pressuring',
              isSupportive:
                (constraintGate.toneOverride ?? detectInterrogationTone(rawCommand)) === 'friendly',
            },
          ],
    aiProviderUsed: resolvedModelLabel,
    snapshotState: captureCompactSnapshot(session),
    executionStatus: outcomeDims.executionStatus,
    taskStatus: outcomeDims.taskStatus,
    evidenceQuality: outcomeDims.evidenceQuality,
    confidence: outcomeDims.confidence,
    targetTaskId: linkedCmdForEvent?.targetTaskId,
    processId: linkedCmdForEvent?.processId,
    initiator: resolvedInitiator,
    triggerCommandId: eventId,
    involvedActorIds: Array.from(
      new Set(
        [
          actor.id,
          targetActor?.id,
          ...decomposedSubTasks.map((d) => d.targetActorId),
        ].filter((x): x is string => Boolean(x))
      )
    ),
    stateDeltas: playerStateDeltas,
    structuredNpcResponse,
    decisionTrace: isAutonomous
      ? undefined
      : (() => {
          const actualMutatedActorIds = new Set<string>();
          if (
            actor.locationId !== actorLocBeforeTurn ||
            actor.stress !== actorStressBeforeTurn ||
            actor.fatigue !== actorFatigueBeforeTurn
          ) {
            actualMutatedActorIds.add(actor.id);
          }
          for (const a of session.actors) {
            if (
              targetMoodBeforeMap.get(a.id) !== a.mood ||
              targetStressBeforeMap.get(a.id) !== a.stress ||
              targetLocBeforeMap.get(a.id) !== a.locationId
            ) {
              actualMutatedActorIds.add(a.id);
            }
          }
          for (const r of session.relationships) {
            if (r.toId === actor.id && targetTrustBeforeMap.get(r.fromId) !== r.trust) {
              actualMutatedActorIds.add(r.fromId);
            }
          }

          const stepOutcomes: InterpretedStepOutcome[] = [];
          if (subTaskResults.length > 0) {
            for (let i = 0; i < subTaskResults.length; i++) {
              const sr = subTaskResults[i];
              const pStep = planStepBySubTaskId.get(getSubKey(sr.subTask));
              const targetActorObj = sr.subTask.targetActorId
                ? session.actors.find((a) => a.id === sr.subTask.targetActorId)
                : undefined;
              const targetLocObj = sr.subTask.targetLocationId
                ? session.locations.find((l) => l.id === sr.subTask.targetLocationId)
                : undefined;
              const status: InterpretedStepOutcome['status'] =
                sr.status === 'BLOCKED'
                  ? 'BLOCKED'
                  : sr.status === 'IN_PROGRESS'
                    ? 'IN_PROGRESS'
                    : sr.status === 'UNPARSED'
                      ? 'UNPARSED'
                      : 'COMPLETED';
              const isNonHostileOverride =
                constraintGate.toneOverride === 'friendly' ||
                /بدون\s+(?:هرگونه\s+|هیچ\s+)?(?:تهدید|فشار|اتهام)/.test(rawCommand);
              const rawChannel = pStep?.leverageChannel;
              const effectiveChannel =
                isNonHostileOverride &&
                (rawChannel === 'intimidation_threat' || rawChannel === 'psychological_pressure')
                  ? 'empathy_safety'
                  : rawChannel;
              stepOutcomes.push({
                id: sr.subTask.id ?? `step_${i + 1}`,
                label: sr.subTask.title || sr.subTask.rawSnippet,
                actionKind: sr.subTask.kind,
                targetLabel: targetActorObj?.name ?? targetLocObj?.name,
                channelLabel: effectiveChannel ? CHANNEL_LABELS_FA[effectiveChannel] : undefined,
                status,
                resultSummary: summarizeStepText(sr.text),
              });
            }
          } else {
            const statusVal = resultStatus as ActionResultStatus;
            const primaryStatus: InterpretedStepOutcome['status'] =
              statusVal === 'BLOCKED' || statusVal === 'FAILURE'
                ? 'BLOCKED'
                : statusVal === 'NEEDS_CLARIFICATION'
                  ? 'UNPARSED'
                  : outcomeDims.executionStatus === 'IN_PROGRESS'
                    ? 'IN_PROGRESS'
                    : 'COMPLETED';
            stepOutcomes.push({
              id: 'step_primary',
              label:
                decomposedSubTasks[0]?.title ||
                commandEnvelope?.primaryObjective ||
                rawCommand.slice(0, 70),
              actionKind: decomposedSubTasks[0]?.kind ?? intent.toLowerCase(),
              targetLabel: targetActor?.name ?? targetLocation?.name,
              status: primaryStatus,
              resultSummary: summarizeStepText(coreNarrative),
            });
          }

          for (let i = 0; i < constraintGate.vetoedSteps.length; i++) {
            const v = constraintGate.vetoedSteps[i];
            stepOutcomes.push({
              id: `veto_${i + 1}`,
              label: v.stepLabel,
              actionKind: 'vetoed',
              status: 'VETOED',
              vetoRule: labelProhibitionFa(v.rule),
              resultSummary: v.reason,
            });
          }

          for (let i = 0; i < constraintGate.unparsedFragments.length; i++) {
            const frag = constraintGate.unparsedFragments[i];
            stepOutcomes.push({
              id: `unparsed_${i + 1}`,
              label: frag,
              actionKind: 'unparsed',
              status: 'UNPARSED',
              resultSummary: 'تفسیر نشد و تغییری در جهان ایجاد نکرد.',
            });
          }

          return {
            parserSource: parserSourceForTrace,
            modelLabel: resolvedModelLabel,
            aiFallbackReason: submission.aiFallbackReason,
            detectedMode:
              dialogueOnly ||
              commandEnvelope?.mode === 'DIALOGUE' ||
              (intent === 'NEGOTIATE' &&
                decomposedSubTasks.every((s) => s.kind === 'interrogate' || s.kind === 'general'))
                ? 'DIALOGUE'
                : decomposedSubTasks.length >= 2
                  ? 'COMPOUND'
                  : 'ACTION',
            primaryObjective: commandEnvelope?.primaryObjective || undefined,
            dialogueUtterance: commandEnvelope?.dialogueUtterance ?? dialogueMeta.dialogueUtterance,
            extractedProhibitions: effectiveProhibitions.map((p) => p.type),
            prohibitionLabels: Array.from(
              new Set(effectiveProhibitions.map((p) => labelProhibitionFa(p.type)))
            ),
            softConstraints: commandEnvelope?.softConstraints ?? dialogueMeta.softConstraints,
            acceptedStepIds: decomposedSubTasks.map((s) => s.id ?? s.kind),
            vetoedSteps: constraintGate.vetoedSteps,
            unparsedFragments: constraintGate.unparsedFragments,
            stepOutcomes,
            timeDeltaMinutes: Math.max(0, session.gameTimeMinutes - gameTimeBeforeTurn),
            resourceDeltaCount: resourceChanges.length,
            mutatedActorIds: Array.from(actualMutatedActorIds),
            preActionReasoningUsed: Boolean(
              submission.characterProposalOverrides &&
                Object.keys(submission.characterProposalOverrides).length > 0
            ),
            preActionReasoningActorId: submission.characterProposalOverrides
              ? Object.keys(submission.characterProposalOverrides)[0]
              : undefined,
          };
        })(),
  };

  session.eventLog.push(actionEvent);

  if (!isAutonomous && session.commandHistory) {
    const rec = session.commandHistory.find((c) => c.eventId === eventId);
    if (rec) {
      const directiveUpdates = syncCommandToDirectives(
        session,
        rec,
        actionEvent,
        subTaskResults
      );
      for (const upEv of directiveUpdates) {
        session.eventLog.push(upEv);
        triggeredEvents.push(upEv);
      }
    }
  }

  // Execute due delayed actions, AI Opponent turn, and autonomous NPC turns on human player actions!
  if (!isAutonomous && !submission.skipSubTurns && session.status === 'active') {
    if (!submission.skipDelayedActions) {
      const delayedEvs = executeDueDelayedActions(session);
      triggeredEvents.push(...delayedEvs);
    }

    // Autonomous AI Opponent Factions (strictly validated through resolveAction!)
    const aiFactions = session.factions.filter((f) => f.controller === 'ai');
    for (const oppFaction of aiFactions) {
      const overrideProposal = submission.opponentProposalOverrides?.[oppFaction.id];
      const fallbackMarked = Boolean(submission.opponentFallbackFactions?.[oppFaction.id]);
      const baseProposal = overrideProposal ?? chooseOpponentAction(session, oppFaction.id);
      if (!baseProposal) continue;
      const proposal: ProposedOpponentAction = {
        ...baseProposal,
        decisionSource: overrideProposal
          ? 'llm'
          : fallbackMarked
            ? 'local_fallback'
            : (baseProposal.decisionSource ?? 'local_fast'),
        estimatedTokens: overrideProposal ? (overrideProposal.estimatedTokens ?? 0) : 0,
      };
      const oppProviderLabel =
        proposal.decisionSource === 'llm'
          ? 'ai_opponent_llm'
          : proposal.decisionSource === 'local_fallback'
            ? 'ai_opponent_fallback'
            : 'ai_opponent_engine';

      const oppRes = resolveAction(session, {
        rawCommand: proposal.command,
        actorId: proposal.actorId,
        targetId: proposal.targetId,
        targetLocationId: proposal.targetLocationId,
        intentOverride: proposal.intent,
        visibility: proposal.visibility,
        isAutonomous: true,
        skipSubTurns: true,
        skipDelayedActions: true,
        eventTypeOverride: 'OPPONENT_ACTION',
        aiProviderUsed: oppProviderLabel,
      });

      Object.assign(session, oppRes.session);
      const oppEvent = session.eventLog.find((e) => e.id === oppRes.event.id);
      if (oppEvent) {
        oppEvent.eventType = 'OPPONENT_ACTION';
        oppEvent.initiator = 'opponent';
        oppEvent.triggerCommandId = eventId;
        oppEvent.actorName =
          proposal.decisionSource === 'llm'
            ? `${oppEvent.actorName} (حریف AI · راهبردی)`
            : `${oppEvent.actorName} (حریف AI)`;
        if (proposal.isMistake && proposal.mistakeReason) {
          oppEvent.consequences.push(`خطای انسانی‌مانند حریف: ${proposal.mistakeReason}`);
        }
        triggeredEvents.push(oppEvent);
        if (oppEvent.visibility === 'PUBLIC' || oppEvent.observableEffect) {
          appendSummaryLog(session, {
            turn: session.turn,
            gameTimeMinutes: session.gameTimeMinutes,
            kind: 'opponent',
            categoryLabel: 'گزارش حریف',
            summary: oppEvent.observableEffect ?? oppEvent.narrativeText,
          });
        }
      }

      if (!session.opponentStates) session.opponentStates = [];
      let oppState = session.opponentStates.find((s) => s.factionId === oppFaction.id);
      if (!oppState) {
        oppState = {
          factionId: oppFaction.id,
          actorId: proposal.actorId,
          persona: oppFaction.aiPersona ?? 'opportunistic',
          lastActionTurn: 0,
          lastGoalSummary: oppFaction.goal,
          mistakesMade: 0,
          tasksCreated: 0,
          negotiationsAttempted: 0,
        };
        session.opponentStates.push(oppState);
      }
      oppState.lastActionTurn = session.turn;
      oppState.lastGoalSummary = proposal.goalSummary;
      oppState.lastActionSummary = proposal.command;
      oppState.lastDecisionSource = proposal.decisionSource ?? 'local_fast';
      if (proposal.decisionSource === 'llm') {
        oppState.lastLlmTurn = session.turn;
      }
      if (proposal.isMistake) oppState.mistakesMade += 1;
      if (proposal.intent === 'CREATE_TASK') oppState.tasksCreated += 1;
      if (proposal.intent === 'NEGOTIATE') oppState.negotiationsAttempted += 1;

      if (
        proposal.counterMoveKind === 'tighten_security' &&
        proposal.targetLocationId &&
        proposal.targetLocationSecurityDelta
      ) {
        const secLoc = session.locations.find((l) => l.id === proposal.targetLocationId);
        if (secLoc && secLoc.securityLevel < 4) {
          secLoc.securityLevel = Math.min(
            4,
            secLoc.securityLevel + proposal.targetLocationSecurityDelta
          );
        }
      } else if (proposal.counterMoveKind === 'pressure_witness' && proposal.targetId) {
        const pressuredNpc = session.actors.find((a) => a.id === proposal.targetId);
        if (pressuredNpc && pressuredNpc.active) {
          updateRelationship(
            session,
            pressuredNpc.id,
            actor.id,
            { suspicion: 5, trust: -4 },
            `فشار تاکتیکی از سوی ${oppFaction.name}`
          );
          updateActorMood(
            pressuredNpc,
            pressuredNpc.stress >= 55 ? 'ANXIOUS' : 'SUSPICIOUS',
            session.turn,
            `ملاقات پرتنش با ${oppFaction.name}`,
            'ai_opponent_pressure'
          );
          if (oppEvent) {
            oppEvent.consequences.push(
              `حالت همکاری ${pressuredNpc.name} تحت فشار رقیب محتاط‌تر شد.`
            );
          }
        }
      } else if (proposal.counterMoveKind === 'muddy_trail' && oppEvent) {
        oppEvent.consequences.push('ردپای انحرافی تاکتیکی توسط حریف در محدوده فعال شد.');
      }

      session.aiDecisionLog.push({
        id: `aiopp_${session.turn}_${oppFaction.id}`,
        turn: session.turn,
        role: 'opponent_reasoning',
        provider: proposal.counterMoveKind
          ? `${oppProviderLabel}:${proposal.counterMoveKind}`
          : oppProviderLabel,
        tone: session.tone,
        summary: `${oppFaction.name} [${proposal.decisionSource ?? 'local_fast'}]: ${proposal.goalSummary} — ${proposal.reasoning}`.slice(0, 180),
        estimatedTokens: proposal.estimatedTokens ?? 0,
        timestamp: new Date().toISOString(),
      });

      const oppActor = session.actors.find((a) => a.id === proposal.actorId);
      if (oppActor) {
        appendActorMemory(oppActor, session.turn, proposal.command, actor.id);
      }
    }

    if (!isProfileLookupOnly) {
      // Controlled Zero-Spoiler NPC-to-NPC Social Propagation (Phase C)
      const socialRes = runControlledSocialPropagation(session, actor.id);
      if (socialRes.emittedEvents.length > 0) {
        for (const sEv of socialRes.emittedEvents) {
          sEv.triggerCommandId = eventId;
        }
        triggeredEvents.push(...socialRes.emittedEvents);
        for (const sEv of socialRes.emittedEvents) {
          appendSummaryLog(session, {
            turn: session.turn,
            gameTimeMinutes: session.gameTimeMinutes,
            kind: 'npc',
            categoryLabel: 'پویایی روابط',
            summary: sEv.observableEffect ?? sEv.narrativeText,
          });
        }
      }

      // Autonomous NPC Behaviors (independent motivations, moods & memory!)
      const npcBeats = chooseAutonomousNpcActions(session, actor.id);
      if (!session.npcLastActionTurn) session.npcLastActionTurn = {};
      for (const beat of npcBeats) {
        const npc = session.actors.find((a) => a.id === beat.actorId);
        if (!npc) continue;
        const npcEvId = `npc_${npc.id}_${session.turn}_${Math.random().toString(36).slice(2, 4)}`;
        const npcLocBefore = npc.locationId;
        const npcMoodBefore = npc.mood;
        const npcDeltas: EventStateDelta[] = [];
        if (beat.moveToLocationId) {
          stampActorLocationMove(npc, beat.moveToLocationId, npcEvId, session.gameTimeMinutes);
          if (npc.locationId !== npcLocBefore) {
            npcDeltas.push({
              field: 'actor.locationId',
              entityId: npc.id,
              before: npcLocBefore,
              after: npc.locationId,
            });
          }
        }
      if (beat.moodShift) {
        updateActorMood(npc, beat.moodShift, session.turn, beat.memoryEntry, 'npc_autonomy');
        if (npc.mood !== npcMoodBefore) {
          npcDeltas.push({
            field: 'actor.mood',
            entityId: npc.id,
            before: npcMoodBefore,
            after: npc.mood,
          });
        }
      }
      if (beat.stressDelta) {
        npc.stress = Math.min(100, Math.max(0, npc.stress + beat.stressDelta));
      }
      if (beat.revealKnowledgeId && beat.toFactionIdForReveal) {
        const k = session.knowledge.find((item) => item.id === beat.revealKnowledgeId);
        if (k && !k.discoveredBy.includes(beat.toFactionIdForReveal)) {
          k.discoveredBy.push(beat.toFactionIdForReveal);
          k.discoveryTime = session.gameTimeMinutes;
          npcDeltas.push({
            field: 'knowledge.discovered',
            entityId: k.id,
            before: false,
            after: true,
          });
        }
      }
      if (beat.dropDiscoverableClue) {
        const dropId = `ev_drop_${beat.dropDiscoverableClue.sourceActorId}_${beat.dropDiscoverableClue.knowledgeId}`;
        const alreadyExists = session.evidence.some((ev) => ev.id === dropId);
        if (!alreadyExists) {
          session.evidence.push({
            id: dropId,
            title: beat.dropDiscoverableClue.title,
            summary: beat.dropDiscoverableClue.content,
            kind: 'indirect',
            locationId: beat.dropDiscoverableClue.locationId,
            credibility: 72,
            discoveredBy: [beat.dropDiscoverableClue.sourceActorId],
            linkedKnowledgeId: beat.dropDiscoverableClue.knowledgeId,
            verified: false,
          });
          npcDeltas.push({
            field: 'evidence.dropped',
            entityId: dropId,
            before: null,
            after: beat.dropDiscoverableClue.locationId,
          });
        }
      }
      appendActorMemory(npc, session.turn, beat.memoryEntry);
      session.npcLastActionTurn[npc.id] = session.turn;

      const npcEv: GameEvent = {
        id: npcEvId,
        sessionId: session.id,
        turn: session.turn,
        gameTimeMinutes: session.gameTimeMinutes,
        realTimestamp: new Date().toISOString(),
        actorId: npc.id,
        actorName: `${npc.name} (شخصیت مستقل)`,
        factionId: beat.factionId,
        eventType: 'NPC_ACTION',
        resultStatus: 'SUCCESS',
        narrativeText: styleEventTextForTone(beat.narrative, session.tone, 'info'),
        toneAtCreation: session.tone,
        visibility: beat.visibility,
        allowedFactionIds: beat.allowedFactionIds,
        allowedActorIds: session.actors.map((a) => a.id),
        deliveredToActorIds:
          beat.visibility === 'PUBLIC'
            ? session.actors.filter((a) => a.active).map((a) => a.id)
            : session.actors
                .filter((a) => a.active && (a.id === npc.id || beat.allowedFactionIds.includes(a.factionId)))
                .map((a) => a.id),
        resourceChanges: [],
        knowledgeUnlockedIds: beat.revealKnowledgeId ? [beat.revealKnowledgeId] : [],
        evidenceUnlockedIds: [],
        observableEffect: beat.observableEffect,
        triggeredEventIds: [],
        consequences: beat.moveToLocationId
          ? [`جابه‌جایی مستقل ${npc.name}`]
          : ['واکنش مستقل شخصیت غیرقابل‌کنترل'],
        resolutionSteps: [],
        aiProviderUsed: 'npc_autonomy',
        snapshotState: captureCompactSnapshot(session),
        initiator: 'autonomous_npc',
        triggerCommandId: eventId,
        involvedActorIds: [npc.id],
        stateDeltas: npcDeltas,
      };
      session.eventLog.push(npcEv);
      triggeredEvents.push(npcEv);
      if (npcEv.visibility === 'PUBLIC' || npcEv.allowedFactionIds.includes(faction.id)) {
        appendSummaryLog(session, {
          turn: session.turn,
          gameTimeMinutes: session.gameTimeMinutes,
          kind: 'npc',
          categoryLabel: 'واکنش شخصیت',
          summary: npcEv.narrativeText,
        });
      }
    }

      // Adaptive Pacing Director & Dead-End Recovery (Phase D — 0 LLM tokens)
      const pacingRes = evaluateAndApplyPacingDirector(
        session,
        faction.id,
        actionEvent,
        triggeredEvents
      );
      if (pacingRes.intervened && pacingRes.emittedEvent) {
        triggeredEvents.push(pacingRes.emittedEvent);
        appendSummaryLog(session, {
          turn: session.turn,
          gameTimeMinutes: session.gameTimeMinutes,
          kind: 'world',
          categoryLabel: 'سرنخ محیطی',
          summary: pacingRes.emittedEvent.narrativeText,
        });
      }
    }
  }

  // Check victory / opponent victory / time-up endings
  if (!isAutonomous && session.status === 'active') {
    const mainTasks = session.tasks.filter(
      (t) => t.type === 'MAIN' && t.ownerFactionId === faction.id
    );
    const allMainDone =
      mainTasks.length > 0 && mainTasks.every((t) => t.status === 'COMPLETED');

    const aiWinFaction = session.factions.find((f) => {
      if (f.controller !== 'ai') return false;
      const fMain = session.tasks.filter((t) => t.type === 'MAIN' && t.ownerFactionId === f.id);
      return fMain.length > 0 && fMain.every((t) => t.status === 'COMPLETED');
    });

    const timeUp = session.gameTimeMinutes >= session.totalTimeMinutes;

    if (allMainDone) {
      const preferredKind =
        session.lastHypothesisEvaluation?.endingKindSuggestion ?? 'victory';
      const win =
        session.endings.find((e) => e.kind === preferredKind) ??
        session.endings.find((e) => e.kind === 'victory') ??
        session.endings[0];
      session.status = 'ended';
      session.activeEndingId = win.id;
    } else if (aiWinFaction) {
      const oppEnd =
        session.endings.find((e) => e.winningFactionId === aiWinFaction.id) ??
        session.endings.find((e) => e.kind === 'twist') ??
        session.endings.find((e) => e.kind === 'failure') ??
        session.endings[0];
      session.status = 'ended';
      session.activeEndingId = oppEnd.id;
    } else if (timeUp) {
      const partialOk = mainTasks.some((t) => t.progress >= 50 || t.status === 'COMPLETED');
      const chosen =
        (partialOk
          ? session.endings.find((e) => e.kind === 'partial')
          : session.endings.find((e) => e.kind === 'failure')) ?? session.endings[0];
      session.status = 'ended';
      session.activeEndingId = chosen.id;
    }
  }

  // L9 -> L6 -> L5 -> L4 -> L3 -> L10 Cognitive Stack Feedback
  applyCognitiveFeedbackFromEvent(session, actionEvent);
  for (const tEv of triggeredEvents) {
    applyCognitiveFeedbackFromEvent(session, tEv);
  }

  syncDiscoveredActorsFromEvents(session);
  ensureActorPresenceDefaults(session);
  ensureSessionCapacityAndClock(session);
  const savedAt = new Date().toISOString();
  session.lastSavedAtIso = savedAt;
  if (!isAutonomous) {
    session.stateVersion = (session.stateVersion ?? 1) + 1;
    session.lastStateChangeEventId = actionEvent.id;
    session.lastStateChangeAt = savedAt;
  }

  return { session, event: actionEvent, triggeredEvents };
}
