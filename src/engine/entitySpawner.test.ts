import test from 'node:test';
import assert from 'node:assert/strict';
import { createSessionFromScenario, resolveAction } from './actionResolver';
import { buildDefaultDeepProfile } from './actors';
import {
  generateSpecialistReport,
  inferSpecialistDomain,
  spawnOrReuseSpecialist,
} from './entitySpawner';
import { getVisibleActorsForPlayer } from './knowledge';
import { BUILT_IN_SCENARIOS } from './scenarios';
import { parseImportedSessionJson } from './storage';

test('Phase 5: spawning a criminal psychologist creates a real ActorState, deducts budget, reveals traits, and queues followup', () => {
  const session = createSessionFromScenario(BUILT_IN_SCENARIOS[0], 'detective');
  const budgetBefore = session.resources.find(
    (r) => r.ownerId === session.activeFactionId && r.category === 'financial'
  )!.currentAmount;
  const actorCountBefore = session.actors.length;

  const t1 = resolveAction(session, {
    rawCommand: 'یک روانشناس جنایی بیاور تا ویکتور مرسر را بررسی کند',
  });

  assert.ok(
    t1.session.actors.length === actorCountBefore + 1,
    `Expected exactly 1 new specialist actor (before=${actorCountBefore}, after=${t1.session.actors.length})`
  );

  const spec = t1.session.actors.find(
    (a) => a.isDynamicallySpawned && a.expertise?.domain === 'criminal_psychology'
  );
  assert.ok(spec, 'Expected dynamically spawned criminal_psychology specialist');
  assert.equal(spec.discoveredByPlayer, true);
  assert.equal(spec.discoveredAtTurn, t1.session.turn);
  assert.ok(spec.deepProfile, 'Spawned specialist must have full deepProfile');
  assert.equal(spec.deepProfile.archetype, 'honest_dutybound');
  assert.equal(spec.deepProfile.communicationStyle, 'formal');
  assert.ok(spec.deepProfile.physicalSocial.composure >= 78);
  assert.ok(spec.expertise!.skillLevel >= 62 && spec.expertise!.skillLevel <= 92);
  assert.ok(
    !/[A-Za-z]/.test(spec.name),
    `Expected Persian-script English name for specialist, got "${spec.name}"`
  );

  // Check uniqueness against existing names
  const sameNames = t1.session.actors.filter((a) => a.name === spec.name);
  assert.equal(sameNames.length, 1);

  // Real budget deduction
  const budgetAfter = t1.session.resources.find(
    (r) => r.ownerId === t1.session.activeFactionId && r.category === 'financial'
  )!.currentAmount;
  assert.equal(budgetAfter, budgetBefore - 12);

  // Immediately visible in roster
  assert.ok(
    getVisibleActorsForPlayer(t1.session).some((a) => a.id === spec.id),
    'Spawned specialist must be visible in getVisibleActorsForPlayer immediately'
  );

  // Reveals Victor Mercer deepProfile traits
  const vic = t1.session.actors.find((a) => a.id === 'act_npc_farhad')!;
  assert.ok(vic.deepProfile?.revealedTraitsForPlayer.includes('archetype'));

  // Followup queued for next turn
  const followup = (t1.session.pendingAftermaths ?? []).find(
    (a) => a.kind === 'specialist_followup' && !a.resolved
  );
  assert.ok(followup, 'Expected unresolved specialist_followup in pendingAftermaths');
  assert.equal(followup.specialistActorId, spec.id);
  assert.equal(followup.subjectActorId, 'act_npc_farhad');
});

test('Phase 5: repeating same domain reuses specialist without cloning; requesting locksmith spawns a distinct second specialist', () => {
  const session = createSessionFromScenario(BUILT_IN_SCENARIOS[0], 'detective');

  const t1 = resolveAction(session, {
    rawCommand: 'یک روانشناس جنایی بیاور تا ویکتور مرسر را بررسی کند',
  });
  const countAfterPsych = t1.session.actors.length;
  const budgetAfterPsych = t1.session.resources.find(
    (r) => r.ownerId === t1.session.activeFactionId && r.category === 'financial'
  )!.currentAmount;

  // Repeat psychologist request -> should reuse, not duplicate or re-charge fee
  const t2 = resolveAction(t1.session, {
    rawCommand: 'دوباره از روانشناس بخواه سم میلر را بررسی کند',
  });
  const psychActors = t2.session.actors.filter(
    (a) => a.isDynamicallySpawned && a.expertise?.domain === 'criminal_psychology'
  );
  assert.equal(psychActors.length, 1, 'Same-domain specialist must be reused, not cloned');
  assert.equal(t2.session.actors.length, countAfterPsych);
  const budgetAfterReuse = t2.session.resources.find(
    (r) => r.ownerId === t2.session.activeFactionId && r.category === 'financial'
  )!.currentAmount;
  assert.equal(budgetAfterReuse, budgetAfterPsych, 'Reusing active specialist must not double-charge fee');

  // Call a locksmith -> should spawn a second distinct specialist
  const t3 = resolveAction(t2.session, {
    rawCommand: 'یک قفل‌ساز قدیمی خبر کن تا مهر و قفل گاوصندوق را بررسی کند',
  });
  const locksmith = t3.session.actors.find(
    (a) => a.isDynamicallySpawned && a.expertise?.domain === 'locksmith_forensics'
  );
  assert.ok(locksmith, 'Expected dynamically spawned locksmith_forensics specialist');
  assert.notEqual(locksmith.name, psychActors[0].name);
  assert.equal(t3.session.actors.length, countAfterPsych + 1);
  assert.equal(inferSpecialistDomain('با ساقی بار صحبت کن'), 'street_informant');
});

test('Phase 5: specialist_followup delivers report next turn with specialist_report marker and models skillLevel fallibility', () => {
  const session = createSessionFromScenario(BUILT_IN_SCENARIOS[0], 'detective');
  const t1 = resolveAction(session, {
    rawCommand: 'یک روانشناس جنایی بیاور تا ویکتور مرسر را بررسی کند',
  });
  const spec = t1.session.actors.find((a) => a.expertise?.domain === 'criminal_psychology')!;

  const t2 = resolveAction(t1.session, {
    rawCommand: 'وضعیت تیم و گزارش صحنه را خلاصه کن',
  });
  const followupEvent = t2.session.eventLog.find(
    (ev) => ev.eventType === 'AFTERMATH_EVENT' && ev.aiProviderUsed === 'specialist_report'
  );
  assert.ok(followupEvent, 'Expected AFTERMATH_EVENT with aiProviderUsed === specialist_report');
  assert.equal(followupEvent.actorId, spec.id);
  assert.ok(
    followupEvent.narrativeText.includes(spec.name),
    'Follow-up narrative must come from the exact spawned specialist'
  );

  // Skill-level fallibility test on a predatory_thrillseeker target
  const s2 = createSessionFromScenario(BUILT_IN_SCENARIOS[0], 'detective');
  const origin = s2.actors.find((a) => a.id === s2.activeActorId)!;
  const faction = s2.factions.find((f) => f.id === s2.activeFactionId)!;

  const killer = structuredClone(s2.actors.find((a) => a.id === 'act_npc_farhad')!);
  killer.id = 'act_killer_spec';
  killer.name = 'دکستر بلیک';
  killer.roleTitle = 'قاتل سریالی تحت بازجویی';
  killer.personality.deception = 92;
  killer.personality.confidence = 90;
  killer.personality.riskTolerance = 85;
  killer.personality.caution = 25;
  killer.deepProfile = buildDefaultDeepProfile(killer);
  killer.deepProfile.archetype = 'predatory_thrillseeker';
  killer.deepProfile.revealedTraitsForPlayer = [];
  s2.actors.push(killer);

  const juniorSpawn = spawnOrReuseSpecialist(s2, origin, faction, {
    domain: 'criminal_psychology',
    overrideSkillLevel: 52,
    forceNew: true,
  });
  assert.ok(juniorSpawn.ok && juniorSpawn.specialist);
  const juniorReport = generateSpecialistReport(s2, juniorSpawn.specialist, killer);
  assert.equal(juniorReport.isFallibleMiss, true, 'Low-skill psychologist (<65) should miss predatory thrillseeker');
  assert.ok(!killer.deepProfile.revealedTraitsForPlayer.includes('archetype'));

  const seniorSpawn = spawnOrReuseSpecialist(s2, origin, faction, {
    domain: 'criminal_psychology',
    overrideSkillLevel: 88,
    forceNew: true,
  });
  assert.ok(seniorSpawn.ok && seniorSpawn.specialist);
  const seniorReport = generateSpecialistReport(s2, seniorSpawn.specialist, killer);
  assert.equal(seniorReport.isFallibleMiss, false, 'High-skill psychologist (>=75) must detect predatory thrillseeker');
  assert.ok(killer.deepProfile.revealedTraitsForPlayer.includes('archetype'));
});

test('Phase 5: temporal_era blocks digital_logs specialist in 1982 scenario without spawning or charging, while allowing period-valid specialists', () => {
  const scenario1982 = BUILT_IN_SCENARIOS.find((s) => s.storyYear === 1982)!;
  assert.ok(scenario1982, 'Expected built-in 1982 scenario (silent_manor)');
  const session = createSessionFromScenario(scenario1982, 'detective');
  const origin = session.actors.find((a) => a.id === session.activeActorId)!;
  const faction = session.factions.find((f) => f.id === session.activeFactionId)!;
  const actorCountBefore = session.actors.length;
  const budgetBefore = session.resources.find(
    (r) => r.ownerId === faction.id && r.category === 'financial'
  )?.currentAmount;

  const blocked = spawnOrReuseSpecialist(session, origin, faction, {
    domain: 'digital_logs',
    rawText: 'یک متخصص لاگ دیجیتال و هکر برای بررسی دوربین مداربسته بیاور',
  });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.rulePack, 'temporal_era');
  assert.equal(session.actors.length, actorCountBefore);
  assert.equal(
    session.resources.find((r) => r.ownerId === faction.id && r.category === 'financial')?.currentAmount,
    budgetBefore
  );

  // Period-appropriate locksmith works cleanly in 1982
  const allowed = spawnOrReuseSpecialist(session, origin, faction, {
    domain: 'locksmith_forensics',
    rawText: 'یک قفل‌ساز قدیمی خبر کن',
  });
  assert.equal(allowed.ok, true);
  assert.equal(allowed.reused, false);
  assert.ok(allowed.specialist);
  assert.equal(session.actors.length, actorCountBefore + 1);
});

test('Phase 5: legacy saves without isDynamicallySpawned/expertise hydrate safely', () => {
  const session = createSessionFromScenario(BUILT_IN_SCENARIOS[0], 'detective');
  for (const act of session.actors) {
    delete act.isDynamicallySpawned;
    delete act.expertise;
  }
  const imported = parseImportedSessionJson(JSON.stringify(session));
  assert.equal(imported.ok, true);
  assert.ok(imported.session);
  assert.ok(getVisibleActorsForPlayer(imported.session).length > 0);
});
