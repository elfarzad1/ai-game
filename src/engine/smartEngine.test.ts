import test from 'node:test';
import assert from 'node:assert/strict';
import { createSessionFromScenario, resolveAction } from './actionResolver';
import {
  DND_CHARACTER_CREATION_CONFIG,
  buildPlayerCharacterProfile,
  createDefaultCharacterSelection,
} from './characterCreation';
import {
  auditNarrationWithCritic,
  extractSessionForbiddenSpoilers,
} from './consistencyCritic';
import { evaluateAndApplyPacingDirector } from './pacingDirector';
import { BUILT_IN_SCENARIOS } from './scenarios';
import { runControlledSocialPropagation } from './socialPropagation';
import { runScenarioSimulation } from './validator';

test('Phase D: Adaptive Pacing Director detects collapsed witnesses & blocked rooms, opens zero-spoiler alternate paths, and respects cooldown', () => {
  const murder = BUILT_IN_SCENARIOS.find((s) => s.id === 'ravenwood_murder')!;
  const session = createSessionFromScenario(murder, 'detective');

  // Collapse Clara's trust to 0 and lock a secondary room that still has real evidence
  let claraRel = session.relationships.find(
    (r) => r.fromId === 'act_rw_clara' && r.toId === session.activeActorId
  );
  if (!claraRel) {
    claraRel = {
      fromId: 'act_rw_clara',
      toId: session.activeActorId,
      trust: 0,
      suspicion: 95,
      loyalty: 0,
      respect: 10,
      fear: 20,
      anger: 80,
      affinity: 0,
      resentment: 85,
      historyNotes: ['قطع کامل همکاری'],
    };
    session.relationships.push(claraRel);
  } else {
    claraRel.trust = 0;
    claraRel.suspicion = 95;
  }
  const lockedLoc = session.locations.find((l) =>
    session.evidence.some((e) => e.locationId === l.id && e.kind !== 'false_lead')
  );
  if (lockedLoc) {
    lockedLoc.accessible = false;
  }

  // Turn 1: fruitless stall turn without progress
  session.turn = 1;
  session.failedActionStreak = 2;
  const r1 = evaluateAndApplyPacingDirector(session, session.activeFactionId);
  assert.equal(r1.intervened, true, 'Pacing Director should intervene when witness collapsed + failed streak');
  assert.ok(r1.openedPath, 'Pacing Director must record an opened alternate path');
  assert.ok(r1.emittedEvent, 'Pacing Director should emit a subtle HINT event');
  assert.equal(r1.pacingState.interventionCount, 1);

  // Verify the emitted hint contains ZERO forbidden Canon spoilers
  const spoilers = extractSessionForbiddenSpoilers(
    session,
    session.activeFactionId,
    session.activeActorId
  );
  for (const term of spoilers) {
    assert.equal(
      r1.emittedEvent!.narrativeText.includes(term),
      false,
      `Pacing Director hint leaked forbidden term "${term}": ${r1.emittedEvent!.narrativeText}`
    );
  }

  // Turn 2 (within 3-turn cooldown): must NOT intervene again
  session.turn = 2;
  const r2 = evaluateAndApplyPacingDirector(session, session.activeFactionId);
  assert.equal(r2.intervened, false, 'Pacing Director must respect 3-turn cooldown');
  assert.equal(r2.pacingState.interventionCount, 1);
});

test('Smart Engine V2 End-to-End Matrix across all 4 built-in scenarios (zero-dice probability + critic + zero-spoiler gossip + pacing)', () => {
  const expectedIds = ['case_archive_7', 'silent_manor', 'ravenwood_murder', 'dragonspire_dnd'];

  for (const scId of expectedIds) {
    const scenario = BUILT_IN_SCENARIOS.find((s) => s.id === scId);
    assert.ok(scenario, `Scenario ${scId} must exist`);

    let customProfile;
    if (scId === 'dragonspire_dnd') {
      const sel = createDefaultCharacterSelection(DND_CHARACTER_CREATION_CONFIG);
      sel.customName = 'لیا';
      sel.raceId = 'elf';
      sel.classId = 'bard';
      sel.baseStats = { STR: 8, DEX: 14, CON: 12, INT: 13, WIS: 12, CHA: 15 };
      customProfile = buildPlayerCharacterProfile(DND_CHARACTER_CREATION_CONFIG, sel);
    }

    const session = createSessionFromScenario(
      scenario,
      scenario.defaultTone,
      customProfile
    );

    // Phase A: Run a turn & verify deterministic zero-dice ProbabilityAssessment
    const turn1 = resolveAction(session, {
      rawCommand: 'بررسی دقیق محیط اطراف و گفت‌وگو برای درک وضعیت صحنه',
    });
    assert.ok(turn1.event.probability, `${scId}: GameEvent must attach probability`);
    assert.ok(
      turn1.event.probability.score >= 5 && turn1.event.probability.score <= 95,
      `${scId}: Probability score out of range`
    );
    assert.ok(
      turn1.event.probability.factors.length > 0,
      `${scId}: Probability factors must explain the calculation`
    );

    // Phase B: Consistency Critic guards historical era & locked secret/culprit
    const eraAudit = auditNarrationWithCritic(
      'نگهبان لاگ دوربین مداربسته و موبایل را بررسی کرد.',
      turn1.session,
      turn1.session.activeActorId,
      turn1.session.activeFactionId,
      'متن جایگزین امن'
    );
    if (scenario.storyYear < 1990) {
      assert.equal(eraAudit.ok, false, `${scId} (${scenario.storyYear}): Should block modern tech anachronism`);
      assert.ok(eraAudit.violations.some((v) => v.code === 'TEMPORAL_ERA_VIOLATION'));
    } else {
      assert.equal(
        eraAudit.violations.some((v) => v.code === 'TEMPORAL_ERA_VIOLATION'),
        false,
        `${scId} (${scenario.storyYear}): Modern era should permit modern tech terms`
      );
    }

    const lockedSecret = turn1.session.knowledge.find(
      (k) =>
        k.type === 'SECRET' &&
        k.title.trim().length >= 10 &&
        !k.discoveredBy.includes(turn1.session.activeFactionId)
    );
    if (lockedSecret) {
      const spoilerAudit = auditNarrationWithCritic(
        `به‌صورت قطعی مشخص شد: ${lockedSecret.title}`,
        turn1.session,
        turn1.session.activeActorId,
        turn1.session.activeFactionId,
        'جزئیات کافی برای نتیجه‌گیری قطعی وجود ندارد.'
      );
      assert.equal(spoilerAudit.ok, false, `${scId}: Critic must catch leaked locked secret`);
    }

    // Phase C: Gossip preserves SECRET isolation
    const secretIds = turn1.session.knowledge
      .filter((k) => k.type === 'SECRET' || Boolean(k.linkedCanonTruthId))
      .map((k) => k.id);
    const beforeCounts = new Map(
      secretIds.map((id) => [id, turn1.session.knowledge.find((k) => k.id === id)!.discoveredBy.length])
    );
    const socialRes = runControlledSocialPropagation(turn1.session, turn1.session.activeActorId);
    assert.ok(socialRes.gossipEvents.length <= 1, `${scId}: At most 1 gossip per turn`);
    for (const id of secretIds) {
      const afterLen = turn1.session.knowledge.find((k) => k.id === id)!.discoveredBy.length;
      assert.equal(afterLen, beforeCounts.get(id), `${scId}: SECRET ${id} leaked via gossip`);
    }

    // Phase D: Pacing state initializes cleanly without errors
    const pacingCheck = evaluateAndApplyPacingDirector(
      turn1.session,
      turn1.session.activeFactionId,
      turn1.event,
      turn1.triggeredEvents
    );
    assert.ok(pacingCheck.pacingState, `${scId}: pacingState should initialize cleanly`);
  }
});

test('Phase D: Existing scenarios remain 3-bot solvable with full Smart Engine V2 (Phases A–D) active', () => {
  for (const scId of ['ravenwood_murder', 'dragonspire_dnd']) {
    const scenario = BUILT_IN_SCENARIOS.find((s) => s.id === scId)!;
    const report = runScenarioSimulation(scenario);
    assert.equal(report.solvable, true, `${scId} must remain solvable with Smart Engine V2`);
  }
});

test('Audit Regression: Phases A–D fixes (server ZWNJ critic, off_site guard, room regex safety, probability outcome downgrade, weak pacing trace, genreLabel)', async () => {
  const { applyServerNarrationCritic } = await import('../server/aiCore');

  // 1) All 4 built-in scenarios define explicit Persian genreLabel
  for (const sc of BUILT_IN_SCENARIOS) {
    assert.ok(sc.genreLabel && sc.genreLabel.trim().length >= 3, `${sc.id} must define genreLabel`);
  }

  // 2) Server critic normalizes ZWNJ & Arabic variants
  const serverLeak = applyServerNarrationCritic(
    'دقيقاً درباره کلید‌یدکی صحبت شد.',
    { storyYear: 2026, forbiddenTerms: ['کلید یدکی'] },
    false
  );
  assert.equal(serverLeak.filtered, true, 'Server critic must catch ZWNJ-normalized forbidden terms');

  // 3) Consistency Critic handles regex metacharacters in custom room names and blocks off_site actors
  const case7 = BUILT_IN_SCENARIOS.find((s) => s.id === 'case_archive_7')!;
  const s = createSessionFromScenario(case7, 'detective');
  s.locations.push({
    ...s.locations[0],
    id: 'loc_regex_test',
    name: 'اتاق (ویژه) بایگانی شمالی',
  });
  assert.doesNotThrow(() =>
    auditNarrationWithCritic(
      'همه چیز در وضعیت عادی است.',
      s,
      s.activeActorId,
      s.activeFactionId,
      'متن امن'
    )
  );
  const offSiteAudit = auditNarrationWithCritic(
    'توماس ویتاکر ناگهان وارد اتاق شد و جلوی میز ایستاد.',
    s,
    s.activeActorId,
    s.activeFactionId,
    'بررسی ادامه دارد.'
  );
  assert.equal(offSiteAudit.ok, false, 'Critic must block off_site actor physical presence');
  assert.ok(offSiteAudit.violations.some((v) => v.code === 'OFF_SITE_ACTOR_PRESENCE'));

  // 4) Phase D synthetic pacing trace stays strictly weak (< 55) & populates evidenceUnlockedIds
  const murder = BUILT_IN_SCENARIOS.find((s) => s.id === 'ravenwood_murder')!;
  const ms = createSessionFromScenario(murder, 'detective');
  ms.relationships.push({
    fromId: 'act_rw_clara',
    toId: ms.activeActorId,
    trust: 0,
    suspicion: 95,
    loyalty: 0,
    respect: 10,
    fear: 20,
    anger: 80,
    affinity: 0,
    resentment: 85,
    historyNotes: ['قطع همکاری'],
  });
  ms.turn = 1;
  ms.failedActionStreak = 2;
  const pRes = evaluateAndApplyPacingDirector(ms, ms.activeFactionId);
  assert.equal(pRes.intervened, true);
  const addedTrace = ms.evidence.find((e) => e.id.startsWith('ev_pacing_trace_'));
  if (addedTrace) {
    assert.ok(addedTrace.credibility < 55, 'Pacing trace must stay weak (< 55) to prevent unearned Truth Graph proof');
    assert.ok(pRes.emittedEvent?.evidenceUnlockedIds.includes(addedTrace.id));
  }

  // 5) Phase A probability < 42% downgrades un-evidenced challenged action to PARTIAL
  const exhausted = createSessionFromScenario(murder, 'detective');
  const pActor = exhausted.actors.find((a) => a.id === exhausted.activeActorId)!;
  pActor.fatigue = 90;
  pActor.stress = 90;
  exhausted.relationships.push({
    fromId: 'act_rw_clara',
    toId: pActor.id,
    trust: 5,
    suspicion: 90,
    loyalty: 0,
    respect: 10,
    fear: 0,
    anger: 80,
    affinity: 0,
    resentment: 80,
    historyNotes: ['مقاومت کامل'],
  });
  const lowProbRes = resolveAction(exhausted, {
    rawCommand: 'فریب کلارا مورگان و تلاش برای متقاعدسازی سریع او',
    targetId: 'act_rw_clara',
    intentOverride: 'NEGOTIATE',
  });
  assert.ok((lowProbRes.event.probability?.score ?? 100) < 42, 'Expected low probability (< 42%) under fatigue/stress/distrust');
  if (lowProbRes.event.evidenceUnlockedIds.length === 0 && lowProbRes.event.knowledgeUnlockedIds.length === 0) {
    assert.notEqual(lowProbRes.event.resultStatus, 'SUCCESS', 'Low probability action without new proof should not be clean SUCCESS');
  }
});
