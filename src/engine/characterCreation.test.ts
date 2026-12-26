import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DND_CHARACTER_CREATION_CONFIG,
  applyPlayerCharacterProfileToSession,
  buildPlayerCharacterProfile,
  calculateAbilityModifier,
  calculatePointBuySpent,
  createDefaultCharacterSelection,
  formatModifier,
} from './characterCreation';
import { BUILT_IN_SCENARIOS } from './scenarios';
import { createSessionFromScenario } from './actionResolver';
import { runScenarioSimulation, validateScenario } from './validator';

test('ability modifier calculation and formatting follow D&D 5e rules', () => {
  assert.equal(calculateAbilityModifier(8), -1);
  assert.equal(calculateAbilityModifier(10), 0);
  assert.equal(calculateAbilityModifier(12), 1);
  assert.equal(calculateAbilityModifier(15), 2);
  assert.equal(calculateAbilityModifier(17), 3);
  assert.equal(calculateAbilityModifier(18), 4);
  assert.equal(formatModifier(3), '+3');
  assert.equal(formatModifier(0), '+0');
  assert.equal(formatModifier(-1), '-1');
});

test('all default class recommended base arrays stay within 27-point-buy budget', () => {
  for (const cls of DND_CHARACTER_CREATION_CONFIG.classes) {
    const spent = calculatePointBuySpent(cls.recommendedBase, DND_CHARACTER_CREATION_CONFIG);
    assert.ok(
      spent <= DND_CHARACTER_CREATION_CONFIG.pointBuyBudget,
      `Class ${cls.id} spends ${spent} > ${DND_CHARACTER_CREATION_CONFIG.pointBuyBudget}`
    );
  }
});

test('race bonuses stack cleanly onto base stats and update modifiers', () => {
  const selection = createDefaultCharacterSelection(DND_CHARACTER_CREATION_CONFIG);
  selection.customName = 'آریا استورم';
  selection.raceId = 'elf';
  selection.classId = 'rogue';
  selection.baseStats = { STR: 8, DEX: 15, CON: 12, INT: 14, WIS: 10, CHA: 13 };

  const profile = buildPlayerCharacterProfile(DND_CHARACTER_CREATION_CONFIG, selection);
  assert.equal(profile.raceLabel, 'الف');
  assert.equal(profile.classLabel, 'سرک‌کش (یاغی)');
  assert.equal(profile.finalStats.DEX, 17); // 15 + 2
  assert.equal(profile.finalStats.INT, 15); // 14 + 1
  assert.equal(profile.modifiers.DEX, 3);
  assert.equal(profile.modifiers.INT, 2);
  assert.ok(profile.traits.length >= 2);
});

test('character choices genuinely wire into session stats, stealth, composure, and Turn-0 intro', () => {
  const dndScenario = BUILT_IN_SCENARIOS.find((s) => s.id === 'dragonspire_dnd');
  assert.ok(dndScenario, 'dragonspire_dnd scenario must exist');
  assert.ok(dndScenario.characterCreation?.enabled, 'characterCreation must be enabled');

  // Elf Rogue (high DEX & INT)
  const rogueProfile = buildPlayerCharacterProfile(dndScenario.characterCreation, {
    customName: 'سیلین شبی‌رو',
    raceId: 'elf',
    classId: 'rogue',
    baseStats: { STR: 8, DEX: 15, CON: 12, INT: 14, WIS: 10, CHA: 13 },
  });
  const baseStealth = dndScenario.domainRules.stealthDetectionBase;
  const rogueSession = createSessionFromScenario(dndScenario, 'detective', rogueProfile);
  const roguePlayer = rogueSession.actors.find((a) => a.id === rogueSession.activeActorId)!;

  assert.equal(roguePlayer.name, 'سیلین شبی‌رو');
  assert.equal(rogueSession.playerCharacterProfile?.raceId, 'elf');
  assert.ok(rogueSession.domainRules.stealthDetectionBase < baseStealth, 'High DEX should lower stealth detection');
  assert.equal(roguePlayer.decisionModel?.evidenceStyle, 'analytical');
  assert.ok(rogueSession.eventLog[0].narrativeText.includes('سیلین شبی‌رو'));
  assert.ok(rogueSession.eventLog[0].narrativeText.includes('الف'));

  // Dwarf Fighter (high STR & CON)
  const fighterProfile = buildPlayerCharacterProfile(dndScenario.characterCreation, {
    customName: 'تورین سنگ‌پای',
    raceId: 'dwarf',
    classId: 'fighter',
    baseStats: { STR: 15, DEX: 10, CON: 15, INT: 8, WIS: 12, CHA: 10 },
  });
  const fighterSession = createSessionFromScenario(dndScenario, 'horror', fighterProfile);
  const baseOps = dndScenario.resources.find(
    (r) => r.ownerId === fighterSession.activeFactionId && r.category === 'operational'
  )!;
  const fighterOps = fighterSession.resources.find((r) => r.id === baseOps.id)!;
  const fighterPlayer = fighterSession.actors.find((a) => a.id === fighterSession.activeActorId)!;

  assert.ok(fighterOps.currentAmount > baseOps.currentAmount, 'High STR+CON should grant bonus operational capacity');
  assert.ok(
    (fighterPlayer.deepProfile?.physicalSocial.composure ?? 0) >
      (roguePlayer.deepProfile?.physicalSocial.composure ?? 0),
    'Dwarf Fighter should have higher composure than Elf Rogue'
  );

  // Applying directly also persists safely
  applyPlayerCharacterProfileToSession(fighterSession, rogueProfile);
  assert.equal(fighterSession.playerCharacterProfile?.classId, 'rogue');
});

test('built-in defaults include Murder Mystery and D&D and pass validation & simulation', () => {
  assert.equal(BUILT_IN_SCENARIOS.length, 4);
  assert.equal(BUILT_IN_SCENARIOS[0].id, 'case_archive_7');
  assert.equal(BUILT_IN_SCENARIOS[1].id, 'silent_manor');

  const murder = BUILT_IN_SCENARIOS.find((s) => s.id === 'ravenwood_murder');
  const dnd = BUILT_IN_SCENARIOS.find((s) => s.id === 'dragonspire_dnd');
  assert.ok(murder, 'ravenwood_murder must exist');
  assert.ok(dnd, 'dragonspire_dnd must exist');

  for (const sc of [murder, dnd]) {
    const val = validateScenario(sc);
    assert.equal(val.valid, true, `${sc.id} failed validation: ${JSON.stringify(val.issues.filter((i) => i.severity === 'fail'))}`);
    assert.ok(val.score >= 70, `${sc.id} score ${val.score} < 70`);
    const sim = runScenarioSimulation(sc);
    assert.equal(sim.solvable, true, `${sc.id} is not solvable in simulation`);
    for (const actor of sc.actors) {
      assert.match(actor.name, /^[\u0600-\u06FF\s\u200c]+$/, `Actor name must be Persian script: ${actor.name}`);
    }
    for (const adv of sc.advisors) {
      assert.equal(adv.messages.length, 0, `Advisor ${adv.id} must have 0 Turn-0 messages`);
    }
  }
});
