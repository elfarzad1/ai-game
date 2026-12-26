import test from 'node:test';
import assert from 'node:assert/strict';
import {
  autoRepairDraftForSolvability,
  compileDraftToScenarioBlueprint,
  createEmptyWizardDraft,
  draftFromScenarioBlueprint,
  generateOfflineCharacters,
  generateOfflineKnowledgeMatrix,
  generateOfflinePlotBundle,
  getEraLabelForYear,
  getGenreRulePreset,
  mergeAICharacters,
  mergeAIKnowledgeMatrix,
  mergeAIPlotBundle,
  parseRawStoryTextToDraft,
} from './scenarioBuilder';
import { BUILT_IN_SCENARIOS } from './scenarios';
import { runScenarioSimulation, validateScenario } from './validator';
import { createSessionFromScenario } from './actionResolver';
import { getVisibleKnowledgeForActor } from './knowledge';
import { exportScenarioBlueprintAsJson, parseImportedJsonArtifact } from './storage';

test('getEraLabelForYear and getGenreRulePreset adapt rules and limits to genre and historical year', () => {
  const era1925 = getEraLabelForYear(1925);
  const era1984 = getEraLabelForYear(1984);
  const era2026 = getEraLabelForYear(2026);

  assert.ok(era1925.includes('1925'));
  assert.ok(era1984.includes('1984'));
  assert.ok(era2026.includes('2026'));

  const horror1984 = getGenreRulePreset('horror', 'hard', 1984);
  const comedy2026 = getGenreRulePreset('comedy', 'easy', 2026);
  const detective2026 = getGenreRulePreset('detective', 'normal', 2026);

  assert.equal(horror1984.category, 'survival_mystery');
  assert.equal(comedy2026.category, 'heist_crime');
  assert.equal(detective2026.category, 'investigation');
  assert.ok(horror1984.domainRules.enabledPacks.includes('temporal_era'));
  assert.ok(horror1984.domainRules.maxConcurrentTasksPerFaction < comedy2026.domainRules.maxConcurrentTasksPerFaction);
  assert.ok(horror1984.budgetAmount < comedy2026.budgetAmount);
});

test('compileDraftToScenarioBlueprint produces valid and 3-bot solvable blueprints across all tones with and without AI opponent', () => {
  const cases: Array<{ tone: 'detective' | 'horror' | 'comedy'; year: number; hasOpponent: boolean }> = [
    { tone: 'detective', year: 1984, hasOpponent: true },
    { tone: 'horror', year: 1978, hasOpponent: false },
    { tone: 'comedy', year: 2026, hasOpponent: true },
  ];

  for (const cfg of cases) {
    const draft = createEmptyWizardDraft(cfg.tone);
    draft.title = `پرونده تست ${cfg.tone}`;
    draft.storyYear = cfg.year;
    draft.eraLabel = getEraLabelForYear(cfg.year);
    draft.setting = 'عمارت آزمایشی متروکه';
    draft.corePremise = 'یک شیء کلیدی در شب بارانی ناپدید شده است.';
    draft.hasOpponent = cfg.hasOpponent;

    const plot = generateOfflinePlotBundle(draft);
    draft.canon = plot.canon;
    draft.locations = plot.locations;
    draft.evidence = plot.evidence;
    draft.chapters = plot.chapters;
    draft.tasks = plot.tasks;
    draft.actors = generateOfflineCharacters(draft);
    draft.knowledgeMatrix = generateOfflineKnowledgeMatrix(draft);

    const bp = compileDraftToScenarioBlueprint(draft);
    assert.equal(bp.storyYear, cfg.year);
    assert.equal(bp.defaultTone, cfg.tone);
    assert.equal(bp.advisors[0].messages.length, 0);

    const hasAiFaction = bp.factions.some((f) => f.controller === 'ai');
    assert.equal(hasAiFaction, cfg.hasOpponent);

    const validation = validateScenario(bp);
    assert.equal(validation.valid, true, `Validation failed for ${cfg.tone}: ${JSON.stringify(validation.issues)}`);

    const sim = runScenarioSimulation(bp);
    assert.equal(sim.solvable, true, `Simulation not solvable for ${cfg.tone}: ${sim.summary}`);

    // Turn-0 spoiler isolation: culprit secret must NOT be visible to player at start
    const session = createSessionFromScenario(bp, cfg.tone);
    const player = session.actors.find((a) => a.kind === 'player')!;
    const playerKnowledge = getVisibleKnowledgeForActor(session, player.id, player.factionId);
    assert.ok(
      !playerKnowledge.some((k) => k.id === 'kn_culprit_secret'),
      'Player must not know culprit secret at Turn 0'
    );
  }
});

test('parseRawStoryTextToDraft detects genre, historical year, solo mode, and generates solvable structure', () => {
  const raw = [
    'راز آزمایشگاه متروکه سال 1982',
    'در یک شب ترسناک و پر از وحشت، پرونده آزمایش قدیمی ناپدید شد و تنها به‌صورت تک‌نفره باید حقیقت را کشف کرد.',
    'مکان: ساختمان بایگانی زیرزمینی',
  ].join('\n');

  const draft = parseRawStoryTextToDraft(raw);
  assert.equal(draft.tone, 'horror');
  assert.equal(draft.storyYear, 1982);
  assert.equal(draft.hasOpponent, false);
  assert.ok(draft.canon.length >= 3);
  assert.ok(draft.locations.length >= 3);
  assert.ok(draft.actors.some((a) => a.kind === 'player'));

  const bp = compileDraftToScenarioBlueprint(draft);
  assert.equal(validateScenario(bp).valid, true);
  assert.equal(runScenarioSimulation(bp).solvable, true);
});

test('merge helpers normalize malformed or partial AI JSON payloads safely', () => {
  const draft = createEmptyWizardDraft('detective');
  draft.hasOpponent = false;

  const withPlot = mergeAIPlotBundle(draft, {
    canon: [
      { id: 'c1', category: 'culprit', title: 'مظنون', truth: 'Arthur به اتاق سرور رفت.' },
      { id: 'c2', category: 'motive', title: 'انگیزه', truth: 'پوشش بدهی.' },
    ],
    locations: [
      { id: 'r1', name: 'لابی', description: 'ورودی', connectedTo: [] },
      { id: 'r2', name: 'بایگانی', description: 'اسناد', connectedTo: ['missing_id'] },
    ],
    evidence: [
      { id: 'e1', title: 'کلید', summary: 'رد کلید', kind: 'false_lead', locationId: 'invalid_room' },
      { id: 'e2', title: 'رسید', summary: 'رسید امضاشده', kind: 'false_lead', locationId: 'r2' },
    ],
    chapters: [
      { number: 1, title: 'فصل اول', summary: 'آغاز', startTurn: 0 },
      { number: 2, title: 'فصل دوم', summary: 'پایان', startTurn: 3 },
    ],
    tasks: [
      { id: 't1', title: 'شروع', description: 'بررسی', type: 'MAIN', durationMinutes: 20, dependsOnTaskIds: ['t1', 'ghost'] },
      { id: 't2', title: 'جمع‌بندی', description: 'اتهام', type: 'MAIN', durationMinutes: 25, dependsOnTaskIds: ['t1'] },
    ],
  });

  // Graph is normalized to bidirectional reachability and self-loop task deps are stripped
  assert.ok(withPlot.locations[0].connectedTo.includes('r2'));
  assert.ok(withPlot.locations[1].connectedTo.includes('r1'));
  assert.equal(withPlot.tasks[0].dependsOnTaskIds.length, 0);
  // At least 2 non-false_lead evidence clues enforced
  assert.ok(withPlot.evidence.filter((e) => e.kind !== 'false_lead').length >= 2);

  const withActors = mergeAICharacters(withPlot, {
    actors: [
      { id: 'a1', name: 'Julian Vance', roleTitle: 'کارآگاه', kind: 'ai_opponent', locationId: 'missing' },
      { id: 'a2', name: 'Clara Ward', roleTitle: 'بایگان', kind: 'npc', locationId: 'r2' },
    ],
  });

  // When hasOpponent=false, ai_opponent is downgraded and a player actor is guaranteed
  assert.equal(withActors.actors.some((a) => a.kind === 'player'), true);
  assert.equal(withActors.actors.some((a) => a.kind === 'ai_opponent'), false);

  const withMatrix = mergeAIKnowledgeMatrix(withActors, {
    knowledge: [
      {
        id: 'k1',
        title: 'حقیقت کلیدی',
        content: 'درب بایگانی ساعت ۲۱ باز شده بود.',
        isTrue: true,
        locationId: 'r2',
        revealCondition: 'بازرسی بایگانی',
        actorAccess: { a1: 'blind_spot', 'Clara Ward': 'knows_start' },
      },
    ],
  });

  assert.equal(withMatrix.knowledgeMatrix.length, 1);
  assert.equal(withMatrix.knowledgeMatrix[0].actorAccess.a1, 'blind_spot');
  assert.equal(withMatrix.knowledgeMatrix[0].actorAccess.a2, 'knows_start');
});

test('autoRepairDraftForSolvability repairs disconnected and empty drafts into valid solvable blueprints', () => {
  const broken = createEmptyWizardDraft('comedy');
  broken.title = 'پرونده ناقص';
  broken.totalTimeMinutes = 30;
  broken.locations = [
    { id: 'x1', name: 'اتاق A', description: 'توضیح A', securityLevel: 1, environmentalCondition: 'عادی', connectedTo: [] },
  ];
  broken.tasks = [
    { id: 'tk1', title: 'کار اول', description: 'توضیح', type: 'MAIN', durationMinutes: 120, dependsOnTaskIds: ['tk1'] },
  ];
  broken.endings = [];

  const repaired = autoRepairDraftForSolvability(broken);
  assert.ok(repaired.locations.length >= 2);
  assert.ok(repaired.totalTimeMinutes >= 105);
  assert.ok(repaired.endings.some((e) => e.kind === 'victory'));
  assert.ok(repaired.endings.some((e) => e.kind === 'failure'));

  const bp = compileDraftToScenarioBlueprint(repaired);
  assert.equal(validateScenario(bp).valid, true);
  assert.equal(runScenarioSimulation(bp).solvable, true);
});

test('draftFromScenarioBlueprint round-trips built-in scenario without losing validity or solvability', () => {
  const roundTripDraft = draftFromScenarioBlueprint(BUILT_IN_SCENARIOS[0]);
  assert.equal(roundTripDraft.title, BUILT_IN_SCENARIOS[0].title);
  assert.equal(roundTripDraft.plotApproved, true);

  const recompiled = compileDraftToScenarioBlueprint(roundTripDraft);
  assert.equal(validateScenario(recompiled).valid, true);
  assert.equal(runScenarioSimulation(recompiled).solvable, true);
});

test('exportScenarioBlueprintAsJson and parseImportedJsonArtifact detect custom scenario vs game session JSON cleanly', () => {
  const bp = BUILT_IN_SCENARIOS[0];
  const exportedScenario = exportScenarioBlueprintAsJson(bp);
  const importedScenario = parseImportedJsonArtifact(exportedScenario);
  assert.equal(importedScenario.ok, true);
  assert.equal(importedScenario.kind, 'scenario');
  assert.equal(importedScenario.scenario?.title, bp.title);

  const session = createSessionFromScenario(bp, 'detective');
  const importedSession = parseImportedJsonArtifact(JSON.stringify({ session }));
  assert.equal(importedSession.ok, true);
  assert.equal(importedSession.kind, 'session');
  assert.equal(importedSession.session?.scenarioId, bp.id);

  const bad = parseImportedJsonArtifact('{invalid');
  assert.equal(bad.ok, false);
});
