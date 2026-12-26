import test from 'node:test';
import assert from 'node:assert/strict';
import { createSessionFromScenario } from './actionResolver';
import {
  auditNarrationWithCritic,
  checkTemporalEraText,
} from './consistencyCritic';
import { BUILT_IN_SCENARIOS } from './scenarios';
import { applyServerNarrationCritic } from '../server/aiCore';

test('Phase B: temporal era guard blocks modern tech in 1982 manor and 1347 D&D fantasy', () => {
  const dnd = BUILT_IN_SCENARIOS.find((s) => s.id === 'dragonspire_dnd')!;
  const sDnd = createSessionFromScenario(dnd, 'detective');
  const fallbackDnd = 'قهرمان مشعل را بالا می‌گیرد و کتیبه سنگی را می‌خواند.';

  const phoneLeak = auditNarrationWithCritic(
    'قهرمان گوشی موبایل خود را درآورد و با GPS مسیر سردابه را چک کرد.',
    sDnd,
    sDnd.activeActorId,
    sDnd.activeFactionId,
    fallbackDnd
  );
  assert.equal(phoneLeak.ok, false);
  assert.equal(phoneLeak.sanitizedText, fallbackDnd);
  assert.ok(phoneLeak.violations.some((v) => v.code === 'TEMPORAL_ERA_VIOLATION'));

  const electricLeak = checkTemporalEraText('کلید برق آسانسور را زد.', 1347);
  assert.ok(electricLeak.some((v) => v.code === 'FANTASY_ERA_VIOLATION'));

  // Clean fantasy narration passes with zero violations
  const cleanDnd = auditNarrationWithCritic(
    'باد سردی از شکاف دروازه سنگی می‌وزد و کتیبه‌های رونی کم‌نور می‌درخشند.',
    sDnd,
    sDnd.activeActorId,
    sDnd.activeFactionId,
    fallbackDnd
  );
  assert.equal(cleanDnd.ok, true);
  assert.equal(cleanDnd.violations.length, 0);
});

test('Phase B: anti-spoiler guard blocks locked secret terms, premature culprit leaks, and hidden NPC hallucinations across scenarios', () => {
  const murder = BUILT_IN_SCENARIOS.find((s) => s.id === 'ravenwood_murder')!;
  const sMurder = createSessionFromScenario(murder, 'detective');
  const fallback = 'آرتور ونس لبه‌های میز کتابخانه را با دقت بررسی می‌کند.';

  // 1) Locked secret phrase leak (account ledger not yet discovered)
  const secretLeak = auditNarrationWithCritic(
    'در کشو اسناد حساب صوری و کسری سنگین بنیاد ریون‌وود پیدا شد.',
    sMurder,
    sMurder.activeActorId,
    sMurder.activeFactionId,
    fallback
  );
  assert.equal(secretLeak.ok, false);
  assert.equal(secretLeak.sanitizedText, fallback);

  // 2) Undiscovered hidden NPC leak (Owen Price starts hidden)
  const hiddenActorLeak = auditNarrationWithCritic(
    'ناگهان اوئن پرایس از پشت قفسه بیرون آمد و اعتراف کرد.',
    sMurder,
    sMurder.activeActorId,
    sMurder.activeFactionId,
    fallback
  );
  assert.equal(hiddenActorLeak.ok, false);
  assert.ok(hiddenActorLeak.violations.some((v) => v.code === 'HIDDEN_ACTOR_LEAK'));

  // 3) Premature culprit declaration before proof
  const culpritLeak = auditNarrationWithCritic(
    'حالا آشکار است که قاتل اصلی جولیان است که همه چیز را طراحی کرد.',
    sMurder,
    sMurder.activeActorId,
    sMurder.activeFactionId,
    fallback
  );
  assert.equal(culpritLeak.ok, false);
  assert.ok(culpritLeak.violations.some((v) => v.code === 'PREMATURE_CULPRIT_LEAK'));
});

test('Phase B: low-reliability statement overstatement is softened with warn without extra LLM tokens, and server guard catches forbidden terms', () => {
  const case7 = BUILT_IN_SCENARIOS[0];
  const session = createSessionFromScenario(case7, 'detective');
  const witness = session.actors.find((a) => a.kind === 'npc')!;
  witness.discoveredByPlayer = true;
  witness.statements = [
    {
      turn: 1,
      text: 'فکر کنم مردی با کت خاکستری آنجا بود.',
      mood: 'ANXIOUS',
      tone: 'neutral',
      reliabilityPercent: 32,
    },
  ];
  const firstToken = witness.name.split(/\s+/)[0];
  const fallback = 'اظهارات ثبت شد و نیازمند بررسی بیشتر است.';

  const overstated = auditNarrationWithCritic(
    `گفته ${firstToken} مدرک قطعی و غیرقابل انکار برای حل پرونده است.`,
    session,
    session.activeActorId,
    session.activeFactionId,
    fallback
  );
  assert.equal(overstated.ok, true);
  assert.ok(overstated.violations.some((v) => v.code === 'UNRELIABLE_CERTAINTY_WARN'));
  assert.ok(overstated.sanitizedText.includes('نیازمند راستی‌آزمایی'));

  const serverCheck = applyServerNarrationCritic(
    'او پیامک واتساپ خود را چک کرد.',
    { storyYear: 1982, currentLocation: 'سالن اصلی' },
    false
  );
  assert.equal(serverCheck.filtered, true);
});
