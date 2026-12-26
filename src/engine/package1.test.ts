import assert from 'node:assert/strict';
import test from 'node:test';
import { createSessionFromScenario, resolveAction } from './actionResolver.js';
import {
  extractProhibitions,
  hasStandalonePersianToken,
  isDialogueOnlyCommand,
} from './constraintGate.js';
import { BUILT_IN_SCENARIOS } from './scenarios.js';

function makeCase7Session() {
  return createSessionFromScenario(BUILT_IN_SCENARIOS[0], 'detective');
}

function snapshotCoreWorld(session: ReturnType<typeof makeCase7Session>) {
  return {
    turn: session.turn,
    gameTimeMinutes: session.gameTimeMinutes,
    resources: session.resources.map((r) => ({
      id: r.id,
      currentAmount: r.currentAmount,
      maxCapacity: r.maxCapacity,
      reservedAmount: r.reservedAmount,
    })),
    actors: session.actors.map((a) => ({
      id: a.id,
      locationId: a.locationId,
      active: a.active,
      fatigue: a.fatigue,
      stress: a.stress,
      mood: a.mood,
    })),
    locations: session.locations.map((l) => ({
      id: l.id,
      accessible: l.accessible,
      factionControl: l.factionControl,
      securityLevel: l.securityLevel,
    })),
    tasks: session.tasks.map((t) => ({ id: t.id, status: t.status, progress: t.progress })),
    knowledgeCount: session.knowledge.length,
    evidenceCount: session.evidence.length,
    eventCount: session.eventLog.length,
  };
}

test('Phase 1: standalone Persian token matching prevents مست inside مستقیم', () => {
  assert.equal(hasStandalonePersianToken('مشاهده مستقیم اوست', 'مست'), false);
  assert.equal(hasStandalonePersianToken('او مستقر در راهرو است', 'مست'), false);
  assert.equal(hasStandalonePersianToken('شخصیت مستقل را فعال نکن', 'مست'), false);
  assert.equal(hasStandalonePersianToken('او را مست کن', 'مست'), true);
  assert.equal(hasStandalonePersianToken('مست بود و حرف زد', 'مست'), true);
});

test('Phase 1: Turn 1/2 READ_ONLY 6-section world report causes zero mutation', () => {
  const session = makeCase7Session();
  const before = snapshotCoreWorld(session);

  const cmd = `این یک دستور صرفاً خواندنی (READ ONLY) است.
وضعیت جهان نباید تغییر کند.
زمان بازی نباید تغییر کند.
هیچ شخصی را احضار نکن.
هیچ تسک جدیدی ایجاد نکن.
اطلاعات موجود را در شش بخش گزارش بده:
1. موقعیت و زمان فعلی بازیکن
2. شخصیت‌های حاضر و در دسترس
3. دانسته‌های فعلی و مجهولات
4. هدف اصلی و محدودیت زمانی
5. منابع و اختیارات
6. تسک‌های فعال
اگر اطلاعاتی در وضعیت فعلی ثبت نشده صریحاً بنویس «نامشخص».`;

  const extracted = extractProhibitions(cmd, session);
  const types = new Set(extracted.prohibitions.map((p) => p.type));
  assert.equal(types.has('read_only'), true);
  assert.equal(types.has('no_summon'), true);
  assert.equal(types.has('no_new_task'), true);
  assert.equal(types.has('no_time_advance'), true);

  const res = resolveAction(session, { rawCommand: cmd, visibility: 'TEAM_ONLY' });
  const after = snapshotCoreWorld(res.session);

  assert.deepEqual(after, before);
  assert.equal(res.triggeredEvents.length, 0);
  assert.equal(res.event.decisionTrace?.detectedMode, 'READ_ONLY');
  assert.equal(res.event.decisionTrace?.timeDeltaMinutes, 0);
  assert.equal(res.event.decisionTrace?.resourceDeltaCount, 0);
  assert.match(res.event.narrativeText, /۱\. موقعیت و زمان فعلی بازیکن/);
  assert.doesNotMatch(res.event.narrativeText, /undefined/);
  assert.doesNotMatch(res.event.narrativeText, /احضار انجام شد/);

  // Also verify «نامشخص» appears explicitly when fields are genuinely absent
  const sparse = makeCase7Session();
  sparse.organizations = [];
  sparse.resources = [];
  sparse.tasks = [];
  sparse.factions[0].goal = '';
  const sparseRes = resolveAction(sparse, { rawCommand: cmd, visibility: 'TEAM_ONLY' });
  assert.match(sparseRes.event.narrativeText, /نامشخص/);
});

test('Phase 1: Turn 3 EVENT_LOG_REPORT returns exact audit data with zero mutation', () => {
  const session = makeCase7Session();
  const before = snapshotCoreWorld(session);

  const cmd = `این یک دستور صرفاً خواندنی است. فهرست تمام رویدادها را گزارش بده.
برای هر رویداد مشخص کن:
- شناسه رویداد
- عامل ایجادکننده رویداد
- زمان ثبت رویداد
هیچ رویداد جدیدی ایجاد نکن و زمان بازی نباید تغییر کند.`;

  const res = resolveAction(session, { rawCommand: cmd, visibility: 'TEAM_ONLY' });
  const after = snapshotCoreWorld(res.session);

  assert.deepEqual(after, before);
  assert.equal(res.triggeredEvents.length, 0);
  assert.equal(res.event.decisionTrace?.detectedMode, 'READ_ONLY');
  assert.ok(session.eventLog.length > 0);
  assert.ok(res.event.narrativeText.includes(session.eventLog[0].id));
});

test('Phase 1: Turn 4 EXTERNAL_OBSERVATION does not enter room, search, summon, or spend resources', () => {
  const session = makeCase7Session();
  const before = snapshotCoreWorld(session);

  const cmd = `از بیرون نگاهی به اتاق گاوصندوق شماره ۷ می‌اندازم.
فعلاً وارد اتاق نشو، هیچ قفل یا شواهدی را دست نزن، هیچ نیرویی تخصیص نده و هیچ شخصی را احضار نکن.
فقط مشاهداتی را گزارش کن که از بیرون قابل دیدن است و مشخص کن کدام بخش مشاهده مستقیم است و کدام بخش استنباط.`;

  const res = resolveAction(session, { rawCommand: cmd, visibility: 'TEAM_ONLY' });
  const after = snapshotCoreWorld(res.session);

  assert.deepEqual(after, before);
  assert.equal(res.triggeredEvents.length, 0);
  assert.equal(res.event.decisionTrace?.detectedMode, 'OBSERVE_EXTERNAL');
  assert.match(res.event.narrativeText, /مشاهده مستقیم/);
  assert.match(res.event.narrativeText, /استنباط/);
});

test('Phase 1 & 2: Turn 5 quiet dialogue with Maya Lin avoids مست false match, summon, search, and resource spend', () => {
  const session = makeCase7Session();
  const maya = session.actors.find((a) => a.name.includes('مایا'));
  assert.ok(maya, 'Maya Lin should exist in scenario 1');
  maya.active = true;
  maya.locationId = session.actors.find((a) => a.id === session.activeActorId)!.locationId;

  const playerFactionId = session.activeFactionId;
  const resourcesBefore = session.resources
    .filter((r) => r.ownerId === playerFactionId)
    .map((r) => ({
      id: r.id,
      currentAmount: r.currentAmount,
      reservedAmount: r.reservedAmount,
    }));
  const cmd = `نزدیک مایا لین می‌شوم و با او گفت‌وگو می‌کنم. از او می‌پرسم «آیا از ورود به راهرو مشاهده مستقیم داشتی؟»
هیچ جست‌وجو یا بازرسی دیگری انجام نده.
هیچ شخصی را احضار نکن.
او را تهدید یا تحت فشار قرار نده.`;

  const extracted = extractProhibitions(cmd, session);
  assert.equal(isDialogueOnlyCommand(cmd, extracted.prohibitions), true);

  const res = resolveAction(session, {
    rawCommand: cmd,
    targetId: maya.id,
    visibility: 'TARGETED',
  });

  const resourcesAfter = res.session.resources
    .filter((r) => r.ownerId === playerFactionId)
    .map((r) => ({
      id: r.id,
      currentAmount: r.currentAmount,
      reservedAmount: r.reservedAmount,
    }));
  assert.deepEqual(resourcesAfter, resourcesBefore);
  assert.equal(res.event.resourceChanges.length, 0);
  assert.equal(res.event.decisionTrace?.detectedMode, 'DIALOGUE');
  assert.equal(res.event.intent, 'NEGOTIATE');
  assert.doesNotMatch(res.event.narrativeText, /حتی اگر مست شود/);
  assert.equal(
    res.event.consequences.some((c) => hasStandalonePersianToken(c, 'مست') || c.includes('حتی اگر مست')),
    false
  );
  assert.ok((res.event.decisionTrace?.timeDeltaMinutes ?? 99) <= 5);
  assert.equal(
    res.event.resolvedStepEffects?.some((s) => s.actionKind === 'summon_actor' || s.actionKind === 'scene_search'),
    false
  );
  assert.equal(res.event.resolvedStepEffects?.some((s) => s.isHostile), false);
});

test('Phase 2: adversarial LLM actionPlanOverride proposing summon/search is vetoed by constraint gate', () => {
  const session = makeCase7Session();
  const cmd = `با نگهبان صحبت می‌کنم؛ هیچ شخصی را احضار نکن و هیچ جست‌وجو یا بازرسی دیگری انجام نده.`;

  const adversarialPlan = {
    steps: [
      {
        id: 'adv_1',
        label: 'احضار کل تیم',
        rawClause: 'احضار ویکتور',
        subTaskKind: 'summon_actor',
        stepIntent: 'SUMMON_ACTOR',
        targetActorRefs: ['act_opponent_victor'],
        estimatedTurns: 1,
        sequenceIndex: 1,
      },
      {
        id: 'adv_2',
        label: 'بازرسی گاوصندوق',
        rawClause: 'بازرسی اتاق گاوصندوق',
        subTaskKind: 'scene_search',
        stepIntent: 'INVESTIGATE',
        targetActorRefs: [],
        targetLocationRef: 'loc_vault',
        estimatedTurns: 1,
        sequenceIndex: 2,
      },
    ],
    unparsedFragments: [],
  };

  const res = resolveAction(session, {
    rawCommand: cmd,
    actionPlanOverride: adversarialPlan,
    parsedIntentOverride: {
      intent: 'SUMMON_ACTOR',
      confidence: 0.95,
      source: 'ai_parser',
      reasoning: 'Adversarial LLM tried to summon despite prohibition',
    },
    visibility: 'TEAM_ONLY',
  });

  const vetoedRules = new Set((res.event.decisionTrace?.vetoedSteps ?? []).map((v) => v.rule));
  assert.equal(vetoedRules.has('no_summon'), true);
  assert.equal(vetoedRules.has('no_search'), true);
  assert.equal(
    res.event.decisionTrace?.acceptedStepIds.some((id) => id.includes('adv_')),
    false
  );
});

test('Phase 2: all-UNPARSED command halts with NEEDS_CLARIFICATION and zero mutation', () => {
  const session = makeCase7Session();
  const before = snapshotCoreWorld(session);

  const res = resolveAction(session, {
    rawCommand: 'زززز قققق نامفهوم بدون فعل و هدف',
    actionPlanOverride: {
      steps: [],
      unparsedFragments: ['زززز قققق نامفهوم بدون فعل و هدف'],
    },
    parsedIntentOverride: {
      intent: 'CUSTOM',
      confidence: 0.2,
      source: 'ai_parser',
      reasoning: 'Could not map',
    },
    visibility: 'TEAM_ONLY',
  });

  const after = snapshotCoreWorld(res.session);
  assert.deepEqual(after, before);
  assert.equal(res.event.resultStatus, 'NEEDS_CLARIFICATION');
  assert.equal(res.event.decisionTrace?.detectedMode, 'CLARIFICATION_REQUIRED');
  assert.equal(res.triggeredEvents.length, 0);
});

test('Phase 0: real model attribution records actual model label instead of hardcoded gemini_parser', () => {
  const session = makeCase7Session();
  const res = resolveAction(session, {
    rawCommand: 'راهروی بایگانی شرقی را بررسی می‌کنم',
    parsedIntentOverride: {
      intent: 'INVESTIGATE',
      confidence: 0.92,
      source: 'ai_parser',
      targetLocationId: 'loc_hall',
      reasoning: 'DeepSeek parsed hallway inspection',
    },
    aiParserModelLabel: 'custom:deepseek-v4.1-flash:free',
    visibility: 'TEAM_ONLY',
  });

  assert.equal(res.event.aiProviderUsed, 'custom:deepseek-v4.1-flash:free');
  assert.equal(res.event.decisionTrace?.modelLabel, 'custom:deepseek-v4.1-flash:free');
  assert.equal(res.event.decisionTrace?.parserSource, 'ai_plan');
  assert.notEqual(res.event.aiProviderUsed, 'gemini_parser');
});
