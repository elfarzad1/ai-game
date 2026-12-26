import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DND_CHARACTER_CREATION_CONFIG,
  buildPlayerCharacterProfile,
} from './characterCreation';
import { createSessionFromScenario, resolveAction } from './actionResolver';
import {
  evaluateActionProbability,
  inferProbabilityDomain,
} from './probabilityEngine';
import { BUILT_IN_SCENARIOS } from './scenarios';

test('Phase A: zero-dice domain inference accurately maps Persian commands across genres', () => {
  assert.equal(inferProbabilityDomain({ rawCommand: 'مخفیانه قفل در سردابه را باز می‌کنم' }), 'stealth');
  assert.equal(inferProbabilityDomain({ rawCommand: 'طومار باستانی و کتیبه رونی را رمزگشایی می‌کنم' }), 'lore_tech');
  assert.equal(inferProbabilityDomain({ rawCommand: 'در را با زور می‌شکنم' }), 'force');
  assert.equal(inferProbabilityDomain({ intent: 'NEGOTIATE', channel: 'bribery_incentive' }), 'persuasion');
  assert.equal(inferProbabilityDomain({ intent: 'ACCUSE', rawCommand: 'تشخیص دروغ از لحن متهم' }), 'insight');
});

test('Phase A: D&D ability scores deterministically shift action probability without dice', () => {
  const dnd = BUILT_IN_SCENARIOS.find((s) => s.id === 'dragonspire_dnd')!;

  const highDexRogue = buildPlayerCharacterProfile(dnd.characterCreation!, {
    customName: 'سیلین چابک',
    raceId: 'elf',
    classId: 'rogue',
    baseStats: { STR: 8, DEX: 15, CON: 12, INT: 14, WIS: 10, CHA: 13 },
  });
  const lowDexCleric = buildPlayerCharacterProfile(dnd.characterCreation!, {
    customName: 'آلدرک سنگین',
    raceId: 'dwarf',
    classId: 'cleric',
    baseStats: { STR: 12, DEX: 8, CON: 15, INT: 10, WIS: 15, CHA: 12 },
  });

  const sRogue = createSessionFromScenario(dnd, 'detective', highDexRogue);
  const sCleric = createSessionFromScenario(dnd, 'detective', lowDexCleric);

  const rogueActor = sRogue.actors.find((a) => a.id === sRogue.activeActorId)!;
  const clericActor = sCleric.actors.find((a) => a.id === sCleric.activeActorId)!;

  const pRogueStealth = evaluateActionProbability({
    session: sRogue,
    actor: rogueActor,
    intent: 'STEALTH_ACT',
    rawCommand: 'حرکت بی‌صدا و عبور مخفیانه از کنار تله‌های تالار',
  });
  const pClericStealth = evaluateActionProbability({
    session: sCleric,
    actor: clericActor,
    intent: 'STEALTH_ACT',
    rawCommand: 'حرکت بی‌صدا و عبور مخفیانه از کنار تله‌های تالار',
  });

  assert.equal(pRogueStealth.domain, 'stealth');
  assert.ok(
    pRogueStealth.score > pClericStealth.score + 10,
    `Expected Elf Rogue (${pRogueStealth.score}%) >> Dwarf Cleric (${pClericStealth.score}%) in stealth`
  );
  // Deterministic: evaluating twice gives exact same score (zero random dice)
  const repeat = evaluateActionProbability({
    session: sRogue,
    actor: rogueActor,
    intent: 'STEALTH_ACT',
    rawCommand: 'حرکت بی‌صدا و عبور مخفیانه از کنار تله‌های تالار',
  });
  assert.equal(repeat.score, pRogueStealth.score);
});

test('Phase A: non-D&D murder & detective scenarios incorporate trust, evidence, fatigue, and attach probability to GameEvent', () => {
  const murder = BUILT_IN_SCENARIOS.find((s) => s.id === 'ravenwood_murder')!;
  const session = createSessionFromScenario(murder, 'detective');
  const detective = session.actors.find((a) => a.id === session.activeActorId)!;
  const clara = session.actors.find((a) => a.id === 'act_rw_clara')!;

  const beforeEvidence = evaluateActionProbability({
    session,
    actor: detective,
    intent: 'ACCUSE',
    rawCommand: 'گفتگو و بررسی تناقض‌های کلارا',
    targetActor: clara,
  });

  // Unlock supporting evidence + build trust
  session.evidence[0].discoveredBy.push(session.activeFactionId);
  session.relationships.push({
    fromId: clara.id,
    toId: detective.id,
    trust: 80,
    suspicion: 10,
    loyalty: 60,
    respect: 75,
    fear: 5,
    anger: 0,
    affinity: 70,
    resentment: 0,
    historyNotes: [],
  });

  const afterEvidence = evaluateActionProbability({
    session,
    actor: detective,
    intent: 'ACCUSE',
    rawCommand: 'گفتگو و بررسی تناقض‌های کلارا',
    targetActor: clara,
  });

  assert.ok(
    afterEvidence.score > beforeEvidence.score,
    `Expected trust + evidence (${afterEvidence.score}%) > baseline (${beforeEvidence.score}%)`
  );

  // Run an actual action turn and confirm GameEvent carries probability
  const result = resolveAction(session, {
    rawCommand: 'بررسی دقیق میز کتابخانه و فنجان چای',
    targetLocationId: 'loc_rw_library',
  });
  assert.ok(result.event.probability, 'Action event must include probability assessment');
  assert.ok(result.event.probability!.score >= 5 && result.event.probability!.score <= 95);
});
