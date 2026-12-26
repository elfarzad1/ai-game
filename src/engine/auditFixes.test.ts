import test from 'node:test';
import assert from 'node:assert/strict';
import { captureCompactSnapshot } from './audit';
import { BUILT_IN_SCENARIOS } from './scenarios';
import {
  createSessionFromScenario,
  resolveAction,
  tickMultiTurnCommands,
} from './actionResolver';
import {
  applyCognitiveFeedbackFromEvent,
  buildActorCognitiveContext,
  evaluateL0ActorGate,
  evaluateSacrificeWillingness,
  suggestNpcOpenQuestions,
  validateCharacterReactionProposal,
} from './cognitiveStack';
import {
  canActorObserveEvent,
  getEventObservationLevel,
  getVisibleEventsForPlayer,
} from './knowledge';
import {
  evaluateTaskSuccessCriteria,
  findSemanticallyLinkedTask,
} from './tasks';
import {
  createProcessRuntime,
  estimateOperation,
  evaluateThreeTierManpower,
  releaseOperationAssignments,
  tickWorldScheduler,
} from './processEngine';
import {
  HISTORICAL_TECH_REGISTRY,
  getTechPrevalenceInYear,
  isTechAvailableInYear,
} from './historicalTechRegistry';
import { checkTemporalEraText } from './consistencyCritic';
import type { GameEvent, TaskDef } from './types';

function makeBaseSession() {
  return createSessionFromScenario(BUILT_IN_SCENARIOS[0], 'detective');
}

function makeSnapshot(session: ReturnType<typeof makeBaseSession>) {
  return captureCompactSnapshot(session);
}

test('P0-01 & P2-06: validated CharacterReactionProposal shapes NEGOTIATE trust, mood, and blocks secret leak', () => {
  const session = makeBaseSession();
  const player = session.actors.find((a) => a.id === session.activeActorId)!;
  const npc = session.actors.find(
    (a) => a.id !== player.id && a.active && a.kind !== 'player' && a.kind !== 'ai_opponent'
  )!;
  npc.locationId = player.locationId;
  session.knowledge.push({
    id: 'kn_npc_secret_test',
    title: 'رمز گاوصندوق مخفی',
    content: 'رمز واقعی گاوصندوق ۷۳۱۹ است.',
    type: 'PRIVATE',
    ownerIds: [npc.id],
    allowedRecipients: [npc.id],
    discoveredBy: [npc.id],
    reliability: 95,
    isTrue: true,
    source: 'memory',
  });

  const proposal = validateCharacterReactionProposal(
    {
      stance: 'conditional',
      tone: 'neutral',
      trustDelta: -10,
      suspicionDelta: 12,
      stressDelta: 5,
      angerDelta: 4,
      willingToShareSecret: false,
      willingToSacrifice: false,
      internalReasoning: 'فعلاً به او اعتماد ندارم.',
      spokenHint: 'نمی‌توانم در این باره صحبت کنم.',
      questionToAsk: 'مدرکتان چیست؟',
    },
    session,
    npc.id
  );
  assert.ok(proposal);
  assert.equal(proposal.willingToShareSecret, false);

  const relBefore = session.relationships.find((r) => r.fromId === npc.id && r.toId === player.id);
  const trustBefore = relBefore?.trust ?? 50;

  const res = resolveAction(session, {
    rawCommand: `با ${npc.name} صحبت کن`,
    targetId: npc.id,
    visibility: 'TEAM_ONLY',
    characterProposalOverrides: {
      [npc.id]: proposal,
    },
  });

  const afterNpc = res.session.actors.find((a) => a.id === npc.id)!;
  const relAfter = res.session.relationships.find((r) => r.fromId === npc.id && r.toId === player.id);
  assert.ok((relAfter?.trust ?? 50) < trustBefore, 'trust must reflect proposal delta');
  assert.equal(afterNpc.mood, 'SUSPICIOUS');
  const leaked = res.session.knowledge.find((k) => k.id === 'kn_npc_secret_test')!;
  assert.equal(
    leaked.discoveredBy.includes(player.factionId),
    false,
    'secretFact must NOT be shared when willingToShareSecret is false'
  );
});

test('P0-02: buildActorCognitiveContext is 100% pure and never mutates session state', () => {
  const session = makeBaseSession();
  const actor = session.actors.find((a) => a.kind === 'npc') ?? session.actors[1];
  delete actor.cognitive;
  const snapshotBefore = JSON.stringify(session);

  const ctx = buildActorCognitiveContext(session, actor.id, session.activeActorId, 'negotiation');
  assert.ok(ctx);
  assert.ok(ctx.structured.l1Personality.honesty !== undefined);
  assert.ok(ctx.summaryText.includes('[L1'));
  assert.equal(JSON.stringify(session), snapshotBefore, 'session must remain strictly unmutated');
});

test('P0-03: co-located outsider cannot read full TEAM_ONLY event, receives only observableEffect ripple', () => {
  const session = makeBaseSession();
  const player = session.actors.find((a) => a.id === session.activeActorId)!;
  const oppFaction = session.factions.find((f) => f.id !== player.factionId)!;
  const oppActor = session.actors.find((a) => a.factionId === oppFaction.id)!;
  oppActor.locationId = player.locationId;

  const secretTeamEvent: GameEvent = {
    id: 'ev_team_secret_01',
    sessionId: session.id,
    turn: session.turn,
    gameTimeMinutes: session.gameTimeMinutes,
    realTimestamp: new Date().toISOString(),
    actorId: oppActor.id,
    actorName: oppActor.name,
    factionId: oppFaction.id,
    eventType: 'ACTION',
    resultStatus: 'SUCCESS',
    rawCommand: 'بررسی سند محرمانه در اتاق',
    narrativeText: 'متن محرمانه رقیب که نباید برای بازیکن فاش شود',
    observableEffect: 'صدای جابه‌جایی سریع در اتاق شنیده شد.',
    toneAtCreation: 'detective',
    visibility: 'TEAM_ONLY',
    allowedFactionIds: [oppFaction.id],
    allowedActorIds: [oppActor.id],
    resourceChanges: [],
    knowledgeUnlockedIds: ['kn_hidden_1'],
    evidenceUnlockedIds: ['ev_hidden_1'],
    triggeredEventIds: [],
    consequences: ['پیامد داخلی رقیب'],
    resolutionSteps: [],
    snapshotState: makeSnapshot(session),
  };
  session.eventLog.push(secretTeamEvent);

  assert.equal(
    getEventObservationLevel(session, secretTeamEvent, player.id, player.factionId),
    'observable_effect'
  );
  assert.equal(canActorObserveEvent(session, secretTeamEvent, player.id, player.factionId), true);

  const visible = getVisibleEventsForPlayer(session, player.id, player.factionId);
  const projected = visible.find((e) => e.id === 'ev_team_secret_01');
  assert.ok(projected);
  assert.equal(projected.narrativeText, secretTeamEvent.observableEffect);
  assert.equal(projected.rawCommand, undefined);
  assert.deepEqual(projected.knowledgeUnlockedIds, []);
  assert.deepEqual(projected.evidenceUnlockedIds, []);
  assert.deepEqual(projected.consequences, []);
});

test('P0-04: evaluateTaskSuccessCriteria rejects missing criteria, unrelated testimony, and wrong-task approval', () => {
  const session = makeBaseSession();
  const factionId = session.activeFactionId;

  const bareTask: TaskDef = {
    id: 'tk_bare',
    title: 'وظیفه بدون معیار',
    description: 'هیچ معیاری ندارد',
    ownerFactionId: factionId,
    type: 'OPTIONAL',
    status: 'IN_PROGRESS',
    priority: 'normal',
    durationMinutes: 20,
    dependencies: { taskIds: [], mode: 'AND', requiredClueIds: [] },
    requiredResources: {},
    progress: 50,
    successCondition: 'شرط موفقیت آزمایشی',
    failureCondition: 'شرط شکست آزمایشی',
    visibility: 'TEAM_ONLY',
    rewards: {},
    nextTaskIds: [],
  };
  session.tasks.push(bareTask);
  assert.equal(evaluateTaskSuccessCriteria(session, bareTask).met, false);

  const testimonyTask: TaskDef = {
    ...bareTask,
    id: 'tk_testimony',
    title: 'راستی‌آزمایی کلید طلایی',
    successCriteria: {
      requireTestimonyFromActorIds: [session.actors[1].id],
      testimonyKeywords: ['کلید طلایی'],
    },
  };
  session.eventLog.push({
    id: 'ev_irrel_testimony',
    sessionId: session.id,
    turn: 1,
    gameTimeMinutes: 10,
    realTimestamp: new Date().toISOString(),
    actorId: session.activeActorId,
    actorName: 'بازیکن',
    targetId: session.actors[1].id,
    factionId,
    eventType: 'ACTION',
    intent: 'NEGOTIATE',
    resultStatus: 'SUCCESS',
    narrativeText: 'درباره هوای بارانی صحبت کرد.',
    toneAtCreation: 'detective',
    visibility: 'TEAM_ONLY',
    allowedFactionIds: [factionId],
    allowedActorIds: [session.activeActorId],
    resourceChanges: [],
    knowledgeUnlockedIds: [],
    evidenceUnlockedIds: [],
    triggeredEventIds: [],
    consequences: [],
    resolutionSteps: [],
    snapshotState: makeSnapshot(session),
  });
  assert.equal(evaluateTaskSuccessCriteria(session, testimonyTask).met, false);

  const approvalTask: TaskDef = {
    ...bareTask,
    id: 'tk_approval_target',
    title: 'دریافت مجوز گاوصندوق',
    successCriteria: {
      requireApproval: true,
    },
  };
  session.eventLog.push({
    id: 'ev_wrong_approval',
    sessionId: session.id,
    turn: 1,
    gameTimeMinutes: 12,
    realTimestamp: new Date().toISOString(),
    actorId: session.activeActorId,
    actorName: 'بازیکن',
    factionId,
    eventType: 'ACTION',
    intent: 'REQUEST_APPROVAL',
    resultStatus: 'SUCCESS',
    targetTaskId: 'tk_other_task',
    narrativeText: 'مجوز پارکینگ صادر شد.',
    toneAtCreation: 'detective',
    visibility: 'TEAM_ONLY',
    allowedFactionIds: [factionId],
    allowedActorIds: [session.activeActorId],
    resourceChanges: [],
    knowledgeUnlockedIds: [],
    evidenceUnlockedIds: [],
    triggeredEventIds: [],
    consequences: [],
    resolutionSteps: [],
    snapshotState: makeSnapshot(session),
  });
  assert.equal(evaluateTaskSuccessCriteria(session, approvalTask).met, false);

  const unrelated = findSemanticallyLinkedTask(session, factionId, {
    rawCommand: 'بررسی گلدان حیاط',
  });
  assert.equal(unrelated, undefined);
});

test('P0-05: tickWorldScheduler + tickMultiTurnCommands emit exactly one COMMAND_COMPLETED event for linked ProcessRuntime', () => {
  const session = makeBaseSession();
  const actor = session.actors.find((a) => a.id === session.activeActorId)!;
  const loc = session.locations.find((l) => l.id === actor.locationId)!;
  const est = estimateOperation(session, {
    factionId: actor.factionId,
    intent: 'INVESTIGATE',
    rawCommand: 'بررسی آزمایشگاهی',
    targetLocation: loc,
    requestedManpower: 1,
  });
  const cmdId = 'cmd_dedup_test';
  const proc = createProcessRuntime(session, {
    commandRecordId: cmdId,
    actorId: actor.id,
    factionId: actor.factionId,
    locationId: loc.id,
    locationName: loc.name,
    title: 'بررسی آزمایشگاهی',
    intent: 'INVESTIGATE',
    estimate: est,
  });
  if (!session.commandHistory) session.commandHistory = [];
  session.commandHistory.push({
    id: cmdId,
    eventId: 'ev_start_dedup',
    turnIssued: session.turn,
    completesAtTurn: session.turn + 2,
    turnsTotal: 2,
    turnsRemaining: 2,
    rawCommand: 'بررسی آزمایشگاهی',
    intent: 'INVESTIGATE',
    category: 'investigation_forensic',
    categoryLabel: 'تحقیق',
    status: 'IN_PROGRESS',
    resultStatus: 'SUCCESS',
    preliminaryResult: 'آغاز شد',
    locationId: loc.id,
    locationName: loc.name,
    revealedEvidenceIds: [],
    revealedKnowledgeIds: [],
    notes: [],
    processId: proc.id,
  });

  session.gameTimeMinutes += 60;
  tickWorldScheduler(session, 60);
  tickMultiTurnCommands(session);

  const compEvents = session.eventLog.filter(
    (e) =>
      e.eventType === 'COMMAND_COMPLETED' &&
      (e.processId === proc.id || e.rawCommand === 'بررسی آزمایشگاهی')
  );
  assert.equal(compEvents.length, 1, 'must emit exactly ONE COMMAND_COMPLETED event');
});

test('P0-06 & P0-07: authority distinguishes REQUEST_APPROVAL vs GRANT_APPROVAL and sacrifice rejects missing target', () => {
  const session = makeBaseSession();
  const junior = session.actors.find((a) => a.id === session.activeActorId)!;
  const org = session.organizations.find((o) => o.factionId === junior.factionId);
  if (org) org.authorityLevel = 1;

  const reqGate = evaluateL0ActorGate(session, junior, 'REQUEST_APPROVAL', 'درخواست مجوز بازداشت');
  assert.equal(reqGate.allowed, true);
  const grantGate = evaluateL0ActorGate(session, junior, 'CUSTOM', 'صدور مجوز نهایی');
  assert.equal(grantGate.allowed, false);

  const sac = evaluateSacrificeWillingness(session, junior, 'nonexistent_beneficiary', 40);
  assert.equal(sac.invalidTarget, true);
  assert.equal(sac.willing, false);
  assert.equal(sac.physicalFeasibility, false);
});

test('P1-03, P1-04, P1-06: goal-linked questions, awareness gate, and idempotent cognitive feedback', () => {
  const session = makeBaseSession();
  const player = session.actors.find((a) => a.id === session.activeActorId)!;
  const npc = session.actors.find((a) => a.id !== player.id && a.active && a.kind !== 'player')!;

  const qs = suggestNpcOpenQuestions(session, npc, player.id);
  assert.ok(qs.some((q) => Boolean(q.linkedGoal)), 'questions should include goal-linked items');

  const stealthEv: GameEvent = {
    id: 'ev_stealth_unaware',
    sessionId: session.id,
    turn: 1,
    gameTimeMinutes: 15,
    realTimestamp: new Date().toISOString(),
    actorId: player.id,
    actorName: player.name,
    factionId: player.factionId,
    eventType: 'ACTION',
    resultStatus: 'SUCCESS',
    intent: 'STEALTH_ACT',
    rawCommand: 'اقدام مخفیانه بی‌صدا',
    narrativeText: 'بدون دیده شدن انجام شد',
    toneAtCreation: 'detective',
    visibility: 'ACTOR_ONLY',
    allowedFactionIds: [player.factionId],
    allowedActorIds: [player.id],
    resourceChanges: [],
    knowledgeUnlockedIds: [],
    evidenceUnlockedIds: [],
    triggeredEventIds: [],
    consequences: [],
    resolutionSteps: [],
    snapshotState: makeSnapshot(session),
  };
  applyCognitiveFeedbackFromEvent(session, stealthEv);
  const processedCount = session.processedCognitiveEventIds?.length ?? 0;
  applyCognitiveFeedbackFromEvent(session, stealthEv);
  assert.equal(session.processedCognitiveEventIds?.length, processedCount);
});

test('P1-07..P1-13: explicit specialist domains, RELEASED assignments, qualityDecayPerHour, capacitySummary, partialResultPayload', () => {
  const session = makeBaseSession();
  const actor = session.actors.find((a) => a.id === session.activeActorId)!;
  const loc = session.locations.find((l) => l.id === actor.locationId)!;
  loc.maxOperationalCrew = 6;
  loc.maxOccupants = 16;
  loc.maxSpecialistSlots = 2;

  const specialistManpower = evaluateThreeTierManpower(session, actor.factionId, loc.id, 1, {
    minCrew: 1,
    optimalCrew: 1,
    maxEffectiveCrew: 2,
    workUnitsRequired: 30,
    baseWorkDurationMinutes: 30,
    minimumElapsedMinutes: 20,
    initialResultMinutes: 5,
    diminishingReturnFactor: 0.4,
    parallelizable: false,
    overcrowdingSensitive: true,
    qualityDecayPerHour: 12,
    interruptible: true,
    requiredSpecialistDomains: ['locksmith_forensics'],
    requiredSpecialistCount: 1,
  });
  assert.ok(specialistManpower.allocatableCrew >= 0);

  const est = estimateOperation(session, {
    factionId: actor.factionId,
    intent: 'INVESTIGATE',
    rawCommand: 'آزمایش تخصصی انگشت‌نگاری',
    targetLocation: loc,
    requestedManpower: 1,
  });
  const proc = createProcessRuntime(session, {
    actorId: actor.id,
    factionId: actor.factionId,
    locationId: loc.id,
    locationName: loc.name,
    title: 'آزمایش تخصصی انگشت‌نگاری',
    intent: 'INVESTIGATE',
    estimate: est,
  });
  assert.ok(proc.capacitySummary, 'capacitySummary must be populated');
  assert.equal(proc.qualityDecayPerHour, 4);

  tickWorldScheduler(session, proc.initialResultMinutes + 2);
  assert.equal(proc.status, 'PARTIAL_RESULT');
  assert.ok(proc.partialResultPayload, 'partialResultPayload must be populated');

  releaseOperationAssignments(session, proc.id, 'تست آزادسازی');
  const released = session.operationAssignments?.find((a) => a.operationId === proc.id);
  assert.equal(released?.status, 'RELEASED');
});

test('P1-14..P1-17: regional tech availability, split timelines, and negation check', () => {
  const smartphone = HISTORICAL_TECH_REGISTRY.find((t) => t.id === 'smartphone_modern')!;
  const internet = HISTORICAL_TECH_REGISTRY.find((t) => t.id === 'internet_digital')!;
  assert.ok(smartphone && internet);

  assert.equal(isTechAvailableInYear(smartphone, 1995), false);
  assert.equal(isTechAvailableInYear(smartphone, 2012, false, 'urban_developed'), true);

  const rank = { absent: 0, experimental: 1, rare: 2, common: 3, ubiquitous: 4 };
  const urbanPrev = getTechPrevalenceInYear(internet, 1998, 'urban_developed');
  const ruralPrev = getTechPrevalenceInYear(internet, 1998, 'remote_rural');
  assert.ok(rank[urbanPrev] >= rank[ruralPrev]);

  const negCheck = checkTemporalEraText('در سال ۱۹۱۰ از دوربین مداربسته استفاده نکن.', 1910);
  assert.equal(negCheck.length, 0, 'negated anachronistic mention must not trigger a violation');
});
