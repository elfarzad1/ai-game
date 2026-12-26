import { auditNarrationWithCritic } from './consistencyCritic';
import { isDigitalEraYear } from './historicalTechRegistry';
import { ensureSessionTruthGraph } from './truthGraph';
import type {
  GameEvent,
  GameSession,
  PacingDirectorState,
} from './types';

export interface PacingInterventionResult {
  pacingState: PacingDirectorState;
  intervened: boolean;
  openedPath?: string;
  emittedEvent?: GameEvent;
}

export function ensurePacingState(session: GameSession): PacingDirectorState {
  if (!session.pacingState) {
    session.pacingState = {
      stalledTurns: 0,
      lastProgressTurn: session.turn,
      lastInterventionTurn: -99,
      interventionCount: 0,
      blockedEdgesDetected: [],
      openedAlternatePaths: [],
    };
  }
  return session.pacingState;
}

/**
 * Inspects current world state (Truth Graph proof coverage, collapsed witnesses,
 * locked/tightened rooms, and failed loops) without peeking at unrevealed Canon answers.
 */
export function detectBlockedTruthEdges(
  session: GameSession,
  playerFactionId: string
): string[] {
  const playerActor = session.actors.find((a) => a.id === session.activeActorId);
  const blocked: string[] = [];

  for (const npc of session.actors) {
    if (
      !npc.active ||
      npc.id === session.activeActorId ||
      npc.kind === 'player' ||
      npc.kind === 'ai_opponent'
    ) {
      continue;
    }
    const rel = session.relationships.find(
      (r) => r.fromId === npc.id && r.toId === (playerActor?.id ?? session.activeActorId)
    );
    if (
      rel &&
      (rel.trust <= 15 || rel.suspicion >= 90 || (npc.mood === 'DEFENSIVE' && rel.trust <= 25 && session.turn >= 2))
    ) {
      blocked.push(`witness_collapsed:${npc.id}`);
    }
  }

  for (const loc of session.locations) {
    const hasUndiscoveredRealEvidence = session.evidence.some(
      (e) =>
        e.locationId === loc.id &&
        e.kind !== 'false_lead' &&
        !e.discoveredBy.includes(playerFactionId)
    );
    if (hasUndiscoveredRealEvidence && (!loc.accessible || loc.securityLevel >= 3)) {
      blocked.push(`room_blocked:${loc.id}`);
    }
  }

  if (session.failedActionStreak >= 2 || session.consecutiveSameIntent >= 3) {
    blocked.push('action_loop');
  }

  const provenCount = session.lastHypothesisEvaluation?.provenLinks.length ?? 0;
  const realEvidenceCount = session.evidence.filter(
    (e) => e.discoveredBy.includes(playerFactionId) && e.kind !== 'false_lead'
  ).length;
  if (session.turn >= 4 && provenCount < 2 && realEvidenceCount < 2) {
    blocked.push('scarce_proof');
  }

  return blocked;
}

/**
 * Phase D Adaptive Pacing Director (0 LLM tokens):
 * Tracks stall turns & blocked paths, and silently opens a diegetic alternate route
 * (hidden witness, accessible side route, or secondary non-spoiling trace) only when stuck.
 */
export function evaluateAndApplyPacingDirector(
  session: GameSession,
  playerFactionId: string,
  lastPlayerEvent?: GameEvent,
  triggeredEventsThisTurn: GameEvent[] = []
): PacingInterventionResult {
  ensureSessionTruthGraph(session);
  const pacing = ensurePacingState(session);

  if (session.status !== 'active' || session.turn < 1) {
    return { pacingState: pacing, intervened: false };
  }

  const unlockedEvidence =
    (lastPlayerEvent?.evidenceUnlockedIds.length ?? 0) > 0 ||
    triggeredEventsThisTurn.some((e) => e.evidenceUnlockedIds.length > 0);
  const unlockedKnowledge =
    (lastPlayerEvent?.knowledgeUnlockedIds.length ?? 0) > 0 ||
    triggeredEventsThisTurn.some((e) => e.knowledgeUnlockedIds.length > 0);
  const progressedTasksOrDirectives = triggeredEventsThisTurn.some(
    (e) =>
      e.eventType === 'TASK_UPDATE' ||
      e.eventType === 'DIRECTIVE_UPDATE' ||
      e.eventType === 'COMMAND_COMPLETED'
  );
  const solvedOrAccusedSuccess =
    lastPlayerEvent?.intent === 'ACCUSE' && lastPlayerEvent.resultStatus === 'SUCCESS';

  const madeProgress =
    unlockedEvidence || unlockedKnowledge || progressedTasksOrDirectives || solvedOrAccusedSuccess;

  if (madeProgress && lastPlayerEvent?.resultStatus !== 'BLOCKED') {
    pacing.stalledTurns = 0;
    pacing.lastProgressTurn = session.turn;
  } else {
    pacing.stalledTurns += 1;
  }

  const blockedEdges = detectBlockedTruthEdges(session, playerFactionId);
  pacing.blockedEdgesDetected = blockedEdges;

  const hasCollapsedWitness = blockedEdges.some((b) => b.startsWith('witness_collapsed:'));
  const hasBlockedRoom = blockedEdges.some((b) => b.startsWith('room_blocked:'));

  const cooldownOk = session.turn - pacing.lastInterventionTurn >= 3;
  const underCap = pacing.interventionCount < 4;
  const needsIntervention =
    pacing.stalledTurns >= 3 ||
    (hasCollapsedWitness && (pacing.stalledTurns >= 2 || session.failedActionStreak >= 2)) ||
    (hasBlockedRoom && pacing.stalledTurns >= 3);

  if (!cooldownOk || !underCap || !needsIntervention) {
    return { pacingState: pacing, intervened: false };
  }

  const playerActor = session.actors.find((a) => a.id === session.activeActorId);
  const currentLoc = session.locations.find((l) => l.id === playerActor?.locationId);
  const eraWord = !isDigitalEraYear(session.storyYear) ? 'یادداشت مکتوب' : 'لاگ و رسید جانبی';

  let rawMessage = '';
  let openedPath = '';
  let chosenTargetLocId: string | undefined;
  let createdTraceId: string | undefined;

  // Strategy 1: Activate an inactive hidden witness near the player without spoiling Canon (turn >= 3 only)
  const dormantHiddenNpc =
    session.turn >= 3
      ? session.actors.find(
          (a) =>
            a.kind === 'hidden_npc' &&
            !a.active &&
            !pacing.openedAlternatePaths.includes(`alt_witness:${a.id}`)
        )
      : undefined;

  if (dormantHiddenNpc) {
    dormantHiddenNpc.active = true;
    dormantHiddenNpc.isHidden = false;
    dormantHiddenNpc.discoveredByPlayer = true;
    const locName =
      session.locations.find((l) => l.id === dormantHiddenNpc.locationId)?.name ??
      currentLoc?.name ??
      'محوطه';
    openedPath = `alt_witness:${dormantHiddenNpc.id}`;
    chosenTargetLocId = dormantHiddenNpc.locationId;
    rawMessage = `در سکوت حاشیه «${locName}»، متوجه حضور ${dormantHiddenNpc.name} می‌شوید که با تردید منتظر فرصت گفت‌وگو با شماست؛ شاید مسیر تازه‌ای خارج از بن‌بست فعلی پیش پایتان بگذارد.`;
  }

  // Strategy 2: Open a blocked/tightened room via an overlooked side access
  if (!openedPath) {
    const blockedRoomEdge = blockedEdges.find((b) => b.startsWith('room_blocked:'));
    const blockedRoomId = blockedRoomEdge?.replace('room_blocked:', '');
    const blockedRoom = blockedRoomId
      ? session.locations.find(
          (l) => l.id === blockedRoomId && !pacing.openedAlternatePaths.includes(`alt_route:${l.id}`)
        )
      : undefined;
    if (blockedRoom) {
      blockedRoom.accessible = true;
      blockedRoom.securityLevel = Math.max(1, blockedRoom.securityLevel - 1);
      openedPath = `alt_route:${blockedRoom.id}`;
      chosenTargetLocId = blockedRoom.id;
      rawMessage = `هنگام بررسی حاشیه مسیر، متوجه می‌شوید قفل جانبی یا راه فرعی منتهی به «${blockedRoom.name}» کاملاً بسته نمانده و امکان بررسی مستقیم آن فراهم شده است.`;
    }
  }

  // Strategy 3: Opponent slip / overlooked secondary physical/social trace when witness collapsed or stalled
  if (!openedPath) {
    const candidateRoom =
      session.locations.find(
        (l) =>
          l.accessible &&
          session.evidence.some(
            (e) =>
              e.locationId === l.id &&
              e.kind !== 'false_lead' &&
              !e.discoveredBy.includes(playerFactionId)
          ) &&
          !pacing.openedAlternatePaths.includes(`alt_trace:${l.id}`)
      ) ??
      currentLoc ??
      session.locations.find((l) => l.accessible);

    if (candidateRoom) {
      openedPath = `alt_trace:${candidateRoom.id}`;
      chosenTargetLocId = candidateRoom.id;

      // Unlock a low-weight secondary corroboration lead (credibility 48 < 55, non-spoiling!) if witness collapsed
      if (hasCollapsedWitness) {
        const traceId = `ev_pacing_trace_${session.turn}`;
        if (!session.evidence.some((e) => e.id === traceId)) {
          session.evidence.push({
            id: traceId,
            title: `${eraWord} جاافتاده در حاشیه «${candidateRoom.name}»`,
            summary: `جزئیات غیرمستقیمی از رفت‌وآمد اخیر در محدوده «${candidateRoom.name}» ثبت شده که بدون نیاز به شاهد مقاوم فعلی قابل پیگیری است.`,
            locationId: candidateRoom.id,
            kind: 'indirect',
            credibility: 48,
            discoveredBy: [playerFactionId],
            verified: false,
          });
          createdTraceId = traceId;
        }
        rawMessage = `با وجود بسته شدن راه گفت‌وگو با شاهد قبلی، در حاشیه «${candidateRoom.name}» یک ${eraWord} پنهان مانده جلب توجه می‌کند که می‌تواند مسیر جایگزین تحقیق را فعال کند.`;
      } else {
        rawMessage = `فضای «${candidateRoom.name}» هنوز نشانه‌های بررسی‌نشده‌ای دارد؛ تغییر تمرکز به این نقطه یا گفت‌وگو با چهره‌های دیگر می‌تواند گره فعلی را باز کند.`;
      }
    }
  }

  if (!openedPath || !rawMessage) {
    return { pacingState: pacing, intervened: false };
  }

  // Filter through Phase B Consistency Critic to guarantee 0 spoilers & 0 anachronisms
  const safeFallback = `جزئیات محیطی تازه‌ای در «${
    session.locations.find((l) => l.id === chosenTargetLocId)?.name ?? 'صحنه'
  }» جلب توجه می‌کند و مسیر جایگزینی برای ادامه بررسی پیش رویتان قرار می‌گیرد.`;

  const critic = auditNarrationWithCritic(
    rawMessage,
    session,
    session.activeActorId,
    playerFactionId,
    safeFallback
  );

  pacing.openedAlternatePaths.push(openedPath);
  pacing.lastInterventionTurn = session.turn;
  pacing.interventionCount += 1;
  pacing.stalledTurns = 0;

  const stateDeltas: GameEvent['stateDeltas'] = [];
  if (dormantHiddenNpc && openedPath.startsWith('alt_witness:')) {
    stateDeltas.push({
      field: 'actor.active',
      entityId: dormantHiddenNpc.id,
      before: false,
      after: true,
    });
  } else if (openedPath.startsWith('alt_route:') && chosenTargetLocId) {
    stateDeltas.push({
      field: 'location.accessible',
      entityId: chosenTargetLocId,
      before: false,
      after: true,
    });
  } else if (createdTraceId) {
    stateDeltas.push({
      field: 'evidence.discovered',
      entityId: createdTraceId,
      before: null,
      after: createdTraceId,
    });
  }

  const emittedEvent: GameEvent = {
    id: `pacing_hint_${session.turn}_${Date.now().toString(36)}`,
    sessionId: session.id,
    turn: session.turn,
    gameTimeMinutes: session.gameTimeMinutes,
    realTimestamp: new Date().toISOString(),
    actorId: session.activeActorId,
    actorName: 'کارگردان ریتم و محیط',
    factionId: playerFactionId,
    targetLocationId: chosenTargetLocId,
    eventType: 'HINT',
    resultStatus: 'SUCCESS',
    narrativeText: critic.sanitizedText,
    toneAtCreation: session.tone,
    visibility: 'TEAM_ONLY',
    allowedFactionIds: [playerFactionId],
    allowedActorIds: [session.activeActorId],
    resourceChanges: [],
    knowledgeUnlockedIds: [],
    evidenceUnlockedIds: createdTraceId ? [createdTraceId] : [],
    observableEffect: critic.sanitizedText,
    triggeredEventIds: [],
    consequences: ['باز شدن مسیر جایگزین بدون افشای پاسخ نهایی'],
    resolutionSteps: [],
    aiProviderUsed: 'pacing_director',
    initiator: 'pacing_director',
    involvedActorIds: [
      session.activeActorId,
      ...(dormantHiddenNpc ? [dormantHiddenNpc.id] : []),
    ],
    stateDeltas,
  };

  session.eventLog.push(emittedEvent);

  return {
    pacingState: pacing,
    intervened: true,
    openedPath,
    emittedEvent,
  };
}
