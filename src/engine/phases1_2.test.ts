import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDefaultDeepProfile,
  ensureAllActorDeepProfiles,
  inferArchetypeFromActor,
} from './actors';
import {
  buildRuleBasedActionPlan,
  mergeAiActionPlanWithFallback,
} from './actionPlanner';
import { createSessionFromScenario, resolveAction } from './actionResolver';
import { BUILT_IN_SCENARIOS } from './scenarios';
import { parseImportedSessionJson } from './storage';

test('Phase 1: deep profiles differentiate anxious vs predatory thrillseeker archetypes and handle reverse cold-room pressure', () => {
  const session = createSessionFromScenario(BUILT_IN_SCENARIOS[0], 'detective');
  ensureAllActorDeepProfiles(session);

  // Every actor gets a complete deep profile on session creation
  for (const act of session.actors) {
    assert.ok(act.deepProfile, `Actor ${act.name} should have deepProfile`);
    assert.ok(act.deepProfile.channelSensitivities.psychological_pressure);
    assert.ok(act.deepProfile.physicalSocial.currentCondition);
  }

  // Simulate a predatory thrillseeker / serial-killer profile (e.g. cold room backfires!)
  const killer = structuredClone(session.actors.find((a) => a.id === 'act_npc_farhad')!);
  killer.id = 'act_killer_test';
  killer.name = 'دکستر بلیک';
  killer.roleTitle = 'قاتل سریالی تحت بازجویی';
  killer.personality.deception = 92;
  killer.personality.confidence = 90;
  killer.personality.riskTolerance = 85;
  killer.personality.caution = 30;
  killer.deepProfile = undefined;

  assert.equal(inferArchetypeFromActor(killer), 'predatory_thrillseeker');
  const killerProfile = buildDefaultDeepProfile(killer);
  assert.ok(
    killerProfile.channelSensitivities.psychological_pressure.susceptibility <= -30,
    'Predatory thrillseeker must have negative susceptibility to cold-room pressure'
  );
  assert.ok(killerProfile.physicalSocial.composure >= 85);

  // Anxious bureaucrat profile has positive susceptibility
  const bureaucrat = structuredClone(killer);
  bureaucrat.id = 'act_bureaucrat_test';
  bureaucrat.roleTitle = 'کارمند اداری';
  bureaucrat.personality.deception = 25;
  bureaucrat.personality.confidence = 40;
  bureaucrat.personality.caution = 85;
  bureaucrat.personality.loyalty = 50;
  bureaucrat.personality.riskTolerance = 20;
  assert.equal(inferArchetypeFromActor(bureaucrat), 'anxious_bureaucrat');
  const burProfile = buildDefaultDeepProfile(bureaucrat);
  assert.ok(burProfile.channelSensitivities.psychological_pressure.susceptibility >= 60);

  // Execute cold-room pressure inside resolveAction against predatory thrillseeker
  killer.deepProfile = killerProfile;
  killer.locationId = 'loc_hall';
  killer.stress = 45;
  const egoBefore = killer.deepProfile.physicalSocial.currentCondition.egoSatisfaction;
  session.actors.push(killer);

  const res = resolveAction(session, {
    rawCommand: 'دکستر بلیک را در اتاق سرد و تاریک تحت فشار روانی بگذارید',
  });
  const updatedKiller = res.session.actors.find((a) => a.id === 'act_killer_test')!;
  assert.ok(
    updatedKiller.stress <= 45,
    `Expected cold-room pressure not to raise killer stress (was 45, got ${updatedKiller.stress})`
  );
  assert.ok(
    (updatedKiller.deepProfile?.physicalSocial.currentCondition.egoSatisfaction ?? 0) > egoBefore,
    'Expected egoSatisfaction to increase when cold-room pressure feeds thrillseeker vanity'
  );
  assert.equal(res.session.directives?.[0]?.lastUpdateKind, 'backfired');
  assert.ok(
    updatedKiller.deepProfile?.revealedTraitsForPlayer.includes('sensitivities'),
    'Observing reaction should reveal sensitivities trait'
  );
});

test('Phase 1: loading legacy saves without deepProfile hydrates profiles safely', () => {
  const session = createSessionFromScenario(BUILT_IN_SCENARIOS[0], 'detective');
  // Strip Phase 1 & Phase 2 optional fields to simulate legacy JSON export
  for (const act of session.actors) {
    delete act.deepProfile;
  }
  if (session.directives) {
    for (const d of session.directives) {
      delete (d as Partial<typeof d>).progressPercent;
    }
  }
  const imported = parseImportedSessionJson(JSON.stringify(session));
  assert.equal(imported.ok, true);
  assert.ok(imported.session, 'Legacy JSON session should parse cleanly');
  assert.ok(imported.session.actors.every((a) => Boolean(a.deepProfile?.archetype)));
});

test('Phase 2: semantic planner preserves all clauses of compound & creative commands and tracks 0-100% diff updates', () => {
  const session = createSessionFromScenario(BUILT_IN_SCENARIOS[0], 'detective');

  // 1. Compound + creative command with multiple clauses
  const compoundCmd =
    'بررسی کنید چه دوربین هایی هست، کلیددارها چند نفرن، یک روانشناس بیارید ویکتور مرسر را ارزیابی کند و اگر شد ویکتور مرسر را ببرید بیرون مستش کنید تا حقیقت را بگوید';
  const plan = buildRuleBasedActionPlan(compoundCmd, session, 'act_player_detective');
  assert.ok(plan.steps.length >= 4, `Expected >= 4 atomic steps, got ${plan.steps.length}`);
  assert.ok(
    plan.steps.some((s) => s.leverageChannel === 'social_intoxication'),
    'Expected social_intoxication leverage channel to be captured instead of dropped'
  );
  assert.ok(
    plan.steps.some((s) => s.specialistRole === 'روانشناس جنایی'),
    'Expected psychologist specialist role to be captured'
  );

  // Merge with AI override preserves deterministic coverage
  const merged = mergeAiActionPlanWithFallback(
    compoundCmd,
    {
      steps: [
        {
          order: 1,
          label: 'دعوت غیررسمی',
          rawClause: 'مستش کنید',
          actionType: 'social_approach',
          leverageChannel: 'social_intoxication',
          targetActorRefs: ['act_npc_farhad'],
          intensity: 70,
        },
      ],
    },
    session,
    'act_player_detective'
  );
  assert.equal(merged.source, 'ai_planner');
  assert.ok(merged.steps.length >= 4);

  // Execute Turn 1: multi-part command including room search (2 turns -> 35% -> 70% -> 100%)
  const t1 = resolveAction(session, {
    rawCommand:
      'سریعا جستوجوی محیط رو شروع کنید و بررسی کنید چه دوربین هایی هست و کلیددارها چند نفرن',
  });
  const directivesT1 = t1.session.directives ?? [];
  assert.ok(directivesT1.length >= 3);
  const searchDirT1 = directivesT1.find((d) => d.kind === 'scene_search')!;
  assert.ok(searchDirT1);
  assert.equal(searchDirT1.status, 'IN_PROGRESS');
  assert.equal(searchDirT1.progressPercent, 35);
  assert.equal(searchDirT1.updatedInCurrentTurn, true);

  // Turn 2: advance turn -> scene_search should step 35% -> 70% and previous synchronous items lose updatedInCurrentTurn
  const t2 = resolveAction(t1.session, {
    rawCommand: 'ویکتور مرسر را ببر بیرون مستش کن تا حقیقت را بگوید',
  });
  const directivesT2 = t2.session.directives ?? [];
  const searchDirT2 = directivesT2.find((d) => d.id === searchDirT1.id)!;
  const cameraDirT2 = directivesT2.find((d) => d.kind === 'camera_map')!;
  assert.equal(searchDirT2.progressPercent, 50);
  assert.equal(searchDirT2.lastProgressDelta, 15);
  assert.equal(searchDirT2.updatedInCurrentTurn, true);
  assert.equal(cameraDirT2.updatedInCurrentTurn, false, 'Old completed directives must not stay highlighted on new turns');

  // Turn 3: completes scene_search -> hits 100% with guaranteed non-empty finalResult
  const t3 = resolveAction(t2.session, {
    rawCommand: 'یک روانشناس بیار ویکتور مرسر را بررسی کند',
  });
  const searchDirT3 = (t3.session.directives ?? []).find((d) => d.id === searchDirT1.id)!;
  assert.equal(searchDirT3.status, 'COMPLETED');
  assert.equal(searchDirT3.progressPercent, 100);
  assert.ok(searchDirT3.finalResult && searchDirT3.finalResult.trim().length > 10);
  assert.equal(searchDirT3.updatedInCurrentTurn, true);
  const vic = t3.session.actors.find((a) => a.id === 'act_npc_farhad')!;
  assert.ok(vic.deepProfile?.revealedTraitsForPlayer.includes('archetype'));
});
