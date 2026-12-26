import test from 'node:test';
import assert from 'node:assert/strict';
import { createSessionFromScenario, resolveAction } from './actionResolver';
import {
  buildGroundedNarratorPacket,
  buildTruthGraphFromCanon,
  evaluateHypothesis,
} from './truthGraph';
import { spawnOrReuseSpecialist } from './entitySpawner';
import { BUILT_IN_SCENARIOS } from './scenarios';
import { parseImportedSessionJson } from './storage';
import { validateScenario } from './validator';
import type { KnowledgeRecord } from './types';

test('Phase 6: Truth Graph builds cleanly from canon, excludes false_lead, and passes validator check', () => {
  const scenario = BUILT_IN_SCENARIOS[0];
  const graph = buildTruthGraphFromCanon(scenario.canon);
  assert.ok(graph.nodes.length >= 3, 'Expected culprit, motive, and timeline nodes');
  assert.ok(graph.edges.length >= 2, 'Expected supporting/explaining edges toward culprit node');
  assert.ok(
    graph.nodes.every((n) => n.sourceCanonId !== 'can_4'),
    'false_lead canon must not become a positive proof node'
  );

  const report = validateScenario(scenario);
  const check = report.issues.find((i) => i.code === 'truth_graph_coherence');
  assert.ok(check, 'Expected truth_graph_coherence check in validator');
  assert.equal(check.severity, 'pass');
});

test('Phase 6: case_archive_7 resolves across 4 distinct emergent paths without extra scripted dialogue', () => {
  const scenario = BUILT_IN_SCENARIOS[0];

  // PATH 1: Technical (physical evidence + digital log)
  const sTech = createSessionFromScenario(scenario, 'detective');
  const oil = sTech.evidence.find((e) => e.id === 'ev_oil_trace')!;
  const cam = sTech.evidence.find((e) => e.id === 'ev_camera_gap')!;
  oil.discoveredBy.push(sTech.activeFactionId);
  cam.discoveredBy.push(sTech.activeFactionId);

  const techRes = resolveAction(sTech, {
    rawCommand: 'جمع‌بندی شواهد و ثبت اتهام نهایی بر پایه مدارک مستند',
    intentOverride: 'ACCUSE',
  });
  assert.equal(techRes.session.status, 'ended');
  assert.equal(techRes.session.lastHypothesisEvaluation?.verdict, 'proven_clean');
  assert.equal(techRes.session.lastHypothesisEvaluation?.resolutionStyle, 'technical');
  assert.equal(
    techRes.session.endings.find((e) => e.id === techRes.session.activeEndingId)?.kind,
    'victory'
  );

  // PATH 2: Psychological-Specialist (spawned psychologist report + pressured interrogation slip)
  const sPsych = createSessionFromScenario(scenario, 'detective');
  const origin = sPsych.actors.find((a) => a.id === sPsych.activeActorId)!;
  const faction = sPsych.factions.find((f) => f.id === sPsych.activeFactionId)!;
  const vic = sPsych.actors.find((a) => a.id === 'act_npc_farhad')!;
  const psychSpawn = spawnOrReuseSpecialist(sPsych, origin, faction, {
    domain: 'criminal_psychology',
    overrideSkillLevel: 84,
  });
  assert.ok(psychSpawn.ok && psychSpawn.specialist);
  psychSpawn.specialist.statements = [
    {
      turn: 1,
      text: 'تحلیل رفتاری ویکتور مرسر تناقض جدی در زمان ۲۳:۴۰ و استفاده از کلید یدکی را تأیید می‌کند.',
      mood: 'CONFIDENT',
      tone: 'neutral',
      reliabilityPercent: 84,
      distortionMode: 'none',
    },
  ];
  vic.statements = [
    {
      turn: 2,
      text: 'بله، فشار بیاورید فایده‌ای ندارد؛ فقط آن شب کلید یدکی برای جابه‌جایی قرارداد دست من بود.',
      mood: 'ANXIOUS',
      tone: 'pressuring',
      reliabilityPercent: 74,
      distortionMode: 'none',
    },
  ];

  const psychRes = resolveAction(sPsych, {
    rawCommand: 'بر پایه گزارش روانشناس و تناقض بازجویی، ویکتور مرسر را متهم می‌کنم',
    intentOverride: 'ACCUSE',
  });
  assert.equal(psychRes.session.status, 'ended');
  assert.equal(psychRes.session.lastHypothesisEvaluation?.verdict, 'proven_clean');
  assert.equal(psychRes.session.lastHypothesisEvaluation?.resolutionStyle, 'psychological');
  assert.ok(
    psychRes.session.lastHypothesisEvaluation!.channelDiversity.includes('specialist_report') &&
      psychRes.session.lastHypothesisEvaluation!.channelDiversity.includes('interrogation_slip')
  );

  // PATH 3: Social-Informal (drunk slip ALONE fails -> paired with witness/physical corroboration succeeds as contested/partial)
  const sSocial = createSessionFromScenario(scenario, 'detective');
  const repBefore = sSocial.resources.find(
    (r) => r.ownerId === sSocial.activeFactionId && r.category === 'social_political'
  )!.currentAmount;
  const vicSocial = sSocial.actors.find((a) => a.id === 'act_npc_farhad')!;
  vicSocial.statements = [
    {
      turn: 1,
      text: 'در حالت مستی اعتراف کرد قرارداد بندر و کلید یدکی را دستکاری کرده است.',
      mood: 'CONFUSED',
      tone: 'neutral',
      reliabilityPercent: 32,
      distortionMode: 'exaggeration',
    },
  ];

  const weakAccuse = resolveAction(sSocial, {
    rawCommand: 'بر اساس حرف مستی، همین الان ویکتور مرسر را متهم می‌کنم',
    intentOverride: 'ACCUSE',
  });
  assert.equal(weakAccuse.session.status, 'active', 'Weak drunk slip alone must NOT close the case');
  assert.equal(weakAccuse.session.lastHypothesisEvaluation?.verdict, 'weak_unreliable');
  const repAfterWeak = weakAccuse.session.resources.find(
    (r) => r.ownerId === sSocial.activeFactionId && r.category === 'social_political'
  )!.currentAmount;
  assert.equal(repAfterWeak, repBefore - 12, 'Weak accusation must deduct -12 social reputation');

  // Now corroborate with real witness testimony & include ethics aftermaths from reckless tactics
  const sSocial2 = weakAccuse.session;
  const maya = sSocial2.actors.find((a) => a.id === 'act_hidden_witness')!;
  maya.statements = [
    {
      turn: 2,
      text: 'ساعت ۲۳:۴۰ ویکتور مرسر را نزدیک اتاق لاگ و بازنشانی دوربین‌ها دیدم.',
      mood: 'ANXIOUS',
      tone: 'friendly',
      reliabilityPercent: 86,
      distortionMode: 'none',
    },
  ];
  sSocial2.pendingAftermaths = [
    {
      id: 'aft_hang_1',
      kind: 'hangover_reckoning',
      sourceEventId: 'ev_hang_1',
      actorId: sSocial2.activeActorId,
      createdAtTurn: 1,
      triggerAtTurn: 4,
      createdAtMinutes: 15,
      triggerAtMinutes: 90,
      delayMinutes: 75,
      targetActorId: vicSocial.id,
      severity: 70,
      triggerSummary: 'واکنش روز بعد پس از مستی',
      effects: { trustDelta: -10 },
      resolved: false,
    },
    {
      id: 'aft_comp_1',
      kind: 'complaint_escalation',
      sourceEventId: 'ev_comp_1',
      actorId: sSocial2.activeActorId,
      createdAtTurn: 2,
      triggerAtTurn: 4,
      createdAtMinutes: 30,
      triggerAtMinutes: 90,
      delayMinutes: 60,
      targetActorId: vicSocial.id,
      severity: 75,
      triggerSummary: 'شکایت رسمی درباره فشار نامتعارف',
      effects: { reputationCost: 8 },
      resolved: false,
    },
  ];
  const socialRes = resolveAction(sSocial2, {
    rawCommand: 'اکنون با راستی‌آزمایی شهادت شاهد شبانه، اتهام را ثبت می‌کنم',
    intentOverride: 'ACCUSE',
  });
  assert.equal(socialRes.session.status, 'ended');
  assert.equal(socialRes.session.lastHypothesisEvaluation?.verdict, 'proven_contested');
  assert.equal(socialRes.session.lastHypothesisEvaluation?.resolutionStyle, 'social_informal');
  assert.equal(
    socialRes.session.endings.find((e) => e.id === socialRes.session.activeEndingId)?.kind,
    'partial'
  );

  // PATH 4: Rival Deal / External Pressure (rival leak + negotiation with rival -> twist ending!)
  const sRival = createSessionFromScenario(scenario, 'detective');
  const rivalLeakKn: KnowledgeRecord = {
    id: 'kn_rival_leak_test',
    title: 'اسناد بدهی سندیکای بندر و معامله مارکوس',
    content: 'اطلاعات افشاشده از شبکه سندیکا درباره بدهی سنگین شرکت پیمانکاری برادر ویکتور مرسر.',
    type: 'SECRET',
    source: 'معامله با رقیب سندیکا',
    reliability: 82,
    ownerIds: ['fac_syndicate'],
    allowedRecipients: [sRival.activeFactionId],
    discoveredBy: [sRival.activeFactionId],
    isTrue: true,
  };
  sRival.knowledge.push(rivalLeakKn);
  sRival.knowledge.find((k) => k.id === 'kn_sec_key')?.discoveredBy.push(sRival.activeFactionId);
  sRival.eventLog.push({
    id: 'ev_neg_rival',
    sessionId: sRival.id,
    turn: 1,
    gameTimeMinutes: 15,
    realTimestamp: new Date().toISOString(),
    actorId: sRival.activeActorId,
    actorName: 'آرتور ونس',
    factionId: sRival.activeFactionId,
    targetId: 'act_player_rival',
    eventType: 'ACTION',
    intent: 'NEGOTIATE',
    resultStatus: 'SUCCESS',
    narrativeText: 'معامله اطلاعاتی با مارکوس هیل برای افشای انگیزه مالی.',
    toneAtCreation: 'detective',
    visibility: 'ACTOR_ONLY',
    allowedFactionIds: [sRival.activeFactionId],
    allowedActorIds: [sRival.activeActorId],
    resourceChanges: [],
    knowledgeUnlockedIds: [],
    evidenceUnlockedIds: [],
    triggeredEventIds: [],
    consequences: ['توافق موقت با رقیب.'],
    resolutionSteps: [],
  });
  sRival.pendingAftermaths = [
    {
      id: 'aft_retal_1',
      kind: 'retaliation_plan',
      sourceEventId: 'ev_retal_1',
      actorId: 'act_player_rival',
      createdAtTurn: 2,
      triggerAtTurn: 5,
      createdAtMinutes: 30,
      triggerAtMinutes: 110,
      delayMinutes: 80,
      targetActorId: 'act_player_rival',
      severity: 65,
      triggerSummary: 'تعهد سیاسی در برابر شبکه بندر',
      effects: { reputationCost: 6 },
      resolved: false,
    },
  ];
  const rivalRes = resolveAction(sRival, {
    rawCommand: 'پرونده را بر پایه توافق و افشاگری رقیب می‌بندم',
    intentOverride: 'ACCUSE',
  });
  assert.equal(rivalRes.session.status, 'ended');
  assert.equal(rivalRes.session.lastHypothesisEvaluation?.resolutionStyle, 'rival_deal');
  assert.equal(rivalRes.session.lastHypothesisEvaluation?.endingKindSuggestion, 'twist');
  assert.equal(
    rivalRes.session.endings.find((e) => e.id === rivalRes.session.activeEndingId)?.kind,
    'twist'
  );
});

test('Phase 6: grounded_narrator packet respects spoiler isolation and legacy saves hydrate Truth Graph', () => {
  const session = createSessionFromScenario(BUILT_IN_SCENARIOS[0], 'detective');
  const actor = session.actors.find((a) => a.id === session.activeActorId)!;
  const evalEmpty = evaluateHypothesis(session, session.activeFactionId);
  assert.equal(evalEmpty.verdict, 'insufficient');

  const packet = buildGroundedNarratorPacket(
    session,
    session.eventLog[0],
    actor,
    session.activeFactionId
  );
  assert.ok(packet.forbiddenSpoilers.length > 0, 'Locked clues must appear in forbiddenSpoilers');
  assert.equal(packet.storyYear, 2026);
  assert.ok(packet.proofSummary?.includes('وزن اثبات'));

  // Legacy save without truthNodes/truthEdges hydrates seamlessly
  delete session.truthNodes;
  delete session.truthEdges;
  const imported = parseImportedSessionJson(JSON.stringify(session));
  assert.equal(imported.ok, true);
  assert.ok(imported.session?.truthNodes && imported.session.truthNodes.length >= 3);
  assert.ok(imported.session?.truthEdges && imported.session.truthEdges.length >= 2);
});
