import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createSessionFromScenario, resolveAction } from './actionResolver';
import { decomposeCompoundCommand } from './commandDecomposer';
import {
  appendCognitiveMemory,
  buildActorCognitiveContext,
  ensureActorCognitiveStack,
  evaluateActorUtilityForTarget,
  evaluateL0ActorGate,
  evaluateSacrificeWillingness,
  generateNpcOpenQuestions,
  getActorEpistemicBelief,
  getEffectiveL1Trait,
  promotePersonalHighlight,
  recordActorEpistemicBelief,
  recordCharacterIdentityEvolution,
  suggestNpcOpenQuestions,
} from './cognitiveStack';
import { buildScopedOpponentContext } from './aiOpponent';
import { checkTextAgainstHistoricalTechRegistry, isDigitalEraYear, isPrePhoneEraYear } from './historicalTechRegistry';
import {
  createProcessRuntime,
  estimateOperation,
  getLocationMaxOccupants,
  getLocationMaxOperationalCrew,
  tickWorldScheduler,
} from './processEngine';
import { advanceTaskProgress, evaluateTaskSuccessCriteria } from './tasks';
import { isEventObservableByFaction, transferKnowledge } from './knowledge';
import { BUILT_IN_SCENARIOS } from './scenarios';
import { parseImportedSessionJson } from './storage';

describe('Phase M0 & C1-C3: Compound Multi-Command Engine & Character Cognitive Stack (L0-L10)', () => {
  it('M0: sequential move + scene_search moves player first and searches destination room in same turn', () => {
    const scenario = BUILT_IN_SCENARIOS[0]; // case_archive_7, player starts in loc_hall
    const session = createSessionFromScenario(scenario, 'detective');
    const cmd = 'اول به اتاق گاوصندوق شماره ۷ برو و بعد اتاق گاوصندوق را جست‌وجو کن';

    const subs = decomposeCompoundCommand(cmd, session, session.activeActorId);
    assert.ok(subs.some((s) => s.kind === 'move' && s.targetLocationId === 'loc_vault'));
    assert.ok(subs.some((s) => s.kind === 'scene_search' && s.targetLocationId === 'loc_vault'));

    const res = resolveAction(session, { rawCommand: cmd });
    const player = res.session.actors.find((a) => a.id === res.session.activeActorId)!;
    assert.equal(player.locationId, 'loc_vault');
    assert.notEqual(res.event.resultStatus, 'BLOCKED');
    assert.ok((res.session.directives ?? []).length >= 2);
  });

  it('M0: isolates per-clause tone and target actor without tone bleed across compound commands', () => {
    const scenario = BUILT_IN_SCENARIOS[0];
    const session = createSessionFromScenario(scenario, 'detective');
    // Move Victor into loc_hall so both Sara and Victor are accessible for dialogue
    const victorBefore = session.actors.find((a) => a.id === 'act_npc_farhad')!;
    victorBefore.locationId = 'loc_hall';

    const saraRelBefore = session.relationships.find(
      (r) => r.fromId === 'act_advisor_sara' && r.toId === session.activeActorId
    )!;
    const victorRelBefore = session.relationships.find(
      (r) => r.fromId === 'act_npc_farhad' && r.toId === session.activeActorId
    )!;

    const cmd = 'با سارا دوستانه صحبت کن و سپس ویکتور را متهم و تهدید کن';
    const subs = decomposeCompoundCommand(cmd, session, session.activeActorId);
    const saraSub = subs.find((s) => s.targetActorId === 'act_advisor_sara');
    const victorSub = subs.find((s) => s.targetActorId === 'act_npc_farhad');

    assert.ok(saraSub);
    assert.ok(victorSub);
    assert.equal(saraSub!.clauseTone, 'friendly');
    assert.equal(victorSub!.clauseTone, 'accusing');

    const res = resolveAction(session, { rawCommand: cmd });
    const saraRelAfter = res.session.relationships.find(
      (r) => r.fromId === 'act_advisor_sara' && r.toId === res.session.activeActorId
    )!;
    const victorRelAfter = res.session.relationships.find(
      (r) => r.fromId === 'act_npc_farhad' && r.toId === res.session.activeActorId
    )!;

    assert.ok(saraRelAfter.trust >= saraRelBefore.trust);
    assert.ok(victorRelAfter.trust < victorRelBefore.trust);
  });

  it('M0 + L0: partial blocking executes accessible step 1 and blocks locked step 2 transparently', () => {
    const scenario = structuredClone(BUILT_IN_SCENARIOS[0]);
    const session = createSessionFromScenario(scenario, 'detective');
    const vault = session.locations.find((l) => l.id === 'loc_vault')!;
    vault.accessible = false;

    const cmd = 'با سارا دوستانه صحبت کن و سپس به اتاق گاوصندوق شماره ۷ برو';
    const res = resolveAction(session, { rawCommand: cmd });

    assert.equal(res.event.resultStatus, 'PARTIAL_SUCCESS');
    const blockedDir = (res.session.directives ?? []).find((d) => d.status === 'BLOCKED');
    const completedDir = (res.session.directives ?? []).find((d) => d.status === 'COMPLETED');
    assert.ok(blockedDir, 'Locked move step should be marked BLOCKED');
    assert.ok(completedDir, 'Accessible dialogue step should complete');
  });

  it('C1 + C2: L1 personality stays immutable and L6 pinned personalHighlights survive 25+ shortTerm memories', () => {
    const scenario = BUILT_IN_SCENARIOS[0];
    const session = createSessionFromScenario(scenario, 'detective');
    const sara = session.actors.find((a) => a.id === 'act_advisor_sara')!;
    const cog = ensureActorCognitiveStack(sara, session);
    const l1Snapshot = JSON.stringify(cog.l1Personality);

    promotePersonalHighlight(sara, {
      turn: 1,
      gameTimeMinutes: 15,
      summary: 'نجات دادن پرونده کلیدی از آتش‌سوزی ساختگی',
      actorIds: ['act_player_detective'],
      emotionalImpact: 92,
      weight: 95,
      tags: ['milestone'],
    });

    for (let i = 0; i < 25; i++) {
      appendCognitiveMemory(sara, {
        turn: i + 2,
        gameTimeMinutes: (i + 2) * 10,
        tier: 'short_term',
        summary: `مشاهده روتین شماره ${i + 1}`,
        actorIds: [],
        emotionalImpact: 20,
        weight: 25,
        tags: ['routine'],
      });
    }

    assert.equal(JSON.stringify(sara.cognitive!.l1Personality), l1Snapshot);
    assert.ok(sara.cognitive!.memoryStore.shortTerm.length <= 12);
    assert.equal(sara.cognitive!.memoryStore.personalHighlights.length, 1);
    assert.ok(
      sara.cognitive!.memoryStore.personalHighlights[0].summary.includes('آتش‌سوزی')
    );
  });

  it('C2: L5 5-state epistemic provenance tracks heard_from source and keeps secret canon out of NPC beliefs', () => {
    const scenario = BUILT_IN_SCENARIOS[0];
    const session = createSessionFromScenario(scenario, 'detective');
    const sara = session.actors.find((a) => a.id === 'act_advisor_sara')!;
    const guard = session.actors.find((a) => a.id === 'act_guard_sam')!;
    const publicFact = session.knowledge.find((k) => k.type !== 'SECRET');
    const secretFact = session.knowledge.find((k) => k.type === 'SECRET');

    if (publicFact) {
      publicFact.ownerIds.push(sara.id);
      const transferRes = transferKnowledge(
        session,
        publicFact.id,
        sara.id,
        guard.id,
        guard.factionId
      );
      assert.equal(transferRes.ok, true);
      const belief = getActorEpistemicBelief(session, guard.id, publicFact.id);
      assert.ok(belief);
      assert.equal(belief!.epistemicStatus, 'heard_from');
      assert.equal(belief!.sourceActorId, sara.id);
      assert.equal(belief!.channel, 'direct_transfer');
    }

    recordActorEpistemicBelief(session, {
      actorId: guard.id,
      factId: 'synthetic_false_lead',
      epistemicStatus: 'false_belief',
      sourceLabel: 'رسید پارکینگ جعلی',
      reliability: 30,
    });
    const fb = getActorEpistemicBelief(session, guard.id, 'synthetic_false_lead');
    assert.equal(fb?.stance, 'misinformed');

    if (secretFact) {
      const guardSecret = getActorEpistemicBelief(session, guard.id, secretFact.id);
      assert.equal(guardSecret?.epistemicStatus, undefined);
    }
  });

  it('C2: L4 sacrifice willingness combines attachment+moralCode+L0 capability and rejects injury >= 85', () => {
    const scenario = BUILT_IN_SCENARIOS[0];
    const session = createSessionFromScenario(scenario, 'detective');
    const sara = session.actors.find((a) => a.id === 'act_advisor_sara')!;
    const cog = ensureActorCognitiveStack(sara, session);

    const rel = session.relationships.find(
      (r) => r.fromId === sara.id && r.toId === session.activeActorId
    )!;
    rel.attachment = 88;
    rel.protectiveness = 86;
    rel.gratitude = 80;
    rel.obligation = 84;
    rel.loyalty = 90;
    assert.equal(Object.isFrozen(cog.l1Personality), true);
    assert.throws(() => {
      (cog.l1Personality as { altruism: number }).altruism = 85;
    }, TypeError);

    // Legitimate identity evolution shifts effective L1 trait while preserving immutable baseline
    const altrDelta = 85 - cog.l1Personality.altruism;
    const moralDelta = 88 - cog.l1Personality.moralCodeStrength;
    if (altrDelta !== 0) {
      recordCharacterIdentityEvolution(sara, session, {
        traitKey: 'altruism',
        delta: altrDelta,
        reason: 'ایثار در بحران',
      });
    }
    if (moralDelta !== 0) {
      recordCharacterIdentityEvolution(sara, session, {
        traitKey: 'moralCodeStrength',
        delta: moralDelta,
        reason: 'تعهد اخلاقی بالا',
      });
    }
    assert.equal(getEffectiveL1Trait(sara, 'altruism'), 85);
    assert.equal(getEffectiveL1Trait(sara, 'moralCodeStrength'), 88);
    cog.l2Interests.survivalInstinct = 28;

    const willingRes = evaluateSacrificeWillingness(session, sara, session.activeActorId, 50);
    assert.equal(willingRes.physicallyCapable, true);
    assert.equal(willingRes.willing, true);

    cog.l3State.injury = 90;
    const injuredRes = evaluateSacrificeWillingness(session, sara, session.activeActorId, 50);
    assert.equal(injuredRes.physicallyCapable, false);
    assert.equal(injuredRes.willing, false);

    const l0Move = evaluateL0ActorGate(session, sara, 'MOVE', 'برو به راهرو');
    assert.equal(l0Move.physicalOk, false);
    assert.equal(l0Move.allowed, false);
  });

  it('C3: L7 proactive NPC question engine generates targeted non-spoiler questions and exposes in NEGOTIATE', () => {
    const scenario = BUILT_IN_SCENARIOS[0];
    const session = createSessionFromScenario(scenario, 'detective');
    const victor = session.actors.find((a) => a.id === 'act_npc_farhad')!;
    victor.locationId = 'loc_hall';
    victor.stress = 62;

    const rel = session.relationships.find(
      (r) => r.fromId === victor.id && r.toId === session.activeActorId
    )!;
    rel.suspicion = 65;

    const qs = generateNpcOpenQuestions(session, victor, session.activeActorId);
    assert.ok(qs.length >= 1);

    const util = evaluateActorUtilityForTarget(session, victor, session.activeActorId, 'cooperate');
    assert.ok(typeof util.netUtility === 'number');

    const res = resolveAction(session, {
      rawCommand: 'با ویکتور درباره زمان حضورش صحبت کن',
      intentOverride: 'NEGOTIATE',
      targetId: victor.id,
    });
    assert.ok(
      res.event.narrativeText.includes('پرسش') &&
        qs.some((q) => res.event.narrativeText.includes(q.question))
    );
  });

  it('C1: legacy JSON save without cognitive or worldHighlights hydrates cleanly via parseImportedSessionJson', () => {
    const scenario = BUILT_IN_SCENARIOS[0];
    const legacySession = createSessionFromScenario(scenario, 'detective');
    delete legacySession.worldHighlights;
    for (const actor of legacySession.actors) {
      delete actor.cognitive;
    }
    for (const rel of legacySession.relationships) {
      delete rel.ledger;
      delete rel.gratitude;
      delete rel.attachment;
    }

    const parsed = parseImportedSessionJson(JSON.stringify(legacySession));
    assert.equal(parsed.ok, true);
    assert.ok(parsed.session);
    assert.ok(Array.isArray(parsed.session!.worldHighlights));
    for (const actor of parsed.session!.actors) {
      assert.ok(actor.cognitive?.l1Personality.immutable);
      assert.ok(actor.cognitive?.memoryStore);
    }
    for (const rel of parsed.session!.relationships) {
      assert.ok(rel.ledger);
      assert.equal(typeof rel.attachment, 'number');
    }
  });

  it('P0-01..06: pure suggestNpcOpenQuestions, epistemic isolation, resolvedStepEffects, and opponent cognitiveProfile', () => {
    const scenario = BUILT_IN_SCENARIOS[0];
    const session = createSessionFromScenario(scenario, 'detective');
    const victor = session.actors.find((a) => a.id === 'act_npc_farhad')!;
    victor.locationId = 'loc_hall';
    victor.stress = 62;

    const beforeCount = victor.cognitive?.openQuestions.length ?? 0;
    const suggested = suggestNpcOpenQuestions(session, victor, session.activeActorId);
    assert.ok(suggested.length >= 1);
    assert.equal(victor.cognitive?.openQuestions.length ?? 0, beforeCount);

    // ACTOR_TO_ACTOR knowledge transfer stays private to target actor
    const secretFact = session.knowledge.find((k) => !k.discoveredBy.includes('fac_player'));
    const sara = session.actors.find((a) => a.id === 'act_advisor_sara')!;
    if (secretFact) {
      secretFact.discoveredBy = [session.activeActorId];
      sara.locationId = 'loc_hall';
      const xfer = transferKnowledge(
        session,
        secretFact.id,
        session.activeActorId,
        sara.id,
        sara.factionId,
        'ACTOR_TO_ACTOR'
      );
      assert.equal(xfer.ok, true);
      assert.ok(secretFact.discoveredBy.includes(sara.id));
      assert.ok(!secretFact.discoveredBy.includes(sara.factionId));
    }

    // ACTOR_ONLY event is never observable by another faction even if co-located
    const oppFaction = session.factions.find((f) => f.controller === 'ai')!;
    const oppActor = session.actors.find((a) => a.id === oppFaction.playerActorId)!;
    const privateEvent = {
      id: 'ev_priv_test',
      sessionId: session.id,
      turn: session.turn,
      gameTimeMinutes: session.gameTimeMinutes,
      realTimestamp: new Date().toISOString(),
      eventType: 'ACTION' as const,
      actorId: session.activeActorId,
      actorName: 'Player',
      factionId: 'fac_player',
      intent: 'INVESTIGATE' as const,
      rawCommand: 'بررسی مخفی',
      narrativeText: 'بررسی مخفی',
      toneAtCreation: session.tone,
      resultStatus: 'SUCCESS' as const,
      visibility: 'ACTOR_ONLY' as const,
      allowedFactionIds: ['fac_player'],
      allowedActorIds: [session.activeActorId],
      targetLocationId: oppActor.locationId,
      observableEffect: 'صدای در آمد',
      resourceChanges: [],
      knowledgeUnlockedIds: [],
      evidenceUnlockedIds: [],
      triggeredEventIds: [],
      consequences: [],
      resolutionSteps: [],
      aiProviderUsed: 'rule_engine',
    };
    assert.equal(
      isEventObservableByFaction(privateEvent, oppFaction.id, oppActor.id, session.actors),
      false
    );

    // Compound command fills resolvedStepEffects and opponent context exposes cognitiveProfile
    const compRes = resolveAction(session, {
      rawCommand: 'اول به اتاق گاوصندوق شماره ۷ برو و بعد اتاق گاوصندوق را جست‌وجو کن',
    });
    assert.ok((compRes.event.resolvedStepEffects?.length ?? 0) >= 2);
    const cogCtx = buildActorCognitiveContext(compRes.session, compRes.session.activeActorId);
    assert.ok(cogCtx && cogCtx.summaryText.includes('[L1 شخصیت پایه]'));
    const oppCtx = buildScopedOpponentContext(compRes.session, oppFaction.id);
    assert.ok(oppCtx && oppCtx.cognitiveProfile);
  });

  it('P0-08..10: forward-only room binding, ambiguous actor clarification, and distinct NPC questions preserved', () => {
    const scenario = BUILT_IN_SCENARIOS[0];
    const session = createSessionFromScenario(scenario, 'detective');

    // P0-08 + P0-10: two distinct clauses addressing same NPC + forward-only room binding
    const cmd =
      'ابتدا از ویکتور درباره کلید بپرس و بعد با ویکتور درباره زمان حضورش صحبت کن و سپس به اتاق گاوصندوق شماره ۷ برو';
    const subs = decomposeCompoundCommand(cmd, session, session.activeActorId);
    const victorClauses = subs.filter((s) => s.targetActorId === 'act_npc_farhad');
    assert.equal(victorClauses.length, 2);
    assert.equal(victorClauses[0].targetLocationId, undefined);
    assert.ok(subs.some((s) => s.kind === 'move' && s.targetLocationId === 'loc_vault'));

    // P0-09: two active actors sharing surname token trigger NEEDS_CLARIFICATION
    const cloneActor = {
      ...JSON.parse(JSON.stringify(session.actors.find((a) => a.id === 'act_npc_farhad')!)),
      id: 'act_npc_mercer_brother',
      name: 'آرتور مرسر',
      aliases: ['آرتور'],
      active: true,
    };
    session.actors.push(cloneActor);
    const ambigRes = resolveAction(session, {
      rawCommand: 'با مرسر درباره پرونده صحبت کن',
    });
    assert.equal(ambigRes.event.resultStatus, 'NEEDS_CLARIFICATION');
  });

  it('P0-12..19 & Section 7: decoupled room capacity, tick-invariant decay, task successCriteria, and tech registry', () => {
    const scenario = BUILT_IN_SCENARIOS[0];
    const session = createSessionFromScenario(scenario, 'detective');
    const loc = session.locations.find((l) => l.id === 'loc_vault')!;
    loc.population = 5000;
    loc.deployableCap = 4;
    delete loc.maxOperationalCrew;
    delete loc.maxOccupants;
    assert.equal(getLocationMaxOperationalCrew(loc), 4);
    assert.equal(getLocationMaxOccupants(loc), 8);

    // Quality decay invariance: 30 ticks of 1 min == 1 tick of 30 min
    const sMany = createSessionFromScenario(scenario, 'detective');
    const sOne = createSessionFromScenario(scenario, 'detective');
    for (const s of [sMany, sOne]) {
      const est = estimateOperation(s, {
        factionId: s.activeFactionId,
        intent: 'INVESTIGATE',
        rawCommand: 'بررسی دقیق محیط فعلی',
        targetLocation: s.locations.find((l) => l.id === 'loc_hall'),
        requestedManpower: 4,
      });
      createProcessRuntime(s, {
        id: 'proc_inv',
        actorId: s.activeActorId,
        factionId: s.activeFactionId,
        locationId: 'loc_hall',
        locationName: 'راهرو',
        title: 'تست انحراف کیفیت',
        intent: 'INVESTIGATE',
        estimate: est,
      });
    }
    for (let i = 0; i < 15; i += 1) {
      tickWorldScheduler(sMany, 1);
    }
    tickWorldScheduler(sOne, 15);
    assert.ok(
      Math.abs((sMany.activeProcesses![0].rawQualityScore ?? 0) - (sOne.activeProcesses![0].rawQualityScore ?? 0)) < 0.05
    );

    // P0-19: Task with unmet successCriteria caps at 95% and stays IN_PROGRESS
    const gatedTask = {
      ...JSON.parse(JSON.stringify(session.tasks[0])),
      id: 'task_gated_test',
      status: 'IN_PROGRESS' as const,
      progress: 80,
      successCriteria: { requiredEvidenceIds: ['ev_missing_never_found'] },
    };
    session.tasks.push(gatedTask);
    const crit = evaluateTaskSuccessCriteria(session, gatedTask);
    assert.equal(crit.met, false);
    advanceTaskProgress(session, 'task_gated_test', 50);
    const updatedTask = session.tasks.find((t) => t.id === 'task_gated_test')!;
    assert.equal(updatedTask.progress, 95);
    assert.equal(updatedTask.status, 'IN_PROGRESS');

    // Section 7: Shared Historical Tech Registry
    assert.equal(isDigitalEraYear(1988), false);
    assert.equal(isDigitalEraYear(1995), true);
    assert.equal(isPrePhoneEraYear(1890), true);
    assert.equal(isPrePhoneEraYear(1920), false);
    const dna1920 = checkTextAgainstHistoricalTechRegistry('آزمایش DNA انجام بده', 1920);
    assert.equal(dna1920.ok, false);
    const fp1920 = checkTextAgainstHistoricalTechRegistry('بررسی اثر انگشت روی قفل', 1920);
    assert.equal(fp1920.ok, true);
  });
});
