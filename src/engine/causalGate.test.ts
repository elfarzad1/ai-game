import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDefaultDeepProfile, ensureActorDeepProfile, updateRelationship } from './actors';
import { createSessionFromScenario, resolveAction } from './actionResolver';
import { evaluateCausalGate, findTargetKnownSecrets } from './causalGate';
import { evaluateDomainRules } from './rules';
import { BUILT_IN_SCENARIOS } from './scenarios';
import type { PlannedActionStep } from './types';

function makeIntoxStep(targetActorId: string, intensity = 75, isPersistence = false): PlannedActionStep {
  return {
    id: `step_intox_${targetActorId}`,
    order: 1,
    label: 'بیرون بردن و نوشیدن غیررسمی',
    rawClause: 'ببرش بیرون مستش کن تا حقیقت را بگوید',
    actionType: 'social_approach',
    subTaskKind: 'general',
    leverageChannel: 'social_intoxication',
    targetActorRefs: [targetActorId],
    intensity,
    isPersistenceAttempt: isPersistence,
    desiredGoal: 'کشف حقیقت پرونده',
    estimatedTurns: 1,
  };
}

test('Phase 3 Layer 1: Feasibility rejects off-site NPC, insufficient time, custody lock, and anachronistic tech', () => {
  const session = createSessionFromScenario(BUILT_IN_SCENARIOS[0], 'detective');
  const player = session.actors.find((a) => a.id === 'act_player_detective')!;
  const thomas = session.actors.find((a) => a.id === 'act_director_thomas')!;
  ensureActorDeepProfile(thomas);
  const rel = updateRelationship(session, thomas.id, player.id, { trust: 5 }, 'روابط پایه');

  // 1) Off-site check via registries.keyholders (Thomas Whitaker is off_site initially)
  const offSiteDecision = evaluateCausalGate({
    session,
    actor: player,
    target: thomas,
    step: makeIntoxStep(thomas.id),
    relationship: rel,
    targetKnownSecrets: [],
    priorResistanceAttempts: 0,
  });
  assert.equal(offSiteDecision.feasible, false);
  assert.match(offSiteDecision.feasibilityReason, /خارج از ساختمان/);

  // 2) Remaining time check (< 45 min required for social_intoxication)
  const victor = session.actors.find((a) => a.id === 'act_npc_farhad')!;
  ensureActorDeepProfile(victor);
  const victorRel = updateRelationship(session, victor.id, player.id, {}, 'روابط پایه');
  const lowTimeSession = structuredClone(session);
  lowTimeSession.gameTimeMinutes = lowTimeSession.totalTimeMinutes - 20;
  const lowTimeDecision = evaluateCausalGate({
    session: lowTimeSession,
    actor: player,
    target: victor,
    step: makeIntoxStep(victor.id),
    relationship: victorRel,
    targetKnownSecrets: [],
    priorResistanceAttempts: 0,
  });
  assert.equal(lowTimeDecision.feasible, false);
  assert.match(lowTimeDecision.feasibilityReason, /زمان باقی‌مانده/);

  // 3) Custody / max-security lock blocks social_intoxication
  const lockedSession = structuredClone(session);
  const vLoc = lockedSession.locations.find((l) => l.id === victor.locationId)!;
  vLoc.securityLevel = 5;
  const custodyDecision = evaluateCausalGate({
    session: lockedSession,
    actor: player,
    target: victor,
    step: makeIntoxStep(victor.id),
    relationship: victorRel,
    targetKnownSecrets: [],
    priorResistanceAttempts: 0,
  });
  assert.equal(custodyDecision.feasible, false);
  assert.match(custodyDecision.feasibilityReason, /بازداشت|تحت نظر/);

  // 4) Historical era check (pre-1990 storyYear rejects smartphone/CCTV step)
  const oldSession = structuredClone(session);
  oldSession.storyYear = 1982;
  const eraStep: PlannedActionStep = {
    ...makeIntoxStep(victor.id),
    leverageChannel: 'logical_evidence',
    rawClause: 'پیامک واتساپ و دوربین مداربسته را نشان بده',
    label: 'ارائه پیامک',
  };
  const eraDecision = evaluateCausalGate({
    session: oldSession,
    actor: player,
    target: victor,
    step: eraStep,
    relationship: victorRel,
    targetKnownSecrets: [],
    priorResistanceAttempts: 0,
  });
  assert.equal(eraDecision.feasible, false);
  assert.match(eraDecision.feasibilityReason, /1982/);
});

test('Phase 3 Layer 2: Utility warns on zero-secret NPC and flags confabulation on extreme drunkenness', () => {
  const session = createSessionFromScenario(BUILT_IN_SCENARIOS[0], 'detective');
  const player = session.actors.find((a) => a.id === 'act_player_detective')!;
  const bureaucrat = structuredClone(session.actors.find((a) => a.id === 'act_advisor_sara')!);
  bureaucrat.id = 'act_clueless_clerk';
  bureaucrat.name = 'اولیور گرانت';
  bureaucrat.roleTitle = 'کارمند بایگانی طبقه بالا';
  bureaucrat.deepProfile = {
    ...buildDefaultDeepProfile(bureaucrat),
    archetype: 'anxious_bureaucrat',
    physicalSocial: {
      intoxicationTolerance: 20,
      disinhibitionLeakRate: 85,
      confabulationRisk: 25,
      composure: 30,
      reputationSensitivity: 70,
      socialOpenness: 75,
      habits: [],
      currentCondition: {
        sobriety: 100,
        paranoia: 20,
        patience: 80,
        defiance: 10,
        egoSatisfaction: 40,
      },
    },
  };
  bureaucrat.deepProfile.channelSensitivities.social_intoxication = {
    susceptibility: 65,
    resistanceThreshold: 20,
    backfireRisk: 15,
    distortionBias: 20,
  };
  const friendlyRel = updateRelationship(session, bureaucrat.id, player.id, { trust: 25, suspicion: -15 }, 'دوست قدیمی');

  // Zero secrets -> explicit low utilityScore warning + no fabricated canon intel
  const noSecretDecision = evaluateCausalGate({
    session,
    actor: player,
    target: bureaucrat,
    step: makeIntoxStep(bureaucrat.id, 80),
    relationship: friendlyRel,
    targetKnownSecrets: [],
    priorResistanceAttempts: 0,
  });
  assert.equal(noSecretDecision.feasible, true);
  assert.ok(noSecretDecision.utilityScore <= 25, `Expected low utilityScore, got ${noSecretDecision.utilityScore}`);
  assert.match(noSecretDecision.utilityReason, /اطلاع پنهان ثبت‌شده‌ای ندارد/);
  assert.equal(noSecretDecision.intelYield.canYieldUsefulInfo, false);

  // High confabulationRisk + blackout sobriety -> confabulation & low reliability
  bureaucrat.deepProfile.physicalSocial.confabulationRisk = 78;
  const knownSecrets = findTargetKnownSecrets(session, 'act_npc_farhad', 'fac_bureau');
  assert.ok(knownSecrets.length > 0, 'Scenario must contain discoverable secret owned by Victor');
  const blackoutDecision = evaluateCausalGate({
    session,
    actor: player,
    target: bureaucrat,
    step: makeIntoxStep(bureaucrat.id, 90),
    relationship: friendlyRel,
    targetKnownSecrets: knownSecrets,
    priorResistanceAttempts: 0,
  });
  assert.equal(blackoutDecision.consentOutcome, 'accepted');
  assert.equal(blackoutDecision.intelYield.canYieldUsefulInfo, true);
  assert.equal(blackoutDecision.intelYield.distortionMode, 'confabulation');
  assert.ok(blackoutDecision.intelYield.reliabilityPercent <= 42);
  assert.ok(
    blackoutDecision.aftermathSeeds.some((s) => s.kind === 'hangover_reckoning'),
    'Accepted intoxication should queue hangover_reckoning aftermath seed'
  );
});

test('Phase 3 Layer 3: Differential profile outcome on social_intoxication (anxious vs calculating) and immune_amused thrillseeker', () => {
  const session = createSessionFromScenario(BUILT_IN_SCENARIOS[0], 'detective');
  const player = session.actors.find((a) => a.id === 'act_player_detective')!;
  const secrets = findTargetKnownSecrets(session, 'act_npc_farhad', 'fac_bureau');

  // Profile A: Anxious bureaucrat with trust & low tolerance -> accepts, gets drunk, leaks clue
  const anxious = structuredClone(session.actors.find((a) => a.id === 'act_npc_farhad')!);
  anxious.id = 'act_anxious_test';
  anxious.name = 'هنری کول';
  anxious.personality = { ...anxious.personality, deception: 25, caution: 80, confidence: 38 };
  anxious.deepProfile = undefined;
  const anxiousDp = ensureActorDeepProfile(anxious);
  anxiousDp.physicalSocial.intoxicationTolerance = 25;
  anxiousDp.physicalSocial.disinhibitionLeakRate = 80;
  anxiousDp.physicalSocial.socialOpenness = 68;
  anxiousDp.channelSensitivities.social_intoxication = {
    susceptibility: 55,
    resistanceThreshold: 25,
    backfireRisk: 20,
    distortionBias: 30,
  };
  const relAnx = updateRelationship(session, anxious.id, player.id, { trust: 15, suspicion: -10 }, 'اعتماد نسبی');

  // Profile B: Calculating manipulator (Victor Mercer archetype) -> guarded, resists
  const calc = structuredClone(session.actors.find((a) => a.id === 'act_npc_farhad')!);
  calc.deepProfile = undefined;
  const calcDp = ensureActorDeepProfile(calc);
  const relCalc = updateRelationship(session, calc.id, player.id, { trust: -20, suspicion: 15 }, 'بی‌اعتمادی');

  const resAnxious = evaluateCausalGate({
    session,
    actor: player,
    target: anxious,
    step: makeIntoxStep(anxious.id, 75),
    relationship: relAnx,
    targetKnownSecrets: secrets,
    priorResistanceAttempts: 0,
  });
  const resCalc = evaluateCausalGate({
    session,
    actor: player,
    target: calc,
    step: makeIntoxStep(calc.id, 75),
    relationship: relCalc,
    targetKnownSecrets: secrets,
    priorResistanceAttempts: 0,
  });

  assert.equal(resAnxious.consentOutcome, 'accepted');
  assert.equal(resCalc.consentOutcome, 'resisted');
  assert.ok(resAnxious.escalationDelta.sobriety < -20);
  assert.equal(resCalc.escalationDelta.sobriety, 0);
  assert.equal(resAnxious.intelYield.canYieldUsefulInfo, true);
  assert.equal(resCalc.intelYield.canYieldUsefulInfo, false);

  // Cold room on predatory_thrillseeker via full resolveAction: immune_amused, stress doesn't rise, ego rises
  const killer = structuredClone(session.actors.find((a) => a.id === 'act_npc_farhad')!);
  killer.id = 'act_serial_killer';
  killer.name = 'دکستر بلیک';
  killer.roleTitle = 'قاتل سریالی تحت بازجویی';
  killer.locationId = 'loc_hall';
  killer.stress = 42;
  killer.personality.deception = 95;
  killer.personality.confidence = 92;
  killer.personality.riskTolerance = 88;
  killer.personality.caution = 30;
  killer.deepProfile = undefined;
  const kDp = ensureActorDeepProfile(killer);
  assert.equal(kDp.archetype, 'predatory_thrillseeker');
  const egoBefore = kDp.physicalSocial.currentCondition.egoSatisfaction;
  session.actors.push(killer);

  const coldRes = resolveAction(session, {
    rawCommand: 'دکستر بلیک را در اتاق سرد و تاریک تحت فشار روانی بگذارید',
  });
  const updatedKiller = coldRes.session.actors.find((a) => a.id === 'act_serial_killer')!;
  assert.ok(updatedKiller.stress <= 42, 'Serial killer stress must not rise under cold-room pressure');
  assert.ok(
    (updatedKiller.deepProfile?.physicalSocial.currentCondition.egoSatisfaction ?? 0) > egoBefore
  );
  const lastStmt = updatedKiller.statements?.[updatedKiller.statements.length - 1];
  assert.equal(lastStmt?.distortionMode, 'deliberate_mislead');
  assert.ok((lastStmt?.reliabilityPercent ?? 100) <= 25);
  assert.ok(
    coldRes.session.pendingAftermathSeeds?.some(
      (s) => s.targetActorId === 'act_serial_killer' && s.kind === 'retaliation_plan'
    )
  );
});

test('Phase 3 Layer 4: Multi-turn persistence loop escalates patience drop, anger, walked_out, and complaint seed', () => {
  const session = createSessionFromScenario(BUILT_IN_SCENARIOS[0], 'detective');
  const victorBefore = session.actors.find((a) => a.id === 'act_npc_farhad')!;
  ensureActorDeepProfile(victorBefore);
  const patienceBefore = victorBefore.deepProfile!.physicalSocial.currentCondition.patience;

  // Turn 1: Invite calculating Victor Mercer out to drink -> resists (resisted, 45%)
  const t1 = resolveAction(session, {
    rawCommand: 'ویکتور مرسر را ببر بیرون مستش کن تا حقیقت را بگوید',
  });
  const vAfterT1 = t1.session.actors.find((a) => a.id === 'act_npc_farhad')!;
  assert.equal(vAfterT1.deepProfile?.resistanceState.social_intoxication?.attempts, 1);
  assert.equal(vAfterT1.deepProfile?.resistanceState.social_intoxication?.lastOutcome, 'refused');
  const intoxDirT1 = (t1.session.directives ?? []).find(
    (d) => d.targetActorId === 'act_npc_farhad' && d.lastUpdateKind === 'resisted'
  );
  assert.ok(intoxDirT1, 'Expected resisted directive on Turn 1');
  assert.equal(intoxDirT1.progressPercent, 45);

  // Turn 2: Persist on the resisted channel -> calculating manipulator walks out & escalates anger/patience/complaint
  const t2 = resolveAction(t1.session, {
    rawCommand: 'پافشاری می‌کنم و دوباره از ویکتور مرسر می‌خواهم با هم بیرون برویم و مشروب بخوریم',
  });
  const vAfterT2 = t2.session.actors.find((a) => a.id === 'act_npc_farhad')!;
  const relAfterT2 = t2.session.relationships.find(
    (r) => r.fromId === 'act_npc_farhad' && r.toId === 'act_player_detective'
  )!;
  assert.equal(vAfterT2.deepProfile?.resistanceState.social_intoxication?.attempts, 2);
  assert.equal(vAfterT2.deepProfile?.resistanceState.social_intoxication?.lastOutcome, 'walked_out');
  assert.equal(vAfterT2.mood, 'ANGRY');
  assert.ok(
    vAfterT2.deepProfile!.physicalSocial.currentCondition.patience < patienceBefore - 20,
    'Patience should drop steeply after persistence escalation'
  );
  assert.ok(relAfterT2.anger >= 20);
  const updatedDirT2 = (t2.session.directives ?? []).find((d) => d.id === intoxDirT1.id)!;
  assert.equal(updatedDirT2.status, 'BLOCKED');
  assert.equal(updatedDirT2.lastUpdateKind, 'backfired');
  assert.ok(
    t2.session.pendingAftermathSeeds?.some(
      (s) => s.targetActorId === 'act_npc_farhad' && s.kind === 'complaint_escalation'
    ),
    'Expected complaint_escalation aftermath seed when resistant subject walks out'
  );

  // Contrast: anxious bureaucrat under persistence breaks reluctantly with low-reliability disclosure
  const anxiousSession = createSessionFromScenario(BUILT_IN_SCENARIOS[0], 'detective');
  const player = anxiousSession.actors.find((a) => a.id === 'act_player_detective')!;
  const clerk = structuredClone(anxiousSession.actors.find((a) => a.id === 'act_npc_farhad')!);
  clerk.id = 'act_clerk_persist';
  clerk.name = 'دانیل کلارک';
  clerk.roleTitle = 'مسئول دفتر بایگانی';
  clerk.personality = { ...clerk.personality, deception: 20, caution: 80, confidence: 40, loyalty: 45 };
  clerk.deepProfile = {
    ...buildDefaultDeepProfile(clerk),
    archetype: 'anxious_bureaucrat',
  };
  clerk.deepProfile.channelSensitivities.social_intoxication = {
    susceptibility: 40,
    resistanceThreshold: 35,
    backfireRisk: 25,
    distortionBias: 35,
  };
  clerk.deepProfile.physicalSocial.socialOpenness = 58;
  clerk.deepProfile.physicalSocial.composure = 32;
  clerk.deepProfile.resistanceState.social_intoxication = {
    attempts: 1,
    lastTurn: 1,
    lastOutcome: 'refused',
  };
  const clerkRel = updateRelationship(anxiousSession, clerk.id, player.id, { trust: 10 }, 'آشنایی قبلی');
  const secrets = findTargetKnownSecrets(anxiousSession, 'act_npc_farhad', 'fac_bureau');
  const coerceDecision = evaluateCausalGate({
    session: anxiousSession,
    actor: player,
    target: clerk,
    step: makeIntoxStep(clerk.id, 80, true),
    relationship: clerkRel,
    targetKnownSecrets: secrets,
    priorResistanceAttempts: 1,
  });
  assert.equal(coerceDecision.consentOutcome, 'accepted');
  assert.ok(coerceDecision.escalationDelta.trust < 0);
  assert.ok(coerceDecision.escalationDelta.stress > 0);
});

test('Phase 3 Layer 5: Low-reliability statements increase ACCUSE risk in rules.ts and penalize credibility in resolveAction', () => {
  const session = createSessionFromScenario(BUILT_IN_SCENARIOS[0], 'detective');
  const player = session.actors.find((a) => a.id === 'act_player_detective')!;
  const victor = session.actors.find((a) => a.id === 'act_npc_farhad')!;

  const baselineRules = evaluateDomainRules(
    session,
    player,
    'ACCUSE',
    'ویکتور مرسر را به سرقت اسناد متهم می‌کنم'
  );

  // Inject a low-reliability intoxicated statement (reliability 32%, confabulation) without real forensic evidence
  victor.statements = [
    {
      turn: 1,
      text: 'در حالت مستی اعتراف کرد مدارک را جابه‌جا کرده است.',
      mood: 'CONFUSED',
      tone: 'neutral',
      reliabilityPercent: 32,
      distortionMode: 'confabulation',
    },
  ];

  const riskyRules = evaluateDomainRules(
    session,
    player,
    'ACCUSE',
    'ویکتور مرسر را به سرقت اسناد متهم می‌کنم'
  );
  const invCheck = riskyRules.ruleChecks.find((c) => c.pack === 'investigation')!;
  assert.equal(invCheck.status, 'warn');
  assert.match(invCheck.detail, /۳۲%|32%/);
  assert.ok(riskyRules.riskScore > baselineRules.riskScore);

  const socialBefore = session.resources.find(
    (r) => r.ownerId === 'fac_bureau' && r.category === 'social_political'
  )!.currentAmount;
  const accuseRes = resolveAction(session, {
    rawCommand: 'ویکتور مرسر را به سرقت اسناد متهم می‌کنم',
  });
  const socialAfter = accuseRes.session.resources.find(
    (r) => r.ownerId === 'fac_bureau' && r.category === 'social_political'
  )!.currentAmount;
  assert.equal(socialBefore - socialAfter, 12, 'Low-reliability accusation without 2 evidences should deduct 12 social credibility');
  assert.match(accuseRes.event.narrativeText, /کم‌اعتبار|۳۲|32/);
});
