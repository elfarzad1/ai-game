import test from 'node:test';
import assert from 'node:assert/strict';
import { createSessionFromScenario, resolveAction } from './actionResolver';
import { BUILT_IN_SCENARIOS } from './scenarios';
import { buildDefaultDeepProfile, ensureActorDeepProfile, updateRelationship } from './actors';
import { enqueueAftermathSeeds, tickPendingAftermaths } from './aftermathEngine';
import { chooseOpponentAction } from './aiOpponent';
import type { KnowledgeRecord } from './types';

test('Phase 4: Hangover reckoning fires on due turn, restores sobriety to 100, and turns NPC trust/memory sour', () => {
  const session = createSessionFromScenario(BUILT_IN_SCENARIOS[0], 'detective');
  const clerk = structuredClone(session.actors.find((a) => a.id === 'act_npc_farhad')!);
  clerk.id = 'act_clerk_hangover';
  clerk.name = 'اولیور گرانت';
  clerk.roleTitle = 'دستیار بایگانی';
  clerk.locationId = 'loc_hall';
  clerk.personality = { ...clerk.personality, deception: 18, caution: 78, loyalty: 40, confidence: 38 };
  clerk.deepProfile = {
    ...buildDefaultDeepProfile(clerk),
    archetype: 'anxious_bureaucrat',
  };
  clerk.deepProfile.channelSensitivities.social_intoxication = {
    susceptibility: 80,
    resistanceThreshold: 20,
    backfireRisk: 15,
    distortionBias: 30,
  };
  clerk.deepProfile.physicalSocial.intoxicationTolerance = 20;
  clerk.deepProfile.physicalSocial.disinhibitionLeakRate = 85;
  clerk.deepProfile.physicalSocial.socialOpenness = 80;
  clerk.deepProfile.physicalSocial.reputationSensitivity = 70;
  session.actors.push(clerk);

  const player = session.actors.find((a) => a.id === 'act_player_detective')!;
  updateRelationship(session, clerk.id, player.id, { trust: 75, suspicion: 15 }, 'سابقه همکاری');

  const secret: KnowledgeRecord = {
    id: 'kn_clerk_secret',
    title: 'رمز پوشه کپی قرارداد',
    content: 'کپی محرمانه در قفسه فرعی نگهداری می‌شود.',
    type: 'SECRET',
    source: 'تحقیقات داخلی',
    reliability: 90,
    ownerIds: [clerk.id],
    allowedRecipients: [clerk.id],
    discoveredBy: [clerk.id],
    isTrue: true,
  };
  session.knowledge.push(secret);

  // Turn 1: Social intoxication succeeds, drops sobriety, queues hangover_reckoning
  const t1 = resolveAction(session, {
    rawCommand: 'اولیور گرانت را ببر بیرون مستش کن تا حقیقت را بگوید',
  });
  const c1 = t1.session.actors.find((a) => a.id === clerk.id)!;
  const rel1 = t1.session.relationships.find((r) => r.fromId === clerk.id && r.toId === player.id)!;
  const sobrietyAfterDrink = c1.deepProfile!.physicalSocial.currentCondition.sobriety;
  assert.ok(sobrietyAfterDrink < 85, `Expected lowered sobriety, got ${sobrietyAfterDrink}`);
  assert.ok(
    (t1.session.pendingAftermaths ?? []).some(
      (a) => a.targetActorId === clerk.id && a.kind === 'hangover_reckoning' && !a.resolved
    ),
    'Expected unresolved hangover_reckoning item in pendingAftermaths'
  );

  // Turn 2: Not due yet (hangover_reckoning triggerAtTurn = 1 + 3 = 4)
  const t2 = resolveAction(t1.session, { rawCommand: 'وضعیت تیم را خلاصه کن' });
  const c2 = t2.session.actors.find((a) => a.id === clerk.id)!;
  assert.equal(c2.deepProfile!.physicalSocial.currentCondition.sobriety, sobrietyAfterDrink);

  // Turn 3 -> Turn 4: Hangover triggers automatically!
  const t3 = resolveAction(t2.session, { rawCommand: 'استراحت و بازیابی آمادگی' });
  const t4 = resolveAction(t3.session, { rawCommand: 'وضعیت پرونده را بررسی کن' });

  const c4 = t4.session.actors.find((a) => a.id === clerk.id)!;
  const rel4 = t4.session.relationships.find((r) => r.fromId === clerk.id && r.toId === player.id)!;
  const aftEvents = t4.session.eventLog.filter((e) => e.eventType === 'AFTERMATH_EVENT');
  assert.ok(aftEvents.some((e) => e.actorId === clerk.id), 'Expected AFTERMATH_EVENT for clerk');
  assert.equal(c4.deepProfile!.physicalSocial.currentCondition.sobriety, 100);
  assert.ok(rel4.trust <= rel1.trust - 12, 'Trust should drop sharply after sobering up');
  assert.ok(rel4.suspicion >= rel1.suspicion + 15, 'Suspicion should rise sharply after sobering up');
  assert.ok(
    (c4.memory ?? []).some((m) => m.summary.includes('مستی')),
    'Target memory should recall being taken advantage of while intoxicated'
  );
});

test('Phase 4: Repeated pressure complaint_escalation deducts social reputation and triggers NPC↔NPC rumor ripple & AI Opponent exploitation', () => {
  const session = createSessionFromScenario(BUILT_IN_SCENARIOS[0], 'detective');
  const repResBefore = session.resources.find(
    (r) => r.ownerId === session.activeFactionId && r.category === 'social_political'
  )!;
  const bystanderBefore = session.actors.find((a) => a.id === 'act_guard_sam')!;
  const player = session.actors.find((a) => a.id === 'act_player_detective')!;
  const bystanderRelBefore = session.relationships.find(
    (r) => r.fromId === bystanderBefore.id && r.toId === player.id
  ) ?? { trust: 50, suspicion: 15 };

  // Turn 1 + Turn 2 persistence -> Victor Mercer walks out & queues complaint_escalation
  const t1 = resolveAction(session, {
    rawCommand: 'ویکتور مرسر را ببر بیرون مستش کن تا حقیقت را بگوید',
  });
  const t2 = resolveAction(t1.session, {
    rawCommand: 'پافشاری می‌کنم و دوباره از ویکتور مرسر می‌خواهم با هم بیرون برویم و مشروب بخوریم',
  });
  assert.ok(
    (t2.session.pendingAftermaths ?? []).some(
      (a) => a.targetActorId === 'act_npc_farhad' && a.kind === 'complaint_escalation' && !a.resolved
    )
  );

  // Turn 3 -> Turn 4: complaint_escalation triggers! (createdAtTurn = 2, triggerAtTurn = 4)
  const t3 = resolveAction(t2.session, { rawCommand: 'استراحت کوتاه و بازیابی آمادگی' });
  const t4 = resolveAction(t3.session, { rawCommand: 'خلاصه وضعیت فعلی تیم را بده' });

  const complaintItem = (t4.session.pendingAftermaths ?? []).find(
    (a) => a.targetActorId === 'act_npc_farhad' && a.kind === 'complaint_escalation'
  );
  assert.equal(complaintItem?.resolved, true);

  const repResAfter = t4.session.resources.find(
    (r) => r.ownerId === session.activeFactionId && r.category === 'social_political'
  )!;
  assert.ok(
    repResAfter.currentAmount < repResBefore.currentAmount,
    `Expected reputation drop from complaint_escalation (${repResAfter.currentAmount} < ${repResBefore.currentAmount})`
  );

  // Bystander NPC ripple check
  const bystanderAfter = t4.session.actors.find((a) => a.id === 'act_guard_sam')!;
  const bystanderRelAfter = t4.session.relationships.find(
    (r) => r.fromId === bystanderAfter.id && r.toId === player.id
  )!;
  assert.ok(
    bystanderRelAfter.trust < bystanderRelBefore.trust &&
      bystanderRelAfter.suspicion > bystanderRelBefore.suspicion,
    'Expected bystander NPC trust/suspicion ripple after complaint escalation'
  );
  assert.ok(
    (bystanderAfter.memory ?? []).some((m) => m.summary.includes('ویکتور مرسر')),
    'Expected bystander memory to reflect incident ripple'
  );

  // Verify AI Opponent reacts strategically to resolved aftermath
  const oppReaction = chooseOpponentAction(t4.session, 'fac_syndicate');
  assert.ok(oppReaction !== null);
  assert.ok(
    oppReaction.intent === 'NEGOTIATE' || oppReaction.intent === 'REQUEST_APPROVAL',
    `Expected opponent to exploit aftermath via NEGOTIATE or REQUEST_APPROVAL, got ${oppReaction.intent}`
  );
});

test('Phase 4: Chapter transition fires overnight aftermath seeds early & delayed_regret_confess unlocks knowledge', () => {
  const session = createSessionFromScenario(BUILT_IN_SCENARIOS[0], 'detective');
  session.turn = 1;
  const witness = session.actors.find((a) => a.id === 'act_hidden_witness')!;
  witness.active = true;
  witness.isHidden = false;
  ensureActorDeepProfile(witness);

  const hiddenSecret: KnowledgeRecord = {
    id: 'kn_maya_regret',
    title: 'کد ورود دستکاری‌شده ساعت ۲۳:۴۰',
    content: 'کارت پشتیبان ویکتور مرسر در ترمینال شرقی ثبت شده است.',
    type: 'SECRET',
    source: 'شاهد شیفت شب',
    reliability: 88,
    ownerIds: [witness.id],
    allowedRecipients: [witness.id],
    discoveredBy: [witness.id],
    isTrue: true,
  };
  session.knowledge.push(hiddenSecret);

  enqueueAftermathSeeds(
    session,
    [
      {
        kind: 'delayed_regret_confess',
        delayMinutes: 40,
        targetActorId: witness.id,
        severity: 48,
        triggerSummary: 'تماس داوطلبانه شاهد پس از آرامش خاطر.',
        effects: { trustDelta: 8, fearDelta: -6 },
      },
      {
        kind: 'hangover_reckoning',
        delayMinutes: 180,
        targetActorId: 'act_npc_farhad',
        severity: 70,
        triggerSummary: 'واکنش صبح روز بعد پس از فصل جدید.',
        effects: { trustDelta: -15, suspicionDelta: 18, sobrietyRestore: 100 },
      },
    ],
    'act_player_detective',
    'ev_test_seed'
  );

  // Advance turn & simulate chapter change from 1 -> 2
  session.turn = 3;
  session.chapter = 2;
  const events = tickPendingAftermaths(session, { previousChapter: 1 });
  assert.equal(events.length, 2, 'Both delayed_regret_confess and chapter-triggered hangover should resolve');
  assert.ok(hiddenSecret.discoveredBy.includes(session.activeFactionId), 'Regret confession must unlock true secret');
  assert.ok(
    (witness.statements ?? []).some((s) => (s.reliabilityPercent ?? 0) >= 80),
    'Voluntary confession statement should carry high reliability'
  );
});
