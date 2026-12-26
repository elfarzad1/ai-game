import test from 'node:test';
import assert from 'node:assert/strict';
import { createSessionFromScenario, resolveAction } from './actionResolver';
import { BUILT_IN_SCENARIOS } from './scenarios';
import {
  decomposeCompoundCommand,
  detectInterrogationTone,
  reconcileParsedIntent,
  sanitizeAiNarration,
} from './commandDecomposer';
import { sortDirectivesForBoard, markDirectiveSeen } from './directives';
import { chooseAutonomousNpcActions } from './aiOpponent';
import { getVisibleActorsForPlayer } from './knowledge';
import type { ParsedActionIntent } from './types';

const case7 = BUILT_IN_SCENARIOS.find((s) => s.id === 'case_archive_7')!;
const manor1982 = BUILT_IN_SCENARIOS.find((s) => s.id === 'silent_manor')!;

test('Phase 1+2+3: Turn 1 compound command decomposes into numbered sub-tasks and answers registries without spoilers', () => {
  const session = createSessionFromScenario(case7, 'detective');
  const compoundCmd =
    'سریعا جستوجوی محیط رو شروع کنید و بررسی کنید چه دوربین هایی توی کدوم مناطق ساختمان وجود داره افرادی که کلید گاوصندوق رو دارن رو بررسی کنید چند نفرن و بگین بیان و اخرین کسی که مدارک رو توی گاو صندوق دیده رو میخوام بدونم چه کسی بوده و ایا شاهدی داشته یا نه';

  const parts = decomposeCompoundCommand(compoundCmd, session, session.activeActorId);
  const kinds = parts.map((p) => p.kind);
  assert.ok(kinds.includes('scene_search'));
  assert.ok(kinds.includes('camera_map'));
  assert.ok(kinds.includes('keyholders'));
  assert.ok(kinds.includes('summon_actor'));
  assert.ok(kinds.includes('last_seen_witness'));

  const res = resolveAction(session, { rawCommand: compoundCmd });
  assert.equal(res.event.intent, 'INVESTIGATE');
  assert.ok(res.event.narrativeText.includes('نقشه پوشش دوربین‌ها'));
  assert.ok(res.event.narrativeText.includes('3 نفر'));
  assert.ok(res.event.narrativeText.includes('ویکتور مرسر'));
  assert.ok(res.event.narrativeText.includes('شاهد'));
  // Zero spoilers before Turn 3 unlock!
  assert.equal(res.event.narrativeText.includes('۱۵ دقیقه‌ای'), false);
  assert.equal(res.event.narrativeText.includes('کلید یدکی'), false);

  const dirs = res.session.directives ?? [];
  assert.ok(dirs.length >= 5, `Expected >=5 directives, got ${dirs.length}`);
  assert.ok(dirs.every((d) => d.hasNewUpdate));
  const sceneDir = dirs.find((d) => d.kind === 'scene_search')!;
  assert.equal(sceneDir.status, 'IN_PROGRESS');
  assert.equal(sceneDir.turnsRemaining, 2);
});

test('Phase 1: reconcileParsedIntent prevents AI parser from hijacking Persian recap, profile, summon, and Maya Lin dialogue', () => {
  const session = createSessionFromScenario(case7, 'detective');
  const badConsult: ParsedActionIntent = {
    intent: 'CONSULT_ADVISOR',
    confidence: 0.9,
    source: 'ai_parser',
  };
  const badShare: ParsedActionIntent = {
    intent: 'SHARE_KNOWLEDGE',
    confidence: 0.9,
    source: 'ai_parser',
  };
  const badInvestigate: ParsedActionIntent = {
    intent: 'INVESTIGATE',
    confidence: 0.9,
    source: 'ai_parser',
  };

  const recap = reconcileParsedIntent(
    'خلاصه اتفاقات تا الان رو از نفر اصلی گروه میخوام',
    { intent: 'CUSTOM', confidence: 0.4, source: 'rule_engine' },
    badShare,
    session,
    session.activeActorId
  );
  assert.equal(recap.intent, 'TEAM_BRIEF');

  const profile = reconcileParsedIntent(
    'اطلاعات سارا رو میخوام ببینم چیه',
    { intent: 'CUSTOM', confidence: 0.4, source: 'rule_engine' },
    badConsult,
    session,
    session.activeActorId
  );
  assert.equal(profile.intent, 'TEAM_BRIEF');
  assert.equal(profile.targetActorId, 'act_advisor_sara');

  const summon = reconcileParsedIntent(
    'ویکتور را احضار کنید و با روانشناس جداگانه بازجویی کنید',
    { intent: 'CUSTOM', confidence: 0.4, source: 'rule_engine' },
    badConsult,
    session,
    session.activeActorId
  );
  assert.equal(summon.intent, 'SUMMON_ACTOR');
  assert.equal(summon.targetActorId, 'act_npc_farhad');

  const talkMaya = reconcileParsedIntent(
    'با مایا صحبت کن ببین چی دیده',
    { intent: 'CUSTOM', confidence: 0.4, source: 'rule_engine' },
    badInvestigate,
    session,
    session.activeActorId
  );
  assert.equal(talkMaya.intent, 'NEGOTIATE');
});

test('Phase 1: TEAM_BRIEF gives honest internal summary without SHARE_KNOWLEDGE rival error', () => {
  const session = createSessionFromScenario(case7, 'detective');
  const res = resolveAction(session, {
    rawCommand: 'خلاصه اتفاقات پرونده تا الان رو بهم بده',
  });
  assert.equal(res.event.intent, 'TEAM_BRIEF');
  assert.equal(res.event.resultStatus, 'SUCCESS');
  assert.ok(res.event.narrativeText.includes('خلاصه گزارش داخلی'));
  assert.equal(res.event.narrativeText.includes('گیرنده انتخابی مجاز نیست'), false);
});

test('Phase 1: anti-spoiler narration guard catches leaked clues and wrong room names', () => {
  const session = createSessionFromScenario(case7, 'detective');
  const fallback = 'بررسی اولیه در اتاق لاگ و دوربین‌ها آغاز شد.';

  const leaked = sanitizeAiNarration(
    'وقفه ۱۵ دقیقه‌ای دوربین ساعت ۲۳:۴۰ پیدا شد.',
    session,
    session.activeActorId,
    session.activeFactionId,
    fallback
  );
  assert.equal(leaked.sanitized, true);
  assert.equal(leaked.text, fallback);

  // Move player to server room and check wrong-room hallucination
  const player = session.actors.find((a) => a.id === session.activeActorId)!;
  player.locationId = 'loc_server';
  const wrongRoom = sanitizeAiNarration(
    'وارد راهروی بایگانی می‌شوید و در تاریکی می‌گردید.',
    session,
    player.id,
    player.factionId,
    fallback
  );
  assert.equal(wrongRoom.sanitized, true);
  assert.equal(wrongRoom.text, fallback);
});

test('Phase 2: board sorts newly updated directives to top and updates cleanly after 2-turn completion', () => {
  let session = createSessionFromScenario(case7, 'detective');
  session = resolveAction(session, {
    rawCommand: 'جستوجوی محیط و بررسی نقشه دوربین‌ها',
  }).session;

  // Acknowledge all turn-1 updates so we can verify turn-3 completion bubbles to top
  for (const d of session.directives ?? []) {
    markDirectiveSeen(session, d.id);
  }
  assert.equal((session.directives ?? []).some((d) => d.hasNewUpdate), false);

  session = resolveAction(session, { rawCommand: 'استراحت کوتاه', intentOverride: 'REST_RECOVER' }).session;
  session = resolveAction(session, { rawCommand: 'استراحت کوتاه', intentOverride: 'REST_RECOVER' }).session;

  const sorted = sortDirectivesForBoard(session.directives ?? []);
  const completedScene = sorted.find((d) => d.kind === 'scene_search')!;
  assert.equal(completedScene.status, 'COMPLETED');
  assert.equal(completedScene.hasNewUpdate, true);
  assert.equal(sorted[0].hasNewUpdate, true);
});

test('Phase 3: SUMMON_ACTOR + accusing interrogation + psychologist shift moods realistically and record contradictions', () => {
  let session = createSessionFromScenario(case7, 'detective');
  assert.equal(detectInterrogationTone('با روانشناس استرسش را چک کن'), 'psychologist');
  assert.equal(detectInterrogationTone('تو مقصر هستی و دروغ می‌گویی'), 'accusing');

  const victorBefore = session.actors.find((a) => a.id === 'act_npc_farhad')!;
  const stressBefore = victorBefore.stress;

  session = resolveAction(session, {
    rawCommand: 'ویکتور را جداگانه احضار کنید و با روانشناس بیاورید',
  }).session;

  const victorAfterSummon = session.actors.find((a) => a.id === 'act_npc_farhad')!;
  assert.ok(victorAfterSummon.stress > stressBefore);
  assert.equal(victorAfterSummon.locationId, session.actors.find((a) => a.id === session.activeActorId)!.locationId);
  assert.notEqual(victorAfterSummon.mood, 'HOPEFUL');

  // Accusing interrogation lowers trust, raises stress, and cracks Victor's contradiction testimony
  const relBefore = session.relationships.find((r) => r.fromId === 'act_npc_farhad' && r.toId === session.activeActorId)!.trust;
  const interrogate = resolveAction(session, {
    rawCommand: 'بازجویی از Victor Mercer با فشار و اتهام مستقیم درباره دروغ گفتن',
  });
  const victorAfterAccuse = interrogate.session.actors.find((a) => a.id === 'act_npc_farhad')!;
  const relAfter = interrogate.session.relationships.find((r) => r.fromId === 'act_npc_farhad' && r.toId === session.activeActorId)!.trust;

  assert.ok(relAfter < relBefore);
  assert.ok(victorAfterAccuse.statements && victorAfterAccuse.statements.length >= 1);
  assert.ok(interrogate.event.narrativeText.includes('فشار مالی') || interrogate.event.narrativeText.includes('ساعت ۲۱'));
});

test('Phase 3: Maya Lin ALWAYS delivers unique witness testimony even after camera log evidence is unlocked', () => {
  let session = createSessionFromScenario(case7, 'detective');
  // Activate Maya Lin and simulate ev_camera_gap already discovered in Turn 3
  const maya = session.actors.find((a) => a.id === 'act_hidden_witness')!;
  maya.active = true;
  maya.locationId = 'loc_server';
  const camEv = session.evidence.find((e) => e.id === 'ev_camera_gap')!;
  camEv.discoveredBy.push('fac_bureau', session.activeActorId);
  const camKn = session.knowledge.find((k) => k.id === 'kn_sec_cam')!;
  camKn.discoveredBy.push('fac_bureau', session.activeActorId);

  const player = session.actors.find((a) => a.id === session.activeActorId)!;
  player.locationId = 'loc_server';

  const talk = resolveAction(session, {
    rawCommand: 'گفتگو دوستانه با Maya Lin درباره اتفاقات شیفت شب',
  });
  assert.equal(talk.event.intent, 'NEGOTIATE');
  assert.equal(talk.event.narrativeText.includes('اطلاعات جدیدی خارج از آنچه قبلاً می‌گفت'), false);
  assert.ok(talk.event.narrativeText.length > 40);
  const updatedMaya = talk.session.actors.find((a) => a.id === 'act_hidden_witness')!;
  assert.ok((updatedMaya.statements?.length ?? 0) >= 1);
});

test('Phase 3: autonomous NPC lines avoid immediate repetition and 1982 scenario has zero digital cameras', () => {
  const session = createSessionFromScenario(case7, 'detective');
  session.turn = 2;
  const firstBatch = chooseAutonomousNpcActions(session, session.activeActorId);
  const firstSara = firstBatch.find((b) => b.actorId === 'act_advisor_sara')?.narrative;
  assert.ok(firstSara);
  // Push memory so next turn must rotate to a different line
  const sara = session.actors.find((a) => a.id === 'act_advisor_sara')!;
  sara.memory = [{ turn: 2, summary: firstSara! }];
  session.npcLastActionTurn = { act_advisor_sara: 2 };
  session.turn = 4;
  const secondBatch = chooseAutonomousNpcActions(session, session.activeActorId);
  const secondSara = secondBatch.find((b) => b.actorId === 'act_advisor_sara')?.narrative;
  assert.ok(secondSara);
  assert.notEqual(secondSara, firstSara);

  const s1982 = createSessionFromScenario(manor1982, 'horror');
  assert.ok((s1982.registries?.cameras ?? []).every((c) => c.status === 'none_in_era'));
});

test('Discovery gating: only the player is listed at Turn 0; other characters appear only once introduced in the story', () => {
  const session0 = createSessionFromScenario(case7, 'detective');
  const turn0Visible = getVisibleActorsForPlayer(session0).map((a) => a.name);
  assert.deepEqual(turn0Visible, ['آرتور ونس']);

  // Compound Turn 1 command mentions ویکتور مرسر (keyholders + last seen + summon)
  // and triggers سارا بروکس' visible field report; مارکوس هیل & مایا لین are NOT introduced yet.
  const turn1 = resolveAction(session0, {
    rawCommand:
      'سریعا جستوجوی محیط رو شروع کنید و افرادی که کلید گاوصندوق رو دارن رو بررسی کنید چند نفرن و بگین بیان',
  }).session;

  const turn1Visible = getVisibleActorsForPlayer(turn1).map((a) => a.name);
  assert.ok(turn1Visible.includes('آرتور ونس'));
  assert.ok(turn1Visible.includes('ویکتور مرسر'));
  assert.ok(turn1Visible.includes('سم میلر'));
  assert.ok(turn1Visible.includes('توماس ویتاکر'));
  assert.equal(turn1Visible.includes('مارکوس هیل'), false);
  assert.equal(turn1Visible.includes('مایا لین'), false);

  const victor = turn1.actors.find((a) => a.name === 'ویکتور مرسر')!;
  assert.equal(victor.discoveredByPlayer, true);
  assert.equal(victor.discoveredAtTurn, 1);

  // Interrogating Sam Miller gives authentic guard-shift testimony (sealed emergency key)
  const talkSam = resolveAction(turn1, {
    rawCommand: 'از سم میلر بپرس وضعیت کلید اضطراری و گشت شب چی بوده',
  });
  assert.equal(talkSam.event.intent, 'NEGOTIATE');
  assert.ok(talkSam.event.narrativeText.includes('پلمپ') || talkSam.event.narrativeText.includes('کلید اضطراری'));

  // Calling Thomas Whitaker gives his off-site alibi and key policy testimony
  const talkThomas = resolveAction(talkSam.session, {
    rawCommand: 'با توماس ویتاکر صحبت کن و بپرس کجا بوده و درباره کلیدها چی می‌دونه',
  });
  assert.equal(talkThomas.event.intent, 'NEGOTIATE');
  assert.ok(talkThomas.event.narrativeText.includes('خارج از شهر') || talkThomas.event.narrativeText.includes('سه کلید'));

  // Dynamic character materialization: adding a new keyholder name without actorId promotes them to a real ActorState
  const customSession = createSessionFromScenario(case7, 'detective');
  customSession.registries!.keyholders.push({
    id: 'kh_extra',
    name: 'هنری کلارک',
    roleTitle: 'مسئول بایگانی قدیم',
    keyType: 'کلید انبار قدیمی',
    status: 'on_site',
    note: '۱۰ سال پیش بایگانی را تحویل گرفته است.',
    discovered: false,
  });
  const afterDynamic = resolveAction(customSession, {
    rawCommand: 'افرادی که کلید گاوصندوق رو دارن رو بررسی کنید چند نفرن',
  }).session;
  assert.ok(afterDynamic.actors.some((a) => a.name === 'هنری کلارک'));
  assert.ok(getVisibleActorsForPlayer(afterDynamic).some((a) => a.name === 'هنری کلارک'));

  // Turn 2: مارکوس هیل performs a visible rival move -> now introduced in story
  const turn2 = resolveAction(turn1, {
    rawCommand: 'خلاصه اتفاقات پرونده تا الان رو بهم بده',
  }).session;
  const turn2Visible = getVisibleActorsForPlayer(turn2).map((a) => a.name);
  assert.ok(turn2Visible.includes('مارکوس هیل'));
  assert.equal(turn2Visible.includes('مایا لین'), false);
});

test('6-turn real playthrough regression: sequential sub-tasks, no duplicate update spam, no Maya drop, no camera_map mis-link, and no Turn 6 DELAYED', () => {
  let session = createSessionFromScenario(case7, 'detective');

  // Turn 1: compound search + cameras + keyholders + summon + last seen/witness
  const r1 = resolveAction(session, {
    rawCommand:
      'سریعا جستوجوی محیط رو شروع کنید و بررسی کنید چه دوربین هایی توی کدوم مناطق ساختمان وجود داره افرادی که کلید گاوصندوق رو دارن رو بررسی کنید چند نفرن و بگین بیان و اخرین کسی که مدارک رو توی گاو صندوق دیده رو میخوام بدونم چه کسی بوده و ایا شاهدی داشته یا نه',
  });
  session = r1.session;
  assert.equal(r1.event.resultStatus !== 'DELAYED', true);
  assert.ok(r1.event.narrativeText.includes('نقشه پوشش دوربین‌ها'));
  assert.ok(r1.event.narrativeText.includes('فهرست دارندگان کلید'));
  assert.ok(r1.event.narrativeText.includes('ویکتور مرسر'));
  assert.ok(r1.event.narrativeText.includes('۲۱:۱۰'));
  assert.ok(r1.event.narrativeText.includes('۱.'));

  const dirUpdatesBeforeT2 = session.eventLog.filter((e) => e.eventType === 'DIRECTIVE_UPDATE').length;

  // Turn 2: multi-part alibi + document/motive + lock/fingerprint + windows/ducts + Sarah Brooks opinion
  const r2 = resolveAction(session, {
    rawCommand:
      'ساعت خروج تمام افرادی که کلید داشتن رو بررسی کنید و بدون اینکه قفل گاوصندوق رو دستکاری کنید متخصص قفل و انگشت نگاری بررسیش کنن ببینن به صورت عادی باز شده یا نه و پنجره و کانال هوا رو هم چک کنید که راه ورود دیگه ای بوده یا نه و مدارک درباره چی بوده و چه انگیزه ای وجود داشته و از سارابروکس بپرس نظرش چیه',
  });
  session = r2.session;
  assert.notEqual(r2.event.resultStatus, 'DELAYED');
  assert.ok(r2.event.narrativeText.includes('ساعت خروج'), 'Turn 2 must answer exit-time alibi');
  assert.ok(r2.event.narrativeText.includes('قفل گاوصندوق') && r2.event.narrativeText.includes('انگشت‌نگاری'), 'Turn 2 must answer lock/fingerprint forensics');
  assert.ok(r2.event.narrativeText.includes('پنجره') && r2.event.narrativeText.includes('کانال'), 'Turn 2 must answer windows/ducts');
  assert.ok(r2.event.narrativeText.includes('قرارداد بندر') || r2.event.narrativeText.includes('انگیزه‌های احتمالی'), 'Turn 2 must answer document/motive');
  assert.ok(r2.event.narrativeText.includes('سارا بروکس'), 'Turn 2 must include Sara Brooks opinion');

  const dirUpdatesAfterT2 = session.eventLog.filter((e) => e.eventType === 'DIRECTIVE_UPDATE').length;
  // Unchanged Turn 1 registry answers must NOT spam duplicate DIRECTIVE_UPDATE cards
  assert.equal(dirUpdatesAfterT2, dirUpdatesBeforeT2, 'No duplicate DIRECTIVE_UPDATE spam on Turn 2');

  // Turn 3: separate interrogation of Victor Mercer (also activates Maya Lin on Turn 3 scheduled event)
  const r3 = resolveAction(session, {
    rawCommand: 'ویکتور مرسر رو جداگانه بازجویی کنید و با روانشناس بررسیش کنید',
  });
  session = r3.session;
  assert.notEqual(r3.event.resultStatus, 'DELAYED');
  assert.ok(r3.event.narrativeText.includes('ویکتور مرسر'));

  // Ensure Maya Lin is active by Turn 4/5 (turn 3 scheduled event triggers her appearance)
  const mayaAfterT3 = session.actors.find((a) => a.id === 'act_hidden_witness')!;
  assert.equal(mayaAfterT3.active, true, 'Maya Lin should be active after Turn 3');

  // Turn 4: 23-24 timeline + Thomas Whitaker overtime verification
  const r4 = resolveAction(session, {
    rawCommand:
      'بررسی کنید ساعت ۲۳ تا ۲۴ کجا بودن و از مدیر بالا دست توماس ویتاکر استعلام بگیرید که تسکی که ادعا میکنه اضافه کار بوده صحت داره یا نه',
  });
  session = r4.session;
  assert.notEqual(r4.event.resultStatus, 'DELAYED');
  assert.ok(r4.event.narrativeText.includes('۲۳:۰۰') && r4.event.narrativeText.includes('توماس ویتاکر'));

  const camDirBeforeT5 = session.directives?.find((d) => d.kind === 'camera_map');
  const camUpdatesBeforeT5 = camDirBeforeT5?.updates.length ?? 0;

  // Turn 5: put Victor in a "اتاق دوربین دار" AND bring Maya Lin in — must NOT false-trigger camera_map!
  const r5 = resolveAction(session, {
    rawCommand: 'ویکتور مرسر رو ببرید تو یه اتاق دوربین دار و مایا لین رو هم بیارید باهاش صحبت کنیم',
  });
  session = r5.session;
  assert.notEqual(r5.event.resultStatus, 'DELAYED');
  assert.ok(r5.event.narrativeText.includes('ویکتور مرسر'), 'Turn 5 must handle Victor Mercer');
  assert.ok(r5.event.narrativeText.includes('مایا لین'), 'Turn 5 must NOT drop Maya Lin');
  assert.equal(
    r5.event.narrativeText.includes('نقشه پوشش دوربین‌ها'),
    false,
    'Phrase "اتاق دوربین دار" must NOT dump the camera map'
  );
  const camDirAfterT5 = session.directives?.find((d) => d.kind === 'camera_map');
  assert.equal(
    camDirAfterT5?.updates.length ?? 0,
    camUpdatesBeforeT5,
    'Turn 5 must NOT mis-link summon onto the camera_map directive'
  );

  // Turn 6: pressure Victor (cold room), reassure & question Maya Lin, AND check camera outage — must NOT be DELAYED!
  const victorBeforeT6 = session.actors.find((a) => a.id === 'act_npc_farhad')!.stress;
  const mayaBeforeT6 = session.actors.find((a) => a.id === 'act_hidden_witness')!.stress;
  const r6 = resolveAction(session, {
    rawCommand:
      'اتاق ویکتور مرسر رو سرد کنید و سیستم گرمایشی رو خاموش کنید تا تنها باشه، به مایا لین بگید اینجا احساس امنیت میکنه و میخوام بدونم چه چیزایی میدونی، و علت قطع دوربین ها رو هم چک کنید',
  });
  session = r6.session;
  assert.notEqual(r6.event.resultStatus, 'DELAYED', 'Turn 6 must NEVER be swallowed into DELAYED');
  assert.ok(r6.event.narrativeText.includes('ویکتور مرسر'), 'Turn 6 must execute pressure on Victor');
  assert.ok(r6.event.narrativeText.includes('مایا لین'), 'Turn 6 must execute reassuring interview with Maya Lin');
  assert.ok(r6.event.narrativeText.includes('نقشه پوشش دوربین‌ها'), 'Turn 6 must answer camera outage check');

  const victorAfterT6 = session.actors.find((a) => a.id === 'act_npc_farhad')!.stress;
  const mayaAfterT6 = session.actors.find((a) => a.id === 'act_hidden_witness')!.stress;
  assert.ok(victorAfterT6 > victorBeforeT6, 'Cold room pressure must increase Victor stress');
  assert.ok(mayaAfterT6 < mayaBeforeT6, 'Reassurance must reduce Maya Lin stress');
});


