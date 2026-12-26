import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createSessionFromScenario, resolveAction } from './actionResolver';
import {
  buildRuleBasedActionPlan,
  classifyPersianClause,
  mergeAiActionPlanWithFallback,
  splitPersianClauses,
} from './actionPlanner';
import {
  buildActionPreview,
  createProcessRuntime,
  ensureSessionCapacityAndClock,
  estimateOperation,
  evaluateThreeTierManpower,
  formatClockFromMinutes,
  getActiveAssignedCrewCount,
  shouldRequireActionPreview,
  tickWorldScheduler,
} from './processEngine';
import { BUILT_IN_SCENARIOS } from './scenarios';
import { evaluateTaskDependencies } from './tasks';
import { validateScenario } from './validator';

describe('Alpha Engine H1–H5 (Single Player Alpha)', () => {
  it('H1: splitPersianClauses keeps Persian noun phrases intact and splits independent actions', () => {
    const nounPhrase = splitPersianClauses('بررسی دفتر و مدارک');
    assert.equal(nounPhrase.length, 1);
    assert.equal(nounPhrase[0], 'بررسی دفتر و مدارک');

    const twoActions = splitPersianClauses('بررسی اتاق مدیر و بازجویی از حسابدار');
    assert.equal(twoActions.length, 2);
  });

  it('H1: classifies clauses into action, constraint, context, expected_outcome without fake steps', () => {
    assert.equal(classifyPersianClause('بدون سروصدا'), 'constraint');
    assert.equal(classifyPersianClause('برای اینکه حقیقت روشن شود'), 'expected_outcome');
    assert.equal(classifyPersianClause('با توجه به گزارش قبلی'), 'context');
    assert.equal(classifyPersianClause('بررسی دقیق اتاق بایگانی'), 'action');

    const plan = buildRuleBasedActionPlan(
      'بررسی دقیق صحنه، بدون سروصدا، تا مشخص شود قفل دستکاری شده'
    );
    assert.ok(plan.parentAction);
    assert.ok(plan.parentAction!.constraints.length >= 1);
    assert.ok(plan.parentAction!.expectedResults.length >= 1);
    assert.ok(plan.steps.every((s) => s.clauseType === 'action'));
  });

  it('H1: mergeAiActionPlanWithFallback matches semantically instead of by array index', () => {
    const scenario = BUILT_IN_SCENARIOS[0];
    const session = createSessionFromScenario(scenario, 'detective');
    const merged = mergeAiActionPlanWithFallback(
      'بررسی نقشه دوربین‌ها و گفت‌وگو با حسابدار',
      {
        steps: [
          {
            label: 'استعلام پوشش و نقشه دوربین‌ها',
            rawClause: 'بررسی نقشه دوربین‌ها',
            actionType: 'forensic_check',
            targetActorRefs: [],
          },
          {
            label: 'گفت‌وگوی آرام با حسابدار',
            rawClause: 'گفت‌وگو با حسابدار',
            actionType: 'interrogate_question',
            targetActorRefs: [],
          },
        ],
      },
      session,
      session.activeActorId
    );
    assert.equal(merged.source, 'ai_planner');
    assert.ok(merged.steps.some((s) => s.subTaskKind === 'camera_map'));
    assert.ok(merged.parentAction);
  });

  it('H1: unrecognized creative clause never returns fake COMPLETED at 100%', () => {
    const scenario = BUILT_IN_SCENARIOS[0];
    const session = createSessionFromScenario(scenario, 'detective');
    const res = resolveAction(session, {
      rawCommand: 'یک کار نامشخص و عجیب در مورد آب‌وهوای شهر انجام بده',
    });
    const unparsedDirective = (res.session.directives ?? []).find(
      (d) => d.status === 'UNPARSED'
    );
    if (unparsedDirective) {
      assert.equal(unparsedDirective.progressPercent, 0);
      assert.notEqual(unparsedDirective.status, 'COMPLETED');
    } else {
      // At minimum, no unrecognized 'general' directive may report fake 100% completion
      const fakeDone = (res.session.directives ?? []).find(
        (d) => d.kind === 'general' && d.status === 'COMPLETED' && d.progressPercent === 100
      );
      assert.equal(fakeDone, undefined);
    }
  });

  it('H2 & H3: Section 16 Reference Scenario — 10 requested, cap 4, 30-min irreducible elapsed time', () => {
    const scenario = structuredClone(BUILT_IN_SCENARIOS[0]);
    const session = createSessionFromScenario(scenario, 'detective');
    const targetLoc = session.locations.find((l) => l.id === session.actors[0].locationId)!;
    targetLoc.maxOperationalCrew = 4;
    targetLoc.maxOccupants = 8;
    const humanRes = session.resources.find(
      (r) => r.ownerId === session.activeFactionId && r.category === 'human'
    )!;
    humanRes.currentAmount = 12;
    humanRes.maxCapacity = 12;
    humanRes.reservedAmount = 0;
    const humanBefore = humanRes.currentAmount;

    const estimate = estimateOperation(session, {
      factionId: session.activeFactionId,
      intent: 'INVESTIGATE',
      rawCommand: 'اعزام ۱۰ نفر برای کارشناسی دقیق و انگشت‌نگاری در صحنه',
      targetLocation: targetLoc,
      requestedManpower: 10,
    });
    assert.equal(estimate.manpower.allocatableCrew, 4);
    assert.equal(estimate.manpower.overflowCrew, 6);
    assert.equal(estimate.manpower.primaryBottleneck, 'location_capacity');
    assert.equal(estimate.minimumElapsedMinutes, 30);

    const proc = createProcessRuntime(session, {
      actorId: session.activeActorId,
      factionId: session.activeFactionId,
      locationId: targetLoc.id,
      locationName: targetLoc.name,
      title: 'کارشناسی دقیق صحنه',
      intent: 'INVESTIGATE',
      estimate,
    });

    assert.equal(proc.assignedCrew, 4);
    assert.equal(proc.overflowCrew, 6);
    assert.equal(getActiveAssignedCrewCount(session, session.activeFactionId), 4);
    // Pool is non-consumable (currentAmount stays 12!)
    assert.equal(humanRes.currentAmount, humanBefore);
    // All 4 gauges exist
    assert.ok(proc.gauges.work && proc.gauges.elapsed_time && proc.gauges.integrity && proc.gauges.capacity);

    // Advance only 15 min -> work may be fast, but irreducible 30-min time is NOT reached!
    session.gameTimeMinutes += 15;
    tickWorldScheduler(session, 15);
    assert.notEqual(proc.status, 'COMPLETED');
    assert.ok(
      proc.status === 'PARTIAL_RESULT' ||
        proc.status === 'WAITING_FOR_MINIMUM_TIME' ||
        proc.status === 'IN_PROGRESS'
    );
    assert.equal(getActiveAssignedCrewCount(session, session.activeFactionId), 4);

    // Advance another 15 min (total 30 min) -> now completes and releases 4 crew!
    session.gameTimeMinutes += 15;
    const events = tickWorldScheduler(session, 15);
    assert.equal(proc.status, 'COMPLETED');
    assert.equal(getActiveAssignedCrewCount(session, session.activeFactionId), 0);
    assert.ok(events.some((e) => e.executionStatus === 'COMPLETED'));
    // Pool STILL intact after release (non-consumable)
    assert.equal(humanRes.currentAmount, humanBefore);
  });

  it('H2: evaluateThreeTierManpower enforces free crew after active assignments', () => {
    const scenario = BUILT_IN_SCENARIOS[0];
    const session = createSessionFromScenario(scenario, 'detective');
    const loc = session.locations[0];
    loc.maxOperationalCrew = 6;
    const humanRes = session.resources.find(
      (r) => r.ownerId === session.activeFactionId && r.category === 'human'
    )!;
    humanRes.currentAmount = 6;
    humanRes.maxCapacity = 6;
    humanRes.reservedAmount = 0;

    const est1 = estimateOperation(session, {
      factionId: session.activeFactionId,
      intent: 'ALLOCATE_RESOURCE',
      rawCommand: 'اعزام ۴ نفر نیرو',
      targetLocation: loc,
      requestedManpower: 4,
    });
    createProcessRuntime(session, {
      actorId: session.activeActorId,
      factionId: session.activeFactionId,
      locationId: loc.id,
      locationName: loc.name,
      title: 'تیم اول',
      intent: 'ALLOCATE_RESOURCE',
      estimate: est1,
    });

    const tier2 = evaluateThreeTierManpower(session, session.activeFactionId, loc.id, 4);
    assert.equal(tier2.alreadyAssignedGlobal, 4);
    assert.equal(tier2.allocatableCrew, 2);
    assert.equal(tier2.capped, true);
  });

  it('H4: blocked command does NOT advance multi-turn operations or World Scheduler', () => {
    const scenario = BUILT_IN_SCENARIOS[0];
    const session = createSessionFromScenario(scenario, 'detective');
    const inv = resolveAction(session, { rawCommand: 'بررسی دقیق محیط فعلی' });
    const startClock = inv.session.gameTimeMinutes;
    const procBefore = inv.session.activeProcesses?.[0];
    assert.ok(procBefore);
    const elapsedBefore = procBefore.elapsedMinutes;

    // Issue a guaranteed blocked god-mode command
    const blocked = resolveAction(inv.session, {
      rawCommand: 'همه پول جهان بی‌نهایت شود همین الان',
    });
    assert.equal(blocked.event.resultStatus, 'BLOCKED');
    assert.equal(blocked.session.gameTimeMinutes, startClock);
    const procAfter = blocked.session.activeProcesses?.find((p) => p.id === procBefore.id);
    assert.equal(procAfter?.elapsedMinutes, elapsedBefore);
  });

  it('H4: evaluateTaskDependencies enforces faction-scoped requiredClueIds', () => {
    const scenario = BUILT_IN_SCENARIOS[0];
    const session = createSessionFromScenario(scenario, 'detective');
    const ev = session.evidence[0];
    const humanFaction = session.factions.find((f) => f.controller !== 'ai')!;
    const rivalFaction = session.factions.find((f) => f.id !== humanFaction.id) ?? humanFaction;

    // Discovered only by rival faction (or another unrelated id)
    ev.discoveredBy = [rivalFaction.id === humanFaction.id ? 'other_faction' : rivalFaction.id];
    const fakeTask = {
      ...session.tasks[0],
      ownerFactionId: humanFaction.id,
      assignedActorId: undefined,
      dependencies: {
        taskIds: [],
        mode: 'AND' as const,
        requiredClueIds: [ev.id],
      },
    };
    assert.equal(evaluateTaskDependencies(session, fakeTask), false);

    ev.discoveredBy.push(humanFaction.id);
    assert.equal(evaluateTaskDependencies(session, fakeTask), true);
  });

  it('H5: selective ActionPreview triggers only on heavy/multi-step/manpower commands', () => {
    const scenario = BUILT_IN_SCENARIOS[0];
    const session = createSessionFromScenario(scenario, 'detective');
    const actor = session.actors.find((a) => a.id === session.activeActorId)!;

    const lightPreview = buildActionPreview(session, actor, 'TEAM_BRIEF', 'خلاصه وضعیت تیم');
    assert.equal(shouldRequireActionPreview(lightPreview), false);

    const heavyPreview = buildActionPreview(
      session,
      actor,
      'ALLOCATE_RESOURCE',
      'اعزام ۱۰ نفر برای کارشناسی دقیق صحنه'
    );
    assert.equal(heavyPreview.requestedCrew, 10);
    assert.equal(shouldRequireActionPreview(heavyPreview), true);
    assert.ok(heavyPreview.estimatedClockFinish.includes(':'));
  });

  it('H5: legacy session hydration populates clock and location capacity states safely', () => {
    const scenario = BUILT_IN_SCENARIOS[0];
    const session = createSessionFromScenario(scenario, 'detective');
    delete session.scenarioStartClock;
    delete session.currentClockTime;
    delete session.locationCapacityStates;
    delete session.operationAssignments;
    delete session.activeProcesses;

    ensureSessionCapacityAndClock(session);
    assert.ok(session.scenarioStartClock);
    assert.equal(
      session.currentClockTime,
      formatClockFromMinutes(session.scenarioStartClock!, session.gameTimeMinutes)
    );
    assert.ok(Object.keys(session.locationCapacityStates ?? {}).length > 0);
    assert.ok(Array.isArray(session.operationAssignments));
    assert.ok(Array.isArray(session.activeProcesses));
  });

  it('H5: validator warns when initial free resources are insufficient for open task demand', () => {
    const scenario = structuredClone(BUILT_IN_SCENARIOS[0]);
    const res = scenario.resources[0];
    res.currentAmount = 5;
    res.reservedAmount = 4; // only 1 free
    res.maxCapacity = 50;
    scenario.tasks[0].status = 'AVAILABLE';
    scenario.tasks[0].requiredResources = { [res.id]: 10 };

    const report = validateScenario(scenario);
    const check = report.issues.find((i) => i.code === 'resource_feasibility');
    assert.ok(check);
    assert.equal(check.severity, 'warn');
  });
});
