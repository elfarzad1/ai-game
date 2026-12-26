import {
  canActorKnow,
  getVisibleEvidenceForActor,
  getVisibleKnowledgeForActor,
  getVisibleTasksForFaction,
  hasValidCommunicationChannel,
  isActorKnownToFaction,
  isEventObservableByFaction,
  type CommunicationChannelKind,
} from './knowledge';
import {
  appendCognitiveMemory,
  buildActorCognitiveContext,
  evaluateL0ActorGate,
  generateNpcOpenQuestions,
} from './cognitiveStack';
import { isPrePhoneEraYear } from './historicalTechRegistry';
import { getAvailableAmount } from './resources';
import { evaluateBetrayalRisk } from './actors';
import type {
  ActionIntent,
  ActorState,
  GameSession,
  VisibilityScope,
} from './types';

export interface ProposedOpponentAction {
  factionId: string;
  actorId: string;
  command: string;
  intent: ActionIntent;
  targetId?: string;
  targetLocationId?: string;
  visibility: VisibilityScope;
  goalSummary: string;
  reasoning: string;
  isMistake: boolean;
  mistakeReason?: string;
  createTaskTitle?: string;
  counterMoveKind?: 'muddy_trail' | 'pressure_witness' | 'tighten_security';
  targetLocationSecurityDelta?: number;
  decisionSource?: 'llm' | 'local_fallback' | 'local_fast';
  estimatedTokens?: number;
}

export interface DropDiscoverableCluePayload {
  knowledgeId: string;
  title: string;
  content: string;
  locationId: string;
  sourceActorId: string;
}

export interface ProposedNpcAction {
  actorId: string;
  factionId: string;
  narrative: string;
  moveToLocationId?: string;
  visibility: VisibilityScope;
  allowedFactionIds: string[];
  memoryEntry: string;
  moodShift?: ActorState['mood'];
  stressDelta?: number;
  observableEffect?: string;
  revealKnowledgeId?: string;
  toFactionIdForReveal?: string;
  transferChannel?: CommunicationChannelKind;
  dropDiscoverableClue?: DropDiscoverableCluePayload;
}

function deterministicRoll(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

export function appendActorMemory(
  actor: ActorState,
  turn: number,
  summary: string,
  actorId?: string
): void {
  appendCognitiveMemory(actor, {
    turn,
    gameTimeMinutes: turn * 15,
    tier: 'short_term',
    summary,
    actorIds: actorId ? [actorId] : [],
    emotionalImpact: 35,
    weight: 45,
    tags: ['runtime'],
  });
}

/**
 * Pure AI Opponent decision engine.
 * Reads ONLY the opposing faction's scoped knowledge, evidence, tasks, and resources.
 * Never reads Canon truths or another faction's hidden secrets.
 */
export function chooseOpponentAction(
  session: GameSession,
  factionId: string,
  seedOffset = 0
): ProposedOpponentAction | null {
  const faction = session.factions.find((f) => f.id === factionId);
  if (!faction) return null;

  const actor = session.actors.find((a) => a.id === faction.playerActorId && a.active);
  if (!actor) return null;

  const persona = faction.aiPersona ?? 'opportunistic';
  const myKnowledge = getVisibleKnowledgeForActor(session, actor.id, factionId);
  const myEvidence = getVisibleEvidenceForActor(session, actor.id, factionId);
  const myTasks = getVisibleTasksForFaction(session, factionId, actor.id);
  const myBudget = session.resources.find(
    (r) => r.ownerId === factionId && r.category === 'financial'
  );
  const myOps = session.resources.find(
    (r) => r.ownerId === factionId && r.category === 'operational'
  );
  const currentLoc = session.locations.find((l) => l.id === actor.locationId);

  const freeBudget = myBudget ? getAvailableAmount(myBudget) : 99;
  const freeOps = myOps ? getAvailableAmount(myOps) : 99;

  const seed = session.turn * 31 + actor.stress * 7 + myKnowledge.length * 13 + seedOffset;
  const roll = deterministicRoll(seed);
  const mistakeRoll = deterministicRoll(seed + 17);

  // Calibrated mistake probability: higher under stress, overconfidence, or aggressive persona
  const baseMistakeChance =
    persona === 'aggressive'
      ? 0.28
      : persona === 'opportunistic'
        ? 0.2
        : persona === 'balanced'
          ? 0.14
          : 0.1;
  const stressFactor = actor.stress > 55 ? 0.1 : 0;
  const confidenceFactor = actor.personality.confidence > 80 ? 0.06 : 0;
  const shouldMakeMistake = mistakeRoll < baseMistakeChance + stressFactor + confidenceFactor;

  // 1. Self-preservation & L0 Physical Gate: recover if exhausted, severely injured, or low operational slots
  const l0FieldGate = evaluateL0ActorGate(session, actor, 'INVESTIGATE', faction.goal, currentLoc);
  if (actor.fatigue >= 62 || freeOps < 1 || !l0FieldGate.physicalOk) {
    return {
      factionId,
      actorId: actor.id,
      command: 'استراحت کوتاه و بازآرایی شبکه عملیاتی',
      intent: 'REST_RECOVER',
      visibility: 'TEAM_ONLY',
      goalSummary: 'بازیابی انرژی و ظرفیت عملیاتی',
      reasoning: !l0FieldGate.physicalOk
        ? l0FieldGate.reasons[0] ?? 'محدودیت فیزیکی مانع عملیات میدانی است.'
        : `به‌دلیل خستگی (${actor.fatigue}%) یا کمبود ظرفیت آزاد، حریف هوشمند اولویت را روی بازیابی گذاشت.`,
      isMistake: false,
    };
  }

  // 2. React to recent observable player action (strict epistemic firewall: no private evidence leaks)
  const lastObservablePlayerEvent = [...session.eventLog]
    .reverse()
    .find(
      (e) =>
        e.factionId !== factionId &&
        e.eventType === 'ACTION' &&
        isEventObservableByFaction(e, factionId, actor.id, session.actors)
    );

  // 2b. Opportunistically exploit fresh delayed aftermath fallout (hangover, complaint, retaliation)
  const freshAftermath = (session.pendingAftermaths ?? [])
    .filter(
      (item) =>
        item.resolved &&
        typeof item.resolvedAtTurn === 'number' &&
        session.turn - item.resolvedAtTurn <= 1 &&
        item.actorId !== actor.id &&
        (item.kind === 'hangover_reckoning' ||
          item.kind === 'complaint_escalation' ||
          item.kind === 'retaliation_plan')
    )
    .sort((a, b) => b.severity - a.severity)[0];

  if (freshAftermath && freeBudget >= 8) {
    const shakenTarget = session.actors.find(
      (a) =>
        a.id === freshAftermath.targetActorId &&
        a.active &&
        a.kind !== 'player' &&
        a.kind !== 'ai_opponent' &&
        isActorKnownToFaction(session, a, factionId, actor.id)
    );
    if (shakenTarget && shakenTarget.locationId === actor.locationId) {
      return {
        factionId,
        actorId: actor.id,
        command: `تماس و مذاکره فرصت‌طلبانه با ${shakenTarget.name} پس از تنش تازه با تیم مقابل`,
        intent: 'NEGOTIATE',
        targetId: shakenTarget.id,
        visibility: 'TEAM_ONLY',
        goalSummary: `بهره‌برداری از دلخوری ${shakenTarget.name}`,
        reasoning: `حریف متوجه تنش تازه بین تیم مقابل و ${shakenTarget.name} شد و برای جذب یا هم‌سویی با او وارد مذاکره گردید.`,
        isMistake: false,
      };
    }
    if (
      freshAftermath.kind === 'complaint_escalation' ||
      freshAftermath.kind === 'hangover_reckoning'
    ) {
      return {
        factionId,
        actorId: actor.id,
        command: `بهره‌برداری سیاسی از حاشیه پیش‌آمده برای ${shakenTarget?.name ?? 'شاهد پرونده'} و تقویت جایگاه در هیئت نظارت`,
        intent: 'REQUEST_APPROVAL',
        visibility: 'PUBLIC',
        goalSummary: 'فشار مدیریتی پس از افشای حاشیه بازرسی',
        reasoning:
          'حریف از بازتاب منفی و کاهش اعتبار تیم مقابل برای تقویت موضع رسمی خود استفاده کرد.',
        isMistake: false,
      };
    }
  }

  // 3. Check if chasing misinformation (realistic AI mistake!)
  const believedMisinfo = myKnowledge.find((k) => k.type === 'MISINFORMATION');
  if (shouldMakeMistake && believedMisinfo && freeBudget >= 10) {
    return {
      factionId,
      actorId: actor.id,
      command: `پیگیری پرهزینه شایعه «${believedMisinfo.title}»`,
      intent: 'ALLOCATE_RESOURCE',
      visibility: 'PUBLIC',
      goalSummary: 'دنبال کردن سرنخ انحرافی (خطای محاسباتی)',
      reasoning: `حریف بر پایه اطلاعات ناقص یا گمراه‌کننده («${believedMisinfo.title}») دچار خطای قضاوت شد.`,
      isMistake: true,
      mistakeReason: 'اتکا به اطلاعات نامطمئن و هدررفت بخشی از منابع.',
    };
  }

  // 4. Another realistic mistake: premature accusation if aggressive and stressed
  if (
    shouldMakeMistake &&
    persona === 'aggressive' &&
    myEvidence.length < 2 &&
    session.turn >= 2
  ) {
    return {
      factionId,
      actorId: actor.id,
      command: 'اتهام‌زنی شتاب‌زده علیه تیم مقابل بدون مدرک کافی',
      intent: 'ACCUSE',
      visibility: 'PUBLIC',
      goalSummary: 'فشار سیاسی پرریسک',
      reasoning: 'حریف به‌دلیل فشار زمانی و ریسک‌پذیری بالا پیش از جمع‌آوری شواهد کافی دست به اتهام زد.',
      isMistake: true,
      mistakeReason: 'عجله در قضاوت بدون دو مدرک مستند.',
    };
  }

  // 5. Phase C/E Strategic Counter-Move (Strictly Observable Truth-Graph Hot Zone — Zero Omniscience!)
  const humanFaction = session.factions.find((f) => f.controller !== 'ai');
  const recentObservablePlayerMoves = [...session.eventLog]
    .reverse()
    .filter(
      (e) =>
        humanFaction &&
        e.factionId === humanFaction.id &&
        e.eventType === 'ACTION' &&
        session.turn - e.turn <= 2 &&
        isEventObservableByFaction(e, factionId, actor.id, session.actors)
    )
    .slice(0, 3);

  const hotTargetActorId = recentObservablePlayerMoves.find((e) => e.targetId)?.targetId;
  const hotTargetActor = hotTargetActorId
    ? session.actors.find(
        (a) =>
          a.id === hotTargetActorId &&
          a.active &&
          a.kind !== 'player' &&
          a.kind !== 'ai_opponent' &&
          isActorKnownToFaction(session, a, factionId, actor.id)
      )
    : undefined;

  // NEVER read humanFaction's private evidence discoveredBy list!
  // Derive hot room strictly from observable player actions or evidence the AI itself saw/discovered.
  const hotRoomId =
    recentObservablePlayerMoves.find((e) => e.targetLocationId)?.targetLocationId ??
    (hotTargetActor ? hotTargetActor.locationId : undefined) ??
    recentObservablePlayerMoves
      .map((e) => session.actors.find((a) => a.id === e.actorId)?.locationId)
      .find((lid) => Boolean(lid && session.eventLog.some((ev) => ev.targetLocationId === lid && isEventObservableByFaction(ev, factionId, actor.id, session.actors))));
  const hotRoom = hotRoomId ? session.locations.find((l) => l.id === hotRoomId) : undefined;
  const adjacentHotLoc =
    currentLoc && currentLoc.connectedTo.length > 0
      ? currentLoc.connectedTo
          .map((lid) => session.locations.find((l) => l.id === lid))
          .find((l) => l && l.accessible && l.securityLevel < 4 && l.id !== actor.locationId)
      : undefined;

  const canTightenSecurity = Boolean(
    !shouldMakeMistake &&
      hotRoom &&
      adjacentHotLoc &&
      freeBudget >= 10 &&
      session.turn >= 2
  );

  if (
    !shouldMakeMistake &&
    hotTargetActor &&
    freeBudget >= 8 &&
    (roll < 0.65 || !canTightenSecurity) &&
    (hotTargetActor.locationId === actor.locationId ||
      currentLoc?.connectedTo.includes(hotTargetActor.locationId))
  ) {
    return {
      factionId,
      actorId: actor.id,
      command: `تماس فوری و تحت فشار گذاشتن ${hotTargetActor.name} پس از گفت‌وگوی اخیر او با تیم مقابل`,
      intent: 'NEGOTIATE',
      targetId: hotTargetActor.id,
      targetLocationId: hotTargetActor.locationId,
      visibility: 'TEAM_ONLY',
      goalSummary: `خنثی‌سازی همکاری ${hotTargetActor.name}`,
      reasoning: `حریف متوجه تمرکز بازیکن روی ${hotTargetActor.name} شد و برای پیشگیری از افشای مسیر حقیقت وارد عمل گردید.`,
      isMistake: false,
      counterMoveKind: 'pressure_witness',
    };
  }

  if (
    !shouldMakeMistake &&
    hotRoom &&
    believedMisinfo &&
    freeBudget >= 10 &&
    roll >= 0.45 &&
    roll < 0.72 &&
    session.turn >= 2
  ) {
    return {
      factionId,
      actorId: actor.id,
      command: `پراکنده‌کردن ردپای انحرافی درباره «${believedMisinfo.title}» در محدوده «${hotRoom.name}»`,
      intent: 'STEALTH_ACT',
      targetLocationId: hotRoom.id,
      visibility: 'TEAM_ONLY',
      goalSummary: `انحراف تمرکز رقیب در «${hotRoom.name}»`,
      reasoning: `حریف با تکیه بر پیشروی علنی تیم مقابل در «${hotRoom.name}»، کوشید با برجسته‌کردن شایعه «${believedMisinfo.title}» ردپای تحقیق را گل‌آلود کند.`,
      isMistake: false,
      counterMoveKind: 'muddy_trail',
    };
  }

  if (canTightenSecurity && adjacentHotLoc && hotRoom) {
    return {
      factionId,
      actorId: actor.id,
      command: `تقویت کنترل و کاشت ردپای انحرافی در مسیر «${adjacentHotLoc.name}» برای کند کردن پیشروی رقیب`,
      intent: 'STEALTH_ACT',
      targetLocationId: adjacentHotLoc.id,
      visibility: 'TEAM_ONLY',
      goalSummary: `مسدودسازی تاکتیکی پیرامون «${adjacentHotLoc.name}»`,
      reasoning: `با توجه به پیشروی علنی تیم مقابل در «${hotRoom.name}»، حریف بر اساس نقشه استراتژیک اقدام به تقویت مراقبت در مسیر مجاور کرد.`,
      isMistake: false,
      counterMoveKind: 'tighten_security',
      targetLocationSecurityDelta: 1,
    };
  }

  // 5b. Create an emergent dynamic task when no active task remains and budget allows
  const activeOrAvailableTasks = myTasks.filter(
    (t) => t.status === 'AVAILABLE' || t.status === 'IN_PROGRESS'
  );
  if (activeOrAvailableTasks.length === 0 && myTasks.length < 4 && freeBudget >= 14) {
    const newTitle = lastObservablePlayerEvent
      ? `واکنش به تحرک تیم مقابل در نوبت ${lastObservablePlayerEvent.turn}`
      : 'تقویت کانال اطلاعاتی و مهار ریسک پرونده';
    return {
      factionId,
      actorId: actor.id,
      command: `ایجاد مأموریت جدید: ${newTitle}`,
      intent: 'CREATE_TASK',
      visibility: 'TEAM_ONLY',
      goalSummary: 'تعریف مأموریت پویا برای پیشبرد هدف جناح',
      reasoning: 'پس از بررسی وضعیت کارها، حریف مأموریت تازه متناسب با شرایط صحنه تعریف کرد.',
      isMistake: false,
      createTaskTitle: newTitle,
    };
  }

  // 6. Negotiate with a KNOWN vulnerable/allied NPC (never target undiscovered hidden_npc)
  const potentialNpc = session.actors.find(
    (a) =>
      a.active &&
      a.id !== actor.id &&
      (a.kind === 'npc' || a.kind === 'hidden_npc') &&
      isActorKnownToFaction(session, a, factionId, actor.id) &&
      (a.factionId === factionId || a.locationId === actor.locationId)
  );
  if (
    potentialNpc &&
    freeBudget >= 10 &&
    (roll > 0.45 || potentialNpc.locationId === actor.locationId)
  ) {
    const canStealthReach = potentialNpc.locationId !== actor.locationId;
    if (canStealthReach && currentLoc?.connectedTo.includes(potentialNpc.locationId)) {
      const targetLoc = session.locations.find((l) => l.id === potentialNpc.locationId);
      return {
        factionId,
        actorId: actor.id,
        command: `حرکت به سمت «${targetLoc?.name ?? potentialNpc.locationId}» برای ملاقات با ${potentialNpc.name}`,
        intent: 'MOVE',
        targetLocationId: potentialNpc.locationId,
        visibility: actor.personality.deception > 55 ? 'TEAM_ONLY' : 'PUBLIC',
        goalSummary: `نزدیک شدن به ${potentialNpc.name}`,
        reasoning: `حریف تصمیم گرفت با ${potentialNpc.name} ارتباط مستقیم بگیرد تا منافع جناح خود را حفظ کند.`,
        isMistake: false,
      };
    }

    if (potentialNpc.locationId === actor.locationId) {
      return {
        factionId,
        actorId: actor.id,
        command: `مذاکره محرمانه با ${potentialNpc.name} برای هماهنگی مواضع`,
        intent: 'NEGOTIATE',
        targetId: potentialNpc.id,
        visibility: 'TEAM_ONLY',
        goalSummary: `کسب همکاری ${potentialNpc.name}`,
        reasoning: `حریف در حال مذاکره با ${potentialNpc.name} است تا اطلاعات یا وفاداری او را حفظ کند.`,
        isMistake: false,
      };
    }
  }

  // 7. React to an observable player move by requesting cover/approval or moving closer
  if (
    lastObservablePlayerEvent &&
    lastObservablePlayerEvent.turn >= session.turn - 1 &&
    freeBudget >= 8 &&
    roll < 0.35
  ) {
    return {
      factionId,
      actorId: actor.id,
      command: 'درخواست مجوز و تقویت پوشش رسمی برای کنترل پیامدهای عمومی',
      intent: 'REQUEST_APPROVAL',
      visibility: 'PUBLIC',
      goalSummary: 'مهار فشار عمومی پس از حرکت بازیکن',
      reasoning: 'حریف واکنش تدافعی به حرکت قابل‌مشاهده بازیکن نشان داد.',
      isMistake: false,
    };
  }

  // 8. Investigate current location blindly if AI has not recently searched here (zero peeking at world evidence!)
  const aiAlreadySearchedHere = session.eventLog.some(
    (e) =>
      e.factionId === factionId &&
      e.intent === 'INVESTIGATE' &&
      e.snapshotState?.actorLocations?.[actor.id] === actor.locationId &&
      session.turn - e.turn <= 2
  );
  if (!aiAlreadySearchedHere && freeBudget >= 5 && roll < 0.7) {
    return {
      factionId,
      actorId: actor.id,
      command: `بررسی محتاطانه محیط ${currentLoc?.name ?? ''} برای یافتن سرنخ`,
      intent: 'INVESTIGATE',
      visibility: 'TEAM_ONLY',
      goalSummary: 'جمع‌آوری شواهد در موقعیت فعلی',
      reasoning: 'حریف بدون آگاهی قبلی، موقعیت فعلی خود را برای کشف نشانه‌های احتمالی بررسی می‌کند.',
      isMistake: false,
    };
  }

  // 9. Otherwise move to a connected accessible location (prefer unvisited rooms)
  if (currentLoc && currentLoc.connectedTo.length > 0) {
    const connected = currentLoc.connectedTo
      .map((lid) => session.locations.find((l) => l.id === lid))
      .filter((l): l is NonNullable<typeof l> => Boolean(l && l.accessible));
    if (connected.length > 0) {
      const targetLoc = connected[Math.floor(roll * connected.length) % connected.length];
      return {
        factionId,
        actorId: actor.id,
        command: `جابه‌جایی به «${targetLoc.name}» برای پایش وضعیت`,
        intent: 'MOVE',
        targetLocationId: targetLoc.id,
        visibility: actor.personality.deception > 60 ? 'TEAM_ONLY' : 'PUBLIC',
        goalSummary: `پایش «${targetLoc.name}»`,
        reasoning: 'حریف به اتاق مجاور منتقل می‌شود تا موقعیت تاکتیکی بهتری بگیرد.',
        isMistake: false,
      };
    }
  }

  // 10. Safe fallback: rest/hold position
  return {
    factionId,
    actorId: actor.id,
    command: 'تثبیت موقعیت و ارزیابی وضعیت گروه',
    intent: 'REST_RECOVER',
    visibility: 'TEAM_ONLY',
    goalSummary: 'حفظ آمادگی گروه',
    reasoning: 'در نبود گزینه کم‌ریسک‌تر، حریف موقعیت فعلی خود را حفظ کرد.',
    isMistake: false,
  };
}

function pickNonRepeatingLine(
  actor: ActorState,
  candidates: string[],
  seed: number
): string {
  const recent = (actor.memory ?? []).slice(-3).map((m) => m.summary).join(' ');
  const fresh = candidates.filter((c) => !recent.includes(c.slice(0, 18)));
  const pool = fresh.length > 0 ? fresh : candidates;
  const idx = Math.floor(deterministicRoll(seed) * pool.length) % pool.length;
  return pool[idx];
}

/**
 * Generates independent NPC behaviors based on each NPC's mood, stress, motivation,
 * memory, betrayal risk, and scoped knowledge — with strict anti-repetition rotation.
 */
export function chooseAutonomousNpcActions(
  session: GameSession,
  activePlayerActorId: string
): ProposedNpcAction[] {
  const actions: ProposedNpcAction[] = [];
  const lastMap = session.npcLastActionTurn ?? {};

  for (const npc of session.actors) {
    if (actions.length >= 2) break;
    if (!npc.active || npc.kind === 'player' || npc.kind === 'ai_opponent') continue;

    // Off-site characters (e.g. out-of-town director reachable by phone) cannot wander inside the scene
    const isOffSite = session.registries?.keyholders?.some(
      (k) => k.actorId === npc.id && k.status === 'off_site'
    );
    if (isOffSite) continue;

    // Don't wander away immediately on the same turn the player summoned or interrogated this NPC
    const alreadyActedThisTurn = (npc.memory ?? []).some((m) => m.turn === session.turn);
    if (alreadyActedThisTurn) continue;

    // Pace NPC beats so each NPC acts independently without flooding every turn
    const lastTurn = lastMap[npc.id] ?? -1;
    const minInterval = npc.stress >= 60 ? 1 : 2;
    if (session.turn - lastTurn < minInterval) continue;

    const currentLoc = session.locations.find((l) => l.id === npc.locationId);
    const locName = currentLoc?.name ?? 'محل';
    const playerActor = session.actors.find((a) => a.id === activePlayerActorId);
    const betrayal = playerActor ? evaluateBetrayalRisk(session, npc, playerActor.id) : null;
    const seed = session.turn * 17 + npc.stress * 3 + npc.name.length;

    // L7 Proactive NPC Question Engine: refresh unresolved questions privately on NPC's stack
    generateNpcOpenQuestions(session, npc, activePlayerActorId);

    // Hidden witness reacts strictly using its OWN knowledge & legitimate communication channel
    if (npc.kind === 'hidden_npc') {
      const hasUnrevealedTestimony = Boolean(
        session.registries?.npcTestimonies?.some(
          (t) => t.actorId === npc.id && !t.revealed
        )
      );
      // STRICT PHASE E RULE: An NPC can ONLY share facts that it personally owns/discovered (never scan world knowledge!)
      const secretFact = session.knowledge.find(
        (k) =>
          canActorKnow(k, npc.id, npc.factionId) &&
          !k.linkedCanonTruthId &&
          playerActor &&
          !k.discoveredBy.includes(playerActor.factionId) &&
          !k.discoveredBy.includes(playerActor.id) &&
          k.type !== 'PUBLIC'
      );
      const channelCheck = playerActor
        ? hasValidCommunicationChannel(session, npc, playerActor)
        : { valid: false as const, channel: 'none' as const };
      const playerHere = channelCheck.channel === 'same_location';
      const isPreDigital = isPrePhoneEraYear(session.storyYear);

      const hasDiscoverableNoteInRoom = Boolean(
        secretFact ||
          session.evidence.some(
            (e) =>
              e.locationId === npc.locationId &&
              e.kind !== 'false_lead' &&
              !(playerActor && e.discoveredBy.includes(playerActor.factionId))
          ) ||
          session.registries?.npcTestimonies?.some(
            (t) => t.actorId === npc.id && !t.revealed && Boolean(t.hasHiddenNote)
          )
      );

      const hiddenLines = hasUnrevealedTestimony
        ? [
            `${npc.name} با نگرانی به در ورودی «${locName}» نگاه کرد؛ به نظر می‌رسد مشاهدات شخصی مهمی دارد که هنوز با شما در میان نگذاشته.`,
            ...(hasDiscoverableNoteInRoom
              ? [
                  `${npc.name} کاغذ تاشده‌ای را در جیبش پنهان کرد و با اشاره نشان داد حاضر است در فضای امن صحبت کند.`,
                ]
              : [
                  `${npc.name} با احتیاط در گوشه «${locName}» مکث کرد و با اشاره کوتاه نشان داد تنها در فضای امن صحبت می‌کند.`,
                ]),
            `${npc.name} پس از ساکت شدن راهرو نزدیک محل ایستاد و منتظر پرسش مستقیم شما ماند.`,
          ]
        : [
            `${npc.name} آرام در گوشه «${locName}» وضعیت تردد اطراف را زیر نظر گرفت.`,
            `${npc.name} نگران لو رفتن نامش است و مراقب رفت‌وآمد اطراف می‌ماند.`,
          ];

      if (secretFact && playerActor && channelCheck.valid) {
        // Direct handoff is legal because NPC knows the fact AND shares a valid location or communication channel
        const channelText =
          channelCheck.channel === 'same_location'
            ? `در «${locName}» آهسته درباره «${secretFact.title}» با شما صحبت کرد.`
            : channelCheck.channel === 'phone_call'
              ? `از طریق تماس کوتاه، نکته‌ای درباره «${secretFact.title}» به شما منتقل کرد.`
              : `پیامی محرمانه درباره «${secretFact.title}» برای شما فرستاد.`;
        const line = `${npc.name} ${channelText}`;
        actions.push({
          actorId: npc.id,
          factionId: npc.factionId,
          narrative: line,
          visibility: playerHere ? 'PUBLIC' : 'TARGETED',
          allowedFactionIds: [npc.factionId, playerActor.factionId],
          memoryEntry: line.slice(0, 60),
          revealKnowledgeId: secretFact.id,
          toFactionIdForReveal: playerActor.factionId,
          transferChannel: channelCheck.channel,
          moodShift: playerHere ? 'SUSPICIOUS' : 'ANXIOUS',
        });
      } else if (secretFact && playerActor && !channelCheck.valid) {
        // Remote & no channel: DO NOT transfer knowledge! Leave a discoverable environmental clue inside NPC's room.
        const artifactWord = isPreDigital ? 'طومار تاشده‌ای' : 'یادداشت تاشده‌ای';
        const line = `${npc.name} بدون تماس مستقیم، ${artifactWord} در «${locName}» پنهان کرد؛ تنها با حضور و بررسی فعال در آن مکان می‌توان محتوایش را دید.`;
        actions.push({
          actorId: npc.id,
          factionId: npc.factionId,
          narrative: line,
          visibility: 'TEAM_ONLY',
          allowedFactionIds: [npc.factionId],
          memoryEntry: `${npc.name} نشانه‌ای در «${locName}» بر جای گذاشت.`,
          dropDiscoverableClue: {
            knowledgeId: secretFact.id,
            title: isPreDigital ? `طومار پنهان ${npc.name}` : `یادداشت پنهان ${npc.name}`,
            content: secretFact.content,
            locationId: npc.locationId,
            sourceActorId: npc.id,
          },
          transferChannel: 'none',
          moodShift: 'ANXIOUS',
        });
      } else {
        const line = pickNonRepeatingLine(npc, hiddenLines, seed);
        actions.push({
          actorId: npc.id,
          factionId: npc.factionId,
          narrative: line,
          visibility: playerHere ? 'PUBLIC' : 'TEAM_ONLY',
          allowedFactionIds: playerActor ? [npc.factionId, playerActor.factionId] : [npc.factionId],
          memoryEntry: line.slice(0, 60),
          moodShift: playerHere ? 'SUSPICIOUS' : 'ANXIOUS',
        });
      }
      continue;
    }

    // Nervous / high-deception / high-betrayal-risk NPCs act defensively with varied behavior
    if (npc.personality.deception >= 65 || (betrayal && betrayal.score >= 55)) {
      const altLoc = currentLoc?.connectedTo
        .map((lid) => session.locations.find((l) => l.id === lid))
        .find((l) => l && l.accessible && l.id !== npc.locationId);
      const shouldMove = npc.stress >= 58 && Boolean(altLoc) && session.turn % 2 === 1;

      const isHistorical = isPrePhoneEraYear(session.storyYear);
      const stayLines =
        npc.mood === 'ANGRY' || npc.mood === 'DEFENSIVE'
          ? isHistorical
            ? [
                `${npc.name} با اخم طوماری را روی سنگ میز «${locName}» کوبید و از پاسخ مستقیم به همراهانش طفره رفت.`,
                `${npc.name} در گوشه سایه‌دار «${locName}» ایستاد و چند نشان مهرشده را بدون توضیح در خورجینش پنهان کرد.`,
                `${npc.name} با حالتی تدافعی دست روی قبضه گذاشت و از نگاه اطرافیان فاصله گرفت.`,
              ]
            : [
                `${npc.name} با اخم پرونده‌ای را روی میز «${locName}» کوبید و از پاسخ مستقیم به همکارانش طفره رفت.`,
                `${npc.name} تماس کوتاهی با خط داخلی گرفت و وقتی متوجه نگاه اطرافیان شد، گوشی را سریع قطع کرد.`,
                `${npc.name} با حالتی تدافعی در «${locName}» ایستاد و چند برگه اداری را بدون توضیح در کیفش گذاشت.`,
              ]
          : isHistorical
            ? [
                `${npc.name} در «${locName}» مضطرب چند بار به مشعل‌ها و راهروی خروجی نیم‌نگاهی انداخت.`,
                `${npc.name} سعی کرد با مرتب‌کردن کیسه‌های سفر آرامش خود را حفظ کند، اما لرزش خفیف دستش مشهود است.`,
                `${npc.name} کنار ستون سنگی ایستاد و آهسته با سایه‌ای در دالان پچ‌پچ کرد.`,
              ]
            : [
                `${npc.name} در «${locName}» مضطرب چند بار ساعتش را چک کرد و سمت در خروجی نیم‌نگاهی انداخت.`,
                `${npc.name} سعی کرد با مرتب‌کردن زونکن‌ها تسلط خود را حفظ کند، اما لرزش خفیف دستش مشهود است.`,
                `${npc.name} به بهانه بررسی فهرست کشیک از میز فاصله گرفت و زمزمه‌کنان مشغول تلفن زدن شد.`,
              ];
      const moveLines = altLoc
        ? [
            `${npc.name} با بهانه‌ای بی‌سر‌و‌صدا از «${locName}» به سمت «${altLoc.name}» حرکت کرد.`,
            `${npc.name} پس از شنیدن صدای گام‌های نزدیک، سریع مسیرش را به طرف «${altLoc.name}» تغییر داد.`,
          ]
        : stayLines;

      const chosen = pickNonRepeatingLine(npc, shouldMove ? moveLines : stayLines, seed);

      actions.push({
        actorId: npc.id,
        factionId: npc.factionId,
        narrative: chosen,
        moveToLocationId: shouldMove && altLoc ? altLoc.id : undefined,
        visibility: 'PUBLIC',
        allowedFactionIds: session.factions.map((f) => f.id),
        memoryEntry: chosen.slice(0, 60),
        moodShift: npc.stress >= 72 ? 'DEFENSIVE' : 'ANXIOUS',
        stressDelta: shouldMove ? 3 : 2,
        observableEffect: shouldMove && altLoc ? `${npc.name} در مسیر «${altLoc.name}» دیده شد.` : undefined,
      });
      continue;
    }

    // Dynamically spawned specialists share independent domain-aware observations
    if (npc.isDynamicallySpawned && npc.expertise) {
      const domainLabel = npc.expertise.domainLabel;
      const specLines = [
        `${npc.name} (${domainLabel}) در «${locName}» یادداشت‌های تخصصی خود را مرتب کرد و آماده تکمیل ارزیابی ماجرا است.`,
        `${npc.name} در «${locName}» جزئیات مشاهده‌شده در حوزه «${domainLabel}» را با سوابق قبلی مقایسه کرد.`,
      ];
      const line = pickNonRepeatingLine(npc, specLines, seed);
      actions.push({
        actorId: npc.id,
        factionId: npc.factionId,
        narrative: line,
        visibility: 'TEAM_ONLY',
        allowedFactionIds: playerActor ? [playerActor.factionId] : [npc.factionId],
        memoryEntry: line.slice(0, 60),
        moodShift: npc.mood,
      });
      continue;
    }

    // Loyal analytical ally NPC offers varied continuity updates matching actual game state
    if (npc.personality.loyalty >= 75 && playerActor && npc.factionId === playerActor.factionId) {
      const pendingOps = (session.commandHistory ?? []).filter((c) => c.status === 'IN_PROGRESS').length;
      const isHistorical = isPrePhoneEraYear(session.storyYear);
      const allyLines = isHistorical
        ? [
            pendingOps > 0
              ? `${npc.name} در «${locName}» پیگیر ${pendingOps} اقدام در حال اجراست تا نتایج به محض آماده‌شدن در پوست‌نوشته سفر ثبت شود.`
              : `${npc.name} زمان‌بندی گفته‌ها و نشانه‌های رونی ثبت‌شده را کنار هم چید و تناقض‌های احتمالی را آماده کرد.`,
            `${npc.name} یادداشت‌های دریافتی در «${locName}» را دسته‌بندی کرد و فهرست همراهان و کلیدداران تالار را مرور نمود.`,
            `${npc.name} نگاهی به نور مشعل‌ها و گذر شب انداخت و روی نقشه پوستی مسیرها، تالارهای بررسی‌شده را علامت زد.`,
          ]
        : [
            pendingOps > 0
              ? `${npc.name} در «${locName}» پیگیر ${pendingOps} عملیات در حال اجراست تا نتایج به محض آماده‌شدن در پرونده ثبت شود.`
              : `${npc.name} زمان‌بندی گفته‌های ثبت‌شده را کنار هم چید و تناقض‌های احتمالی را برای بازبینی آماده کرد.`,
            `${npc.name} گزارش‌های دریافتی در «${locName}» را دسته‌بندی کرد و فهرست افراد دارای دسترسی را کنار دست نگه داشت.`,
            `${npc.name} نگاهی به ساعت انداخت و روی نقشه ساختمان مناطق بررسی‌شده را علامت زد.`,
          ];
      const line = pickNonRepeatingLine(npc, allyLines, seed);
      actions.push({
        actorId: npc.id,
        factionId: npc.factionId,
        narrative: line,
        visibility: 'TEAM_ONLY',
        allowedFactionIds: [npc.factionId],
        memoryEntry: line.slice(0, 60),
        moodShift: npc.stress >= 45 ? 'ANXIOUS' : 'CONFIDENT',
      });
    }
  }

  return actions;
}

const VALID_OPPONENT_INTENTS = new Set<ActionIntent>([
  'INVESTIGATE',
  'MOVE',
  'NEGOTIATE',
  'ALLOCATE_RESOURCE',
  'STEALTH_ACT',
  'REQUEST_APPROVAL',
  'CREATE_TASK',
  'REST_RECOVER',
  'ACCUSE',
]);

/**
 * Zero-token detector deciding whether the AI opponent should invoke independent
 * LLM strategic reasoning on this turn, or stay on the fast local policy.
 */
export function isKeyStrategicOpponentTurn(
  session: GameSession,
  factionId: string
): { isKeyTurn: boolean; reason: string } {
  const faction = session.factions.find((f) => f.id === factionId);
  if (!faction) return { isKeyTurn: false, reason: 'no_faction' };
  const actor = session.actors.find((a) => a.id === faction.playerActorId && a.active);
  if (!actor) return { isKeyTurn: false, reason: 'no_active_actor' };

  const oppState = session.opponentStates?.find((s) => s.factionId === factionId);
  const lastLlmTurn = oppState?.lastLlmTurn ?? -99;
  const turnsSinceLlm = session.turn - lastLlmTurn;

  if (session.turn < 1) return { isKeyTurn: false, reason: 'opening_turn' };
  if (turnsSinceLlm < 2) return { isKeyTurn: false, reason: 'cooldown' };

  const hasFreshObservableAction = session.eventLog.some(
    (e) =>
      e.turn === session.turn &&
      e.factionId !== factionId &&
      e.eventType === 'ACTION' &&
      isEventObservableByFaction(e, factionId, actor.id, session.actors)
  );
  if (hasFreshObservableAction) {
    return { isKeyTurn: true, reason: 'observable_rival_turning_point' };
  }

  const hasFreshAftermath = (session.pendingAftermaths ?? []).some(
    (a) =>
      a.resolved &&
      typeof a.resolvedAtTurn === 'number' &&
      session.turn - a.resolvedAtTurn <= 1 &&
      a.actorId !== actor.id
  );
  if (hasFreshAftermath) {
    return { isKeyTurn: true, reason: 'fresh_aftermath_opportunity' };
  }

  if (turnsSinceLlm >= 3) {
    return { isKeyTurn: true, reason: 'periodic_strategic_reassessment' };
  }

  return { isKeyTurn: false, reason: 'routine_turn' };
}

/**
 * Builds the strictly isolated, zero-spoiler context packet sent to the server
 * for the AI opponent's independent LLM reasoning.
 * NEVER includes Canon truths, hidden world evidence, or undiscovered hidden NPCs.
 */
export function buildScopedOpponentContext(
  session: GameSession,
  factionId: string
): Record<string, unknown> | null {
  const faction = session.factions.find((f) => f.id === factionId);
  if (!faction) return null;
  const actor = session.actors.find((a) => a.id === faction.playerActorId && a.active);
  if (!actor) return null;

  const currentLoc = session.locations.find((l) => l.id === actor.locationId);
  const adjacentLocations = (currentLoc?.connectedTo ?? [])
    .map((lid) => session.locations.find((l) => l.id === lid))
    .filter((l): l is NonNullable<typeof l> => Boolean(l && l.accessible))
    .map((l) => ({ id: l.id, name: l.name, securityLevel: l.securityLevel }));

  const knownActors = session.actors
    .filter(
      (a) =>
        a.active &&
        a.id !== actor.id &&
        a.kind !== 'player' &&
        a.kind !== 'ai_opponent' &&
        isActorKnownToFaction(session, a, factionId, actor.id)
    )
    .map((a) => ({
      id: a.id,
      name: a.name,
      role: a.roleTitle,
      locationId: a.locationId,
      mood: a.mood,
      sameRoom: a.locationId === actor.locationId,
      reachable:
        a.locationId === actor.locationId ||
        Boolean(currentLoc?.connectedTo.includes(a.locationId)),
    }));

  const myKnowledge = getVisibleKnowledgeForActor(session, actor.id, factionId)
    .slice(0, 6)
    .map((k) => ({ title: k.title, type: k.type, reliability: k.reliability }));
  const myEvidence = getVisibleEvidenceForActor(session, actor.id, factionId)
    .slice(0, 6)
    .map((e) => ({ title: e.title, kind: e.kind, locationId: e.locationId }));
  const myTasks = getVisibleTasksForFaction(session, factionId, actor.id)
    .filter((t) => t.status === 'AVAILABLE' || t.status === 'IN_PROGRESS')
    .slice(0, 4)
    .map((t) => ({ id: t.id, title: t.title, progress: t.progress }));

  const observableEvents = [...session.eventLog]
    .reverse()
    .filter(
      (e) =>
        session.turn - e.turn <= 3 &&
        isEventObservableByFaction(e, factionId, actor.id, session.actors)
    )
    .slice(0, 5)
    .map((e) => ({
      turn: e.turn,
      actorName: e.actorName,
      intent: e.intent,
      targetId: e.targetId,
      targetLocationId: e.targetLocationId,
      summary: (e.observableEffect ?? e.narrativeText).slice(0, 120),
    }));

  const myBudget = session.resources.find(
    (r) => r.ownerId === factionId && r.category === 'financial'
  );
  const myOps = session.resources.find(
    (r) => r.ownerId === factionId && r.category === 'operational'
  );

  const cogCtx = buildActorCognitiveContext(session, actor.id);

  return {
    turn: session.turn,
    storyYear: session.storyYear ?? 2026,
    eraLabel: session.eraLabel,
    faction: {
      id: faction.id,
      name: faction.name,
      goal: faction.goal,
      persona: faction.aiPersona ?? 'opportunistic',
    },
    actor: {
      id: actor.id,
      name: actor.name,
      locationId: actor.locationId,
      locationName: currentLoc?.name ?? actor.locationId,
      stress: actor.stress,
      fatigue: actor.fatigue,
    },
    cognitiveProfile: cogCtx
      ? {
          summaryText: cogCtx.summaryText,
          l1Personality: cogCtx.structured.l1Personality,
          l2Interests: cogCtx.structured.l2Interests,
          l3State: cogCtx.structured.l3State,
          l4Relationships: cogCtx.structured.l4Relationships.slice(0, 3),
          l5Beliefs: cogCtx.structured.l5Beliefs.slice(0, 5),
          l6Memories: cogCtx.structured.l6Memories,
          l7GoalsAndQuestions: cogCtx.structured.l7GoalsAndQuestions,
        }
      : undefined,
    resources: {
      freeBudget: myBudget ? getAvailableAmount(myBudget) : 0,
      freeOps: myOps ? getAvailableAmount(myOps) : 0,
    },
    adjacentLocations,
    knownActors,
    myKnowledge,
    myEvidence,
    myTasks,
    observableEvents,
    allowedIntents: Array.from(VALID_OPPONENT_INTENTS),
  };
}

/**
 * Validates and converts raw JSON from the LLM opponent_reasoning endpoint
 * into a strictly rule-safe ProposedOpponentAction. Returns null on any violation.
 */
export function validateOpponentLlmProposal(
  rawObj: Record<string, unknown> | null | undefined,
  session: GameSession,
  factionId: string,
  estimatedTokens = 0
): ProposedOpponentAction | null {
  if (!rawObj || typeof rawObj !== 'object') return null;
  const faction = session.factions.find((f) => f.id === factionId);
  if (!faction) return null;
  const actor = session.actors.find((a) => a.id === faction.playerActorId && a.active);
  if (!actor) return null;

  const intentRaw = String(rawObj.intent ?? '').trim() as ActionIntent;
  if (!VALID_OPPONENT_INTENTS.has(intentRaw)) return null;

  const command = typeof rawObj.command === 'string' ? rawObj.command.trim().slice(0, 180) : '';
  const goalSummary =
    typeof rawObj.goalSummary === 'string' ? rawObj.goalSummary.trim().slice(0, 120) : '';
  const reasoning =
    typeof rawObj.reasoning === 'string' ? rawObj.reasoning.trim().slice(0, 180) : '';
  if (!command || !goalSummary) return null;

  const visRaw = String(rawObj.visibility ?? 'TEAM_ONLY');
  const visibility: VisibilityScope =
    visRaw === 'PUBLIC' || visRaw === 'ACTOR_ONLY' || visRaw === 'TEAM_ONLY'
      ? visRaw
      : 'TEAM_ONLY';

  const currentLoc = session.locations.find((l) => l.id === actor.locationId);
  let targetLocationId: string | undefined;
  if (typeof rawObj.targetLocationId === 'string' && rawObj.targetLocationId.trim()) {
    const loc = session.locations.find((l) => l.id === rawObj.targetLocationId);
    const isReachable =
      loc &&
      loc.accessible &&
      (loc.id === actor.locationId || Boolean(currentLoc?.connectedTo.includes(loc.id)));
    if (!isReachable) return null;
    targetLocationId = loc.id;
  }

  let targetId: string | undefined;
  if (typeof rawObj.targetId === 'string' && rawObj.targetId.trim()) {
    const targetActor = session.actors.find((a) => a.id === rawObj.targetId);
    if (!targetActor || !isActorKnownToFaction(session, targetActor, factionId, actor.id)) {
      return null;
    }
    if (targetActor.kind === 'player' || targetActor.kind === 'ai_opponent') {
      return null;
    }
    targetId = targetActor.id;
  }

  const counterRaw =
    typeof rawObj.counterMoveKind === 'string' ? rawObj.counterMoveKind : undefined;
  const counterMoveKind: ProposedOpponentAction['counterMoveKind'] =
    counterRaw === 'muddy_trail' ||
    counterRaw === 'pressure_witness' ||
    counterRaw === 'tighten_security'
      ? counterRaw
      : undefined;

  // Reject counter-moves missing their required valid targets
  if (counterMoveKind === 'pressure_witness' && !targetId) return null;
  if (counterMoveKind === 'tighten_security' && !targetLocationId) return null;

  return {
    factionId,
    actorId: actor.id,
    command,
    intent: intentRaw,
    targetId,
    targetLocationId,
    visibility,
    goalSummary,
    reasoning: reasoning || 'تصمیم راهبردی مستقل بر پایه شواهد قابل‌مشاهده جناح حریف.',
    isMistake: Boolean(rawObj.isMistake),
    mistakeReason:
      typeof rawObj.mistakeReason === 'string' ? rawObj.mistakeReason.slice(0, 120) : undefined,
    counterMoveKind,
    targetLocationSecurityDelta: counterMoveKind === 'tighten_security' ? 1 : undefined,
    decisionSource: 'llm',
    estimatedTokens,
  };
}

