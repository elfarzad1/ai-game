import type {
  CaseRegistries,
  GameSession,
  InterrogationTone,
  NpcTestimonyDef,
  ScenarioBlueprint,
  TestimonySourceKind,
} from './types';

export function labelTestimonySourceKindFa(kind: TestimonySourceKind): string {
  switch (kind) {
    case 'direct_observation':
      return 'مشاهده مستقیم عینی';
    case 'document_read':
      return 'بازخوانی سند/دفتر ثبت';
    case 'hearsay':
      return 'شنیده غیرمستقیم';
    case 'indirect_report':
    default:
      return 'گزارش/توصیه غیرمستقیم';
  }
}

export function classifyTestimonySourceKind(testimony: NpcTestimonyDef): TestimonySourceKind {
  if (testimony.sourceKind) return testimony.sourceKind;
  const text = `${testimony.title} ${testimony.statement}`;
  if (/پرونده|دفتر|لاگ|ترمینال|آیین‌نامه|گزارش داخلی|مرور می‌کند|نسخه/.test(text)) {
    return 'document_read';
  }
  if (/حرف می‌زد|شنیدم که|می‌گویند|از یکی شنیدم|شایعه|قدیمی/.test(text) && !/صدای|دیدم/.test(text)) {
    return 'hearsay';
  }
  if (/هشدار|توصیه|یادآور می‌شود|احتمال|تماس|پاسخ می‌دهد/.test(text) && !/دیدم|شنیدم|پاکت موم/.test(text)) {
    return 'indirect_report';
  }
  return 'direct_observation';
}

function cloneRegistries(reg: CaseRegistries): CaseRegistries {
  return JSON.parse(JSON.stringify(reg)) as CaseRegistries;
}

/**
 * Builds rich, era-authentic structured case registries for built-in scenarios
 * and safe fallbacks for custom scenarios.
 * IMPORTANT: Never leaks un-unlocked canon culprit truths before evidence/interrogation earns them.
 */
export function buildDefaultRegistriesForScenario(
  scenario: Pick<
    ScenarioBlueprint,
    'id' | 'storyYear' | 'locations' | 'actors' | 'registries'
  >
): CaseRegistries {
  if (scenario.registries) {
    return cloneRegistries(scenario.registries);
  }

  if (scenario.id === 'case_archive_7') {
    return {
      cameras: [
        {
          locationId: 'loc_hall',
          locationName: 'راهروی بایگانی شرقی',
          hasCoverage: true,
          status: 'limited',
          coverageNote: '۱ دوربین سقفی سمت ورودی اصلی دارد؛ زاویه قفسه‌های کناری و پشت میز نگهبانی در پوشش کامل نیست.',
          discovered: false,
        },
        {
          locationId: 'loc_vault',
          locationName: 'اتاق گاوصندوق شماره ۷',
          hasCoverage: true,
          status: 'blind_spot',
          coverageNote: 'فقط قاب بیرونی در ورودی تحت پوشش دوربین راهرو است؛ داخل اتاق گاوصندوق هیچ دوربینی ندارد (نقطه کور).',
          discovered: false,
        },
        {
          locationId: 'loc_server',
          locationName: 'اتاق لاگ و دوربین‌ها',
          hasCoverage: true,
          status: 'active',
          coverageNote: 'ترمینال مرکزی ثبت لاگ‌ها فعال است؛ برای بررسی تاریخچه دیجیتال نیاز به بررسی فنی ۲ نوبته در اتاق لاگ است.',
          discovered: false,
        },
        {
          locationId: 'loc_dock',
          locationName: 'اسکله غربی بندر',
          hasCoverage: true,
          status: 'external',
          coverageNote: 'دوربین‌های محیطی بندر خارج از حوزه مستقیم بایگانی مرکزی هستند و نیازمند هماهنگی بیرونی می‌باشند.',
          discovered: false,
        },
      ],
      keyholders: [
        {
          id: 'kh_victor',
          name: 'ویکتور مرسر',
          roleTitle: 'معاون بایگانی',
          keyType: 'کلید اصلی عملیاتی بایگانی',
          status: 'on_site',
          actorId: 'act_npc_farhad',
          note: 'در حال حاضر داخل ساختمان (نزدیک اتاق گاوصندوق شماره ۷) حضور دارد.',
          discovered: false,
        },
        {
          id: 'kh_sam',
          name: 'سم میلر',
          roleTitle: 'سرنگهبان شیفت شب',
          keyType: 'کلید اضطراری پلمپ‌شده',
          status: 'on_site',
          actorId: 'act_guard_sam',
          note: 'کلید اضطراری درون پاکت پلمپ دفتر نگهبانی است؛ تا این لحظه ادعای استفاده از آن ثبت نشده.',
          discovered: false,
        },
        {
          id: 'kh_thomas',
          name: 'توماس ویتاکر',
          roleTitle: 'مدیر کل واحد بایگانی',
          keyType: 'کلید مدیریتی ارشد',
          status: 'off_site',
          actorId: 'act_director_thomas',
          note: 'در مرخصی شهری به سر می‌برد و تا حدود ساعت ۲۳:۳۰ خارج از شهر گزارش شده است؛ فعلاً فقط تلفنی پاسخ‌گوست.',
          discovered: false,
        },
      ],
      lastSeenLogs: [
        {
          id: 'ls_contract',
          subject: 'سه صفحه اصلی قرارداد بندر (گاوصندوق شماره ۷)',
          timeLabel: '۲۱:۱۰ شب',
          actorName: 'ویکتور مرسر',
          actorId: 'act_npc_farhad',
          locationName: 'اتاق گاوصندوق شماره ۷',
          witnessStatus: 'شاهد رسمی ثبت‌شده در دفتر تحویل ساعت ۲۱:۱۰ حضور نداشته؛ تنها امضای انفرادی تحویل‌گیرنده ثبت شده است.',
          note: 'دفتر تردد نشان می‌دهد پس از ساعت ۲۱:۱۰، یک بار دیگر ورود بدون شاهد رسمی به راهروی شرقی ثبت شده اما هنوز تطبیق زمانی نهایی نشده است.',
          discovered: false,
        },
      ],
      npcTestimonies: [
        {
          id: 'test_sara_1',
          actorId: 'act_advisor_sara',
          title: 'گزارش داخلی سوابق بایگانی',
          sourceKind: 'document_read',
          statement:
            'سارا بروکس پرونده دسترسی‌ها را مرور می‌کند: «معاون بایگانی ویکتور مرسر تنها فردی است که این هفته بدون همکار دوم در اتاق گاوصندوق رفت‌وآمد داشته. همچنین یک تکنسین شیفت شب در بخش سرورها معمولاً تا دیر وقت بیدار است.»',
          revealed: false,
        },
        {
          id: 'test_sara_2',
          actorId: 'act_advisor_sara',
          title: 'هشدار حقوقی درباره فشار زمانی',
          sourceKind: 'indirect_report',
          statement:
            'سارا بروکس یادآور می‌شود: «بدون حداقل دو مدرک مستند نمی‌توانیم ویکتور مرسر را در جلسه هیئت نظارت متهم کنیم؛ بهتر است هم شهادت فنی بگیریم و هم شواهد فیزیکی داخل گاوصندوق را ثبت کنیم.»',
          revealed: false,
        },
        {
          id: 'test_victor_1',
          actorId: 'act_npc_farhad',
          title: 'ادعای اولیه درباره آخرین بازدید',
          sourceKind: 'direct_observation',
          statement:
            'ویکتور مرسر با لحنی کنترل‌شده می‌گوید: «من آخرین بار حدود ساعت ۲۱ پرونده را سر جایش گذاشتم و در را قفل کردم. هیچ‌کس دیگر کنارم نبود، چون ساعت اضافه کار بود.»',
          revealed: false,
        },
        {
          id: 'test_victor_2',
          actorId: 'act_npc_farhad',
          title: 'لغزش کلامی زیر فشار',
          sourceKind: 'indirect_report',
          statement:
            'ویکتور مرسر با لکنت و اضطراب پاسخ می‌دهد: «اگر مهری پاره نشده یعنی کسی که در را باز کرده... اصلاً من آن موقع دنبال چک کردن سیستم دوربین‌ها نبودم! فقط فشار مالی شرکت ربطی به این موضوع ندارد.»',
          minStress: 60,
          toneTrigger: ['pressuring', 'accusing', 'psychologist'],
          revealsContradiction: true,
          revealed: false,
        },
        {
          id: 'test_victor_3',
          actorId: 'act_npc_farhad',
          title: 'توضیح درباره کلید قدیمی بایگانی',
          sourceKind: 'hearsay',
          statement:
            'ویکتور مرسر پس از نرم‌تر شدن فضا اعتراف جزئی می‌کند: «قبل از نوسازی سال گذشته، یک سری کلید برنجی قدیمی در کشوی بایگانی مانده بود... ولی مطمئن نیستم چه کسی الان آن را دارد.»',
          minTrust: 34,
          toneTrigger: ['friendly', 'neutral'],
          revealed: false,
        },
        {
          id: 'test_maya_1',
          actorId: 'act_hidden_witness',
          title: 'شهادت مستقیم شیفت شب درباره تردد مشکوک',
          sourceKind: 'direct_observation',
          statement:
            'مایا لین با صدایی آرام می‌گوید: «حوالی ساعت ۲۳:۳۵ از کنار اتاق لاگ صدای باز و بسته شدن در شنیدم و کفش‌های خیس کسی را دیدم که از سمت اتاق گاوصندوق به طرف راهرو می‌رفت. آن شخص قدبلند بود و با شتاب داشت سمت میز نگهبانی برمی‌گشت.»',
          revealed: false,
        },
        {
          id: 'test_maya_2',
          actorId: 'act_hidden_witness',
          title: 'جزئیات پشتیبان ترمینال محلی',
          sourceKind: 'document_read',
          statement:
            'مایا لین یک تکه کاغذ تاشده می‌دهد: «برای توقف موقت دوربین راهرو، دستور از داخل همین ساختمان اجرا شده و نه از بیرون. یک نسخه لاگ مستقل روی حافظه جانبی خودم نگه داشته‌ام تا اگر امنیتم تضمین شود رسمی ارائه بدهم.»',
          toneTrigger: ['friendly', 'neutral', 'psychologist'],
          revealed: false,
        },
        {
          id: 'test_maya_3',
          actorId: 'act_hidden_witness',
          title: 'نگرانی مایا لین از دخالت تیم رقیب',
          sourceKind: 'indirect_report',
          statement:
            'مایا لین زمزمه می‌کند: «یکی از آدم‌های بندر حوالی نیمه‌شب با شماره داخلی واحد بایگانی تماس گرفت و سراغ گزارش دوربین‌ها را گرفت. اگر اسم من لو برود، دیگر اینجا امن نخواهم بود.»',
          revealed: false,
        },
        {
          id: 'test_sam_1',
          actorId: 'act_guard_sam',
          title: 'بررسی پاکت پلمپ کلید اضطراری',
          sourceKind: 'direct_observation',
          statement:
            'سم میلر پاکت موم‌شده دفتر نگهبانی را روی میز می‌گذارد: «ببینید، پلمپ کلید اضطراری کاملاً سالم است و تاریخ امضای دیروز را دارد. از اول شیفت شب حتی یک بار هم به گاوصندوق نزدیک نشدم.»',
          revealed: false,
        },
        {
          id: 'test_sam_2',
          actorId: 'act_guard_sam',
          title: 'مشاهده صوتی گشت ساعت ۲۳:۳۵',
          sourceKind: 'direct_observation',
          statement:
            'سم میلر با دقت مرور می‌کند: «حوالی ساعت ۲۳:۳۰ تا ۲۳:۴۰ که داشتم طبقه پایین را چک می‌کردم، از راهروی شرقی صدای سریع بسته شدن یک در فلزی آمد. وقتی برگشتم بالا، نور راهروی اتاق لاگ هنوز روشن بود و کف راهرو کمی خیس بود.»',
          revealed: false,
        },
        {
          id: 'test_sam_3',
          actorId: 'act_guard_sam',
          title: 'واکنش به اتهام پارکینگ و تماس داخلی',
          sourceKind: 'direct_observation',
          statement:
            'سم میلر با عصبانیت اما صداقت می‌گوید: «آن رسید پارکینگ اصلاً مال ماشین من نیست! اگر هم می‌خواهید دقیق‌تر بدانید، یک تماس کوتاه داخلی حوالی نیمه‌شب روی خط دفتر نگهبانی افتاد و سریع قطع شد.»',
          toneTrigger: ['pressuring', 'accusing', 'friendly', 'psychologist'],
          revealed: false,
        },
        {
          id: 'test_thomas_1',
          actorId: 'act_director_thomas',
          title: 'پاسخ تلفنی مدیر کل درباره حضور و کلیدها',
          sourceKind: 'document_read',
          statement:
            'توماس ویتاکر پشت خط با لحن رسمی می‌گوید: «من از ساعت ۲۱ خارج از شهر بوده‌ام و رسید عوارضی و تماس‌هایم قابل استعلام است. طبق آیین‌نامه فقط سه کلید رسمی صادر شده: یکی دست خودم، یکی پلمپ نگهبانی و کلید عملیاتی دست ویکتور مرسر.»',
          revealed: false,
        },
        {
          id: 'test_thomas_2',
          actorId: 'act_director_thomas',
          title: 'سرنخ قدیمی درباره نوسازی قفل بایگانی',
          sourceKind: 'hearsay',
          statement:
            'توماس ویتاکر مکث می‌کند و ادامه می‌دهد: «اگر مهر سالم بوده و پای کلید اضطراری هم وسط نیست... فقط پارسال که قفل را نوسازی کردیم، مسئول تعمیرات از وجود یک دسته کلید برنجی قدیمی حرف می‌زد. اگر مدرک معتبر بدهید دستور بازرسی کامل صادر می‌کنم.»',
          revealed: false,
        },
      ],
    };
  }

  // Era-safe fallback for Silent Manor (1982) and any other scenario
  const isPre1990 = (scenario.storyYear ?? 2026) < 1990;
  return {
    cameras: scenario.locations.map((l) => ({
      locationId: l.id,
      locationName: l.name,
      hasCoverage: !isPre1990,
      status: isPre1990 ? 'none_in_era' : 'limited',
      coverageNote: isPre1990
        ? `در سال ${scenario.storyYear} دوربین مداربسته دیجیتال در «${l.name}» وجود ندارد؛ پایش فقط با چشم، ردپا و دفتر دستی ممکن است.`
        : `پوشش محدود در «${l.name}» نیازمند بررسی حضوری است.`,
      discovered: false,
    })),
    keyholders: scenario.actors
      .filter((a) => !a.isHidden && a.kind !== 'ai_opponent')
      .slice(0, 3)
      .map((a, idx) => ({
        id: `kh_${a.id}`,
        name: a.name,
        roleTitle: a.roleTitle,
        keyType: idx === 0 ? 'کلید اصلی بخش' : 'دسترسی عادی',
        status: 'on_site' as const,
        actorId: a.id,
        note: `حضور در ${scenario.locations.find((l) => l.id === a.locationId)?.name ?? 'صحنه'}.`,
        discovered: false,
      })),
    lastSeenLogs: [
      {
        id: 'ls_generic',
        subject: 'آخرین وضعیت ثبت‌شده صحنه',
        timeLabel: 'پیش از آغاز مأموریت',
        actorName: scenario.actors[0]?.name ?? 'نامشخص',
        locationName: scenario.locations[0]?.name ?? 'محل اصلی',
        witnessStatus: 'شاهد مستقلی برای زمان دقیق رخداد هنوز تأیید نشده است.',
        note: 'برای تکمیل خط زمانی باید با افراد حاضر گفت‌وگو شود.',
        discovered: false,
      },
    ],
    npcTestimonies: scenario.actors
      .filter((a) => a.kind === 'npc' || a.kind === 'hidden_npc')
      .map((a) => ({
        id: `test_${a.id}_1`,
        actorId: a.id,
        title: `مشاهدات شخصی ${a.name}`,
        statement: `${a.name} (${a.roleTitle}) می‌گوید: «آخرین بار قبل از شروع آشفتگی در «${scenario.locations.find((l) => l.id === a.locationId)?.name ?? 'صحنه'}» بودم و هنوز منتظر مدارک واقعی‌ام تا قضاوت کنم.»`,
        revealed: false,
      })),
  };
}

/**
 * Automatically promotes any named person listed in case registries (keyholders /
 * last-seen logs) into a real, living ActorState with scoped knowledge & fallback
 * testimony if they don't already have an ActorState in `session.actors`.
 */
export function ensureRegistryActorsExist(session: GameSession): void {
  const reg = session.registries;
  if (!reg) return;
  const fallbackFactionId =
    session.factions.find((f) => f.controller === 'human')?.id ??
    session.factions[0]?.id ??
    'fac_bureau';
  const fallbackLocationId = session.locations[0]?.id ?? 'loc_hall';

  const materialize = (params: {
    idHint: string;
    name: string;
    roleTitle: string;
    backstory: string;
    status?: 'on_site' | 'off_site' | 'summoned' | 'unknown';
  }): string => {
    const existing = session.actors.find(
      (a) =>
        a.id === params.idHint ||
        a.name.trim().toLowerCase() === params.name.trim().toLowerCase()
    );
    if (existing) return existing.id;

    const newId = `act_dyn_${params.idHint}`;
    const isOffSite = params.status === 'off_site';
    session.actors.push({
      id: newId,
      name: params.name,
      roleTitle: isOffSite ? `${params.roleTitle} (خارج از ساختمان)` : params.roleTitle,
      factionId: fallbackFactionId,
      kind: 'npc',
      locationId: fallbackLocationId,
      backstory: params.backstory,
      active: true,
      discoveredByPlayer: false,
      mood: 'CALM',
      moodTargets: { [session.activeActorId]: 'CALM' },
      stress: 28,
      fatigue: 22,
      readiness: 72,
      personality: {
        confidence: 58,
        caution: 66,
        boldness: 46,
        ambition: 40,
        loyalty: 62,
        riskTolerance: 38,
        cooperation: 65,
        deception: 28,
        adaptability: 55,
      },
      motivation: {
        primaryGoal: `ایفای نقش ${params.roleTitle} و محافظت از اعتبار خود در این پرونده.`,
        secondaryGoals: ['پاسخ‌گویی منطقی در محدوده دانش شغلی'],
        interests: ['حفظ شفافیت گزارش‌های مرتبط با سمت خود'],
        fears: ['اتهام‌زنی بدون مدرک معتبر'],
        weaknesses: ['محدودیت دسترسی به تمام بخش‌های پرونده'],
        redLines: ['تأیید ادعاهای اثبات‌نشده'],
      },
      decisionModel: {
        evidenceStyle: 'analytical',
        sourceTrustThreshold: 55,
        failureReaction: 'adapt',
        selfInterestWeight: 48,
        groupInterestWeight: 52,
        timePressureSensitivity: 58,
        flexibility: 56,
      },
      stateHistory: [],
    });

    if (!reg.npcTestimonies.some((t) => t.actorId === newId)) {
      reg.npcTestimonies.push({
        id: `test_${newId}_1`,
        actorId: newId,
        title: `توضیحات اولیه ${params.name}`,
        statement: `${params.name} (${params.roleTitle}) می‌گوید: «${params.backstory} فقط در محدوده وظایف و اطلاعات خودم می‌توانم درباره این موضوع شهادت بدهم.»`,
        revealed: false,
      });
    }
    return newId;
  };

  for (const kh of reg.keyholders) {
    if (!kh.actorId || !session.actors.some((a) => a.id === kh.actorId)) {
      kh.actorId = materialize({
        idHint: kh.id,
        name: kh.name,
        roleTitle: kh.roleTitle,
        backstory: kh.note || `دارنده «${kh.keyType}» مرتبط با این پرونده.`,
        status: kh.status,
      });
    }
  }

  for (const log of reg.lastSeenLogs) {
    if (
      log.actorName &&
      log.actorName !== 'نامشخص' &&
      (!log.actorId || !session.actors.some((a) => a.id === log.actorId))
    ) {
      log.actorId = materialize({
        idHint: log.id,
        name: log.actorName,
        roleTitle: 'شاهد / ثبت‌کننده آخرین وضعیت',
        backstory: `آخرین فرد ثبت‌شده کنار «${log.subject}» در ساعت ${log.timeLabel}.`,
      });
    }
  }
}

export function ensureSessionRegistries(session: GameSession): CaseRegistries {
  if (!session.registries) {
    session.registries = buildDefaultRegistriesForScenario({
      id: session.scenarioId,
      storyYear: session.storyYear,
      locations: session.locations,
      actors: session.actors,
    });
  }
  ensureRegistryActorsExist(session);
  return session.registries;
}

export function formatCameraMapAnswer(session: GameSession): string {
  const reg = ensureSessionRegistries(session);
  reg.cameras.forEach((c) => {
    c.discovered = true;
  });
  if (session.storyYear < 1990) {
    return `بررسی نظارت ساختمان (سال ${session.storyYear}): هیچ دوربین مداربسته دیجیتالی در این دوره وجود ندارد؛ پایش فقط از طریق نگهبانی و شواهد فیزیکی امکان‌پذیر است.`;
  }
  const lines = reg.cameras.map((c) => {
    const badge =
      c.status === 'active'
        ? 'پوشش فعال'
        : c.status === 'blind_spot'
          ? 'نقطه کور'
          : c.status === 'limited'
            ? 'پوشش محدود'
            : c.status === 'external'
              ? 'خارج از حوزه'
              : 'فاقد دوربین';
    return `• ${c.locationName} [${badge}]: ${c.coverageNote}`;
  });
  return `نقشه پوشش دوربین‌ها (${reg.cameras.length} منطقه):\n${lines.join('\n')}`;
}

export function formatKeyholdersAnswer(session: GameSession): string {
  const reg = ensureSessionRegistries(session);
  reg.keyholders.forEach((k) => {
    k.discovered = true;
  });
  const count = reg.keyholders.length;
  const list = reg.keyholders.map((k) => {
    const statusLabel =
      k.status === 'on_site'
        ? 'حاضر در ساختمان'
        : k.status === 'summoned'
          ? 'احضارشده'
          : k.status === 'off_site'
            ? 'خارج از ساختمان'
            : 'نامشخص';
    return `• ${k.name} (${k.roleTitle} — ${k.keyType}، ${statusLabel})`;
  });
  return `فهرست دارندگان کلید گاوصندوق (جمعاً ${count} نفر مجاز):\n${list.join('\n')}`;
}

export function formatLastSeenAnswer(session: GameSession): string {
  const reg = ensureSessionRegistries(session);
  reg.lastSeenLogs.forEach((l) => {
    l.discovered = true;
  });
  const first = reg.lastSeenLogs[0];
  if (!first) return 'سابقه‌ای از آخرین مشاهده اسناد ثبت نشده است.';
  return `آخرین مشاهده ثبت‌شده «${first.subject}»: ساعت ${first.timeLabel} توسط ${first.actorName} در «${first.locationName}». وضعیت شاهد: ${first.witnessStatus}`;
}

export function pickBestNpcTestimony(
  session: GameSession,
  npcId: string,
  tone: InterrogationTone,
  trust: number,
  stress: number
): NpcTestimonyDef | undefined {
  const reg = ensureSessionRegistries(session);
  const candidates = reg.npcTestimonies.filter((t) => t.actorId === npcId && !t.revealed);
  if (candidates.length === 0) return undefined;

  // Prefer matching tone + stress/trust triggers first
  const exact = candidates.find((t) => {
    const toneOk = !t.toneTrigger || t.toneTrigger.includes(tone);
    const trustOk = t.minTrust === undefined || trust >= t.minTrust;
    const stressOk = t.minStress === undefined || stress >= t.minStress;
    return toneOk && trustOk && stressOk;
  });
  if (exact) return exact;

  // Otherwise return any unrevealed unconditional testimony (so مایا لین/Sarah/Victor aren't left silent!)
  return candidates.find((t) => t.minStress === undefined && t.minTrust === undefined);
}

/**
 * Formats alibi & exit-time verification for keyholders and active night-shift personnel
 * without spoiling culprit guilt before physical/testimonial proof is collected.
 */
export function formatAlibiTimelineAnswer(session: GameSession): string {
  if (session.scenarioId === 'case_archive_7') {
    const maya = session.actors.find((a) => a.id === 'act_hidden_witness');
    const mayaLine =
      maya && maya.active
        ? '• مایا لین (تکنسین شیفت شب): در بازه ۲۳:۰۰ تا ۲۴:۰۰ در اتاق لاگ و دوربین‌ها حضور داشته و گزارش شنیداری خود را تنها در گفت‌وگوی مستقیم ارائه می‌دهد.'
        : '• شیفت شب اتاق لاگ: اطلاعات تردد کامل این بخش پس از ورود یا شناسایی شاهد شیفت شب تکمیل می‌شود.';
    return [
      'گزارش اولیه ساعت خروج و بازه ۲۳:۰۰ تا ۲۴:۰۰:',
      '• ویکتور مرسر (معاون بایگانی): آخرین امضای ثبت‌شده او در دفتر تحویل ساعت ۲۱:۱۰ است. ادعای اضافه‌کاری در بازه ۲۳:۰۰–۲۴:۰۰ فاقد تأیید رسمی مکتوب از سوی مدیر کل است و باید از توماس ویتاکر استعلام شود.',
      '• سم میلر (سرنگهبان شیفت شب): در تمام بازه ۲۳:۰۰ تا ۲۴:۰۰ در شیفت نگهبانی و گشت طبقه پایین بوده است؛ پلمپ کلید اضطراری سالم گزارش شده است.',
      '• توماس ویتاکر (مدیر کل — خارج از شهر): از ساعت ۲۱:۰۰ در مرخصی شهری بوده است. استعلام تلفنی نشان می‌دهد دستور اضافه‌کاری رسمی برای ویکتور مرسر روی ایمیل/پرونده اداری ثبت نشده است.',
      mayaLine,
    ].join('\n');
  }
  const activeNames = session.actors
    .filter((a) => a.active && a.kind !== 'player' && !a.isHidden)
    .map((a) => {
      const loc = session.locations.find((l) => l.id === a.locationId)?.name ?? 'نامشخص';
      return `• ${a.name} (${a.roleTitle}): آخرین موقعیت ثبت‌شده در «${loc}» — نیازمند تطبیق با دفتر تردد یا بازجویی مستقیم.`;
    });
  return activeNames.length > 0
    ? `بررسی اولیه زمان حضور و جابه‌جایی افراد:\n${activeNames.join('\n')}`
    : 'اطلاعات تردد و ساعت خروج افراد هنوز در پرونده ثبت نشده است.';
}

/**
 * Formats safe forensic inspection report on the safe lock and fingerprinting
 * without prematurely revealing locked secret evidence.
 */
export function formatForensicLockFingerprintAnswer(session: GameSession): string {
  if (session.scenarioId === 'case_archive_7') {
    const oilFound = session.evidence.some(
      (e) =>
        e.id === 'ev_oil_trace' &&
        (e.discoveredBy.includes(session.activeFactionId) || e.discoveredBy.includes(session.activeActorId))
    );
    const labNote = oilFound
      ? '• یافته آزمایشگاهی تکمیل‌شده: اثر روغن تازه کلید برنجی در لبه‌ی قفل ثبت و در پرونده ذخیره شده است.'
      : '• آزمایش تطبیق نهایی: نمونه‌برداری اثر انگشت از دستگیره و قاب قفل پیش از دستکاری انجام شد؛ نتیجه کامل تطبیق آزمایشگاهی در قالب بررسی میدانی ۲ نوبته گاوصندوق آماده می‌شود.';
    return [
      'گزارش فنی قفل گاوصندوق و انگشت‌نگاری:',
      '• وضعیت مهر و قفل: مهر بیرونی سالم است و روی زبانه و سیلندر قفل هیچ اثر دیلم، خراش یا بازشدن اجباری دیده نمی‌شود؛ یعنی گاوصندوق به شکل عادی و با کلید هماهنگ باز شده است.',
      '• انگشت‌نگاری: سطوح فلزی دستگیره، درپوش قفل و لبه داخلی چارچوب بدون لمس مستقیم پودرزنی و ثبت شدند.',
      labNote,
    ].join('\n');
  }
  return 'بررسی فنی قفل و انگشت‌نگاری آغاز شد: هیچ نشانه‌ای از تخریب فیزیکی مشهود نیست و تطبیق کامل آثار به بررسی آزمایشگاهی وابسته است.';
}

/**
 * Formats inspection of alternative physical entry routes (windows, ventilation ducts, rear access).
 */
export function formatEntryRoutesAnswer(session: GameSession): string {
  if (session.scenarioId === 'case_archive_7') {
    return [
      'بررسی راه‌های ورودی جایگزین اتاق گاوصندوق شماره ۷:',
      '• پنجره‌ها: این اتاق در هسته داخلی بایگانی ساخته شده و هیچ پنجره رو به بیرون ندارد.',
      '• کانال‌های تهویه و هوا: تنها یک دریچه باریک سقفی با توری فولادی جوش‌خورده وجود دارد که قطر آن امکان عبور انسان را نمی‌دهد و لایه گردوغبار روی توری دست‌نخورده است.',
      '• جمع‌بندی مسیر ورود: تنها راه فیزیکی ورود و خروج به اتاق گاوصندوق شماره ۷، در اصلی راهروی بایگانی شرقی بوده است.',
    ].join('\n');
  }
  const activeActor = session.actors.find((a) => a.id === session.activeActorId);
  const loc = activeActor ? session.locations.find((l) => l.id === activeActor.locationId) : undefined;
  return `بررسی مسیرهای فرعی «${loc?.name ?? 'محل فعلی'}»: پنجره یا کانال قابل عبور انسانی مشاهده نشد؛ رفت‌وآمد فقط از ورودی‌های اصلی متصل انجام می‌شود.`;
}

/**
 * Formats known content of the missing documents and objective motive hypotheses.
 */
export function formatDocumentMotiveAnswer(session: GameSession): string {
  if (session.scenarioId === 'case_archive_7') {
    return [
      'ماهیت صفحات مفقودی و انگیزه‌های احتمالی:',
      '• موضوع سه صفحه گم‌شده: این صفحات مربوط به پیوست مالی «قرارداد بندر»، شامل جدول نرخ‌گذاری، تعهدات ضمانت پیمانکار و بند جریمه تأخیر در مناقصه اسکله غربی هستند.',
      '• انگیزه‌های احتمالی (فرضیه اولیه، بدون قضاوت نهایی):',
      '  ۱. پنهان کردن بدهی یا تعارض منافع مرتبط با یکی از پیمانکاران قرارداد.',
      '  ۲. ایجاد اهرم فشار یا تحویل محرمانه اطلاعات مالی به رقیب خارجی/بندری پیش از جلسه هیئت نظارت.',
      '  ۳. پوشاندن نقص در امضا یا تأیید قبلی پرونده پیش از حسابرسی رسمی.',
    ].join('\n');
  }
  return `خلاصه موضوع پرونده «${session.scenarioTitle}»: اسناد مفقودی دارای ارزش مالی و نظارتی هستند و انگیزه‌های محتمل شامل فشار مالی، تعارض منافع یا رقابت بیرونی است.`;
}

