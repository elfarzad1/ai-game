import type {
  ActorState,
  AdvisorProfile,
  BeliefRecord,
  CanonFact,
  ChapterDef,
  DomainRuleConfig,
  EndingDef,
  EvidenceRecord,
  FactionDef,
  HintRule,
  KnowledgeRecord,
  LocationDef,
  OrganizationDef,
  RelationshipRecord,
  ResourceDef,
  ScenarioBlueprint,
  ScenarioCategory,
  ScheduledEvent,
  StoryTone,
  TaskDef,
  WorldObjectDef,
} from './types';

export type KnowledgeAccessLevel = 'knows_start' | 'conditional' | 'blind_spot';

export interface WizardCanonEntry {
  id: string;
  category: CanonFact['category'];
  title: string;
  truth: string;
}

export interface WizardLocationEntry {
  id: string;
  name: string;
  description: string;
  securityLevel: number;
  environmentalCondition: string;
  connectedTo: string[];
}

export interface WizardEvidenceEntry {
  id: string;
  title: string;
  summary: string;
  kind: EvidenceRecord['kind'];
  locationId: string;
  linkedKnowledgeId?: string;
}

export interface WizardChapterEntry {
  number: number;
  title: string;
  summary: string;
  startTurn: number;
}

export interface WizardTaskEntry {
  id: string;
  title: string;
  description: string;
  type: TaskDef['type'];
  durationMinutes: number;
  dependsOnTaskIds: string[];
  rewardEvidenceId?: string;
}

export interface WizardActorEntry {
  id: string;
  name: string;
  roleTitle: string;
  kind: 'player' | 'npc' | 'hidden_npc' | 'ai_opponent';
  locationId: string;
  backstory: string;
  primaryGoal: string;
  hiddenAgenda?: string;
  activationChapter?: number;
  activationConditionLabel?: string;
}

export interface WizardKnowledgeRow {
  id: string;
  title: string;
  content: string;
  isTrue: boolean;
  locationId?: string;
  linkedCanonId?: string;
  revealCondition: string;
  actorAccess: Record<string, KnowledgeAccessLevel>;
}

export interface WizardEndingEntry {
  id: string;
  title: string;
  kind: EndingDef['kind'];
  conditionDescription: string;
  epilogue: string;
}

export interface ScenarioWizardDraft {
  id: string;
  title: string;
  subtitle: string;
  tone: StoryTone;
  category: ScenarioCategory;
  difficulty: ScenarioBlueprint['difficulty'];
  storyYear: number;
  eraLabel: string;
  setting: string;
  corePremise: string;
  totalTimeMinutes: number;
  hasOpponent: boolean;
  opponentPersona: NonNullable<FactionDef['aiPersona']>;
  opponentFactionName: string;
  opponentGoal: string;
  playerFactionName: string;
  playerGoal: string;
  advisorName: string;
  advisorRole: string;
  plotApproved: boolean;
  canon: WizardCanonEntry[];
  locations: WizardLocationEntry[];
  evidence: WizardEvidenceEntry[];
  chapters: WizardChapterEntry[];
  tasks: WizardTaskEntry[];
  actors: WizardActorEntry[];
  knowledgeMatrix: WizardKnowledgeRow[];
  endings: WizardEndingEntry[];
  rawSourceText?: string;
  updatedAtIso: string;
}

export interface GenreRulePreset {
  tone: StoryTone;
  category: ScenarioCategory;
  label: string;
  summary: string;
  domainRules: DomainRuleConfig;
  budgetAmount: number;
  opsPoints: number;
  socialScore: number;
}

export function getEraLabelForYear(year: number): string {
  const safe = Math.min(2050, Math.max(1850, Math.round(year)));
  if (safe < 1920) return `${safe} · دوره ویکتوریایی و کلاسیک`;
  if (safe < 1960) return `${safe} · دوره کلاسیک و تلگراف`;
  if (safe < 1995) return `${safe} · عصر آنالوگ و پرونده‌های کاغذی`;
  if (safe < 2012) return `${safe} · گذار به عصر دیجیتال اولیه`;
  return `${safe} · عصر دیجیتال و شبکه‌ای`;
}

export function getGenreRulePreset(
  tone: StoryTone,
  difficulty: ScenarioBlueprint['difficulty'],
  storyYear: number
): GenreRulePreset {
  const diffFactor = difficulty === 'hard' ? 0.85 : difficulty === 'easy' ? 1.2 : 1;
  const baseDomain: DomainRuleConfig = {
    enabledPacks: [
      'population',
      'economics',
      'organization',
      'time_logistics',
      'social',
      'investigation',
      'physical_environmental',
      'legal_institutional',
      'temporal_era',
    ],
    maxManpowerRatio: 0.4,
    approvalThresholdAmount: Math.round(60 * diffFactor),
    maxConcurrentTasksPerFaction: tone === 'horror' ? 2 : 3,
    commandSpanPerLeader: 4,
    fatiguePenaltyThreshold: tone === 'horror' ? 60 : 72,
    stressRiskThreshold: tone === 'horror' ? 62 : tone === 'comedy' ? 85 : 74,
    minBudgetReserve: tone === 'comedy' ? 15 : 25,
    stealthDetectionBase: tone === 'horror' ? 35 : tone === 'comedy' ? 20 : 28,
    maintenanceIntervalTurns: 3,
  };

  if (tone === 'horror') {
    return {
      tone,
      category: 'survival_mystery',
      label: 'ژانر ترسناک و بقا',
      summary: `تنش محیطی بالاتر، آستانه خستگی و ریسک لو رفتن سخت‌تر و هم‌ترازی با سال ${storyYear}`,
      domainRules: baseDomain,
      budgetAmount: Math.round(140 * diffFactor),
      opsPoints: 7,
      socialScore: 55,
    };
  }
  if (tone === 'comedy') {
    return {
      tone,
      category: 'heist_crime',
      label: 'ژانر خنده‌دار و طنز موقعیت',
      summary: `ریسک لو رفتن کمتر، انعطاف بیشتر در اقدامات و سرنخ‌های انحرافی بامزه متناسب با سال ${storyYear}`,
      domainRules: baseDomain,
      budgetAmount: Math.round(190 * diffFactor),
      opsPoints: 9,
      socialScore: 70,
    };
  }
  return {
    tone,
    category: 'investigation',
    label: 'ژانر پلیسی و کارآگاهی',
    summary: `سخت‌گیری مدارک مستند، تحلیل منطقی زمان‌بندی و رعایت دقیق فناوری سال ${storyYear}`,
    domainRules: baseDomain,
    budgetAmount: Math.round(165 * diffFactor),
    opsPoints: 8,
    socialScore: 65,
  };
}

function getEraHardwareTerms(year: number): {
  logSource: string;
  recordMedium: string;
  communication: string;
} {
  if (year < 1960) {
    return {
      logSource: 'دفتر ثبت دستی نگهبانی و تلگراف‌ها',
      recordMedium: 'نوار تلگراف و یادداشت دست‌نویس',
      communication: 'نامه مهروموم‌شده و تلفن سیمی داخلی',
    };
  }
  if (year < 1995) {
    return {
      logSource: 'نوار کاست ضبط صدا و دفتر تردد کاغذی',
      recordMedium: 'نوار مغناطیسی و کاربُن تایپ‌شده',
      communication: 'بی‌سیم آنالوگ و تلفن ثابت',
    };
  }
  return {
    logSource: 'گزارش سیستم تردد دیجیتال و حافظه سرور',
    recordMedium: 'فایل رمزگذاری‌شده و لاگ الکترونیکی',
    communication: 'پیام رمزنگاری‌شده و بی‌سیم دیجیتال',
  };
}

export function createEmptyWizardDraft(tone: StoryTone = 'detective'): ScenarioWizardDraft {
  const year = tone === 'horror' ? 1984 : tone === 'comedy' ? 1998 : 2024;
  const preset = getGenreRulePreset(tone, 'normal', year);
  return {
    id: `custom_${Date.now().toString(36)}`,
    title: '',
    subtitle: '',
    tone,
    category: preset.category,
    difficulty: 'normal',
    storyYear: year,
    eraLabel: getEraLabelForYear(year),
    setting: '',
    corePremise: '',
    totalTimeMinutes: 240,
    hasOpponent: true,
    opponentPersona: 'opportunistic',
    opponentFactionName: 'رقیب سایه‌نشین',
    opponentGoal: 'رسیدن به سرنخ اصلی و تحریف نتیجه پرونده پیش از شما.',
    playerFactionName: 'تیم تحقیق اصلی',
    playerGoal: 'کشف حقیقت پنهان، جمع‌آوری مدارک مستند و ثبت جمع‌بندی نهایی.',
    advisorName: 'Hannah Cole',
    advisorRole: 'تحلیل‌گر میدانی',
    plotApproved: false,
    canon: [],
    locations: [],
    evidence: [],
    chapters: [],
    tasks: [],
    actors: [],
    knowledgeMatrix: [],
    endings: [
      {
        id: 'end_victory',
        title: 'گشودن کامل معما',
        kind: 'victory',
        conditionDescription: 'تکمیل مأموریت‌های اصلی و ثبت اتهام یا نتیجه‌گیری مستند.',
        epilogue: 'با تکیه بر شواهد دقیق و مدیریت زمان، گره اصلی پرونده باز شد و حقیقت در تاریخ ماندگار گردید.',
      },
      {
        id: 'end_partial',
        title: 'پایان نیمه‌تمام',
        kind: 'partial',
        conditionDescription: 'پیشرفت بخشی از مأموریت‌ها بدون جمع‌بندی کامل پیش از اتمام زمان.',
        epilogue: 'تهدید فوری مهار شد، اما بخشی از زوایای پنهان پرونده همچنان در سایه باقی ماند.',
      },
      {
        id: 'end_failure',
        title: 'از دست رفتن فرصت',
        kind: 'failure',
        conditionDescription: 'اتمام زمان سناریو یا فروپاشی منابع پیش از تکمیل جمع‌بندی.',
        epilogue: 'زمان به پایان رسید و شواهد پراکنده نتوانستند مانع پیروزی جریان رقیب شوند.',
      },
    ],
    updatedAtIso: new Date().toISOString(),
  };
}

export function generateOfflinePlotBundle(
  draft: ScenarioWizardDraft
): Pick<ScenarioWizardDraft, 'canon' | 'locations' | 'evidence' | 'chapters' | 'tasks'> {
  const safeTitle = draft.title.trim() || 'پرونده جدید';
  const safeSetting = draft.setting.trim() || 'ساختمان مرکزی معما';
  const safePremise =
    draft.corePremise.trim() ||
    `یک رویداد مشکوک در «${safeSetting}» نظم معمول را بر هم زده و زمان محدود است.`;
  const era = getEraHardwareTerms(draft.storyYear);

  const canon: WizardCanonEntry[] = [
    {
      id: 'can_1',
      category: 'culprit',
      title: 'هویت عامل اصلی',
      truth: `ویکتور ثورن از درون مجموعه با استفاده از دسترسی قدیمی خود مسیر اصلی «${safeTitle}» را دستکاری کرده است.`,
    },
    {
      id: 'can_2',
      category: 'motive',
      title: 'انگیزه پنهان',
      truth:
        draft.tone === 'comedy'
          ? 'تلاش مضحک برای پنهان کردن یک گاف اداری قبل از بازرسی سالانه.'
          : draft.tone === 'horror'
            ? 'سرپوش گذاشتن بر آزمایش یا اتفاق خطرناک سال‌های گذشته پیش از آنکه بیدار شود.'
            : 'پوشش یک بدهی پنهانی و حذف ردپای معامله غیرقانونی.',
    },
    {
      id: 'can_3',
      category: 'timeline',
      title: 'نقطه زمانی کلیدی',
      truth: `رخداد اصلی دقیقاً ۲۰ دقیقه پیش از اعلان وضعیت اضطراری در بخش ${era.logSource} ثبت شده است.`,
    },
    {
      id: 'can_4',
      category: 'false_lead',
      title: 'سرنخ انحرافی',
      truth: 'یادداشت کوتاه کشف‌شده در ورودی عمداً برای منحرف کردن توجه به سمت نگهبان بی‌گناه کاشته شده است.',
    },
  ];

  const locations: WizardLocationEntry[] = [
    {
      id: 'loc_1',
      name: 'ورودی و لابی مرکزی',
      description: `نقطه آغازین در «${safeSetting}» که مسیر ارتباطی سایر اتاق‌ها از آن می‌گذرد.`,
      securityLevel: 1,
      environmentalCondition: draft.tone === 'horror' ? 'نور لرزان و سکوت سنگین' : 'عادی',
      connectedTo: ['loc_2', 'loc_3'],
    },
    {
      id: 'loc_2',
      name: 'بایگانی و بخش مدارک',
      description: `محل نگهداری ${era.recordMedium} و پرونده‌های رده‌بندی‌شده سال ${draft.storyYear}.`,
      securityLevel: 2,
      environmentalCondition: 'قفسه‌های متراکم و گردوغبار قدیمی',
      connectedTo: ['loc_1', 'loc_4'],
    },
    {
      id: 'loc_3',
      name: 'اتاق کنترل و ثبت گزارش',
      description: `مرکز ${era.logSource} و پایش ترددها.`,
      securityLevel: 3,
      environmentalCondition: 'فضای بسته با تجهیزات فنی متناسب با دوره',
      connectedTo: ['loc_1', 'loc_4'],
    },
    {
      id: 'loc_4',
      name: 'اتاق پشتی و انبار محرمانه',
      description: 'فضایی دورافتاده که شواهد دست‌اول رخداد در آن پنهان شده است.',
      securityLevel: 3,
      environmentalCondition: 'دسترسی محدود و دید کم',
      connectedTo: ['loc_2', 'loc_3'],
    },
  ];

  const evidence: WizardEvidenceEntry[] = [
    {
      id: 'ev_1',
      title: 'ردپای کلید و ورود اولیه',
      summary: `اثر دستکاری تازه در ورودی که با زمان ادعایی شاهدان در تضاد است (${safePremise.slice(0, 55)}).`,
      kind: 'physical',
      locationId: 'loc_1',
    },
    {
      id: 'ev_2',
      title: `سند یافت‌شده در ${era.recordMedium}`,
      summary: `بخشی از اطلاعات محذوف در «بایگانی و بخش مدارک» که ارتباط پنهان عامل اصلی را نشان می‌دهد.`,
      kind: 'direct',
      locationId: 'loc_2',
    },
    {
      id: 'ev_3',
      title: `گزارش دستکاری‌شده در ${era.logSource}`,
      summary: 'اختلاف زمانی ۱۵ دقیقه‌ای که فقط هنگام مقایسه مستقیم دو ثبت مشخص می‌شود.',
      kind: 'indirect',
      locationId: 'loc_3',
    },
    {
      id: 'ev_4',
      title: 'برگه انحرافی تردد نگهبان',
      summary: 'یک سرنخ ظاهراً مشکوک که در بررسی دقیق‌تر، با تاریخچه واقعی جور درنمی‌آید.',
      kind: 'false_lead',
      locationId: 'loc_4',
    },
  ];

  const chapters: WizardChapterEntry[] = [
    {
      number: 1,
      title: 'فصل اول: ورود به صحنه و سرنخ‌های اولیه',
      summary: `بررسی «${safeSetting}»، تفکیک واقعیت از شایعه و یافتن اولین مدارک فیزیکی.`,
      startTurn: 0,
    },
    {
      number: 2,
      title: 'فصل دوم: تقاطع گزارش‌ها و فشار زمانی',
      summary: 'مقایسه اظهارات شخصیت‌ها با شواهد ثبت‌شده در دوره سال ' + draft.storyYear + '.',
      startTurn: 3,
    },
    {
      number: 3,
      title: 'فصل سوم: رویارویی و جمع‌بندی نهایی',
      summary: 'اتصال مدارک به یکدیگر و ثبت نتیجه‌گیری رسمی پیش از بسته‌شدن فرصت.',
      startTurn: 6,
    },
  ];

  const tasks: WizardTaskEntry[] = [
    {
      id: 'task_1',
      title: 'امن‌سازی صحنه و ثبت سرنخ نخست',
      description: 'بررسی محیط ورودی و جمع‌آوری اولین مدرک معتبر.',
      type: 'MAIN',
      durationMinutes: 35,
      dependsOnTaskIds: [],
      rewardEvidenceId: 'ev_1',
    },
    {
      id: 'task_2',
      title: 'راستی‌آزمایی اسناد و گزارش‌های فنی',
      description: `بازرسی بخش مدارک و ${era.logSource} برای یافتن تناقض زمانی.`,
      type: 'MAIN',
      durationMinutes: 45,
      dependsOnTaskIds: ['task_1'],
      rewardEvidenceId: 'ev_2',
    },
    {
      id: 'task_3',
      title: 'جمع‌بندی مستند و اعلام نتیجه نهایی',
      description: 'ارائه فرضیه نهایی متکی به حداقل ۲ مدرک واقعی برای بستن پرونده.',
      type: 'MAIN',
      durationMinutes: 30,
      dependsOnTaskIds: ['task_2'],
      rewardEvidenceId: 'ev_3',
    },
  ];

  return { canon, locations, evidence, chapters, tasks };
}

export function generateOfflineCharacters(
  draft: ScenarioWizardDraft
): WizardActorEntry[] {
  const locs = draft.locations.length > 0 ? draft.locations : [{ id: 'loc_1', name: 'محل اول' }];
  const l0 = locs[0].id;
  const l1 = locs[Math.min(1, locs.length - 1)].id;
  const l2 = locs[Math.min(2, locs.length - 1)].id;
  const l3 = locs[Math.min(3, locs.length - 1)].id;

  const actors: WizardActorEntry[] = [
    {
      id: 'act_player',
      name: draft.tone === 'comedy' ? 'Miles Parker' : draft.tone === 'horror' ? 'Elena Cross' : 'Arthur Finch',
      roleTitle: draft.tone === 'comedy' ? 'بازرس بدشانس اما باهوش' : draft.tone === 'horror' ? 'محقق حوادث مرموز' : 'کارآگاه ارشد پرونده',
      kind: 'player',
      locationId: l0,
      backstory: `به دعوت فوری برای حل معمای «${draft.title || 'پرونده جدید'}» در سال ${draft.storyYear} وارد محل شده است.`,
      primaryGoal: draft.playerGoal,
    },
    {
      id: 'act_npc_1',
      name: 'ویکتور ثورن',
      roleTitle: 'مدیر بخش بایگانی و نگهداری',
      kind: 'npc',
      locationId: l1,
      backstory: 'سال‌هاست کنترل دسترسی‌ها را در اختیار دارد و به‌خوبی مسیرهای داخلی را می‌شناسد.',
      primaryGoal: 'جلوگیری از برملا شدن نقش واقعی خود و هدایت تحقیق به مسیر اشتباه.',
      hiddenAgenda: 'پاک کردن ردپای جابه‌جایی مدارک قبل از پایان مهلت.',
    },
    {
      id: 'act_npc_2',
      name: 'کلارا ونس',
      roleTitle: 'مسئول ثبت و نوبت شب',
      kind: 'npc',
      locationId: l2,
      backstory: 'شخصی محتاط که جزئیات دقیق زمان‌بندی ورود و خروج‌ها را دیده اما از عواقب آن می‌ترسد.',
      primaryGoal: 'حفظ امنیت شغلی و افشا نکردن حقیقت مگر با اطمینان و مدرک کافی.',
    },
    {
      id: 'act_hidden_1',
      name: 'مارکوس رید',
      roleTitle: 'شاهد ناپدیدشده داخلی',
      kind: 'hidden_npc',
      locationId: l3,
      backstory: 'مدتی پنهان مانده بود و تنها زمانی ظاهر می‌شود که پای سرنخ‌های اصلی باز شود.',
      primaryGoal: 'رساندن حقیقت به طرفی که امنیتش را تضمین کند.',
      activationChapter: 2,
      activationConditionLabel: 'ورود به فصل دوم یا رسیدن فشار پرونده',
    },
  ];

  if (draft.hasOpponent) {
    actors.push({
      id: 'act_opponent',
      name: 'جولین گریوز',
      roleTitle: 'نماینده جریان رقیب',
      kind: 'ai_opponent',
      locationId: l2,
      backstory: `به‌طور مستقل به دنبال منافع ${draft.opponentFactionName} در همین فضا عمل می‌کند.`,
      primaryGoal: draft.opponentGoal,
      hiddenAgenda: 'تأثیرگذاری بر شاهدان پیش از رسیدن تیم اصلی.',
    });
  }

  return actors;
}

export function generateOfflineKnowledgeMatrix(
  draft: ScenarioWizardDraft
): WizardKnowledgeRow[] {
  const actors = draft.actors.length > 0 ? draft.actors : generateOfflineCharacters(draft);
  const player = actors.find((a) => a.kind === 'player');
  const npc1 = actors.find((a) => a.kind === 'npc');
  const npc2 = actors[2];
  const hidden = actors.find((a) => a.kind === 'hidden_npc');
  const opponent = actors.find((a) => a.kind === 'ai_opponent');

  const makeMap = (preset: Record<string, KnowledgeAccessLevel>): Record<string, KnowledgeAccessLevel> => {
    const out: Record<string, KnowledgeAccessLevel> = {};
    for (const a of actors) {
      out[a.id] = preset[a.id] ?? 'blind_spot';
    }
    return out;
  };

  const rows: WizardKnowledgeRow[] = [
    {
      id: 'kn_public_baseline',
      title: 'وضعیت عمومی آغاز پرونده',
      content: `در سال ${draft.storyYear}، حادثه در «${draft.setting || 'محل اصلی'}» رخ داده و محدودیت زمانی ${draft.totalTimeMinutes} دقیقه‌ای برقرار است.`,
      isTrue: true,
      locationId: draft.locations[0]?.id,
      revealCondition: 'از ابتدا در دسترس همه',
      actorAccess: Object.fromEntries(actors.map((a) => [a.id, 'knows_start' as const])),
    },
    {
      id: 'kn_culprit_secret',
      title: draft.canon[0]?.title ?? 'راز عامل اصلی',
      content: draft.canon[0]?.truth ?? 'عامل اصلی از درون مجموعه به مسیر مخفی دسترسی داشته است.',
      isTrue: true,
      locationId: draft.locations[1]?.id,
      linkedCanonId: draft.canon[0]?.id,
      revealCondition: 'با کشف مدارک بخش بایگانی یا بازجویی مستند افشا می‌شود',
      actorAccess: makeMap({
        ...(player ? { [player.id]: 'blind_spot' } : {}),
        ...(npc1 ? { [npc1.id]: 'knows_start' } : {}),
        ...(npc2 ? { [npc2.id]: 'conditional' } : {}),
        ...(hidden ? { [hidden.id]: 'conditional' } : {}),
        ...(opponent ? { [opponent.id]: 'blind_spot' } : {}),
      }),
    },
    {
      id: 'kn_timeline_gap',
      title: draft.canon[2]?.title ?? 'شکاف زمانی گزارش‌ها',
      content: draft.canon[2]?.truth ?? 'یک بازه ۱۵ دقیقه‌ای در گزارش ثبت وقایع با واقعیت هم‌خوانی ندارد.',
      isTrue: true,
      locationId: draft.locations[2]?.id ?? draft.locations[0]?.id,
      linkedCanonId: draft.canon[2]?.id,
      revealCondition: 'در اثر بررسی فنی ۲ نوبته اتاق کنترل یا گفتگو با مسئول ثبت',
      actorAccess: makeMap({
        ...(player ? { [player.id]: 'blind_spot' } : {}),
        ...(npc1 ? { [npc1.id]: 'knows_start' } : {}),
        ...(npc2 ? { [npc2.id]: 'knows_start' } : {}),
        ...(hidden ? { [hidden.id]: 'conditional' } : {}),
        ...(opponent ? { [opponent.id]: 'conditional' } : {}),
      }),
    },
    {
      id: 'kn_false_rumor',
      title: draft.canon[3]?.title ?? 'شایعه گمراه‌کننده اولیه',
      content: draft.canon[3]?.truth ?? 'گزارش اولیه درباره مقصر بودن نگهبان ورودی ساختگی است.',
      isTrue: false,
      locationId: draft.locations[3]?.id ?? draft.locations[0]?.id,
      linkedCanonId: draft.canon[3]?.id,
      revealCondition: 'فقط برای گمراهی یا کشف در صورت پیگیری سرنخ انحرافی',
      actorAccess: makeMap({
        ...(player ? { [player.id]: 'blind_spot' } : {}),
        ...(npc1 ? { [npc1.id]: 'blind_spot' } : {}),
        ...(npc2 ? { [npc2.id]: 'knows_start' } : {}),
        ...(opponent ? { [opponent.id]: 'knows_start' } : {}),
      }),
    },
  ];

  return rows;
}

export function parseRawStoryTextToDraft(
  rawText: string,
  baseTone?: StoryTone
): ScenarioWizardDraft {
  const clean = rawText.trim();
  const lines = clean
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let detectedTone: StoryTone = baseTone ?? 'detective';
  if (!baseTone) {
    if (/ترس|وحشت|روح|جن|تاریک|خون|نفرین|بقا|horror/i.test(clean)) detectedTone = 'horror';
    else if (/طنز|خنده|کمدی|بامزه|سوتی|مضحک|سرقت|comedy/i.test(clean)) detectedTone = 'comedy';
  }

  const yearMatch = clean.match(/\b(18[5-9]\d|19\d\d|20[0-4]\d|2050)\b/);
  const storyYear = yearMatch ? Number(yearMatch[1]) : detectedTone === 'horror' ? 1986 : 2024;
  const draft = createEmptyWizardDraft(detectedTone);
  draft.storyYear = storyYear;
  draft.eraLabel = getEraLabelForYear(storyYear);
  draft.category = getGenreRulePreset(detectedTone, draft.difficulty, storyYear).category;

  const firstLine = (lines[0] ?? 'پرونده بارگذاری‌شده').replace(/^#+\s*/, '').slice(0, 64);
  draft.title = firstLine.length >= 3 ? firstLine : 'پرونده بارگذاری‌شده';
  draft.subtitle = (lines[1] ?? clean.slice(0, 110)).slice(0, 120);
  draft.setting = lines.find((l) => /مکان|فضا|محیط|شهر|ساختمان|عمارت/i.test(l))?.slice(0, 90) ||
    `صحنه اصلی «${draft.title}»`;
  draft.corePremise = clean.slice(0, 900);
  draft.rawSourceText = clean;

  if (/بدون حریف|تک‌نفره|انفرادی|solo/i.test(clean)) {
    draft.hasOpponent = false;
  }

  const bundle = generateOfflinePlotBundle(draft);
  draft.canon = bundle.canon;
  draft.locations = bundle.locations;
  draft.evidence = bundle.evidence;
  draft.chapters = bundle.chapters;
  draft.tasks = bundle.tasks;
  draft.actors = generateOfflineCharacters(draft);
  draft.knowledgeMatrix = generateOfflineKnowledgeMatrix(draft);
  return draft;
}

export function mergeAIPlotBundle(
  draft: ScenarioWizardDraft,
  rawJson: unknown
): ScenarioWizardDraft {
  const fallback = generateOfflinePlotBundle(draft);
  if (!rawJson || typeof rawJson !== 'object') {
    return { ...draft, ...fallback, updatedAtIso: new Date().toISOString() };
  }
  const obj = rawJson as Record<string, unknown>;

  const canonRaw = Array.isArray(obj.canon) ? obj.canon : [];
  const canon: WizardCanonEntry[] =
    canonRaw.length >= 2
      ? canonRaw.slice(0, 6).map((c, idx) => {
          const item = (c ?? {}) as Record<string, unknown>;
          const cat = String(item.category ?? 'culprit') as CanonFact['category'];
          const allowedCats: CanonFact['category'][] = [
            'culprit',
            'motive',
            'timeline',
            'present_actors',
            'real_evidence',
            'false_lead',
            'secret_link',
          ];
          return {
            id: String(item.id || `can_${idx + 1}`),
            category: allowedCats.includes(cat) ? cat : 'culprit',
            title: String(item.title || `حقیقت مرجع ${idx + 1}`),
            truth: String(item.truth || ''),
          };
        }).filter((c) => c.truth.trim().length > 0)
      : fallback.canon;

  const locRaw = Array.isArray(obj.locations) ? obj.locations : [];
  const parsedLocs: WizardLocationEntry[] =
    locRaw.length >= 2
      ? locRaw.slice(0, 6).map((l, idx) => {
          const item = (l ?? {}) as Record<string, unknown>;
          return {
            id: String(item.id || `loc_${idx + 1}`),
            name: String(item.name || `بخش ${idx + 1}`),
            description: String(item.description || 'فضای داخلی سناریو.'),
            securityLevel: Math.min(5, Math.max(1, Number(item.securityLevel ?? 2) || 2)),
            environmentalCondition: String(item.environmentalCondition || 'عادی'),
            connectedTo: Array.isArray(item.connectedTo)
              ? item.connectedTo.map((x) => String(x))
              : [],
          };
        })
      : fallback.locations;

  // Normalize valid bidirectional connections so every room is reachable
  const locIdSet = new Set(parsedLocs.map((l) => l.id));
  const locations = parsedLocs.map((l, idx) => {
    const valid = l.connectedTo.filter((cid) => cid !== l.id && locIdSet.has(cid));
    if (valid.length === 0 && parsedLocs.length > 1) {
      valid.push(parsedLocs[(idx + 1) % parsedLocs.length].id);
    }
    return { ...l, connectedTo: Array.from(new Set(valid)) };
  });
  for (const loc of locations) {
    for (const cid of loc.connectedTo) {
      const target = locations.find((l) => l.id === cid);
      if (target && !target.connectedTo.includes(loc.id)) {
        target.connectedTo.push(loc.id);
      }
    }
  }

  const evRaw = Array.isArray(obj.evidence) ? obj.evidence : [];
  const validEvidenceKinds: EvidenceRecord['kind'][] = [
    'direct',
    'indirect',
    'witness',
    'digital',
    'physical',
    'conflicting',
    'false_lead',
  ];
  const evidence: WizardEvidenceEntry[] =
    evRaw.length >= 2
      ? evRaw.slice(0, 8).map((e, idx) => {
          const item = (e ?? {}) as Record<string, unknown>;
          const rawKind = String(item.kind ?? 'physical') as EvidenceRecord['kind'];
          const rawLoc = String(item.locationId ?? '');
          const matchedLoc = locIdSet.has(rawLoc)
            ? rawLoc
            : locations[idx % locations.length].id;
          return {
            id: String(item.id || `ev_${idx + 1}`),
            title: String(item.title || `مدرک ${idx + 1}`),
            summary: String(item.summary || 'سرنخ ثبت‌شده در صحنه.'),
            kind: validEvidenceKinds.includes(rawKind) ? rawKind : 'physical',
            locationId: matchedLoc,
          };
        })
      : fallback.evidence;

  // Ensure at least 2 real non-false-lead clues exist for solvability
  const realCount = evidence.filter((e) => e.kind !== 'false_lead').length;
  if (realCount < 2 && evidence.length > 0) {
    evidence[0].kind = 'direct';
    if (evidence[1]) evidence[1].kind = 'physical';
  }

  const chapRaw = Array.isArray(obj.chapters) ? obj.chapters : [];
  const chapters: WizardChapterEntry[] =
    chapRaw.length >= 2
      ? chapRaw.slice(0, 5).map((c, idx) => {
          const item = (c ?? {}) as Record<string, unknown>;
          return {
            number: idx + 1,
            title: String(item.title || `فصل ${idx + 1}`),
            summary: String(item.summary || 'پیشروی خط داستان.'),
            startTurn: Math.max(0, Number(item.startTurn ?? idx * 3) || idx * 3),
          };
        })
      : fallback.chapters;

  const taskRaw = Array.isArray(obj.tasks) ? obj.tasks : [];
  const tasks: WizardTaskEntry[] =
    taskRaw.length >= 2
      ? taskRaw.slice(0, 6).map((t, idx) => {
          const item = (t ?? {}) as Record<string, unknown>;
          return {
            id: String(item.id || `task_${idx + 1}`),
            title: String(item.title || `مأموریت ${idx + 1}`),
            description: String(item.description || 'پیشبرد پرونده.'),
            type: String(item.type ?? 'MAIN') === 'OPTIONAL' ? 'OPTIONAL' : 'MAIN',
            durationMinutes: Math.min(90, Math.max(15, Number(item.durationMinutes ?? 35) || 35)),
            dependsOnTaskIds: Array.isArray(item.dependsOnTaskIds)
              ? item.dependsOnTaskIds.map((x) => String(x))
              : idx > 0
                ? [`task_${idx}`]
                : [],
            rewardEvidenceId: evidence[idx]?.id,
          };
        })
      : fallback.tasks;

  // Ensure task dependency ids match actual ids & no self-loop
  const taskIdSet = new Set(tasks.map((t) => t.id));
  for (const t of tasks) {
    t.dependsOnTaskIds = t.dependsOnTaskIds.filter((d) => d !== t.id && taskIdSet.has(d));
  }

  return {
    ...draft,
    canon: canon.length >= 2 ? canon : fallback.canon,
    locations,
    evidence,
    chapters,
    tasks,
    plotApproved: false,
    updatedAtIso: new Date().toISOString(),
  };
}

export function mergeAICharacters(
  draft: ScenarioWizardDraft,
  rawJson: unknown
): ScenarioWizardDraft {
  const fallback = generateOfflineCharacters(draft);
  if (!rawJson || typeof rawJson !== 'object') {
    return { ...draft, actors: fallback, updatedAtIso: new Date().toISOString() };
  }
  const obj = rawJson as Record<string, unknown>;
  const list = Array.isArray(obj.actors) ? obj.actors : [];
  if (list.length < 2) {
    return { ...draft, actors: fallback, updatedAtIso: new Date().toISOString() };
  }

  const locIds = new Set(draft.locations.map((l) => l.id));
  const defaultLoc = draft.locations[0]?.id ?? 'loc_1';

  const actors: WizardActorEntry[] = list.slice(0, 7).map((raw, idx) => {
    const item = (raw ?? {}) as Record<string, unknown>;
    const rawKind = String(item.kind ?? 'npc');
    const kind: WizardActorEntry['kind'] =
      rawKind === 'player' || rawKind === 'hidden_npc' || rawKind === 'ai_opponent'
        ? rawKind
        : 'npc';
    const loc = String(item.locationId ?? '');
    return {
      id: String(item.id || `act_${idx + 1}`),
      name: String(item.name || `Character ${idx + 1}`),
      roleTitle: String(item.roleTitle || 'عضو صحنه'),
      kind,
      locationId: locIds.has(loc) ? loc : defaultLoc,
      backstory: String(item.backstory || 'بخشی از ماجرای پرونده.'),
      primaryGoal: String(item.primaryGoal || 'حفظ منافع و یافتن حقیقت.'),
      hiddenAgenda: item.hiddenAgenda ? String(item.hiddenAgenda) : undefined,
      activationChapter: kind === 'hidden_npc' ? Math.max(2, Number(item.activationChapter ?? 2) || 2) : undefined,
      activationConditionLabel:
        kind === 'hidden_npc'
          ? String(item.activationConditionLabel || 'فعال‌سازی در فصل دوم')
          : undefined,
    };
  });

  if (!actors.some((a) => a.kind === 'player')) {
    actors[0].kind = 'player';
  }
  if (!draft.hasOpponent) {
    for (const a of actors) {
      if (a.kind === 'ai_opponent') a.kind = 'npc';
    }
  } else if (!actors.some((a) => a.kind === 'ai_opponent')) {
    const oppFallback = fallback.find((a) => a.kind === 'ai_opponent');
    if (oppFallback) actors.push(oppFallback);
  }

  return {
    ...draft,
    actors,
    updatedAtIso: new Date().toISOString(),
  };
}

export function mergeAIKnowledgeMatrix(
  draft: ScenarioWizardDraft,
  rawJson: unknown
): ScenarioWizardDraft {
  const fallback = generateOfflineKnowledgeMatrix(draft);
  if (!rawJson || typeof rawJson !== 'object') {
    return { ...draft, knowledgeMatrix: fallback, updatedAtIso: new Date().toISOString() };
  }
  const obj = rawJson as Record<string, unknown>;
  const list = Array.isArray(obj.knowledge) ? obj.knowledge : [];
  if (list.length === 0) {
    return { ...draft, knowledgeMatrix: fallback, updatedAtIso: new Date().toISOString() };
  }

  const locIds = new Set(draft.locations.map((l) => l.id));
  const actors = draft.actors.length > 0 ? draft.actors : generateOfflineCharacters(draft);

  const matrix: WizardKnowledgeRow[] = list.slice(0, 10).map((raw, idx) => {
    const item = (raw ?? {}) as Record<string, unknown>;
    const rawAccess =
      item.actorAccess && typeof item.actorAccess === 'object'
        ? (item.actorAccess as Record<string, unknown>)
        : {};
    const actorAccess: Record<string, KnowledgeAccessLevel> = {};
    for (const act of actors) {
      const val = String(rawAccess[act.id] ?? rawAccess[act.name] ?? 'blind_spot');
      actorAccess[act.id] =
        val === 'knows_start' || val === 'conditional' ? val : 'blind_spot';
    }
    const loc = item.locationId ? String(item.locationId) : undefined;
    return {
      id: String(item.id || `kn_${idx + 1}`),
      title: String(item.title || `اطلاعات ${idx + 1}`),
      content: String(item.content || 'جزئیات ثبت‌شده در پرونده.'),
      isTrue: item.isTrue !== false,
      locationId: loc && locIds.has(loc) ? loc : undefined,
      revealCondition: String(item.revealCondition || 'با کشف مدرک یا بازجویی'),
      actorAccess,
    };
  });

  return {
    ...draft,
    knowledgeMatrix: matrix,
    updatedAtIso: new Date().toISOString(),
  };
}

export function autoRepairDraftForSolvability(draft: ScenarioWizardDraft): ScenarioWizardDraft {
  const repaired: ScenarioWizardDraft = JSON.parse(JSON.stringify(draft));
  if (repaired.canon.length < 3) {
    const bundle = generateOfflinePlotBundle(repaired);
    if (repaired.canon.length === 0) repaired.canon = bundle.canon;
    while (repaired.canon.length < 3) {
      repaired.canon.push(bundle.canon[repaired.canon.length % bundle.canon.length]);
    }
  }
  if (repaired.locations.length < 2) {
    repaired.locations = generateOfflinePlotBundle(repaired).locations;
  }
  const locIds = new Set(repaired.locations.map((l) => l.id));
  repaired.locations.forEach((loc, idx) => {
    loc.connectedTo = loc.connectedTo.filter((c) => c !== loc.id && locIds.has(c));
    if (loc.connectedTo.length === 0 && repaired.locations.length > 1) {
      loc.connectedTo.push(repaired.locations[(idx + 1) % repaired.locations.length].id);
    }
  });
  for (const loc of repaired.locations) {
    for (const cid of loc.connectedTo) {
      const target = repaired.locations.find((l) => l.id === cid);
      if (target && !target.connectedTo.includes(loc.id)) target.connectedTo.push(loc.id);
    }
  }

  if (repaired.evidence.filter((e) => e.kind !== 'false_lead').length < 2) {
    const fallbackEv = generateOfflinePlotBundle(repaired).evidence;
    repaired.evidence = fallbackEv.map((ev, i) => ({
      ...ev,
      locationId: repaired.locations[i % repaired.locations.length].id,
    }));
  }

  if (repaired.actors.length === 0) {
    repaired.actors = generateOfflineCharacters(repaired);
  }
  if (!repaired.actors.some((a) => a.kind === 'player')) {
    repaired.actors[0].kind = 'player';
  }
  for (const actor of repaired.actors) {
    if (!locIds.has(actor.locationId)) {
      actor.locationId = repaired.locations[0].id;
    }
    if (!actor.primaryGoal.trim()) {
      actor.primaryGoal = 'پیشبرد هدف در صحنه.';
    }
  }

  if (repaired.tasks.length === 0) {
    repaired.tasks = generateOfflinePlotBundle(repaired).tasks;
  }
  const taskSet = new Set(repaired.tasks.map((t) => t.id));
  for (const t of repaired.tasks) {
    t.dependsOnTaskIds = t.dependsOnTaskIds.filter((d) => d !== t.id && taskSet.has(d));
    t.durationMinutes = Math.min(45, Math.max(15, t.durationMinutes || 30));
  }
  const mainSum = repaired.tasks
    .filter((t) => t.type === 'MAIN')
    .reduce((s, t) => s + t.durationMinutes, 0);
  if (repaired.totalTimeMinutes < Math.max(mainSum + 135, 180)) {
    repaired.totalTimeMinutes = Math.max(mainSum + 135, 180);
  }
  if (repaired.knowledgeMatrix.length === 0) {
    repaired.knowledgeMatrix = generateOfflineKnowledgeMatrix(repaired);
  }
  if (!repaired.endings.some((e) => e.kind === 'victory')) {
    repaired.endings.unshift(...createEmptyWizardDraft(repaired.tone).endings.slice(0, 1));
  }
  if (!repaired.endings.some((e) => e.kind === 'failure')) {
    repaired.endings.push(createEmptyWizardDraft(repaired.tone).endings[2]);
  }
  repaired.updatedAtIso = new Date().toISOString();
  return repaired;
}

export function compileDraftToScenarioBlueprint(draftInput: ScenarioWizardDraft): ScenarioBlueprint {
  const draft = autoRepairDraftForSolvability(draftInput);
  const year = Math.min(2050, Math.max(1850, Math.round(draft.storyYear || 2026)));
  const eraLabel = draft.eraLabel.trim() || getEraLabelForYear(year);
  const preset = getGenreRulePreset(draft.tone, draft.difficulty, year);

  const playerActorDraft =
    draft.actors.find((a) => a.kind === 'player') ?? draft.actors[0];
  const opponentActorDraft = draft.hasOpponent
    ? draft.actors.find((a) => a.kind === 'ai_opponent') ??
      generateOfflineCharacters(draft).find((a) => a.kind === 'ai_opponent')
    : undefined;

  const playerFactionId = 'fac_primary';
  const opponentFactionId = 'fac_rival';

  const locations: LocationDef[] = draft.locations.map((l) => ({
    id: l.id,
    name: l.name,
    description: l.description,
    population: 8000,
    deployableCap: 4,
    securityLevel: l.securityLevel,
    connectedTo: [...l.connectedTo],
    environmentalCondition: l.environmentalCondition,
    accessible: true,
    factionControl: playerFactionId,
  }));

  const organizations: OrganizationDef[] = [
    {
      id: 'org_primary',
      name: draft.playerFactionName || 'واحد تحقیق اصلی',
      factionId: playerFactionId,
      totalStaff: 12,
      activeStaff: 5,
      commandCapacity: 4,
      authorityLevel: 4,
      maintenancePerTurn: 3,
    },
  ];
  if (draft.hasOpponent && opponentActorDraft) {
    organizations.push({
      id: 'org_rival',
      name: draft.opponentFactionName || 'جریان رقیب',
      factionId: opponentFactionId,
      totalStaff: 10,
      activeStaff: 4,
      commandCapacity: 3,
      authorityLevel: 3,
      maintenancePerTurn: 3,
    });
  }

  const factions: FactionDef[] = [
    {
      id: playerFactionId,
      name: draft.playerFactionName || 'تیم تحقیق اصلی',
      goal: draft.playerGoal || 'کشف حقیقت و تکمیل پرونده.',
      hiddenGoal: 'حفظ سلامت تیم و جلوگیری از نشت اطلاعات.',
      colorHint: 'accent',
      memberActorIds: draft.actors
        .filter((a) => a.kind !== 'ai_opponent')
        .map((a) => a.id),
      playerActorId: playerActorDraft.id,
      controller: 'human',
    },
  ];

  if (draft.hasOpponent && opponentActorDraft) {
    factions.push({
      id: opponentFactionId,
      name: draft.opponentFactionName || 'رقیب سایه‌نشین',
      goal: draft.opponentGoal || 'تسلط بر سرنخ‌های کلیدی پیش از تیم اصلی.',
      hiddenGoal: 'پنهان نگه داشتن نقش پشت پرده.',
      colorHint: 'muted',
      memberActorIds: [opponentActorDraft.id],
      playerActorId: opponentActorDraft.id,
      controller: 'ai',
      aiPersona: draft.opponentPersona,
    });
  }

  const actorsList = [...draft.actors];
  if (
    draft.hasOpponent &&
    opponentActorDraft &&
    !actorsList.some((a) => a.id === opponentActorDraft.id)
  ) {
    actorsList.push(opponentActorDraft);
  }

  const actors: ActorState[] = actorsList.map((a) => {
    const isHidden = a.kind === 'hidden_npc';
    const isOpp = a.kind === 'ai_opponent';
    return {
      id: a.id,
      name: a.name,
      roleTitle: a.roleTitle,
      factionId: isOpp ? opponentFactionId : playerFactionId,
      kind: a.kind,
      locationId: a.locationId,
      backstory: a.backstory,
      active: !isHidden,
      isHidden,
      hiddenType: isHidden ? 'anonymous_witness' : undefined,
      activationTrigger: isHidden
        ? {
            chapter: a.activationChapter ?? 2,
            minTurn: 3,
            conditionLabel: a.activationConditionLabel || 'در فصل دوم یا پیشرفت تحقیق وارد می‌شود',
          }
        : undefined,
      mood: isOpp ? 'SUSPICIOUS' : 'CALM',
      moodTargets: {},
      stress: draft.tone === 'horror' ? 28 : 16,
      fatigue: 10,
      readiness: 88,
      personality: {
        confidence: a.kind === 'player' ? 75 : 65,
        caution: 62,
        boldness: isOpp ? 74 : 58,
        ambition: isOpp ? 82 : 55,
        loyalty: a.kind === 'player' ? 88 : 54,
        riskTolerance: isOpp ? 70 : 52,
        cooperation: isOpp ? 35 : 68,
        deception: isOpp ? 75 : a.hiddenAgenda ? 64 : 25,
        adaptability: 65,
      },
      motivation: {
        primaryGoal: a.primaryGoal,
        secondaryGoals: ['برقراری امنیت موقعیت فعلی'],
        interests: ['حفظ کنترل و جمع‌آوری شواهد'],
        fears: ['لو رفتن نقاط ضعف در شرایط بحرانی'],
        weaknesses: ['فشار زمانی'],
        redLines: ['افشای غیرمجاز اطلاعات'],
      },
      decisionModel: {
        evidenceStyle: a.kind === 'player' ? 'analytical' : isOpp ? 'opportunistic' : 'paranoid',
        sourceTrustThreshold: 50,
        failureReaction: isOpp ? 'double_down' : 'adapt',
        selfInterestWeight: isOpp ? 80 : 35,
        groupInterestWeight: isOpp ? 20 : 65,
        timePressureSensitivity: 60,
        flexibility: 55,
      },
      stateHistory: [],
      hiddenAgenda: a.hiddenAgenda,
    };
  });

  const relationships: RelationshipRecord[] = [];
  for (const a of actors) {
    if (a.id === playerActorDraft.id) continue;
    relationships.push({
      fromId: a.id,
      toId: playerActorDraft.id,
      trust: a.kind === 'ai_opponent' ? 20 : 48,
      suspicion: a.kind === 'ai_opponent' ? 75 : 34,
      loyalty: a.kind === 'ai_opponent' ? 10 : 50,
      respect: 52,
      fear: draft.tone === 'horror' ? 38 : 15,
      anger: a.kind === 'ai_opponent' ? 35 : 10,
      affinity: a.kind === 'ai_opponent' ? 18 : 48,
      resentment: a.kind === 'ai_opponent' ? 30 : 12,
      historyNotes: ['وضعیت اولیه رابطه در شروع سناریو'],
    });
  }

  const resources: ResourceDef[] = [
    {
      id: 'res_p_human',
      name: 'نیروی انسانی عملیاتی',
      unit: 'نفر',
      category: 'human',
      ownerId: playerFactionId,
      currentAmount: 5,
      maxCapacity: 8,
      minRequired: 1,
      reservedAmount: 0,
      availability: 'AVAILABLE',
      regenerationRate: 0,
      consumptionRate: 0,
      maintenanceCost: 0,
      transferable: false,
      visibility: 'TEAM_ONLY',
    },
    {
      id: 'res_p_budget',
      name: 'بودجه و اعتبار عملیاتی',
      unit: 'واحد',
      category: 'financial',
      ownerId: playerFactionId,
      currentAmount: preset.budgetAmount,
      maxCapacity: 260,
      minRequired: 20,
      reservedAmount: 0,
      availability: 'AVAILABLE',
      regenerationRate: 0,
      consumptionRate: 2,
      maintenanceCost: 3,
      transferable: true,
      visibility: 'TEAM_ONLY',
    },
    {
      id: 'res_p_ops',
      name: 'توان اقدام و تمرکز',
      unit: 'امتیاز',
      category: 'operational',
      ownerId: playerFactionId,
      currentAmount: preset.opsPoints,
      maxCapacity: 12,
      minRequired: 1,
      reservedAmount: 0,
      availability: 'AVAILABLE',
      regenerationRate: 2,
      consumptionRate: 1,
      maintenanceCost: 0,
      transferable: false,
      visibility: 'TEAM_ONLY',
    },
    {
      id: 'res_p_social',
      name: 'اعتبار و مجوز رسمی',
      unit: 'امتیاز',
      category: 'social_political',
      ownerId: playerFactionId,
      currentAmount: preset.socialScore,
      maxCapacity: 100,
      minRequired: 15,
      reservedAmount: 0,
      availability: 'AVAILABLE',
      regenerationRate: 0,
      consumptionRate: 0,
      maintenanceCost: 0,
      transferable: false,
      visibility: 'PUBLIC',
    },
  ];

  if (draft.hasOpponent && opponentActorDraft) {
    resources.push(
      {
        id: 'res_r_budget',
        name: 'منابع مالی رقیب',
        unit: 'واحد',
        category: 'financial',
        ownerId: opponentFactionId,
        currentAmount: 140,
        maxCapacity: 220,
        minRequired: 15,
        reservedAmount: 0,
        availability: 'AVAILABLE',
        regenerationRate: 0,
        consumptionRate: 1,
        maintenanceCost: 2,
        transferable: true,
        visibility: 'TEAM_ONLY',
      },
      {
        id: 'res_r_ops',
        name: 'ظرفیت تحرک رقیب',
        unit: 'امتیاز',
        category: 'operational',
        ownerId: opponentFactionId,
        currentAmount: 7,
        maxCapacity: 10,
        minRequired: 1,
        reservedAmount: 0,
        availability: 'AVAILABLE',
        regenerationRate: 2,
        consumptionRate: 1,
        maintenanceCost: 0,
        transferable: false,
        visibility: 'TEAM_ONLY',
      },
      {
        id: 'res_r_social',
        name: 'نفوذ رقیب',
        unit: 'امتیاز',
        category: 'social_political',
        ownerId: opponentFactionId,
        currentAmount: 55,
        maxCapacity: 100,
        minRequired: 10,
        reservedAmount: 0,
        availability: 'AVAILABLE',
        regenerationRate: 0,
        consumptionRate: 0,
        maintenanceCost: 0,
        transferable: false,
        visibility: 'TEAM_ONLY',
      }
    );
  }

  // Knowledge records & Beliefs compiled strictly from the 3-tier Matrix
  const knowledge: KnowledgeRecord[] = [];
  const beliefs: BeliefRecord[] = [];

  for (const row of draft.knowledgeMatrix) {
    const ownerIds: string[] = [];
    const discoveredBy: string[] = [];
    const allowedRecipients: string[] = [];

    for (const act of actors) {
      const level = row.actorAccess[act.id] ?? 'blind_spot';
      if (level === 'knows_start') {
        ownerIds.push(act.id);
        discoveredBy.push(act.id);
        allowedRecipients.push(act.id);
        beliefs.push({
          actorId: act.id,
          factId: row.id,
          stance: row.isTrue ? 'knows_truth' : 'misinformed',
          confidence: 88,
          note: row.isTrue ? 'آگاه از شروع سناریو' : 'باور نادرست از شروع سناریو',
        });
      } else if (level === 'conditional') {
        allowedRecipients.push(act.id);
        beliefs.push({
          actorId: act.id,
          factId: row.id,
          stance: 'suspects_truth',
          confidence: 42,
          note: `مشروط به: ${row.revealCondition}`,
        });
      } else {
        beliefs.push({
          actorId: act.id,
          factId: row.id,
          stance: 'no_opinion',
          confidence: 0,
          note: 'نقطه کور دانایی',
        });
      }
    }

    const everyoneKnowsStart = actors.every(
      (a) => (row.actorAccess[a.id] ?? 'blind_spot') === 'knows_start'
    );
    const type: KnowledgeRecord['type'] = !row.isTrue
      ? 'MISINFORMATION'
      : everyoneKnowsStart
        ? 'PUBLIC'
        : 'SECRET';

    if (ownerIds.includes(playerActorDraft.id)) {
      discoveredBy.push(playerFactionId);
    }
    if (opponentActorDraft && ownerIds.includes(opponentActorDraft.id)) {
      discoveredBy.push(opponentFactionId);
    }

    knowledge.push({
      id: row.id,
      title: row.title,
      content: row.content,
      type,
      source: row.isTrue ? 'پرونده و مشاهدات معتبر' : 'شایعه یا ردپای انحرافی',
      reliability: row.isTrue ? 90 : 30,
      ownerIds,
      allowedRecipients:
        type === 'PUBLIC'
          ? ['ALL']
          : Array.from(new Set([...allowedRecipients, playerFactionId])),
      discoveredBy: Array.from(new Set(discoveredBy)),
      locationId: row.locationId ?? draft.locations[0]?.id,
      sharingCondition: row.revealCondition,
      linkedCanonTruthId: row.linkedCanonId,
      isTrue: row.isTrue,
    });
  }

  // Link evidence to knowledge cleanly
  const evidence: EvidenceRecord[] = draft.evidence.map((ev, idx) => {
    const linked =
      ev.linkedKnowledgeId ??
      knowledge.find((k) => k.locationId === ev.locationId && k.type !== 'PUBLIC')?.id ??
      knowledge[idx % Math.max(1, knowledge.length)]?.id;
    return {
      id: ev.id,
      title: ev.title,
      summary: ev.summary,
      kind: ev.kind,
      credibility: ev.kind === 'false_lead' ? 25 : 88,
      locationId: ev.locationId,
      linkedKnowledgeId: linked,
      discoveredBy: [],
      verified: false,
    };
  });

  const worldObjects: WorldObjectDef[] = draft.locations.map((loc, idx) => {
    const roomClues = evidence.filter((e) => e.locationId === loc.id).map((e) => e.id);
    return {
      id: `obj_${loc.id}`,
      name: `نقطه بررسی ${loc.name}`,
      locationId: loc.id,
      locked: idx >= 2,
      hidden: false,
      description: loc.description,
      clueIds: roomClues,
    };
  });

  const tasks: TaskDef[] = draft.tasks.map((t, idx) => ({
    id: t.id,
    title: t.title,
    description: t.description,
    type: t.type,
    ownerFactionId: playerFactionId,
    assignedActorId: playerActorDraft.id,
    priority: idx === draft.tasks.length - 1 ? 'critical' : 'high',
    status: t.dependsOnTaskIds.length === 0 ? 'AVAILABLE' : 'LOCKED',
    dependencies: {
      taskIds: [...t.dependsOnTaskIds],
      mode: 'AND',
      conditionNote: 'پیشروی مرحله‌به‌مرحله بر اساس مدارک کشف‌شده',
    },
    requiredResources: { res_p_ops: 1 },
    durationMinutes: t.durationMinutes,
    progress: 0,
    successCondition: 'کشف مدارک و اجرای اقدام مرتبط',
    failureCondition: 'اتمام زمان پیش از تکمیل',
    visibility: 'TEAM_ONLY',
    rewards: {
      evidenceIds: t.rewardEvidenceId ? [t.rewardEvidenceId] : undefined,
      unlockChapter: idx + 1 <= draft.chapters.length ? idx + 1 : undefined,
    },
    nextTaskIds: draft.tasks[idx + 1] ? [draft.tasks[idx + 1].id] : [],
  }));

  const chapters: ChapterDef[] = draft.chapters.map((c) => ({
    number: c.number,
    title: c.title,
    summary: c.summary,
    startTurn: c.startTurn,
  }));

  const canon: CanonFact[] = draft.canon.map((c) => ({
    id: c.id,
    category: c.category,
    title: c.title,
    truth: c.truth,
    revealedToGM: true,
  }));

  const advisors: AdvisorProfile[] = [
    {
      id: 'adv_1',
      actorId: actors[1]?.id ?? playerActorDraft.id,
      factionId: playerFactionId,
      name: draft.advisorName || 'Hannah Cole',
      relationLabel: draft.advisorRole || 'تحلیل‌گر میدانی',
      kind: 'near',
      channel: 'گفتگوی مستقیم',
      responseDelayMinutes: 0,
      trustLevel: 76,
      reliability: 84,
      loyalty: 82,
      adviceStyle: 'تحلیل منطقی بر پایه مدارک جمع‌آوری‌شده بدون اسپویل',
      knowledgeScopeIds: knowledge.filter((k) => k.type === 'PUBLIC').map((k) => k.id),
      available: true,
      messages: [],
    },
  ];

  const hintRules: HintRule[] = evidence.slice(0, 3).map((ev, idx) => ({
    id: `hint_${idx + 1}`,
    level: (idx + 1) as HintRule['level'],
    channel: 'advisor_chat',
    taskId: tasks[idx]?.id,
    text: `شاید بررسی دقیق‌تر «${draft.locations.find((l) => l.id === ev.locationId)?.name ?? 'صحنه'}» سرنخ تازه‌ای روشن کند.`,
    toneVariants: {
      detective: `ردپای تازه‌ای ممکن است در «${draft.locations.find((l) => l.id === ev.locationId)?.name ?? 'صحنه'}» پنهان مانده باشد.`,
      horror: `صدای عجیبی از سمت «${draft.locations.find((l) => l.id === ev.locationId)?.name ?? 'صحنه'}» به گوش می‌رسد؛ شاید پاسخی آنجا باشد.`,
      comedy: `حس ششم‌مان می‌گوید یک نگاهی به «${draft.locations.find((l) => l.id === ev.locationId)?.name ?? 'صحنه'}» بیندازیم بد نیست!`,
    },
    triggered: false,
    cooldownTurns: 2,
  }));

  const scheduledEvents: ScheduledEvent[] = [
    {
      id: 'sev_pressure_1',
      title: 'افزایش فشار زمانی در صحنه',
      triggerAtMinutes: Math.max(45, Math.round(draft.totalTimeMinutes * 0.35)),
      chapter: 2,
      descriptionByTone: {
        detective: 'فشار بازرسی بیشتر شده و زمان تصمیم‌گیری رو به کاهش است.',
        horror: 'سایه‌ها نزدیک‌تر شده‌اند و فضای محیط ناپایدارتر می‌شود.',
        comedy: 'تلفن رئیس دوباره زنگ خورد؛ ظاهراً صبرش به اندازه لیوان قهوه صبحش کوچک است!',
      },
      visibility: 'PUBLIC',
      executed: false,
    },
  ];

  const endings: EndingDef[] = draft.endings.map((e) => ({
    id: e.id,
    title: e.title,
    kind: e.kind,
    conditionDescription: e.conditionDescription,
    epilogueByTone: {
      detective: e.epilogue,
      horror: e.epilogue,
      comedy: e.epilogue,
    },
    winningFactionId: e.kind === 'victory' ? playerFactionId : undefined,
  }));

  const titleSafe = draft.title.trim() || 'سناریوی سفارشی';
  const subtitleSafe = draft.subtitle.trim() || draft.corePremise.slice(0, 120) || 'پرونده ساخته‌شده در استودیوی محلی';
  const introBase = draft.corePremise.trim() || subtitleSafe;

  return {
    id: draft.id || `custom_${Date.now().toString(36)}`,
    version: '2.0',
    title: titleSafe,
    subtitle: subtitleSafe,
    category: preset.category,
    difficulty: draft.difficulty,
    defaultTone: draft.tone,
    storyYear: year,
    eraLabel,
    setting: draft.setting.trim() || 'صحنه مرکزی سناریو',
    introByTone: {
      detective: `سال ${year} (${eraLabel}): ${introBase}`,
      horror: `سال ${year}: فضایی سنگین بر «${titleSafe}» حاکم شده است. ${introBase}`,
      comedy: `سال ${year}: ماجرای پرماجرای «${titleSafe}» آغاز شد! ${introBase}`,
    },
    canon,
    locations,
    organizations,
    worldObjects,
    factions,
    actors,
    relationships,
    resources,
    knowledge,
    beliefs,
    evidence,
    tasks,
    chapters,
    advisors,
    hintRules,
    scheduledEvents,
    domainRules: preset.domainRules,
    hintConfig: {
      cooldownTurns: 2,
      maxHints: 4,
      defaultIntensity: 1,
    },
    endings,
    totalTimeMinutes: Math.max(90, draft.totalTimeMinutes),
    quickActions: [
      {
        label: 'بررسی دقیق محیط فعلی (۲ نوبت)',
        command: 'بررسی دقیق محیط فعلی برای یافتن سرنخ',
        intent: 'INVESTIGATE',
        visibility: 'TEAM_ONLY',
      },
      {
        label: `حرکت به ${locations[1]?.name ?? locations[0].name}`,
        command: `حرکت به سمت «${locations[1]?.name ?? locations[0].name}»`,
        intent: 'MOVE',
        visibility: 'TEAM_ONLY',
      },
      {
        label: 'جمع‌بندی و اتهام نهایی',
        command: 'جمع‌بندی شواهد و ثبت نتیجه نهایی پرونده',
        intent: 'ACCUSE',
        visibility: 'PUBLIC',
      },
    ],
  };
}

export function draftFromScenarioBlueprint(bp: ScenarioBlueprint): ScenarioWizardDraft {
  const playerFaction = bp.factions.find((f) => f.controller !== 'ai') ?? bp.factions[0];
  const oppFaction = bp.factions.find((f) => f.controller === 'ai');
  const firstAdv = bp.advisors[0];

  const actors: WizardActorEntry[] = bp.actors.map((a) => ({
    id: a.id,
    name: a.name,
    roleTitle: a.roleTitle,
    kind: a.kind,
    locationId: a.locationId,
    backstory: a.backstory,
    primaryGoal: a.motivation?.primaryGoal ?? 'پیشبرد هدف',
    hiddenAgenda: a.hiddenAgenda,
    activationChapter: a.activationTrigger?.chapter,
    activationConditionLabel: a.activationTrigger?.conditionLabel,
  }));

  const knowledgeMatrix: WizardKnowledgeRow[] = bp.knowledge.map((k) => {
    const actorAccess: Record<string, KnowledgeAccessLevel> = {};
    for (const a of actors) {
      const hasStart =
        k.type === 'PUBLIC' ||
        k.ownerIds.includes(a.id) ||
        k.discoveredBy.includes(a.id);
      const canReceive =
        k.allowedRecipients.includes('ALL') ||
        k.allowedRecipients.includes(a.id) ||
        k.allowedRecipients.includes(playerFaction?.id ?? '');
      actorAccess[a.id] = hasStart ? 'knows_start' : canReceive ? 'conditional' : 'blind_spot';
    }
    return {
      id: k.id,
      title: k.title,
      content: k.content,
      isTrue: k.isTrue,
      locationId: k.locationId,
      linkedCanonId: k.linkedCanonTruthId,
      revealCondition: k.sharingCondition || 'با کشف سرنخ یا گفتگو',
      actorAccess,
    };
  });

  return {
    id: bp.id.startsWith('custom_') ? bp.id : `custom_${bp.id}_${Date.now().toString(36)}`,
    title: bp.title,
    subtitle: bp.subtitle,
    tone: bp.defaultTone,
    category: bp.category,
    difficulty: bp.difficulty,
    storyYear: bp.storyYear ?? 2026,
    eraLabel: bp.eraLabel ?? getEraLabelForYear(bp.storyYear ?? 2026),
    setting: bp.setting,
    corePremise: bp.introByTone[bp.defaultTone] ?? bp.subtitle,
    totalTimeMinutes: bp.totalTimeMinutes,
    hasOpponent: Boolean(oppFaction),
    opponentPersona: oppFaction?.aiPersona ?? 'opportunistic',
    opponentFactionName: oppFaction?.name ?? 'رقیب سایه‌نشین',
    opponentGoal: oppFaction?.goal ?? 'پیش‌دستی در رسیدن به سرنخ‌ها.',
    playerFactionName: playerFaction?.name ?? 'تیم تحقیق اصلی',
    playerGoal: playerFaction?.goal ?? 'حل پرونده.',
    advisorName: firstAdv?.name ?? 'Hannah Cole',
    advisorRole: firstAdv?.relationLabel ?? 'تحلیل‌گر میدانی',
    plotApproved: true,
    canon: bp.canon.map((c) => ({
      id: c.id,
      category: c.category,
      title: c.title,
      truth: c.truth,
    })),
    locations: bp.locations.map((l) => ({
      id: l.id,
      name: l.name,
      description: l.description,
      securityLevel: l.securityLevel,
      environmentalCondition: l.environmentalCondition,
      connectedTo: [...l.connectedTo],
    })),
    evidence: bp.evidence.map((e) => ({
      id: e.id,
      title: e.title,
      summary: e.summary,
      kind: e.kind,
      locationId: e.locationId,
      linkedKnowledgeId: e.linkedKnowledgeId,
    })),
    chapters: bp.chapters.map((c) => ({
      number: c.number,
      title: c.title,
      summary: c.summary,
      startTurn: c.startTurn,
    })),
    tasks: bp.tasks
      .filter((t) => t.ownerFactionId === playerFaction?.id || bp.tasks.length <= 4)
      .map((t) => ({
        id: t.id,
        title: t.title,
        description: t.description,
        type: t.type,
        durationMinutes: t.durationMinutes,
        dependsOnTaskIds: [...(t.dependencies?.taskIds ?? [])],
        rewardEvidenceId: t.rewards?.evidenceIds?.[0],
      })),
    actors,
    knowledgeMatrix,
    endings: bp.endings.map((e) => ({
      id: e.id,
      title: e.title,
      kind: e.kind,
      conditionDescription: e.conditionDescription,
      epilogue: e.epilogueByTone[bp.defaultTone] ?? Object.values(e.epilogueByTone)[0] ?? '',
    })),
    updatedAtIso: new Date().toISOString(),
  };
}
