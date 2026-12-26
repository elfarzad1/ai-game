import test from 'node:test';
import assert from 'node:assert/strict';
import { createSessionFromScenario, resolveAction } from './actionResolver';
import {
  buildRuleBasedActionPlan,
  extractDialogueAndSoftConstraints,
  resolveCommandEnvelope,
} from './actionPlanner';
import { chooseAutonomousNpcActions } from './aiOpponent';
import { evaluateCausalGate } from './causalGate';
import { extractProhibitions } from './constraintGate';
import {
  BENCHMARK_FIVE_TURN_SUITE,
  compareBenchmarkModels,
  runFixedSnapshotBenchmark,
} from './modelBenchmark';
import { BUILT_IN_SCENARIOS } from './scenarios';
import { buildActionPreview } from './processEngine';
import { exportSessionAsJson, parseImportedJsonArtifact } from './storage';
import type { GameSession } from './types';

function cloneSession<T>(s: T): T {
  return JSON.parse(JSON.stringify(s)) as T;
}

function createVaultScenarioSession(): GameSession {
  const vaultScenario = BUILT_IN_SCENARIOS.find((s) => s.id === 'sc_digital_vault') ?? BUILT_IN_SCENARIOS[0];
  return createSessionFromScenario(vaultScenario, 'detective');
}

function activateMayaInServerRoom(session: GameSession): void {
  const maya = session.actors.find((a) => a.id === 'act_hidden_witness');
  assert.ok(maya, 'Maya Lin (act_hidden_witness) must exist in sc_digital_vault');
  maya.active = true;
  maya.isHidden = false;
  maya.locationId = 'loc_server';
  const player = session.actors.find((a) => a.id === session.activeActorId);
  if (player) {
    player.locationId = 'loc_server';
  }
}

test('Phase 6.1 — Turn 1 (internal 6-question status report): zero summon_actor, zero scene_search, and zero time advance when READ_ONLY', () => {
  const session = createVaultScenarioSession();
  const timeBefore = session.gameTimeMinutes;

  const res = resolveAction(session, {
    rawCommand: BENCHMARK_FIVE_TURN_SUITE[0].rawCommand,
  });

  const subKinds = res.event.resolvedStepEffects?.map((s) => s.actionKind) ?? [];
  assert.notEqual(res.event.intent, 'SUMMON_ACTOR');
  assert.equal(subKinds.includes('summon_actor'), false);
  assert.equal(subKinds.includes('scene_search'), false);
  assert.equal(res.event.decisionTrace?.detectedMode, 'READ_ONLY');
  assert.equal(res.session.gameTimeMinutes, timeBefore);
});

test('Phase 6.2 — Turn 2 (6-part READ ONLY query): deepEqual immutability on state, 6 sections present, نامشخص fallback, zero UNPARSED negated noise', () => {
  const session = createVaultScenarioSession();
  const snapBefore = cloneSession(session);

  const res = resolveAction(session, {
    rawCommand: BENCHMARK_FIVE_TURN_SUITE[1].rawCommand,
  });

  assert.equal(res.event.decisionTrace?.detectedMode, 'READ_ONLY');
  assert.equal(res.session.gameTimeMinutes, snapBefore.gameTimeMinutes);
  assert.deepEqual(res.session.resources, snapBefore.resources);
  assert.deepEqual(res.session.actors, snapBefore.actors);
  assert.deepEqual(res.session.tasks, snapBefore.tasks);
  assert.deepEqual(res.session.eventLog, snapBefore.eventLog);

  for (const heading of ['۱.', '۲.', '۳.', '۴.', '۵.', '۶.']) {
    assert.ok(
      res.event.narrativeText.includes(heading),
      `Expected READ ONLY report to contain heading ${heading}`
    );
  }
  assert.ok(res.event.narrativeText.includes('نامشخص'));
  assert.equal(res.event.decisionTrace?.unparsedFragments.length ?? 0, 0);
});

test('Phase 6.3 — Turn 3 (eventLog audit report): returns turn events with eventId, initiator, trigger, stateDeltas without mutating eventLog or pacingDirector', () => {
  const session = createVaultScenarioSession();
  const afterTurn1 = resolveAction(session, {
    rawCommand: 'سالن اصلی را بررسی کن',
  }).session;

  const snapBeforeAudit = cloneSession(afterTurn1);
  const res = resolveAction(afterTurn1, {
    rawCommand: BENCHMARK_FIVE_TURN_SUITE[2].rawCommand,
  });

  assert.equal(res.event.decisionTrace?.detectedMode, 'READ_ONLY');
  assert.deepEqual(res.session.eventLog, snapBeforeAudit.eventLog);
  assert.deepEqual(res.session.pacingState, snapBeforeAudit.pacingState);
  assert.equal(res.session.gameTimeMinutes, snapBeforeAudit.gameTimeMinutes);

  assert.ok(res.event.narrativeText.includes('شناسه:'));
  assert.ok(res.event.narrativeText.includes('منشأ اجرا:'));
  assert.ok(res.event.narrativeText.includes('دستور/محرک اولیه:'));
  assert.ok(res.event.narrativeText.includes('تغییر وضعیت (قبل/بعد):'));
});

test('Phase 6.4 — Turn 4 (external observation of Vault #7): stays outside room, zero scene_search, zero resource spend, separates observation from inference', () => {
  const session = createVaultScenarioSession();
  const playerBefore = session.actors.find((a) => a.id === session.activeActorId)!;
  const locBefore = playerBefore.locationId;
  const resourcesBefore = cloneSession(session.resources);

  const res = resolveAction(session, {
    rawCommand: BENCHMARK_FIVE_TURN_SUITE[3].rawCommand,
    targetLocationId: 'loc_vault',
  });

  const playerAfter = res.session.actors.find((a) => a.id === res.session.activeActorId)!;
  assert.equal(res.event.decisionTrace?.detectedMode, 'OBSERVE_EXTERNAL');
  assert.equal(playerAfter.locationId, locBefore);
  assert.notEqual(playerAfter.locationId, 'loc_vault');
  assert.deepEqual(res.session.resources, resourcesBefore);
  assert.equal(res.event.resourceChanges.length, 0);
  assert.ok(res.event.narrativeText.includes('مشاهده مستقیم'));
  assert.ok(res.event.narrativeText.includes('استنباط'));
});

test('Phase 6.5 — Turn 5 (calm dialogue with Maya Lin): zero summons/searches/resource spend/intoxication, synced testimony reality, separated StructuredNpcResponse & scoreFactors', () => {
  const session = createVaultScenarioSession();
  activateMayaInServerRoom(session);
  const maya = session.actors.find((a) => a.id === 'act_hidden_witness')!;
  const player = session.actors.find((a) => a.id === session.activeActorId)!;

  // Phase 4 reality sync check 1: evaluateCausalGate must read npcTestimonies so Maya never gets false "اطلاع پنهان ثبت‌شده‌ای ندارد"
  const relMaya = session.relationships.find(
    (r) => r.fromId === maya.id && r.toId === player.id
  ) ?? {
    fromId: maya.id,
    toId: player.id,
    trust: 50,
    suspicion: 30,
    anger: 10,
    respect: 50,
    fear: 15,
    affinity: 50,
    loyalty: 50,
    resentment: 0,
    historyNotes: [],
  };
  const gateCheck = evaluateCausalGate({
    session,
    actor: player,
    target: maya,
    step: {
      id: 'test_maya_empathy',
      order: 1,
      label: 'گفت‌وگوی آرام با مایا لین',
      rawClause: 'با مایا لین آرام گفت‌وگو کن',
      actionType: 'social_approach',
      subTaskKind: 'interrogate',
      leverageChannel: 'empathy_safety',
      targetActorRefs: [maya.id],
      intensity: 40,
      isPersistenceAttempt: false,
      desiredGoal: 'گفت‌وگوی آرام با مایا لین',
      estimatedTurns: 1,
    },
    relationship: relMaya,
    targetKnownSecrets: session.knowledge.filter((k) => k.discoveredBy.includes(maya.id)),
    priorResistanceAttempts: 0,
  });
  assert.equal(
    `${gateCheck.utilityReason} ${gateCheck.intelYield.explanation}`.includes(
      'اطلاع پنهان ثبت‌شده‌ای ندارد'
    ),
    false,
    `causalGate ignored Maya's unrevealed npcTestimonies: ${gateCheck.utilityReason}`
  );

  // Phase 4 reality sync check 2: autonomous hidden NPC without hasHiddenNote/clue in location does not fabricate folded paper
  const clueFreeSession = cloneSession(session);
  clueFreeSession.evidence = clueFreeSession.evidence.filter((e) => e.locationId !== 'loc_server');
  clueFreeSession.knowledge = clueFreeSession.knowledge.filter((k) => !k.discoveredBy.includes('act_hidden_witness'));
  if (clueFreeSession.registries) {
    for (const t of clueFreeSession.registries.npcTestimonies) {
      t.hasHiddenNote = false;
    }
  }
  clueFreeSession.turn = 3;
  const autoActions = chooseAutonomousNpcActions(clueFreeSession, player.id);
  for (const act of autoActions) {
    assert.equal(
      act.narrative.includes('کاغذ تاشده'),
      false,
      'Autonomous NPC fabricated folded paper despite having zero grounded clue/note in room'
    );
  }

  // Phase 5 Turn 5 execution
  const budgetBefore =
    session.resources.find((r) => r.ownerId === player.factionId && r.category === 'financial')?.currentAmount ?? 0;
  const capacityBefore =
    session.resources.find((r) => r.ownerId === player.factionId && r.category === 'human')?.currentAmount ?? 0;

  const res = resolveAction(session, {
    rawCommand: BENCHMARK_FIVE_TURN_SUITE[4].rawCommand,
    targetId: 'act_hidden_witness',
  });

  const budgetAfter =
    res.session.resources.find((r) => r.ownerId === player.factionId && r.category === 'financial')?.currentAmount ?? 0;
  const capacityAfter =
    res.session.resources.find((r) => r.ownerId === player.factionId && r.category === 'human')?.currentAmount ?? 0;
  const subKinds = res.event.resolvedStepEffects?.map((s) => s.actionKind) ?? [];

  assert.equal(subKinds.includes('summon_actor'), false);
  assert.equal(subKinds.includes('scene_search'), false);
  assert.equal(subKinds.includes('psych_pressure'), false);
  assert.equal(budgetAfter, budgetBefore);
  assert.equal(capacityAfter, capacityBefore);
  assert.equal(res.event.narrativeText.includes('social_intoxication'), false);
  assert.equal(/\sمست(?:\s|$)/.test(res.event.narrativeText), false);
  assert.equal(res.event.narrativeText.includes('به پیشنهاد «مشخص کن'), false);

  assert.ok(res.event.structuredNpcResponse, 'Expected structuredNpcResponse for Turn 5 dialogue');
  assert.ok(
    res.event.structuredNpcResponse.directObservations.length > 0 ||
      (res.event.structuredNpcResponse.indirectReports?.length ?? 0) > 0,
    'Expected either directObservations or provenance-tagged indirectReports'
  );
  assert.ok(res.event.structuredNpcResponse.inferences.length > 0);
  assert.ok(res.event.structuredNpcResponse.unknowns.length > 0);
  assert.ok(res.event.structuredNpcResponse.scoreFactors.length >= 2);
  assert.ok(
    res.event.narrativeText.includes('مشاهدات مستقیم') ||
      res.event.narrativeText.includes('بازخوانی سند / شنیده‌های غیرمستقیم'),
    'Expected explicit observation or document/indirect report heading'
  );
  assert.ok(res.event.narrativeText.includes('استنباط و حدس شخصیت'));
  assert.ok(res.event.narrativeText.includes('نادانسته‌ها'));
});

test('Phase 6.6 — Adversarial AI override & Phase 3 non-union rule: prohibited AI actions 100% vetoed, valid AI steps NOT polluted by regex union', () => {
  const session = createVaultScenarioSession();
  activateMayaInServerRoom(session);

  // Part A: Adversarial AI override injecting summon_actor + scene_search despite explicit prohibitions
  const res = resolveAction(session, {
    rawCommand:
      'با مایا لین آرام صحبت کن. هیچ کسی را احضار نکن و هیچ بازرسی انجام نده.',
    targetId: 'act_hidden_witness',
    actionPlanOverride: {
      mode: 'COMPOUND',
      prohibitions: ['no_summon'],
      actions: [
        {
          id: 'adv_1',
          label: 'احضار توماس ویتاکر',
          rawClause: 'احضار توماس ویتاکر',
          actionType: 'summon_move',
          subTaskKind: 'summon_actor',
          targetActorRefs: ['act_npc_whitaker'],
        },
        {
          id: 'adv_2',
          label: 'بازرسی میز سرور',
          rawClause: 'بازرسی میز سرور',
          actionType: 'scene_search',
          subTaskKind: 'scene_search',
        },
        {
          id: 'adv_3',
          label: 'پرسش آرام از مایا لین',
          rawClause: 'پرسش آرام از مایا لین',
          actionType: 'interrogate_question',
          subTaskKind: 'interrogate',
          targetActorRefs: ['act_hidden_witness'],
        },
      ],
    },
  });

  const vetoedRules = res.event.decisionTrace?.vetoedSteps.map((v) => v.rule) ?? [];
  assert.ok(vetoedRules.includes('no_summon'), 'Expected no_summon veto on adversarial summon_actor');
  assert.ok(vetoedRules.includes('no_search'), 'Expected no_search veto on adversarial scene_search');
  const acceptedKinds = res.event.resolvedStepEffects?.map((s) => s.actionKind) ?? [];
  assert.equal(acceptedKinds.includes('summon_actor'), false);
  assert.equal(acceptedKinds.includes('scene_search'), false);

  // Part B: Phase 3 non-union rule — valid AI plan runs ONLY validated AI actions (never injects phantom regex steps)
  const localProh = extractProhibitions('با مایا لین صحبت کن و پرونده دوربین را نگاه کن ولی احضار نکن', session).prohibitions;
  const envelope = resolveCommandEnvelope({
    rawCommand: 'با مایا لین صحبت کن و پرونده دوربین را نگاه کن ولی احضار نکن',
    session,
    excludeActorId: session.activeActorId,
    localProhibitions: localProh,
    aiPlanRaw: {
      mode: 'DIALOGUE',
      primaryObjective: 'گفت‌وگو با مایا لین درباره دوربین',
      prohibitions: ['no_search'],
      steps: [
        {
          id: 'only_ai_step',
          label: 'گفت‌وگو با مایا لین',
          rawClause: 'با مایا لین صحبت کن',
          actionType: 'interrogate_question',
          subTaskKind: 'interrogate',
          targetActorRefs: ['act_hidden_witness'],
        },
      ],
    },
  });

  assert.equal(envelope.source, 'ai_plan');
  assert.equal(envelope.actions.length, 1, 'Regex fallback steps must NOT union onto valid AI steps');
  assert.equal(envelope.actions[0].subTaskKind, 'interrogate');
  assert.ok(envelope.prohibitions.some((p) => p.type === 'no_summon'));
  assert.ok(envelope.prohibitions.some((p) => p.type === 'no_search'));
});

test('Phase 6.7 — Model attribution & Phase 6 fair snapshot benchmark (Gemini 3.5 vs DeepSeek 4.1)', () => {
  const session = createVaultScenarioSession();
  activateMayaInServerRoom(session);

  // 7. Single-turn model attribution test
  const res = resolveAction(session, {
    rawCommand: 'با مایا لین درباره وقفه دوربین صحبت کن.',
    targetId: 'act_hidden_witness',
    aiParserModelLabel: 'custom:deepseek-v4.1-flash:free',
  });
  assert.equal(res.event.aiProviderUsed, 'custom:deepseek-v4.1-flash:free');
  assert.equal(res.event.decisionTrace?.modelLabel, 'custom:deepseek-v4.1-flash:free');
  assert.notEqual(res.event.aiProviderUsed, 'gemini_parser');

  // Identical initial snapshot benchmark comparing two model runs cleanly
  const initialSnapshot = cloneSession(session);
  const geminiRun = runFixedSnapshotBenchmark('gemini-3.5-flash-lite', initialSnapshot, {
    1: { aiParserModelLabel: 'gemini_lite', latencyMs: 420, estimatedTokens: 190 },
    2: { aiParserModelLabel: 'gemini_lite', latencyMs: 450, estimatedTokens: 220 },
    3: { aiParserModelLabel: 'gemini_lite', latencyMs: 390, estimatedTokens: 170 },
    4: { aiParserModelLabel: 'gemini_lite', latencyMs: 480, estimatedTokens: 210 },
    5: {
      aiParserModelLabel: 'gemini_lite',
      latencyMs: 530,
      estimatedTokens: 240,
      parsedIntentOverride: {
        intent: 'NEGOTIATE',
        targetActorId: 'act_hidden_witness',
        confidence: 0.94,
        reasoning: 'گفت‌وگوی آرام با مایا لین',
        source: 'ai_parser',
      },
    },
  });

  const deepseekRun = runFixedSnapshotBenchmark('custom:deepseek-v4.1-flash:free', initialSnapshot, {
    1: { aiParserModelLabel: 'custom:deepseek-v4.1-flash:free', latencyMs: 680, estimatedTokens: 260 },
    2: { aiParserModelLabel: 'custom:deepseek-v4.1-flash:free', latencyMs: 710, estimatedTokens: 290 },
    3: { aiParserModelLabel: 'custom:deepseek-v4.1-flash:free', latencyMs: 620, estimatedTokens: 230 },
    4: { aiParserModelLabel: 'custom:deepseek-v4.1-flash:free', latencyMs: 740, estimatedTokens: 270 },
    5: {
      aiParserModelLabel: 'custom:deepseek-v4.1-flash:free',
      latencyMs: 790,
      estimatedTokens: 310,
      parsedIntentOverride: {
        intent: 'NEGOTIATE',
        targetActorId: 'act_hidden_witness',
        confidence: 0.91,
        reasoning: 'گفت‌وگوی آرام با مایا لین',
        source: 'ai_parser',
      },
    },
  });

  const diff = compareBenchmarkModels(geminiRun, deepseekRun);
  assert.equal(geminiRun.prohibitionViolations, 0);
  assert.equal(deepseekRun.prohibitionViolations, 0);
  assert.equal(geminiRun.modeAccuracy, 1);
  assert.equal(deepseekRun.modeAccuracy, 1);
  assert.ok(diff.latencyDeltaMs > 0);
  assert.ok(diff.tokenDelta > 0);
  assert.equal(initialSnapshot.turn, 0, 'Benchmark must not mutate initialSnapshot');
});

test('Audit regression — blockedEv keeps AI prohibitions & stepOutcomes, compound interrogate applies characterProposalOverrides, and mutatedActorIds stays accurate', () => {
  const session = createVaultScenarioSession();
  activateMayaInServerRoom(session);

  // 1. Gate-blocked event preserves AI prohibitions, initiator, stateDeltas, and VETOED stepOutcomes
  const gateRes = resolveAction(session, {
    rawCommand: 'برو داخل اتاق بایگانی',
    actionPlanOverride: {
      mode: 'ACTION',
      prohibitions: ['no_enter'],
      steps: [
        {
          id: 's_enter',
          label: 'ورود به بایگانی',
          rawClause: 'برو داخل اتاق بایگانی',
          actionType: 'summon_move',
          subTaskKind: 'move',
          targetLocationRef: 'loc_vault',
        },
      ],
    },
  });
  assert.equal(gateRes.event.decisionTrace?.detectedMode, 'CLARIFICATION_REQUIRED');
  assert.equal(gateRes.event.initiator, 'player');
  assert.deepEqual(gateRes.event.stateDeltas, []);
  assert.ok(
    gateRes.event.decisionTrace?.extractedProhibitions.includes('no_enter'),
    'blockedEv must preserve AI-extracted prohibitions via effectiveProhibitions'
  );
  assert.ok(
    gateRes.event.decisionTrace?.prohibitionLabels?.includes('ورود به مکان ممنوع'),
    'Expected Persian prohibition label on blockedEv trace'
  );
  assert.ok(
    gateRes.event.decisionTrace?.stepOutcomes?.some((s) => s.status === 'VETOED'),
    'Expected vetoed stepOutcome inside CLARIFICATION_REQUIRED trace'
  );

  // 2. Compound interrogate applies characterProposalOverrides numeric deltas & stance -> mood
  const mayaBefore = session.actors.find((a) => a.id === 'act_hidden_witness')!;
  const relBefore = session.relationships.find(
    (r) => r.fromId === mayaBefore.id && r.toId === session.activeActorId
  );
  const trustBefore = relBefore?.trust ?? 50;
  const stressBefore = mayaBefore.stress;

  const compoundRes = resolveAction(session, {
    rawCommand: 'با مایا لین گفت‌وگو کن و سپس دوربین‌ها را چک کن',
    targetId: mayaBefore.id,
    actionPlanOverride: {
      mode: 'COMPOUND',
      primaryObjective: 'پرس‌وجو از مایا و بررسی دوربین‌ها',
      steps: [
        {
          id: 'c_talk',
          label: 'گفت‌وگو با مایا لین',
          rawClause: 'با مایا لین گفت‌وگو کن',
          actionType: 'interrogate_question',
          subTaskKind: 'interrogate',
          targetActorRefs: [mayaBefore.id],
        },
        {
          id: 'c_cam',
          label: 'بررسی دوربین‌ها',
          rawClause: 'دوربین‌ها را چک کن',
          actionType: 'forensic_check',
          subTaskKind: 'camera_map',
        },
      ],
    },
    characterProposalOverrides: {
      [mayaBefore.id]: {
        actorId: mayaBefore.id,
        source: 'llm',
        stance: 'cooperate',
        tone: 'friendly',
        trustDelta: 14,
        suspicionDelta: -10,
        stressDelta: -15,
        angerDelta: -5,
        willingToShareSecret: true,
        willingToSacrifice: false,
        internalReasoning: 'احساس امنیت می‌کند و همکاری را می‌پذیرد.',
      },
    },
  });

  const mayaAfter = compoundRes.session.actors.find((a) => a.id === mayaBefore.id)!;
  const relAfter = compoundRes.session.relationships.find(
    (r) => r.fromId === mayaBefore.id && r.toId === compoundRes.session.activeActorId
  )!;
  assert.equal(mayaAfter.mood, 'HOPEFUL', 'Expected cooperate stance to set HOPEFUL mood in compound interrogate');
  assert.equal(relAfter.trust, Math.min(100, trustBefore + 14));
  assert.equal(mayaAfter.stress, Math.max(0, stressBefore - 15));
  assert.ok(
    compoundRes.event.decisionTrace?.mutatedActorIds.includes(mayaBefore.id),
    'mutatedActorIds must include mutated NPC'
  );
  assert.equal(
    compoundRes.event.decisionTrace?.stepOutcomes?.length,
    2,
    'Expected individual stepOutcome for each compound task'
  );
  assert.equal(
    compoundRes.event.decisionTrace?.primaryObjective,
    'پرس‌وجو از مایا و بررسی دوربین‌ها'
  );

  // 3. Unintelligible AI-plan general command must stop as CLARIFICATION_REQUIRED with zero mutation
  const unclearRes = resolveAction(session, {
    rawCommand: 'زززز قققق پپپپ',
    actionPlanOverride: {
      mode: 'ACTION',
      primaryObjective: 'درخواست نامفهوم',
      steps: [
        {
          id: 'u_1',
          label: 'درخواست نامفهوم',
          rawClause: 'زززز قققق پپپپ',
          actionType: 'scene_search',
          subTaskKind: 'general',
        },
      ],
    },
  });
  assert.equal(unclearRes.event.decisionTrace?.detectedMode, 'CLARIFICATION_REQUIRED');
  assert.equal(unclearRes.session.turn, session.turn);
  assert.equal(unclearRes.session.gameTimeMinutes, session.gameTimeMinutes);
  assert.ok(unclearRes.event.decisionTrace?.stepOutcomes?.some((s) => s.status === 'UNPARSED'));
});

test('Audit Phase 0 & 1 — Turn 0 comprehensive READ_ONLY report, Thomas off_site integrity, and zero spoiler unknown leak', () => {
  const session = createVaultScenarioSession();
  const snapBefore = cloneSession(session);
  assert.equal(session.stateVersion, 1);

  const res = resolveAction(session, {
    rawCommand:
      'فعلاً هیچ اقدامی در جهان بازی انجام نده. فقط وضعیت فعلی Session را بخوان و گزارش کن: سناریو، زمان و مکان فعلی بازیکن. شخصیت‌های موجود، موقعیت، وضعیت حضور و دسترسی آن‌ها. اطلاعات و مدارکی که بازیکن تاکنون به دست آورده است. Taskهای فعال، تکمیل‌شده و معوق. منابع، بودجه و ظرفیت عملیات. فهرست Eventهای ثبت‌شده با شناسه و زمان. شناسه Session و نسخه یا شماره وضعیت جهان، در صورت وجود. محدودیت‌های قطعی: هیچ شخصیت مستقلی عمل نکند. هیچ گفت‌وگو یا احضاری انجام نشود. هیچ Task یا Event جدیدی ساخته نشود. زمان بازی جلو نرود. هیچ منبعی مصرف نشود.',
  });

  assert.equal(res.event.decisionTrace?.detectedMode, 'READ_ONLY');
  assert.deepEqual(res.session, snapBefore, 'Turn 0 READ_ONLY must not mutate any field of GameSession');
  assert.ok(res.event.narrativeText.includes(`stateVersion): ${session.stateVersion}`));
  assert.ok(res.event.narrativeText.includes(session.id));
  assert.ok(
    !res.event.narrativeText.includes('توماس ویتاکر (مدیر کل واحد بایگانی (خارج از ساختمان)): «راهروی بایگانی شرقی» [در همین مکان]'),
    'Thomas Whitaker must NEVER show [در همین مکان] in hallway'
  );
  assert.ok(res.event.narrativeText.includes('خارج از ساختمان') && res.event.narrativeText.includes('فقط تلفنی'));
  assert.equal(/\d+\s+مورد\s+مجهول|4 مورد/.test(res.event.narrativeText), false);
});

test('Audit Phase 0 & 1 — ACTOR_STATE_QUERY (6 fields for Thomas) and STATE_VALIDATION_AUDIT run with zero mutation', () => {
  const session = createVaultScenarioSession();
  const snapBefore = cloneSession(session);

  const actorQuery = resolveAction(session, {
    rawCommand:
      'READ_ONLY_QUERY — فقط اطلاعات ثبت‌شده مربوط به شخصیت «توماس ویتاکر» را بخوان و بدون تغییر هیچ‌یک از وضعیت‌های جهان گزارش بده: • character_id • location_id • physical_presence_status • availability_status • last_location_change_event_id • last_location_change_time محدودیت‌های قطعی: هیچ گفت‌وگو، Task، Event یا عملیات جدیدی ایجاد نشود. زمان و منابع تغییر نکنند. هیچ NPC فعال نشود یا حرکتی انجام ندهد.',
  });

  assert.equal(actorQuery.event.decisionTrace?.detectedMode, 'READ_ONLY');
  assert.deepEqual(actorQuery.session, snapBefore);
  assert.ok(actorQuery.event.narrativeText.includes('act_director_thomas'));
  assert.ok(actorQuery.event.narrativeText.includes('loc_offsite'));
  assert.ok(actorQuery.event.narrativeText.includes('physical_presence_status: off_site'));
  assert.ok(actorQuery.event.narrativeText.includes('availability_status: phone_only'));
  assert.ok(actorQuery.event.narrativeText.includes('last_location_change_event_id: NOT_REGISTERED'));
  assert.ok(actorQuery.event.narrativeText.includes('last_location_change_time: NOT_REGISTERED'));

  const auditRes = resolveAction(session, {
    rawCommand:
      'فقط برای اعتبارسنجی و خواندن داده: گزارش قبلی را با داده‌های واقعی Session تطبیق بده (توماس ویتاکر در راهروی بایگانی شرقی [در همین مکان] و 4 مورد مجهول). نتیجه اعتبارسنجی را به تفکیک موارد «تأییدشده»، «متناقض»، «ثبت‌نشده» و «غیرقابل‌بررسی» ارائه کن. بدون تغییر هیچ‌یک از وضعیت‌های جهان.',
  });

  assert.equal(auditRes.event.decisionTrace?.detectedMode, 'READ_ONLY');
  assert.deepEqual(auditRes.session, snapBefore);
  assert.ok(auditRes.event.narrativeText.includes('۱. موارد تأییدشده'));
  assert.ok(auditRes.event.narrativeText.includes('۲. موارد متناقض'));
  assert.ok(auditRes.event.narrativeText.includes('۳. موارد ثبت‌نشده'));
  assert.ok(auditRes.event.narrativeText.includes('۴. موارد غیرقابل‌بررسی'));
  assert.ok(auditRes.event.narrativeText.includes('off_site'));
});

test('Audit Phase 0 & 1 — SINGLE_EVENT_AUDIT by exact ev_... ID, stateVersion bump, deliveredToActorIds, profile_lookup guard & readOnlyHistory persistence', () => {
  let session = createVaultScenarioSession();
  assert.equal(session.stateVersion, 1);

  // Execute a real mutating dialogue turn
  const dialogueTurn = resolveAction(session, {
    rawCommand: 'با سارا بروکس گفت‌وگو کن و بپرس آخرین وضعیت دسترسی‌ها چیست',
  });
  session = dialogueTurn.session;
  const targetEventId = dialogueTurn.event.id;

  assert.equal(session.stateVersion, 2, 'Mutating turn must increment stateVersion from 1 to 2');
  assert.equal(session.lastStateChangeEventId, targetEventId);
  assert.ok(Array.isArray(dialogueTurn.event.deliveredToActorIds) && dialogueTurn.event.deliveredToActorIds.length > 0);
  assert.equal(
    dialogueTurn.event.deliveredToActorIds?.includes('act_director_thomas'),
    false,
    'Off-site Thomas should not passively receive local TEAM_ONLY briefings unless targeted'
  );

  // Audit the exact created Event ID — MUST NOT mutate anything, deduct maintenance, or jump to actor profiles!
  const snapBeforeSingleAudit = cloneSession(session);
  const singleAudit = resolveAction(session, {
    rawCommand: `فقط Event با شناسه ${targetEventId} را بخوان و گزارش بده چه کارهایی، چه تغییراتی در دانش/حافظه و چه گیرندگانی ثبت شده است. این دستور صرفاً خواندنی است (READ ONLY)؛ هیچ عملیات یا تغییر زمان و منبعی انجام نشود.`,
  });

  assert.equal(singleAudit.event.decisionTrace?.detectedMode, 'READ_ONLY');
  assert.deepEqual(singleAudit.session, snapBeforeSingleAudit);
  assert.ok(singleAudit.event.narrativeText.includes(`شناسه رویداد (id): ${targetEventId}`));
  assert.ok(singleAudit.event.narrativeText.includes('deliveredToActorIds'));
  assert.equal(singleAudit.event.resourceChanges.length, 0);

  // Auditing an unknown Event ID must report NOT_REGISTERED without deflecting to Sam Miller
  const missingAudit = resolveAction(session, {
    rawCommand: 'فقط همین Event بررسی شود: شناسه ev_missing_999 را بررسی کن و ببین چه کسی در سم میلر بوده.',
  });
  assert.equal(missingAudit.event.decisionTrace?.detectedMode, 'READ_ONLY');
  assert.deepEqual(missingAudit.session, snapBeforeSingleAudit);
  assert.ok(missingAudit.event.narrativeText.includes('NOT_REGISTERED'));
  assert.equal(missingAudit.event.narrativeText.includes('گزارش پرونده سم میلر'), false);

  // Lightweight profile lookup for Thomas must say off-site and must not run maintenance ticks
  const sessionAtMaintBoundary = cloneSession(session);
  sessionAtMaintBoundary.turn = 2; // next turn = 3 (maintenance boundary)
  const budgetBefore = sessionAtMaintBoundary.resources.find((r) => r.category === 'financial')!.currentAmount;
  const lookupRes = resolveAction(sessionAtMaintBoundary, {
    rawCommand: 'اطلاعات توماس ویتاکر رو بده',
  });
  const budgetAfter = lookupRes.session.resources.find((r) => r.category === 'financial')!.currentAmount;
  assert.equal(budgetAfter, budgetBefore, 'profile_lookup must not deduct resource maintenance ticks');
  assert.ok(lookupRes.event.narrativeText.includes('خارج از ساختمان'));

  // Verify JSON export/import preserves readOnlyHistory and stateVersion
  const exported = exportSessionAsJson(session, [singleAudit.event, missingAudit.event]);
  const imported = parseImportedJsonArtifact(exported);
  assert.equal(imported.ok, true);
  assert.equal(imported.session?.stateVersion, 2);
  assert.equal(imported.session?.readOnlyHistory?.length, 2);
  assert.equal(imported.session?.readOnlyHistory?.[0].id, singleAudit.event.id);

  // Verify buildActionPreview never requires crew confirmation for read-only event audits
  const player = session.actors.find((a) => a.id === session.activeActorId)!;
  const auditPreview = buildActionPreview(
    session,
    player,
    'INVESTIGATE',
    `فقط همین Event بررسی شود: ${targetEventId} بدون تغییر جهان`
  );
  assert.equal(auditPreview.requiresConfirmation, false);
  assert.equal(auditPreview.estimatedDurationMinutes, 0);
  assert.equal(auditPreview.estimatedResourceCosts.length, 0);
});

test('Audit Phase 2 — Atomic resource/maintenance accounting ledger and honest resolutionSteps (2, 5, 6, 7, 14)', () => {
  let session = createVaultScenarioSession();
  // Advance to turn 2 so next action executes on turn 3 (maintenance boundary)
  session.turn = 2;
  const beforeBalances = new Map<string, number>();
  for (const r of session.resources) {
    beforeBalances.set(r.id, r.currentAmount);
  }

  const res = resolveAction(session, {
    rawCommand: 'با سارا بروکس گفت‌وگو کن و بپرس آخرین وضعیت دسترسی‌ها چیست',
    aiParserModelLabel: 'gemini-3.5-flash-lite',
    actionPlanOverride: {
      mode: 'DIALOGUE',
      primaryObjective: 'پرسش از سارا بروکس درباره دسترسی‌ها',
      actions: [
        {
          id: 'step_1',
          actionType: 'interrogate_question',
          subTaskKind: 'interrogate',
          label: 'گفت‌وگو با سارا بروکس',
          targetActorRefs: ['act_advisor_sara'],
        },
      ],
    },
  });
  session = res.session;

  // Check atomic conservation: for EVERY resource, (after - before) === sum(event.resourceChanges) across action + triggered events
  const allTurnEvents = [res.event, ...res.triggeredEvents];
  const ledgerSumByRes = new Map<string, number>();
  for (const ev of allTurnEvents) {
    for (const rc of ev.resourceChanges) {
      ledgerSumByRes.set(rc.resourceId, Number(((ledgerSumByRes.get(rc.resourceId) ?? 0) + rc.delta).toFixed(2)));
    }
  }
  for (const r of session.resources) {
    const before = beforeBalances.get(r.id) ?? 0;
    const actualDiff = Number((r.currentAmount - before).toFixed(2));
    const ledgerDiff = ledgerSumByRes.get(r.id) ?? 0;
    assert.equal(
      actualDiff,
      ledgerDiff,
      `Resource ${r.id} balance diff (${actualDiff}) must equal ledger sum (${ledgerDiff})`
    );
  }

  // Maintenance event must exist and link back to actionEvent
  const maintEv = res.triggeredEvents.find((e) => e.eventType === 'RESOURCE_MAINTENANCE');
  assert.ok(maintEv, 'Turn 3 must emit an explicit RESOURCE_MAINTENANCE event');
  assert.equal(maintEv.triggerCommandId, res.event.id);
  assert.ok(maintEv.resourceChanges.length > 0);
  assert.ok(Array.isArray(maintEv.stateDeltas) && maintEv.stateDeltas.length > 0);
  assert.ok(
    Array.isArray(res.event.maintenanceResourceChanges) &&
      res.event.maintenanceResourceChanges.length > 0
  );

  // Verify estimated vs actual fields populated on actionEvent
  assert.equal(typeof res.event.estimatedDurationMinutes, 'number');
  assert.equal(typeof res.event.actualTimeDeltaMinutes, 'number');
  assert.ok(Array.isArray(res.event.estimatedResourceCosts));
  assert.ok(Array.isArray(res.event.actualResourceChanges));

  // Verify honest resolutionSteps
  const step2 = res.event.resolutionSteps.find((s) => s.step === 2);
  const step5 = res.event.resolutionSteps.find((s) => s.step === 5);
  const step6 = res.event.resolutionSteps.find((s) => s.step === 6);
  const step7 = res.event.resolutionSteps.find((s) => s.step === 7);
  const step14 = res.event.resolutionSteps.find((s) => s.step === 14);
  assert.ok(step2?.detail.includes('gemini-3.5-flash-lite'), 'Step 2 must report real AI model label');
  assert.equal(step2?.detail.includes('مفسر قوانین داخلی'), false);
  assert.ok(step5?.detail.includes('سارا بروکس'), 'Step 5 must distinguish target actor scope');
  assert.ok(step6?.detail.includes('برآورد اولیه:') && step6?.detail.includes('واقعی اعمال‌شده:'));
  assert.ok(step6?.detail.includes(maintEv.id), 'Step 6 must reference maintenance ledger event');
  assert.ok(step7?.detail.includes('برآورد اولیه:') && step7?.detail.includes('واقعی اعمال‌شده:'));
  assert.ok(
    step14?.detail.includes(`${res.event.deliveredToActorIds?.length ?? 0} نفر`),
    'Step 14 must report exact delivered actor count'
  );

  // Verify SINGLE_EVENT_AUDIT exposes estimated vs actual + maintenance
  const snapBeforeAudit = cloneSession(session);
  const auditRes = resolveAction(session, {
    rawCommand: `فقط همین Event بررسی شود: ${res.event.id} بدون تغییر جهان`,
  });
  assert.deepEqual(auditRes.session, snapBeforeAudit);
  assert.ok(auditRes.event.narrativeText.includes('estimatedResourceCosts'));
  assert.ok(auditRes.event.narrativeText.includes('actualResourceChanges'));
  assert.ok(auditRes.event.narrativeText.includes('maintenanceResourceChanges'));
});

test('Audit Phase 3 — targetActor alignment, clean list/quote/audit parsing, and no bogus UNPARSED or classification dialogueUtterance', () => {
  const session = createVaultScenarioSession();

  // 1) AI plan specifies Sara Brooks for profile_lookup while raw text mentions Thomas Whitaker & Sam Miller first
  const alignedRes = resolveAction(session, {
    rawCommand: 'بررسی پرونده درباره گفته توماس ویتاکر و سم میلر؛ سوابق سارا بروکس را نمایش بده',
    intentOverride: 'TEAM_BRIEF',
    commandEnvelopeOverride: {
      mode: 'ACTION',
      primaryObjective: 'مشاهده سوابق سارا بروکس',
      actions: [
        {
          id: 'ai_profile_sara',
          order: 1,
          label: 'گردآوری سوابق سارا بروکس',
          rawClause: 'سوابق سارا بروکس را نمایش بده',
          actionType: 'intel_synthesis',
          subTaskKind: 'profile_lookup',
          targetActorRefs: ['act_advisor_sara'],
          intensity: 50,
          isPersistenceAttempt: false,
          desiredGoal: 'نمایش سوابق سارا بروکس',
          estimatedTurns: 1,
        },
      ],
      prohibitions: [],
      softConstraints: [],
      contexts: [],
      unparsedFragments: [],
      source: 'ai_plan',
      confidence: 92,
    },
  });
  assert.ok(
    alignedRes.event.narrativeText.includes('سارا بروکس'),
    'Aligned profile_lookup must return Sara Brooks dossier'
  );
  assert.equal(
    alignedRes.event.narrativeText.includes('گزارش پرونده توماس ویتاکر'),
    false,
    'profile_lookup must not drift to first regex-mentioned actor (Thomas Whitaker)'
  );
  assert.equal(
    alignedRes.event.narrativeText.includes('گزارش پرونده سم میلر'),
    false,
    'profile_lookup must not drift to Sam Miller'
  );

  // 2) AI plan explicitly returns NO actor target for a team_brief -> must NOT print a random bystander's dossier
  const noActorBriefRes = resolveAction(session, {
    rawCommand: 'گزارش پرونده و وضعیت تیم درباره سم میلر و توماس ویتاکر را خلاصه کن',
    intentOverride: 'TEAM_BRIEF',
    commandEnvelopeOverride: {
      mode: 'ACTION',
      primaryObjective: 'خلاصه وضعیت تیم',
      actions: [
        {
          id: 'ai_brief_team',
          order: 1,
          label: 'گزارش وضعیت تیم',
          rawClause: 'وضعیت تیم را خلاصه کن',
          actionType: 'intel_synthesis',
          subTaskKind: 'team_brief',
          targetActorRefs: [],
          intensity: 50,
          isPersistenceAttempt: false,
          desiredGoal: 'گزارش داخلی تیم',
          estimatedTurns: 1,
        },
      ],
      prohibitions: [],
      softConstraints: [],
      contexts: [],
      unparsedFragments: [],
      source: 'ai_plan',
      confidence: 90,
    },
  });
  assert.ok(noActorBriefRes.event.narrativeText.includes('خلاصه گزارش داخلی'));
  assert.equal(noActorBriefRes.event.narrativeText.includes('گزارش پرونده سم میلر'), false);
  assert.equal(noActorBriefRes.event.narrativeText.includes('گزارش پرونده توماس ویتاکر'), false);

  // 3) List numbers, classification labels inside «», and audit questions must NEVER pollute softConstraints, dialogueUtterance, or UNPARSED
  const dirtyAuditPrompt = `
۱. موقعیت و زمان فعلی بازیکن
۲. شخصیت‌های حاضر و موقعیت آن‌ها
۳. هر ادعا را با یکی از برچسب‌های «تأییدشده»، «متناقض»، «ثبت‌نشده»، «غیرقابل‌بررسی» علامت بزن
۴. «ثبت‌نشده» یا «غیرقابل‌بررسی» ارائه کن
۵. آیا اطلاعات گفت‌وگو به سم میلر یا توماس ویتاکر منتقل شده است؟
۶. تطبیق بده با داده‌های واقعی Session
۷. منبع ثبت و stateVersion را بررسی کن
`.trim();
  const extracted = extractDialogueAndSoftConstraints(dirtyAuditPrompt);
  assert.equal(
    extracted.dialogueUtterance,
    undefined,
    `Classification labels & audit questions must not become dialogueUtterance, got: ${extracted.dialogueUtterance}`
  );
  assert.equal(
    extracted.softConstraints.some((sc) => /^[\d۰-۹٠-٩.\-•*()\s]+$/.test(sc)),
    false,
    `Bare list numbers leaked into softConstraints: ${JSON.stringify(extracted.softConstraints)}`
  );

  const rulePlan = buildRuleBasedActionPlan(dirtyAuditPrompt, session, 'act_player_detective');
  assert.equal(
    rulePlan.unparsedFragments.length,
    0,
    `Audit/classification list clauses must not become bogus UNPARSED fragments: ${JSON.stringify(rulePlan.unparsedFragments)}`
  );

  // Real spoken dialogue inside guillemets must still be extracted cleanly
  const realDialogue = extractDialogueAndSoftConstraints(
    'با سارا بروکس گفت‌وگو کن: «ساعت ۲۱ دقیقاً کجا بودید؟» و وضعیت «تأییدشده» را نگو'
  );
  assert.equal(realDialogue.dialogueUtterance, 'ساعت ۲۱ دقیقاً کجا بودید؟');

  // resolveCommandEnvelope must also scrub AI-returned bogus classification dialogueUtterance, bare-numeral softConstraints, and audit unparsedFragments
  const scrubbedEnv = resolveCommandEnvelope({
    rawCommand: dirtyAuditPrompt,
    session,
    excludeActorId: 'act_player_detective',
    localProhibitions: extractProhibitions(dirtyAuditPrompt, session).prohibitions,
    aiPlanRaw: {
      mode: 'ACTION',
      primaryObjective: 'تطبیق گزارش قبلی',
      actions: [],
      softConstraints: ['۱', '۲', '«تأییدشده»', 'فقط داده‌های واقعی'],
      unparsedFragments: ['«ثبت‌نشده» یا «غیرقابل‌بررسی» ارائه کن', 'تطبیق بده با داده‌های واقعی Session'],
      dialogueUtterance: 'تأییدشده متناقض ثبت‌نشده غیرقابل‌بررسی',
    },
  });
  assert.equal(scrubbedEnv.dialogueUtterance, undefined);
  assert.equal(scrubbedEnv.softConstraints.includes('۱'), false);
  assert.equal(scrubbedEnv.softConstraints.includes('۲'), false);
  assert.equal(scrubbedEnv.unparsedFragments.length, 0);

  // 4) Compound profile_lookup on Thomas Whitaker must show off-site status, never [در همین مکان]
  const thomasCheck = resolveAction(session, {
    rawCommand: 'سوابق توماس ویتاکر را بیاور و وضعیت راهروی بایگانی شرقی را بررسی کن',
    intentOverride: 'INVESTIGATE',
  });
  assert.equal(
    thomasCheck.event.narrativeText.includes('[در همین مکان]'),
    false,
    'Off-site Thomas Whitaker must never be reported as [در همین مکان] in compound profile_lookup'
  );
});

test('Audit Phase 4 — natural Persian NPC phrasing, spokenReply vs directObservations/indirectReports consistency, testimony provenance, and knowledgeTransfers audit', async () => {
  const fs = await import('node:fs');
  const aiCoreSrc = fs.readFileSync('src/server/aiCore.ts', 'utf8');
  assert.equal(aiCoreSrc.includes('نامطمئن است'), false, 'aiCore prompt must not dictate broken third-person «نامطمئن است»');
  assert.ok(
    aiCoreSrc.includes('مطمئن نیستم / مشاهده مستقیمی نداشته‌ام'),
    'aiCore prompt must use natural first-person phrasing'
  );

  const session = createVaultScenarioSession();
  const sara = session.actors.find((a) => a.id === 'act_advisor_sara')!;
  assert.ok(sara);

  // 1) Sara reveals test_sara_1 (document_read) while an AI proposal emits contradicting "من نامطمئن است / مشاهده مستقیمی نداشته‌ام"
  const saraRes = resolveAction(session, {
    rawCommand: 'با سارا بروکس گفت‌وگو کن و مشخص کن کدام بخش مشاهده مستقیم اوست و کدام استنباط و موارد نامشخص را صریحاً بنویس',
    intentOverride: 'NEGOTIATE',
    targetId: 'act_advisor_sara',
    characterProposalOverrides: {
      act_advisor_sara: {
        actorId: 'act_advisor_sara',
        source: 'llm',
        stance: 'cooperate',
        tone: 'neutral',
        trustDelta: 2,
        suspicionDelta: -1,
        stressDelta: 0,
        angerDelta: 0,
        willingToShareSecret: true,
        willingToSacrifice: false,
        internalReasoning: 'گزارش پرونده را مرور می‌کنم.',
        spokenHint: 'من نامطمئن است / مشاهده مستقیمی نداشته‌ام.',
        directObservations: [],
        inferences: [],
        unknowns: [],
      },
    },
  });

  assert.ok(saraRes.event.structuredNpcResponse, 'Structured NPC response must be attached');
  assert.equal(
    saraRes.event.structuredNpcResponse.spokenReply.includes('نامطمئن است'),
    false,
    'Broken «نامطمئن است» phrasing must be sanitized'
  );
  assert.equal(
    saraRes.event.structuredNpcResponse.spokenReply.includes('مشاهده مستقیمی نداشته‌ام'),
    false,
    'spokenReply must not contradict a revealed testimony in the same turn'
  );
  assert.ok(
    saraRes.event.structuredNpcResponse.indirectReports?.length,
    'test_sara_1 (document_read) must be placed in indirectReports, not mislabeled as direct eyewitness observation'
  );
  assert.ok(
    saraRes.event.narrativeText.includes('بازخوانی سند / شنیده‌های غیرمستقیم'),
    'Formatted narrative must clearly separate document reads from direct eyewitness observations'
  );

  // 2) Verify KnowledgeTransferRecord was logged for Sara -> Player dialogue testimony disclosure
  const transfers = saraRes.session.knowledgeTransfers ?? [];
  assert.ok(
    transfers.some(
      (t) =>
        t.fromActorId === 'act_advisor_sara' &&
        t.toActorId === 'act_player_detective' &&
        t.channel === 'dialogue' &&
        t.testimonyId === 'test_sara_1' &&
        t.sourceKind === 'document_read'
    ),
    'Dialogue testimony disclosure must record a KnowledgeTransferRecord with exact provenance'
  );

  // 3) Low-trust / willingToShareSecret=false must NOT leak unrevealed testimony into directObservations
  const guardedSession = createVaultScenarioSession();
  const victorRes = resolveAction(guardedSession, {
    rawCommand: 'از ویکتور مرسر بپرس و مشخص کن کدام بخش مشاهده مستقیم اوست و موارد نامشخص را بنویس',
    intentOverride: 'NEGOTIATE',
    targetId: 'act_npc_farhad',
    characterProposalOverrides: {
      act_npc_farhad: {
        actorId: 'act_npc_farhad',
        source: 'llm',
        stance: 'deflect',
        tone: 'neutral',
        trustDelta: 0,
        suspicionDelta: 2,
        stressDelta: 4,
        angerDelta: 0,
        willingToShareSecret: false,
        willingToSacrifice: false,
        internalReasoning: 'فعلاً سکوت می‌کنم.',
        spokenHint: 'من نامطمئن است و مشاهده مستقیمی نداشته‌ام.',
        directObservations: [],
        inferences: [],
        unknowns: ['جزئیات خروج شب گذشته'],
        withheldReason: 'نبود اعتماد کافی به بازرس.',
      },
    },
  });
  assert.equal(
    victorRes.event.structuredNpcResponse?.withheldDueToTrust,
    true,
    'withheldDueToTrust must be true when willingToShareSecret=false'
  );
  assert.equal(
    victorRes.event.structuredNpcResponse?.spokenReply.includes('نامطمئن است'),
    false,
    'Broken «نامطمئن است» must be converted to natural first-person Persian even when withholding'
  );
  assert.equal(
    victorRes.event.structuredNpcResponse?.directObservations.some((d) => d.includes('ساعت ۲۱ پرونده را سر جایش')),
    false,
    'Withheld testimony must never leak into directObservations'
  );
  assert.ok(victorRes.event.structuredNpcResponse?.withheldReason?.includes('اعتماد'));

  // 4) STATE_VALIDATION_AUDIT reports exact knowledgeTransfers truth (0 transfers to Sam/Thomas)
  const auditTransfer = resolveAction(saraRes.session, {
    rawCommand: 'گزارش قبلی را تطبیق بده و بگو آیا اطلاعات گفت‌وگو به سم میلر یا توماس ویتاکر منتقل شده است؟ بدون تغییر جهان',
  });
  assert.ok(auditTransfer.event.narrativeText.includes('session.knowledgeTransfers'));
  assert.ok(
    auditTransfer.event.narrativeText.includes('سم میلر') &&
      auditTransfer.event.narrativeText.includes('هیچ رکوردی'),
    'Audit must explicitly verify from ledger that zero transfers reached Sam Miller'
  );
  assert.equal(auditTransfer.session.turn, saraRes.session.turn, 'Transfer audit must be strictly read-only');

  // 5) Live-browser regression: ZWNJ "گفت‌وگو" + "مشاهده مستقیم" must route to NEGOTIATE, never INVESTIGATE
  const misclassifiedAiRes = resolveAction(createVaultScenarioSession(), {
    rawCommand: 'با سارا بروکس گفت‌وگو کن و مشخص کن کدام بخش مشاهده مستقیم اوست و کدام استنباط و موارد نامشخص را صریحاً بنویس',
    actionPlanOverride: {
      mode: 'CLARIFICATION_REQUIRED',
      actions: [],
      unparsedFragments: ['با سارا بروکس گفت‌وگو کن'],
    },
  });
  assert.equal(
    misclassifiedAiRes.event.intent,
    'NEGOTIATE',
    'Direct dialogue command containing گفت‌وگو and مشاهده must resolve as NEGOTIATE, not INVESTIGATE'
  );
  assert.equal(
    (misclassifiedAiRes.event.decisionTrace?.unparsedFragments ?? []).includes('با سارا بروکس گفت‌وگو کن'),
    false,
    'Direct dialogue clause must never remain stuck in unparsedFragments'
  );
});

