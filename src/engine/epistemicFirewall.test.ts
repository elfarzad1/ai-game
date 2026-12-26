import assert from 'node:assert/strict';
import test from 'node:test';
import { createSessionFromScenario, resolveAction } from './actionResolver';
import {
  buildScopedOpponentContext,
  chooseAutonomousNpcActions,
  chooseOpponentAction,
  isKeyStrategicOpponentTurn,
  validateOpponentLlmProposal,
} from './aiOpponent';
import {
  hasValidCommunicationChannel,
  isActorKnownToFaction,
  isEventObservableByFaction,
} from './knowledge';
import { BUILT_IN_SCENARIOS } from './scenarios';
import { runScenarioSimulation } from './validator';

function getArchive7() {
  return BUILT_IN_SCENARIOS.find((s) => s.id === 'case_archive_7')!;
}

test('Phase E: private evidence discovery and private evidenceUnlockedIds never leak into AI opponent hot zone', () => {
  const scenario = getArchive7();
  const session = createSessionFromScenario(scenario, 'detective');
  const humanFaction = session.factions.find((f) => f.controller !== 'ai')!;
  const aiFaction = session.factions.find((f) => f.controller === 'ai')!;
  const aiActor = session.actors.find((a) => a.id === aiFaction.playerActorId)!;
  const playerActor = session.actors.find((a) => a.id === humanFaction.playerActorId)!;

  // Move player far from AI actor and mark evidence discovered ONLY by human faction
  const farRoom = session.locations.find(
    (l) => l.id !== aiActor.locationId && l.accessible
  )!;
  playerActor.locationId = farRoom.id;
  const secretEv = session.evidence.find((e) => e.locationId === farRoom.id) ?? session.evidence[0];
  secretEv.locationId = farRoom.id;
  secretEv.discoveredBy = [humanFaction.id];

  // Push a PRIVATE (ACTOR_ONLY) event in farRoom WITH evidenceUnlockedIds
  session.turn = 3;
  const privateEvent = {
    id: 'ev_priv_leak_test',
    sessionId: session.id,
    turn: 3,
    gameTimeMinutes: 30,
    realTimestamp: new Date().toISOString(),
    actorId: playerActor.id,
    actorName: playerActor.name,
    factionId: humanFaction.id,
    targetLocationId: farRoom.id,
    eventType: 'ACTION' as const,
    intent: 'INVESTIGATE' as const,
    resultStatus: 'SUCCESS' as const,
    narrativeText: 'کشف کاملاً محرمانه در اتاق دور',
    toneAtCreation: session.tone,
    visibility: 'ACTOR_ONLY' as const,
    allowedFactionIds: [humanFaction.id],
    allowedActorIds: [playerActor.id],
    resourceChanges: [],
    knowledgeUnlockedIds: [],
    evidenceUnlockedIds: [secretEv.id],
    triggeredEventIds: [],
    consequences: [],
    resolutionSteps: [],
    aiProviderUsed: 'rule_engine',
  };
  session.eventLog.push(privateEvent);

  assert.equal(
    isEventObservableByFaction(privateEvent, aiFaction.id, aiActor.id, session.actors),
    false,
    'ACTOR_ONLY event with evidenceUnlockedIds must remain invisible to AI faction'
  );

  // Scoped opponent context must NOT contain the private event or secret evidence
  const ctx = buildScopedOpponentContext(session, aiFaction.id)!;
  const obsEvents = (ctx.observableEvents as Array<{ summary: string }>) ?? [];
  assert.equal(
    obsEvents.some((e) => e.summary.includes('کشف کاملاً محرمانه')),
    false,
    'Scoped AI opponent context must exclude private player discoveries'
  );

  const proposal = chooseOpponentAction(session, aiFaction.id);
  assert.ok(proposal, 'AI opponent should still propose a legal move');
  assert.equal(
    proposal.counterMoveKind === 'tighten_security' &&
      proposal.reasoning.includes(farRoom.name),
    false,
    'AI opponent must NOT deduce hotRoom from human private evidence'
  );
});

test('Phase E: AI opponent cannot target an undiscovered hidden_npc', () => {
  const scenario = getArchive7();
  const session = createSessionFromScenario(scenario, 'detective');
  const aiFaction = session.factions.find((f) => f.controller === 'ai')!;
  const aiActor = session.actors.find((a) => a.id === aiFaction.playerActorId)!;
  const hiddenNpc = session.actors.find((a) => a.kind === 'hidden_npc')!;

  // Activate hidden NPC in a room different from AI actor with NO observable event for AI
  hiddenNpc.active = true;
  const otherRoom = session.locations.find((l) => l.id !== aiActor.locationId)!;
  hiddenNpc.locationId = otherRoom.id;

  assert.equal(
    isActorKnownToFaction(session, hiddenNpc, aiFaction.id, aiActor.id),
    false,
    'Hidden NPC activated away from AI with no observable event must be unknown to AI'
  );

  const ctx = buildScopedOpponentContext(session, aiFaction.id)!;
  const knownActors = (ctx.knownActors as Array<{ id: string }>) ?? [];
  assert.equal(
    knownActors.some((a) => a.id === hiddenNpc.id),
    false,
    'Undiscovered hidden NPC must be excluded from AI opponent knownActors'
  );

  const badProposal = validateOpponentLlmProposal(
    {
      intent: 'NEGOTIATE',
      command: `مذاکره با ${hiddenNpc.name}`,
      targetId: hiddenNpc.id,
      visibility: 'TEAM_ONLY',
      goalSummary: 'فشار روی شاهد مخفی',
      reasoning: 'تلاش نامعتبر',
      counterMoveKind: 'pressure_witness',
    },
    session,
    aiFaction.id
  );
  assert.equal(badProposal, null, 'LLM proposal targeting undiscovered hidden NPC must be rejected');
});

test('Phase E: autonomous hidden NPC only shares knowledge it personally owns and requires valid channel or drops discoverable clue', () => {
  const scenario = getArchive7();
  const session = createSessionFromScenario(scenario, 'detective');
  const playerActor = session.actors.find((a) => a.id === session.activeActorId)!;
  const hiddenNpc = session.actors.find((a) => a.kind === 'hidden_npc')!;
  hiddenNpc.active = true;
  session.turn = 4;

  // Put NPC in a different room from player with zero recent communication events
  const npcRoom = session.locations.find((l) => l.id !== playerActor.locationId)!;
  hiddenNpc.locationId = npcRoom.id;
  // Pace other NPCs on this turn so we isolate hiddenNpc's autonomous behavior
  session.npcLastActionTurn = Object.fromEntries(
    session.actors
      .filter((a) => a.id !== hiddenNpc.id && a.kind !== 'player' && a.kind !== 'ai_opponent')
      .map((a) => [a.id, session.turn])
  );

  // 1) A SECRET fact sitting in npcRoom that the NPC does NOT know must NEVER be leaked
  session.knowledge.push({
    id: 'k_unowned_by_npc',
    title: 'راز کاملاً خارج از دانایی شاهد',
    content: 'محتوای سری که شاهد از آن بی‌خبر است',
    type: 'SECRET',
    source: 'canon',
    reliability: 95,
    isTrue: true,
    locationId: npcRoom.id,
    ownerIds: ['some_other_owner'],
    discoveredBy: [],
    allowedRecipients: ['ALL'],
  });
  // Make sure NPC does not own any other non-public fact for first check
  for (const k of session.knowledge) {
    k.ownerIds = k.ownerIds.filter((id) => id !== hiddenNpc.id && id !== hiddenNpc.factionId);
    k.discoveredBy = k.discoveredBy.filter((id) => id !== hiddenNpc.id && id !== hiddenNpc.factionId);
  }

  const beatsNoOwn = chooseAutonomousNpcActions(session, playerActor.id).filter(
    (b) => b.actorId === hiddenNpc.id
  );
  assert.equal(beatsNoOwn[0]?.revealKnowledgeId, undefined, 'NPC must never leak knowledge it does not own');
  assert.equal(beatsNoOwn[0]?.dropDiscoverableClue, undefined, 'NPC must never drop a clue for knowledge it does not own');

  // 2) Give NPC ownership of a non-canon secret while REMOTE (no channel) -> MUST drop clue, NOT reveal directly!
  session.knowledge.push({
    id: 'k_owned_by_npc',
    title: 'کد در پشتی اتاق فنی',
    content: 'شاهد این کد را شخصاً دیده است.',
    type: 'SECRET',
    source: 'witness',
    reliability: 80,
    isTrue: true,
    locationId: npcRoom.id,
    ownerIds: [hiddenNpc.id],
    discoveredBy: [hiddenNpc.id],
    allowedRecipients: ['ALL'],
  });

  assert.equal(hasValidCommunicationChannel(session, hiddenNpc, playerActor).valid, false);
  const beatsRemote = chooseAutonomousNpcActions(session, playerActor.id).filter(
    (b) => b.actorId === hiddenNpc.id
  );
  assert.equal(beatsRemote[0]?.revealKnowledgeId, undefined, 'Remote NPC without channel must NOT reveal knowledge directly');
  assert.equal(beatsRemote[0]?.dropDiscoverableClue?.knowledgeId, 'k_owned_by_npc', 'Remote NPC should drop a discoverable environmental clue instead');
  assert.equal(beatsRemote[0]?.dropDiscoverableClue?.locationId, npcRoom.id);

  // 3) Move player to same room -> direct transfer IS legal!
  playerActor.locationId = npcRoom.id;
  assert.equal(hasValidCommunicationChannel(session, hiddenNpc, playerActor).channel, 'same_location');
  const beatsSameRoom = chooseAutonomousNpcActions(session, playerActor.id).filter(
    (b) => b.actorId === hiddenNpc.id
  );
  assert.equal(beatsSameRoom[0]?.revealKnowledgeId, 'k_owned_by_npc', 'Co-located NPC can legally share its own knowledge');
});

test('Phase F: hybrid LLM opponent triggers only on key turns, validates strictly, and falls back gracefully', () => {
  const scenario = getArchive7();
  const session = createSessionFromScenario(scenario, 'detective');
  const aiFaction = session.factions.find((f) => f.controller === 'ai')!;
  const aiActor = session.actors.find((a) => a.id === aiFaction.playerActorId)!;

  // Turn 0 is opening turn -> no LLM spend
  assert.equal(isKeyStrategicOpponentTurn(session, aiFaction.id).isKeyTurn, false);

  // Turn 2 after observable rival action -> key strategic turn!
  session.turn = 2;
  session.eventLog.push({
    id: 'ev_obs_rival',
    sessionId: session.id,
    turn: 2,
    gameTimeMinutes: 20,
    realTimestamp: new Date().toISOString(),
    actorId: session.activeActorId,
    actorName: 'بازرس',
    factionId: session.activeFactionId,
    eventType: 'ACTION',
    intent: 'INVESTIGATE',
    resultStatus: 'SUCCESS',
    narrativeText: 'تحقیق علنی در اتاق کنترل',
    toneAtCreation: session.tone,
    visibility: 'PUBLIC',
    allowedFactionIds: session.factions.map((f) => f.id),
    allowedActorIds: session.actors.map((a) => a.id),
    resourceChanges: [],
    knowledgeUnlockedIds: [],
    evidenceUnlockedIds: [],
    triggeredEventIds: [],
    consequences: [],
    resolutionSteps: [],
    aiProviderUsed: 'rule_engine',
  });
  assert.equal(isKeyStrategicOpponentTurn(session, aiFaction.id).isKeyTurn, true);

  // Cooldown right after LLM turn -> skips extra token call
  session.opponentStates = [
    {
      factionId: aiFaction.id,
      actorId: aiActor.id,
      persona: 'opportunistic',
      lastActionTurn: 2,
      lastGoalSummary: 'پایش',
      mistakesMade: 0,
      tasksCreated: 0,
      negotiationsAttempted: 0,
      lastLlmTurn: 2,
    },
  ];
  session.turn = 3;
  assert.equal(isKeyStrategicOpponentTurn(session, aiFaction.id).isKeyTurn, false);

  // Valid LLM proposal targeting adjacent location is accepted & applied
  const adjLocId = session.locations.find((l) => l.id === aiActor.locationId)!.connectedTo[0];
  const validLlm = validateOpponentLlmProposal(
    {
      intent: 'MOVE',
      command: 'حرکت راهبردی به بخش مجاور برای مهار مسیر',
      targetLocationId: adjLocId,
      visibility: 'TEAM_ONLY',
      goalSummary: 'کنترل گلوگاه مجاور',
      reasoning: 'واکنش راهبردی به اقدام علنی رقیب.',
    },
    session,
    aiFaction.id,
    120
  );
  assert.ok(validLlm);
  assert.equal(validLlm.decisionSource, 'llm');

  // Unreachable location is rejected
  const invalidLoc = session.locations.find(
    (l) =>
      l.id !== aiActor.locationId &&
      !session.locations.find((cur) => cur.id === aiActor.locationId)!.connectedTo.includes(l.id)
  );
  if (invalidLoc) {
    assert.equal(
      validateOpponentLlmProposal(
        {
          intent: 'MOVE',
          command: 'پرش غیرقانونی',
          targetLocationId: invalidLoc.id,
          visibility: 'TEAM_ONLY',
          goalSummary: 'پرش',
          reasoning: 'نامعتبر',
        },
        session,
        aiFaction.id
      ),
      null
    );
  }

  // Fallback tracking when override omitted and fallback marked
  const res = resolveAction(session, {
    rawCommand: 'بررسی دقیق محیط فعلی برای یافتن سرنخ',
    intentOverride: 'INVESTIGATE',
    opponentFallbackFactions: { [aiFaction.id]: true },
  });
  const oppLog = res.session.aiDecisionLog.find((l) => l.role === 'opponent_reasoning');
  assert.ok(oppLog, 'Opponent strategic decision should be logged with role opponent_reasoning');
  assert.equal(oppLog.provider.startsWith('ai_opponent_fallback'), true);
});

test('Phase G: blind 3-bot solvability report evaluates all 4 built-in scenarios with zero leaks and <=20 turns', () => {
  for (const sc of BUILT_IN_SCENARIOS) {
    const report = runScenarioSimulation(sc);
    assert.equal(report.maxTurnsBudget, 20);
    assert.equal(report.zeroLeakVerified, true, `${sc.id} must have zero-leak blind validation`);
    assert.equal(report.runs.length, 3);
    assert.ok(
      (report.blindWinsCount ?? 0) >= 2,
      `${sc.id} must achieve >=2/3 blind victories in <=20 turns (got ${report.blindWinsCount}/3: ${report.bottleneckReason ?? ''})`
    );
    assert.equal(report.solvable, true, `${sc.id} should be solvable under blind 3-bot validation`);
    for (const run of report.runs) {
      assert.equal(run.blindMode, true);
      assert.ok(run.turnsTaken <= 20, `${sc.id}/${run.botArchetype} exceeded 20 turns (${run.turnsTaken})`);
    }
    console.log(
      `[BLIND SIM] ${sc.id}: solvable=${report.solvable}, wins=${report.blindWinsCount}/3, avgTurns=${report.averageTurns}, fairness=${report.fairnessScore}, bottleneck=${report.bottleneckReason ?? 'none'}`
    );
    for (const run of report.runs) {
      console.log(
        `   - ${run.botArchetype}: ${run.endingKind} in ${run.turnsTaken}t | clues=${run.cluesFound} | rooms=${run.roomsExplored} | blocked=${run.blockedActions} | deadEnds=${run.deadEndCount} | res=${run.resourcesRemainingPercent}%`
      );
    }
  }
});
