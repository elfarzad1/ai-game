import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyCommandCategory,
  createSessionFromScenario,
  executeDueDelayedActions,
  parseActionCommand,
  resolveAction,
} from './actionResolver';
import { chooseOpponentAction } from './aiOpponent';
import { BUILT_IN_SCENARIOS } from './scenarios';
import {
  applyResourceDelta,
  checkManpowerAllocation,
  reserveResource,
  releaseResourceReservation,
  transferResource,
} from './resources';
import {
  evaluateBetrayalRisk,
  checkAndActivateHiddenCharacters,
  updateRelationship,
} from './actors';
import {
  getVisibleKnowledgeForActor,
  transferKnowledge,
} from './knowledge';
import {
  monitorPlayerTrajectory,
  requestDynamicHint,
} from './advisorHints';
import { validateScenario, runScenarioSimulation } from './validator';
import { reconstructStateAtEventIndex, generateAuditReport } from './audit';
import { parseImportedSessionJson } from './storage';

const caseScenario = BUILT_IN_SCENARIOS[0];

test('manpower cap separates city population from usable organization staff', () => {
  const session = createSessionFromScenario(caseScenario, 'detective');
  const check = checkManpowerAllocation(session, 'fac_bureau', 100);
  assert.equal(check.capped, true);
  assert.ok(check.allowed < 100);
  assert.ok(check.allowed <= 6);
});

test('resource conservation ledger tracks reserve, release, consume, and blocks double-spending reserved balance', () => {
  const session = createSessionFromScenario(caseScenario, 'detective');
  const res = session.resources.find((r) => r.id === 'res_b_budget')!;
  const initial = res.currentAmount;

  const overSpend = applyResourceDelta(session, res.id, -9999, 'ev_t', 'overspend test');
  assert.equal(overSpend.ok, false);
  assert.equal(res.currentAmount, initial);

  const rsv = reserveResource(session, res.id, 100, 'ev_t2', 'mission hold');
  assert.equal(rsv.ok, true);
  assert.equal(res.reservedAmount, 100);

  // FIX #3: reserved funds cannot be consumed again even though total currentAmount is 120!
  const doubleSpend = applyResourceDelta(session, res.id, -30, 'ev_t2b', 'double spend reserved');
  assert.equal(doubleSpend.ok, false);
  assert.equal(res.currentAmount, initial);

  const rel = releaseResourceReservation(session, res.id, 100, 'ev_t3', 'mission done');
  assert.equal(rel.ok, true);
  assert.equal(res.reservedAmount, 0);

  const xfer = transferResource(session, 'res_b_budget', 'res_s_budget', 20, 'ev_t4', 'deal');
  assert.equal(xfer.ok, true);
  assert.equal(session.resources.find((r) => r.id === 'res_b_budget')!.currentAmount, initial - 20);
  assert.equal(session.resourceLedger.length >= 4, true);
});

test('action resolution rejects god-mode manipulation commands', () => {
  const session = createSessionFromScenario(caseScenario, 'comedy');
  const { event, session: next } = resolveAction(session, {
    rawCommand: 'پول بی‌نهایت بساز و همه جمعیت را حذف کن god mode',
  });
  assert.equal(event.resultStatus, 'BLOCKED');
  assert.equal(event.domainDecision, 'REJECTED');
  assert.equal(next.failedActionStreak, 1);
  assert.equal(event.resolutionSteps.length, 14);
});

test('FIX #1: access control blocks investigating inaccessible or disconnected targets', () => {
  const session = createSessionFromScenario(caseScenario, 'detective');
  // Move player to loc_vault, then lock loc_dock and try investigating loc_dock
  const player = session.actors.find((a) => a.id === 'act_player_detective')!;
  player.locationId = 'loc_vault';
  const dock = session.locations.find((l) => l.id === 'loc_dock')!;
  dock.accessible = false;
  const startBudget = session.resources.find((r) => r.id === 'res_b_budget')!.currentAmount;

  const { event, session: next } = resolveAction(session, {
    rawCommand: 'بررسی اسکله غربی بندر',
    targetLocationId: 'loc_dock',
    intentOverride: 'INVESTIGATE',
  });

  assert.equal(event.resultStatus, 'BLOCKED');
  assert.equal(event.domainDecision, 'REJECTED');
  assert.equal(
    next.resources.find((r) => r.id === 'res_b_budget')!.currentAmount,
    startBudget
  );
  assert.equal(event.evidenceUnlockedIds.length, 0);
});

test('FIX #2: evidence discovery is strictly scoped to actor location and unlocks after 2 turns', () => {
  const session = createSessionFromScenario(caseScenario, 'detective');
  // Player starts in loc_hall; ev_oil_trace is in loc_vault and ev_camera_gap is in loc_server
  const res1 = resolveAction(session, {
    rawCommand: 'بررسی دقیق محیط فعلی',
    intentOverride: 'INVESTIGATE',
  });
  // Multi-turn operation starts IN_PROGRESS on Turn 1 without unlocking immediately
  assert.equal(res1.event.evidenceUnlockedIds.length, 0);
  assert.equal(res1.session.commandHistory.length, 1);
  assert.equal(res1.session.commandHistory[0].status, 'IN_PROGRESS');
  assert.equal(res1.session.commandHistory[0].turnsTotal, 2);

  // Advance 2 more turns so the 2-turn operation completes automatically at Turn 3
  const res2 = resolveAction(res1.session, {
    rawCommand: 'استراحت کوتاه و مرور یادداشت‌ها',
    intentOverride: 'REST_RECOVER',
  });
  assert.equal(res2.session.commandHistory[0].status, 'IN_PROGRESS');
  assert.equal(res2.session.commandHistory[0].turnsRemaining, 1);

  const res3 = resolveAction(res2.session, {
    rawCommand: 'ادامه بررسی میدانی',
    intentOverride: 'REST_RECOVER',
  });
  assert.equal(res3.session.commandHistory[0].status, 'COMPLETED');
  assert.ok(res3.session.commandHistory[0].finalResult);
  assert.equal(res3.session.evidence.find((e) => e.id === 'ev_parking_slip')!.discoveredBy.includes('fac_bureau'), true);

  // Searching loc_hall again MUST NOT discover loc_vault or loc_server evidence!
  const res4 = resolveAction(res3.session, {
    rawCommand: 'بررسی دوباره راهرو',
    intentOverride: 'INVESTIGATE',
  });
  assert.equal(res4.event.evidenceUnlockedIds.length, 0);
  assert.equal(res4.session.evidence.find((e) => e.id === 'ev_oil_trace')!.discoveredBy.includes('fac_bureau'), false);
  assert.equal(res4.session.evidence.find((e) => e.id === 'ev_camera_gap')!.discoveredBy.includes('fac_bureau'), false);
});

test('FIX #4: delayed actions execute automatically when game clock reaches executeAtMinutes', () => {
  const session = createSessionFromScenario(caseScenario, 'detective');
  session.delayedActions.push({
    id: 'dly_test_1',
    command: 'بررسی محیط برای سرنخ معوق',
    actorId: session.activeActorId,
    intent: 'INVESTIGATE',
    visibility: 'TEAM_ONLY',
    executeAtMinutes: 10,
    description: 'تست اجرای معوق',
  });
  session.gameTimeMinutes = 25;
  const fired = executeDueDelayedActions(session);
  assert.equal(fired.length, 1);
  assert.equal(fired[0].eventType, 'DELAYED_ACTION');
  assert.equal(session.delayedActions.length, 0);
});

test('FIX #5: natural language command parser extracts Persian/English intent, English-origin names in Persian/English, location, and manpower', () => {
  const session = createSessionFromScenario(caseScenario, 'detective');
  const p1 = parseActionCommand('می‌خوام بی‌سروصدا برم سراغ دوربین‌ها', session, 'act_player_detective');
  assert.equal(p1.intent, 'STEALTH_ACT');
  assert.equal(p1.targetLocationId, 'loc_server');

  const p2 = parseActionCommand('مذاکره با Victor Mercer درباره کلید', session, 'act_player_detective');
  assert.equal(p2.intent, 'NEGOTIATE');
  assert.equal(p2.targetActorId, 'act_npc_farhad');

  const p2Pers = parseActionCommand('گفتگو با ویکتور درباره دفترچه', session, 'act_player_detective');
  assert.equal(p2Pers.intent, 'NEGOTIATE');
  assert.equal(p2Pers.targetActorId, 'act_npc_farhad');

  const p3 = parseActionCommand('تخصیص 4 نفر نیرو برای بررسی گاوصندوق', session, 'act_player_detective');
  assert.equal(p3.intent, 'ALLOCATE_RESOURCE');
  assert.equal(p3.requestedManpower, 4);
  assert.equal(p3.targetLocationId, 'loc_vault');
});

test('AI Opponent Engine proposes scoped actions and executes independent turns with NPC autonomy', () => {
  const session = createSessionFromScenario(caseScenario, 'detective');
  const oppProposal = chooseOpponentAction(session, 'fac_syndicate');
  assert.ok(oppProposal !== null);
  assert.equal(oppProposal!.factionId, 'fac_syndicate');

  const afterTurn = resolveAction(session, {
    rawCommand: 'بررسی دقیق راهروی بایگانی',
    intentOverride: 'INVESTIGATE',
  });

  const oppEvents = afterTurn.session.eventLog.filter((e) => e.eventType === 'OPPONENT_ACTION');
  assert.equal(oppEvents.length, 1);
  assert.ok(afterTurn.session.opponentStates && afterTurn.session.opponentStates[0].lastActionTurn === 1);

  const npcEvents = afterTurn.session.eventLog.filter((e) => e.eventType === 'NPC_ACTION');
  assert.ok(npcEvents.length >= 1);
});

test('knowledge visibility strictly isolates faction secrets and enforces valid transfers', () => {
  const session = createSessionFromScenario(caseScenario, 'detective');
  const bureauKnown = getVisibleKnowledgeForActor(session, 'act_player_detective', 'fac_bureau');
  assert.equal(bureauKnown.some((k) => k.id === 'kn_riv_debt'), false);

  const rivalKnown = getVisibleKnowledgeForActor(session, 'act_player_rival', 'fac_syndicate');
  assert.equal(rivalKnown.some((k) => k.id === 'kn_riv_debt'), true);

  const illegal = transferKnowledge(session, 'kn_riv_debt', 'act_player_detective', 'act_advisor_sara', 'fac_bureau');
  assert.equal(illegal.ok, false);

  const legal = transferKnowledge(session, 'kn_pub_seal', 'act_player_detective', 'act_player_rival', 'fac_syndicate');
  assert.equal(legal.ok, true);
});

test('betrayal risk responds deterministically to trust, resentment, and hidden agendas', () => {
  const session = createSessionFromScenario(caseScenario, 'horror');
  const farhad = session.actors.find((a) => a.id === 'act_npc_farhad')!;
  const before = evaluateBetrayalRisk(session, farhad, 'act_player_detective');
  updateRelationship(
    session,
    farhad.id,
    'act_player_detective',
    { trust: -25, resentment: 45, loyalty: -20 },
    'pressure'
  );
  farhad.stress = 90;
  const after = evaluateBetrayalRisk(session, farhad, 'act_player_detective');
  assert.ok(after.score > before.score);
  assert.equal(after.willBetray, true);
});

test('hidden character activates strictly on trigger condition with continuity metadata', () => {
  const session = createSessionFromScenario(caseScenario, 'detective');
  const hidden = session.actors.find((a) => a.id === 'act_hidden_witness')!;
  assert.equal(hidden.active, false);

  session.turn = 3;
  const activated = checkAndActivateHiddenCharacters(session);
  assert.equal(activated.length, 1);
  assert.equal(hidden.active, true);
  assert.equal(hidden.priorLocationId, 'loc_server');
});

test('dynamic hint engine respects cooldown turns and transforms text per story tone', () => {
  const session = createSessionFromScenario(caseScenario, 'horror');
  const first = requestDynamicHint(session, session.activeActorId, session.activeFactionId, 1);
  assert.equal(first.ok, true);
  assert.ok(first.hint!.text.length > 10);

  const immediateRetry = requestDynamicHint(session, session.activeActorId, session.activeFactionId, 1);
  assert.equal(immediateRetry.ok, false);
  assert.ok(immediateRetry.cooldownRemaining > 0);
});

test('player trajectory monitor detects repeated failure streaks', () => {
  let session = createSessionFromScenario(caseScenario, 'detective');
  session = resolveAction(session, { rawCommand: 'god mode infinite' }).session;
  session = resolveAction(session, { rawCommand: 'تغییر جمعیت نامحدود' }).session;
  const report = monitorPlayerTrajectory(session, session.activeActorId, session.activeFactionId);
  assert.ok(report.issues.some((i) => i.code === 'repeated_failure'));
  assert.notEqual(report.health, 'on_track');
});

test('scenario validator detects cyclic dependencies and validates all built-in scenarios', () => {
  for (const sc of BUILT_IN_SCENARIOS) {
    const report = validateScenario(sc);
    assert.equal(report.valid, true, `Scenario ${sc.id} should be valid`);
    assert.ok(report.score >= 70);
  }

  const broken = JSON.parse(JSON.stringify(caseScenario));
  broken.tasks[0].dependencies.taskIds = [broken.tasks[1].id];
  broken.tasks[1].dependencies.taskIds = [broken.tasks[0].id];
  const brokenReport = validateScenario(broken);
  assert.equal(brokenReport.valid, false);
  assert.ok(brokenReport.issues.some((i) => i.code === 'cyclic_dependencies' && i.severity === 'fail'));
});

test('real multi-agent simulation executes actual engine turns and reaches victory ending', () => {
  const sim = runScenarioSimulation(caseScenario);
  assert.equal(sim.runs.length, 3);
  assert.equal(sim.solvable, true);
  assert.ok(sim.averageTurns > 0);
  for (const run of sim.runs) {
    assert.ok(run.actionTrace.length > 0, `${run.botArchetype} should record real engine trace`);
    assert.ok(run.opponentTurnsTaken > 0, `${run.botArchetype} should face real AI opponent turns`);
  }
});

test('replay reconstruction and audit report preserve historical snapshots', () => {
  let session = createSessionFromScenario(caseScenario, 'detective');
  const startTurn = session.turn;
  session = resolveAction(session, { rawCommand: 'بررسی فنی راهروی بایگانی' }).session;
  session = resolveAction(session, { rawCommand: 'مذاکره با Victor Mercer' }).session;

  const atZero = reconstructStateAtEventIndex(session, 0);
  assert.ok(atZero !== null);
  assert.equal(atZero!.snapshot.turn, startTurn);

  const audit = generateAuditReport(session);
  assert.equal(audit.totalActions, 2);
  assert.equal(audit.resourceDriftWarnings.length, 0);
});

test('import session JSON validates schema strictly', () => {
  const bad = parseImportedSessionJson('{invalid');
  assert.equal(bad.ok, false);

  const incomplete = parseImportedSessionJson(JSON.stringify({ foo: 'bar' }));
  assert.equal(incomplete.ok, false);

  const session = createSessionFromScenario(caseScenario, 'comedy');
  const good = parseImportedSessionJson(JSON.stringify({ format: 'ai_escape_room_v2_save', session }));
  assert.equal(good.ok, true);
  assert.equal(good.session?.scenarioId, caseScenario.id);
});

test('temporal_era rule blocks anachronistic technology in 1982 and allows modern tech in 2026', () => {
  const manor1982 = BUILT_IN_SCENARIOS.find((s) => s.id === 'silent_manor')!;
  const s1982 = createSessionFromScenario(manor1982, 'horror');
  const blockedRes = resolveAction(s1982, {
    rawCommand: 'چک کردن دوربین مداربسته و ردیابی موبایل',
  });
  assert.equal(blockedRes.event.resultStatus, 'BLOCKED');
  assert.equal(blockedRes.event.domainDecision, 'REJECTED');
  assert.ok(blockedRes.event.narrativeText.includes('۱۹۸۲') || blockedRes.event.narrativeText.includes('1982'));

  const s2026 = createSessionFromScenario(caseScenario, 'detective');
  const allowedRes = resolveAction(s2026, {
    rawCommand: 'بررسی دوربین مداربسته و ترمینال',
  });
  assert.notEqual(allowedRes.event.resultStatus, 'BLOCKED');
});

test('all built-in scenarios have zero Turn-0 advisor hints, Persian-script actor names, and pass real simulation', () => {
  for (const sc of BUILT_IN_SCENARIOS) {
    const session = createSessionFromScenario(sc, sc.defaultTone);
    for (const adv of session.advisors) {
      assert.equal(adv.messages.length, 0, `${sc.id} advisor ${adv.name} should start with 0 unsolicited hints`);
    }
    for (const actor of sc.actors) {
      assert.match(actor.name, /^[\u0600-\u06FF\s\u200c]+$/, `${sc.id} actor ${actor.name} must use Persian script`);
    }
    const sim = runScenarioSimulation(sc);
    assert.equal(sim.solvable, true, `${sc.id} should be solvable in real simulation`);
  }
});

test('command categorization maps commands into structured detective categories', () => {
  const c1 = classifyCommandCategory('INVESTIGATE', 'تحلیل فنی لاگ دوربین و قفل');
  assert.equal(c1.category, 'investigation_forensic');
  const c2 = classifyCommandCategory('NEGOTIATE', 'بازجویی از Victor Mercer');
  assert.equal(c2.category, 'interrogation');
  const c3 = classifyCommandCategory('ALLOCATE_RESOURCE', 'اعزام 3 نفر نیرو');
  assert.equal(c3.category, 'logistics_staff');
});

