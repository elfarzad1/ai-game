import test from 'node:test';
import assert from 'node:assert/strict';
import { createSessionFromScenario, resolveAction } from './actionResolver';
import { chooseOpponentAction } from './aiOpponent';
import { extractSessionForbiddenSpoilers } from './consistencyCritic';
import { BUILT_IN_SCENARIOS } from './scenarios';
import {
  runControlledSocialPropagation,
  selectSafePropagatableKnowledgeId,
} from './socialPropagation';

test('Phase C: 50-turn zero-spoiler firewall guarantees ZERO SECRET knowledge or Canon ending leaks via NPC gossip', () => {
  const murder = BUILT_IN_SCENARIOS.find((s) => s.id === 'ravenwood_murder')!;
  const session = createSessionFromScenario(murder, 'detective');

  const secretIds = new Set(
    session.knowledge
      .filter((k) => k.type === 'SECRET' || Boolean(k.linkedCanonTruthId))
      .map((k) => k.id)
  );
  const initialDiscoveredSnapshots = new Map<string, number>();
  for (const sId of secretIds) {
    const kn = session.knowledge.find((k) => k.id === sId)!;
    initialDiscoveredSnapshots.set(sId, kn.discoveredBy.length);
  }

  // Activate all NPCs and co-locate two NPCs in parlor to maximize gossip opportunities across 50 simulated turns
  for (const a of session.actors) {
    if (a.kind !== 'player') {
      a.active = true;
      a.locationId = 'loc_rw_parlor';
    }
  }

  const forbiddenTerms = extractSessionForbiddenSpoilers(
    session,
    session.activeFactionId,
    session.activeActorId
  );

  for (let turn = 1; turn <= 50; turn++) {
    session.turn = turn;
    const res = runControlledSocialPropagation(session, session.activeActorId);
    assert.ok(res.gossipEvents.length <= 1, 'At most 1 gossip event per turn');
    assert.ok(res.emittedEvents.length <= 1, 'At most 1 player-visible gossip beat per turn');

    for (const g of res.gossipEvents) {
      if (g.factId) {
        assert.equal(secretIds.has(g.factId), false, `Gossip MUST NEVER carry secret factId ${g.factId}`);
      }
      for (const term of forbiddenTerms) {
        assert.equal(
          g.summary.includes(term),
          false,
          `Gossip summary leaked forbidden spoiler term "${term}": ${g.summary}`
        );
      }
    }
  }

  // Verify NO SECRET record gained extra actor discoveries through 50 turns of gossip
  for (const sId of secretIds) {
    const kn = session.knowledge.find((k) => k.id === sId)!;
    assert.equal(
      kn.discoveredBy.length,
      initialDiscoveredSnapshots.get(sId),
      `Secret ${sId} must remain strictly isolated after 50 gossip turns`
    );
  }

  // Direct helper check: selectSafePropagatableKnowledgeId never returns a SECRET fact
  const clara = session.actors.find((a) => a.id === 'act_rw_clara')!;
  const advisor = session.actors.find((a) => a.id === 'act_rw_advisor')!;
  session.knowledge
    .filter((k) => k.type === 'SECRET')
    .forEach((k) => k.discoveredBy.push(advisor.id));
  const picked = selectSafePropagatableKnowledgeId(session, advisor, clara);
  if (picked) {
    assert.equal(secretIds.has(picked.id), false);
  }
});

test('Phase C: AI opponent reacts strategically to observable Truth-Graph investigation hot zones without omniscience', () => {
  const murder = BUILT_IN_SCENARIOS.find((s) => s.id === 'ravenwood_murder')!;
  const session = createSessionFromScenario(murder, 'detective');

  // Player conducts an observable PUBLIC action questioning Clara Morgan in the parlor
  const res = resolveAction(session, {
    rawCommand: 'گفت‌وگو و بررسی گفته‌های کلارا مورگان در سالن شومینه',
    targetId: 'act_rw_clara',
    targetLocationId: 'loc_rw_parlor',
    visibility: 'PUBLIC',
  });
  const s1 = res.session;
  s1.turn = 2;

  const oppFaction = s1.factions.find((f) => f.controller === 'ai')!;
  const oppActor = s1.actors.find((a) => a.id === oppFaction.playerActorId)!;
  oppActor.fatigue = 10;
  oppActor.stress = 15;
  oppActor.locationId = 'loc_rw_parlor';

  // Ensure opponent proposes a strategic counter-move to observable investigation
  const proposals = [0, 1, 2, 3, 4, 5].map((offset) =>
    chooseOpponentAction(s1, oppFaction.id, offset)
  );
  const strategicMove = proposals.find(
    (p) => p && (p.counterMoveKind === 'pressure_witness' || p.counterMoveKind === 'tighten_security')
  );
  assert.ok(
    strategicMove,
    `Expected AI opponent to propose a strategic counter-move, got: ${JSON.stringify(proposals.map((p) => p?.command))}`
  );
});
