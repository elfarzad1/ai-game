import {
  ARCHETYPE_LABELS,
  COMMUNICATION_STYLE_LABELS,
  buildDefaultDeepProfile,
  clampMetric,
  ensureActorDeepProfile,
  revealProfileTraitsFromObservation,
  updateRelationship,
} from './actors';
import { appendActorMemory } from './aiOpponent';
import { checkTextAgainstHistoricalTechRegistry } from './historicalTechRegistry';
import { applyResourceDelta, getAvailableAmount } from './resources';
import type {
  ActorState,
  FactionDef,
  GameEvent,
  GameSession,
  PendingAftermathSeed,
  SpecialistDomain,
  SpecialistExpertise,
} from './types';

interface DomainSpec {
  domain: SpecialistDomain;
  domainLabel: string;
  roleTitle: string;
  minYear: number;
  feeBudgetCost: number;
  feeReputationCost: number;
  durationTurns: number;
  skillRange: [number, number];
  namePool: string[];
  biasPool: string[];
  backstory: string;
  habits: string[];
}

export const SPECIALIST_DOMAIN_SPECS: Record<SpecialistDomain, DomainSpec> = {
  criminal_psychology: {
    domain: 'criminal_psychology',
    domainLabel: 'روانشناسی جنایی',
    roleTitle: 'روانشناس جنایی مدعو',
    minYear: 1945,
    feeBudgetCost: 12,
    feeReputationCost: 0,
    durationTurns: 6,
    skillRange: [62, 92],
    namePool: ['دکتر النا کارتر', 'دکتر مارتین کول', 'دکتر کلر بنت', 'دکتر نیتن هریس'],
    biasPool: [
      'محتاط در برچسب‌زدن و متکی بر الگوی رفتاری پایدار',
      'حساس به تناقض‌های ظریف کلامی و کنترل احساسات',
      'متمایل به گفت‌وگوی آرام به‌جای فشار مستقیم',
    ],
    backstory:
      'تحلیل‌گر رفتار جنایی که برای بررسی استرس، صداقت و آسیب‌پذیری‌های روانی افراد حاضر به پرونده دعوت شده است.',
    habits: ['یادداشت‌برداری دقیق از مکث‌های گفتاری', 'پایش زبان بدن'],
  },
  locksmith_forensics: {
    domain: 'locksmith_forensics',
    domainLabel: 'قفل‌سازی و امنیت مکانیکی',
    roleTitle: 'متخصص قفل و امنیت مکانیکی',
    minYear: 1900,
    feeBudgetCost: 10,
    feeReputationCost: 0,
    durationTurns: 5,
    skillRange: [65, 94],
    namePool: ['هنری وارد', 'ادوارد فینچ', 'فلیپ گراهام', 'ارنست بیکر'],
    biasPool: [
      'متمرکز بر آثار ابزار و زنگ‌زدگی به‌جای حدس‌های انگیزشی',
      'بدبین نسبت به قفل‌های تعمیری و کلیدهای یدکی قدیمی',
    ],
    backstory:
      'قفل‌ساز باسابقه که برای تشخیص دستکاری، کپی کلید و آثار مکانیکی روی مهر و لولا فراخوانده شده است.',
    habits: ['بررسی با ذره‌بین دستی', 'آزمایش روان بودن سیلندر قفل'],
  },
  digital_logs: {
    domain: 'digital_logs',
    domainLabel: 'تحلیل لاگ و سیستم‌های دیجیتال',
    roleTitle: 'متخصص لاگ و دوربین‌های دیجیتال',
    minYear: 1995,
    feeBudgetCost: 14,
    feeReputationCost: 0,
    durationTurns: 5,
    skillRange: [64, 93],
    namePool: ['ایتن پارک', 'سوفیا رید', 'دنیل فاستر', 'کلوئی تامپسون'],
    biasPool: [
      'فقط به تایم‌استمپ و کش سرور تکیه می‌کند',
      'سریع در کشف وقفه‌ها اما بی‌تفاوت به روابط انسانی',
    ],
    backstory:
      'کارشناس امنیت دیجیتال برای بازیابی کش سرور، تشخیص دستکاری زمان و تطبیق ثبت دوربین‌ها.',
    habits: ['مقایسه ساعت سیستم با لاگ شبکه', 'تهیه نسخه پشتیبان'],
  },
  financial_audit: {
    domain: 'financial_audit',
    domainLabel: 'حسابرسی مالی',
    roleTitle: 'حسابرس مالی مستقل',
    minYear: 1920,
    feeBudgetCost: 14,
    feeReputationCost: 0,
    durationTurns: 5,
    skillRange: [62, 90],
    namePool: ['آلن ریچاردز', 'گرگوری پالمر', 'نورا هندرسون', 'رابرت داوسون'],
    biasPool: [
      'همه‌چیز را از زاویه بدهی و منافع مالی می‌سنجد',
      'محتاط و مستندگرا در گزارش شرکت‌های واسطه',
    ],
    backstory:
      'متخصص ردگیری قراردادهای صوری، بدهی‌های پنهان و پرداخت‌های غیرمتعارف.',
    habits: ['بررسی دوطرفه اسناد مالی', 'جست‌وجوی پیمانکاران وابسته'],
  },
  legal_counsel: {
    domain: 'legal_counsel',
    domainLabel: 'مشاوره حقوقی',
    roleTitle: 'مشاور حقوقی پرونده',
    minYear: 1900,
    feeBudgetCost: 15,
    feeReputationCost: 0,
    durationTurns: 6,
    skillRange: [66, 94],
    namePool: ['جولیا استون', 'ریچارد بنکس', 'کاترین میلر', 'آدام گرین'],
    biasPool: [
      'به‌شدت حساس به اعتبار قانونی مدارک و زنجیره نگهداری',
      'مخالف روش‌های پرریسک و فشارهای خارج از آیین‌نامه',
    ],
    backstory:
      'وکیل و مشاور رویه‌های قضایی که اعتبار استناد به اعتراف‌ها و شواهد را ارزیابی می‌کند.',
    habits: ['مطالعه آیین‌نامه پیش از صدور نظر', 'رد مدارک غیرقابل‌استناد'],
  },
  medical_toxicology: {
    domain: 'medical_toxicology',
    domainLabel: 'پزشکی قانونی و آزمایشگاه',
    roleTitle: 'کارشناس پزشکی قانونی و سم‌شناسی',
    minYear: 1930,
    feeBudgetCost: 12,
    feeReputationCost: 0,
    durationTurns: 5,
    skillRange: [64, 92],
    namePool: ['دکتر سارا هادسون', 'دکتر لوکاس گرنت', 'دکتر آملیا پرایس', 'دکتر جیمز هوک'],
    biasPool: [
      'دقیق در تحلیل شواهد فیزیکی و اثر مواد',
      'از نتیجه‌گیری بدون نمونه تطبیقی پرهیز می‌کند',
    ],
    backstory:
      'متخصص بررسی آثار فیزیکی، سم‌شناسی و نمونه‌برداری آزمایشگاهی صحنه.',
    habits: ['مهروموم کردن نمونه‌ها', 'مقایسه دقیق زمان اثر مواد'],
  },
  street_informant: {
    domain: 'street_informant',
    domainLabel: 'منبع محلی و اطلاعات محیطی',
    roleTitle: 'ساقی / خبرچین محلی',
    minYear: 1900,
    feeBudgetCost: 6,
    feeReputationCost: 2,
    durationTurns: 4,
    skillRange: [44, 78],
    namePool: ['نیک مورگان', 'جک سالیوان', 'تونی کارسون', 'فرانک موریس'],
    biasPool: [
      'پول‌محور و محتاط؛ گاهی شنیده‌ها را با اغراق نقل می‌کند',
      'بی‌علاقه به درگیری مستقیم با مقامات رسمی',
    ],
    backstory:
      'آشنا به رفت‌وآمدهای شبانه اطراف بندر و شایعات محلی که با حق‌الزحمه محدود حاضر به صحبت است.',
    habits: ['چشم‌چرخاندن به ورودی', 'حرف زدن در لفافه'],
  },
  custom: {
    domain: 'custom',
    domainLabel: 'مشاور تخصصی پرونده',
    roleTitle: 'متخصص مدعو',
    minYear: 1900,
    feeBudgetCost: 10,
    feeReputationCost: 0,
    durationTurns: 5,
    skillRange: [58, 86],
    namePool: ['پیتر هالند', 'لورنس بلک', 'آنا رابرتز', 'سیمون ریس'],
    biasPool: ['تحلیلگر محتاط بر پایه مشاهدات در دسترس'],
    backstory:
      'متخصص دعوت‌شده توسط تیم تحقیق برای بررسی جنبه خاصی از پرونده در چارچوب موقعیت فعلی.',
    habits: ['ثبت منظم مشاهدات میدانی'],
  },
};

function normText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[ي]/g, 'ی')
    .replace(/[ك]/g, 'ک')
    .replace(/[آأإ]/g, 'ا')
    .replace(/[\u200c]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function deterministicPick(seed: number): number {
  const x = Math.sin(seed * 19.31 + 41.73) * 43758.5453;
  return x - Math.floor(x);
}

export function inferSpecialistDomain(text: string): SpecialistDomain {
  const n = normText(text);
  if (/روانشناس|روانکاو|رفتارشناس|پروفایلر|تحلیل روان|زبان بدن/.test(n)) {
    return 'criminal_psychology';
  }
  if (/قفل ساز|کلیدساز|قفل|مهر|مکانیکی/.test(n)) {
    return 'locksmith_forensics';
  }
  if (/هکر|لاگ|دیجیتال|دوربین|سایبر|شبکه|کامپیوتر|ای تی|سرور/.test(n)) {
    return 'digital_logs';
  }
  if (/حسابرس|مالی|بانک|حسابدار|قرارداد|بدهی/.test(n)) {
    return 'financial_audit';
  }
  if (/وکیل|حقوق|قضایی|قانونی/.test(n)) {
    return 'legal_counsel';
  }
  if (/سم شناس|پزشک|دکتر|ازمایشگاه|آزمایشگاه|انگشت نگار|جرم شناس|خون/.test(n)) {
    return 'medical_toxicology';
  }
  if (/ساقی|بارمن|مخبر|خبرچین|رابط|گارسون|راننده|محلی/.test(n)) {
    return 'street_informant';
  }
  return 'custom';
}

function pickUniqueSpecialistName(
  session: GameSession,
  spec: DomainSpec,
  seed: number
): string {
  const existing = new Set(session.actors.map((a) => normText(a.name)));
  const pool = spec.namePool;
  const start = Math.floor(deterministicPick(seed) * pool.length) % pool.length;
  for (let i = 0; i < pool.length; i++) {
    const candidate = pool[(start + i) % pool.length];
    if (!existing.has(normText(candidate))) return candidate;
  }
  let suffix = 2;
  while (existing.has(normText(`${pool[0]} ${suffix}`))) suffix++;
  return `${pool[0]} (${suffix})`;
}

export interface SpecialistFeasibilityResult {
  ok: boolean;
  reason?: string;
  rulePack?: 'temporal_era' | 'economics' | 'social';
}

export function checkSpecialistSpawnFeasibility(
  session: GameSession,
  faction: FactionDef,
  domain: SpecialistDomain,
  rawText = ''
): SpecialistFeasibilityResult {
  const spec = SPECIALIST_DOMAIN_SPECS[domain];
  const storyYear = session.storyYear ?? 2026;
  const n = normText(rawText);

  if (storyYear < spec.minYear) {
    return {
      ok: false,
      rulePack: 'temporal_era',
      reason: `در سال ${storyYear} امکان استخدام «${spec.domainLabel}» وجود ندارد؛ این تخصص/ابزار مربوط به سال ${spec.minYear} به بعد است.`,
    };
  }

  const eraCheck = checkTextAgainstHistoricalTechRegistry(n, storyYear);
  if (!eraCheck.ok) {
    return {
      ok: false,
      rulePack: 'temporal_era',
      reason: eraCheck.summaryReason ?? `درخواست استخدام با سال وقوع پرونده (${storyYear}) سازگار نیست.`,
    };
  }

  const budget = session.resources.find(
    (r) => r.ownerId === faction.id && r.category === 'financial'
  );
  if (budget) {
    const freeBudget = getAvailableAmount(budget);
    if (freeBudget < spec.feeBudgetCost) {
      return {
        ok: false,
        rulePack: 'economics',
        reason: `بودجه آزاد برای دعوت «${spec.domainLabel}» کافی نیست (نیاز: ${spec.feeBudgetCost}، موجود: ${freeBudget}).`,
      };
    }
  }

  if (spec.feeReputationCost > 0) {
    const social = session.resources.find(
      (r) => r.ownerId === faction.id && r.category === 'social_political'
    );
    if (social && getAvailableAmount(social) < spec.feeReputationCost) {
      return {
        ok: false,
        rulePack: 'social',
        reason: `اعتبار اجتماعی کافی برای ارتباط با «${spec.domainLabel}» وجود ندارد.`,
      };
    }
  }

  return { ok: true };
}

export interface SpawnSpecialistOptions {
  domain: SpecialistDomain;
  customRoleLabel?: string;
  rawText?: string;
  eventId?: string;
  forceNew?: boolean;
  locationId?: string;
  overrideSkillLevel?: number;
}

export interface SpawnSpecialistResult {
  ok: boolean;
  reused: boolean;
  specialist?: ActorState;
  resourceChanges: GameEvent['resourceChanges'];
  message: string;
  rulePack?: 'temporal_era' | 'economics' | 'social';
}

export function spawnOrReuseSpecialist(
  session: GameSession,
  originActor: ActorState,
  faction: FactionDef,
  options: SpawnSpecialistOptions
): SpawnSpecialistResult {
  const { domain, customRoleLabel, rawText = '', eventId = `spawn_${session.turn}` } = options;
  const spec = SPECIALIST_DOMAIN_SPECS[domain];
  const storyYear = session.storyYear ?? 2026;
  const n = normText(rawText);

  const eraCheck = checkTextAgainstHistoricalTechRegistry(n, storyYear);
  if (storyYear < spec.minYear || !eraCheck.ok) {
    return {
      ok: false,
      reused: false,
      resourceChanges: [],
      rulePack: 'temporal_era',
      message:
        eraCheck.summaryReason ??
        `این درخواست با سال وقوع پرونده (${storyYear}) سازگار نیست و ابزار یا تخصص درخواستی در آن دوره وجود نداشته است.`,
    };
  }

  // Reuse active dynamically-spawned specialist of the same domain unless forceNew is set
  if (!options.forceNew) {
    const existing = session.actors.find(
      (a) =>
        a.active &&
        a.isDynamicallySpawned &&
        a.expertise?.domain === domain &&
        (a.expertise.activeUntilTurn === undefined || a.expertise.activeUntilTurn >= session.turn)
    );
    if (existing) {
      return {
        ok: true,
        reused: true,
        specialist: existing,
        resourceChanges: [],
        message: `${existing.name} (${existing.roleTitle}) هم‌اکنون در پرونده حاضر است و بررسی جدید را انجام می‌دهد.`,
      };
    }
  }

  const feasibility = checkSpecialistSpawnFeasibility(session, faction, domain, rawText);
  if (!feasibility.ok) {
    return {
      ok: false,
      reused: false,
      resourceChanges: [],
      rulePack: feasibility.rulePack,
      message: feasibility.reason ?? 'امکان دعوت متخصص جدید وجود ندارد.',
    };
  }

  const seed =
    session.turn * 29 + session.actors.length * 17 + domain.length * 11 + storyYear;
  const name = pickUniqueSpecialistName(session, spec, seed);
  const [minSkill, maxSkill] = spec.skillRange;
  const skillLevel =
    options.overrideSkillLevel !== undefined
      ? clampMetric(options.overrideSkillLevel)
      : Math.round(minSkill + deterministicPick(seed + 5) * (maxSkill - minSkill));
  const biasNote =
    spec.biasPool[Math.floor(deterministicPick(seed + 13) * spec.biasPool.length) % spec.biasPool.length];
  const actorId = `act_spec_${domain}_${session.turn}_${session.actors.length + 1}`;
  const locationId = options.locationId ?? originActor.locationId;
  const roleLabel =
    domain === 'custom' && customRoleLabel ? customRoleLabel : spec.roleTitle;
  const expertise: SpecialistExpertise = {
    domain,
    domainLabel: domain === 'custom' && customRoleLabel ? customRoleLabel : spec.domainLabel,
    skillLevel,
    biasNote,
    feeBudgetCost: spec.feeBudgetCost,
    feeReputationCost: spec.feeReputationCost,
    activeUntilTurn: session.turn + spec.durationTurns,
    reportsDelivered: 0,
  };

  const newActor: ActorState = {
    id: actorId,
    name,
    roleTitle: roleLabel,
    factionId: domain === 'street_informant' ? 'fac_neutral' : faction.id,
    kind: 'npc',
    locationId,
    backstory: `${spec.backstory} (دعوت‌شده در نوبت ${session.turn} با مهارت ارزیابی ${skillLevel}%).`,
    memory: [
      {
        turn: session.turn,
        summary: `توسط ${originActor.name} به‌عنوان ${roleLabel} به پرونده اضافه شد.`,
        actorId: originActor.id,
      },
    ],
    active: true,
    isHidden: false,
    discoveredByPlayer: true,
    discoveredAtTurn: session.turn,
    mood: domain === 'street_informant' ? 'SUSPICIOUS' : 'CONFIDENT',
    moodTargets: {},
    stress: domain === 'street_informant' ? 35 : 15,
    fatigue: 10,
    readiness: 90,
    personality: {
      confidence: domain === 'street_informant' ? 58 : 74,
      caution: 68,
      boldness: domain === 'street_informant' ? 52 : 48,
      ambition: domain === 'street_informant' ? 60 : 45,
      loyalty: domain === 'street_informant' ? 32 : 76,
      riskTolerance: domain === 'street_informant' ? 56 : 38,
      cooperation: domain === 'street_informant' ? 50 : 84,
      deception: domain === 'street_informant' ? 55 : 22,
      adaptability: 72,
    },
    motivation: {
      primaryGoal: `ارائه گزارش دقیق در حوزه ${expertise.domainLabel}`,
      secondaryGoals: ['حفظ اعتبار حرفه‌ای', 'دریافت حق‌الزحمه توافق‌شده'],
      interests: [expertise.domainLabel],
      fears: ['خطای حرفه‌ای و بی‌اعتبار شدن گزارش'],
      weaknesses: domain === 'street_informant' ? ['طمع مالی', 'ترس از لو رفتن'] : ['تکیه بیش‌ازحد بر تخصص خود'],
      redLines: ['جعل گزارش رسمی'],
    },
    decisionModel: {
      evidenceStyle: domain === 'street_informant' ? 'opportunistic' : 'analytical',
      sourceTrustThreshold: 55,
      failureReaction: 'adapt',
      selfInterestWeight: domain === 'street_informant' ? 75 : 35,
      groupInterestWeight: domain === 'street_informant' ? 25 : 65,
      timePressureSensitivity: 45,
      flexibility: 65,
    },
    stateHistory: [
      {
        turn: session.turn,
        field: 'spawn',
        delta: 'new_specialist',
        cause: `دعوت توسط ${originActor.name}`,
        source: originActor.id,
      },
    ],
    statements: [],
    isDynamicallySpawned: true,
    expertise,
  };

  const baseProfile = buildDefaultDeepProfile(newActor);
  const specArchetype =
    domain === 'street_informant' ? 'pragmatic_opportunist' : 'honest_dutybound';
  const specCommStyle =
    domain === 'street_informant' ? 'guarded' : 'formal';
  baseProfile.archetype = specArchetype;
  baseProfile.archetypeLabel = ARCHETYPE_LABELS[specArchetype];
  baseProfile.communicationStyle = specCommStyle;
  baseProfile.traitsSummary = `${ARCHETYPE_LABELS[specArchetype]} · ${COMMUNICATION_STYLE_LABELS[specCommStyle]}`;
  baseProfile.physicalSocial.composure = domain === 'street_informant' ? 68 : Math.max(78, skillLevel);
  baseProfile.physicalSocial.habits = [...spec.habits];
  baseProfile.revealedTraitsForPlayer = ['archetype'];
  newActor.deepProfile = baseProfile;

  const resourceChanges: GameEvent['resourceChanges'] = [];
  const budget = session.resources.find(
    (r) => r.ownerId === faction.id && r.category === 'financial'
  );
  if (budget && spec.feeBudgetCost > 0) {
    const applied = applyResourceDelta(
      session,
      budget.id,
      -spec.feeBudgetCost,
      eventId,
      `حق‌الزحمه دعوت ${name} (${expertise.domainLabel})`,
      'consume',
      { allowReserved: false }
    );
    if (applied.appliedDelta !== 0) {
      resourceChanges.push({
        resourceId: budget.id,
        delta: applied.appliedDelta,
        label: budget.name,
      });
    }
  }

  if (spec.feeReputationCost > 0) {
    const social = session.resources.find(
      (r) => r.ownerId === faction.id && r.category === 'social_political'
    );
    if (social) {
      const applied = applyResourceDelta(
        session,
        social.id,
        -spec.feeReputationCost,
        eventId,
        `ریسک اعتباری همکاری با ${name} (${expertise.domainLabel})`,
        'consume',
        { allowReserved: true }
      );
      if (applied.appliedDelta !== 0) {
        resourceChanges.push({
          resourceId: social.id,
          delta: applied.appliedDelta,
          label: social.name,
        });
      }
    }
  }

  session.actors.push(newActor);
  if (newActor.factionId === faction.id && !faction.memberActorIds.includes(newActor.id)) {
    faction.memberActorIds.push(newActor.id);
  }

  updateRelationship(
    session,
    newActor.id,
    originActor.id,
    {
      trust: domain === 'street_informant' ? -6 : 12,
      respect: 10,
      loyalty: domain === 'street_informant' ? -15 : 22,
    },
    `دعوت به‌عنوان ${roleLabel}`
  );

  return {
    ok: true,
    reused: false,
    specialist: newActor,
    resourceChanges,
    message: `${name} (${roleLabel} · مهارت ${skillLevel}%) به پرونده پیوست${
      spec.feeBudgetCost > 0 ? ` (هزینه بودجه: -${spec.feeBudgetCost})` : ''
    }.`,
  };
}

export interface SpecialistReportResult {
  reportText: string;
  reliabilityPercent: number;
  revealedTraits: string[];
  discoveredFactIds: string[];
  isFallibleMiss: boolean;
}

export function generateSpecialistReport(
  session: GameSession,
  specialist: ActorState,
  subject: ActorState | undefined,
  options?: { isFollowup?: boolean }
): SpecialistReportResult {
  const expertise = specialist.expertise ?? {
    domain: 'custom' as SpecialistDomain,
    domainLabel: specialist.roleTitle,
    skillLevel: 70,
    feeBudgetCost: 0,
    feeReputationCost: 0,
  };
  const skill = expertise.skillLevel;
  const discoveredFactIds: string[] = [];
  const revealedTraits: string[] = [];
  let reportText = '';
  let reliabilityPercent = clampMetric(skill);
  let isFallibleMiss = false;

  if (expertise.domain === 'criminal_psychology' && subject) {
    const dp = ensureActorDeepProfile(subject);
    const isPredator = dp.archetype === 'predatory_thrillseeker';
    const isManipulator = dp.archetype === 'calculating_manipulator';

    if (isPredator && skill < 65) {
      // Realistic human fallibility: less experienced psychologist gets partially fooled by a calm thrillseeker
      isFallibleMiss = true;
      reliabilityPercent = clampMetric(Math.max(42, skill - 12));
      revealProfileTraitsFromObservation(subject, ['triggers']);
      revealedTraits.push('triggers');
      reportText = `${options?.isFollowup ? 'گزارش تکمیلی ' : 'گزارش اولیه '}${specialist.name} (${expertise.domainLabel} · مهارت ${skill}%) درباره ${subject.name}: رفتار او بسیار خونسرد و منظم به نظر می‌رسد و نشانه بارزی از اضطراب پنهان دیده نشد؛ احتمالاً صرفاً تحت کنترل حرفه‌ای است (ارزیابی دارای عدم قطعیت — نیازمند تطبیق با مدرک بیرونی).`;
    } else if (isPredator) {
      reliabilityPercent = clampMetric(Math.min(92, skill));
      revealProfileTraitsFromObservation(subject, ['archetype', 'sensitivities', 'triggers']);
      revealedTraits.push('archetype', 'sensitivities', 'triggers');
      reportText = `${options?.isFollowup ? 'گزارش تکمیلی ' : 'گزارش '}${specialist.name} (${expertise.domainLabel} · مهارت ${skill}%) درباره ${subject.name}: هشدار جدی — الگوی «${dp.archetypeLabel}» شناسایی شد. فشار روانی و اتاق سرد روی این فرد اثر معکوس دارد و احساس برتری او را تحریک می‌کند؛ تنها رو کردن تناقض مستند و مدرک متقن کارساز است.`;
    } else {
      revealProfileTraitsFromObservation(subject, ['archetype', 'sensitivities', 'triggers']);
      revealedTraits.push('archetype', 'sensitivities', 'triggers');
      const vulnDesc =
        dp.channelSensitivities.empathy_safety.susceptibility >= 70
          ? 'با تهدید بسته می‌شود اما با تضمین امنیت و گفت‌وگوی آرام همکاری می‌کند'
          : dp.channelSensitivities.logical_evidence.susceptibility >= 70
            ? 'رو کردن تناقض مستند و مدرک قطعی بیشترین اثر را رویش دارد'
            : isManipulator
              ? 'رفتار محاسبه‌گر و دفاعی دارد؛ تکیه بر شواهد مستقل و رصد تناقض‌ها توصیه می‌شود'
              : 'رفتار عمل‌گرا دارد و با امتیاز یا توافق روشن وارد گفت‌وگو می‌شود';
      reliabilityPercent = clampMetric(skill - (isManipulator ? 6 : 0));
      reportText = `${options?.isFollowup ? 'گزارش تکمیلی ' : 'گزارش '}${specialist.name} (${expertise.domainLabel} · مهارت ${skill}%) درباره ${subject.name}: الگوی رفتاری «${dp.archetypeLabel}» (خونسردی ${dp.physicalSocial.composure}% · استرس ${subject.stress}% · صبر ${dp.physicalSocial.currentCondition.patience}%). جمع‌بندی: ${vulnDesc}.`;
    }
  } else {
    // Domain-specific non-psychology report grounded strictly in real session state/knowledge (never fabricates Canon)
    const domainKeywords: Record<SpecialistDomain, RegExp> = {
      criminal_psychology: /رفتار|انگیزه|استرس/,
      locksmith_forensics: /قفل|مهر|کلید|لولا|روغن|گاوصندوق/,
      digital_logs: /دوربین|لاگ|ترمینال|کش|ساعت|وقفه/,
      financial_audit: /قرارداد|مالی|بدهی|پیمانکار|شرکت|سند|پرداخت/,
      legal_counsel: /قانون|شاهد|اعتبار|مستند|اتهام|قرارداد/,
      medical_toxicology: /روغن|اثر|انگشت|مهر|آزمایش|ماده|الکل|مستی/,
      street_informant: /اسکله|بندر|شب|پارکینگ|تردد|سندیکا|شایعه/,
      custom: /./,
    };
    const kw = domainKeywords[expertise.domain];
    const originFactionId = specialist.factionId !== 'fac_neutral'
      ? specialist.factionId
      : session.activeFactionId;

    const matchingEvidence = session.evidence.filter(
      (e) =>
        (e.discoveredBy.includes(originFactionId) || e.locationId === specialist.locationId) &&
        kw.test(`${e.title} ${e.summary}`)
    );
    const matchingKnowledge = session.knowledge.filter(
      (k) =>
        (expertise.domain === 'street_informant' || k.type !== 'MISINFORMATION') &&
        (k.discoveredBy.includes(originFactionId) ||
          (subject && (k.ownerIds.includes(subject.id) || k.discoveredBy.includes(subject.id)))) &&
        kw.test(`${k.title} ${k.content}`)
    );

    if (matchingKnowledge.length > 0 && expertise.domain === 'street_informant') {
      const topFact = matchingKnowledge[0];
      if (!topFact.discoveredBy.includes(originFactionId)) {
        topFact.discoveredBy.push(originFactionId);
        discoveredFactIds.push(topFact.id);
      }
      reliabilityPercent = clampMetric(Math.min(72, skill));
      reportText = `${options?.isFollowup ? 'پیام تکمیلی ' : 'گزارش '}${specialist.name} (${expertise.domainLabel} · اعتبار ~${reliabilityPercent}%): «درباره رفت‌وآمدهای اطراف، شنیدم نکته‌ای هست: ${topFact.title} — ${topFact.content}. البته حرف‌های خیابانی را باید با سند راستی‌آزمایی کنید.»`;
    } else if (matchingEvidence.length > 0) {
      const ev = matchingEvidence[0];
      reliabilityPercent = clampMetric(skill);
      reportText = `${options?.isFollowup ? 'گزارش تکمیلی ' : 'گزارش '}${specialist.name} (${expertise.domainLabel} · مهارت ${skill}%): تطبیق تخصصی روی «${ev.title}» انجام شد؛ این مورد در چارچوب «${expertise.domainLabel}» قابل پیگیری است (${ev.summary}).`;
    } else if (subject && matchingKnowledge.length > 0) {
      const fact = matchingKnowledge[0];
      reliabilityPercent = clampMetric(skill - 5);
      reportText = `${options?.isFollowup ? 'گزارش تکمیلی ' : 'گزارش '}${specialist.name} (${expertise.domainLabel} · مهارت ${skill}%) پیرامون ${subject.name}: نکته مرتبط ثبت‌شده «${fact.title}» است؛ برای جمع‌بندی قطعی نیاز به شواهد فیزیکی تکمیلی است.`;
    } else {
      const locName =
        session.locations.find((l) => l.id === specialist.locationId)?.name ?? 'محل فعلی';
      reliabilityPercent = clampMetric(Math.max(55, skill - 8));
      reportText = `${options?.isFollowup ? 'گزارش تکمیلی ' : 'گزارش اولیه '}${specialist.name} (${expertise.domainLabel} · مهارت ${skill}%): بررسی اولیه در «${locName}» آغاز شد؛ هنوز نشانه قطعی جدیدی متناسب با تخصص «${expertise.domainLabel}» آزاد نشده و ادامه پایش در نوبت بعدی گزارش می‌شود.`;
    }
  }

  if (!specialist.statements) specialist.statements = [];
  specialist.statements.push({
    turn: session.turn,
    text: reportText,
    mood: specialist.mood,
    tone: 'neutral',
    reliabilityPercent,
    distortionMode: isFallibleMiss ? 'omission' : 'none',
  });
  appendActorMemory(
    specialist,
    session.turn,
    `${options?.isFollowup ? 'گزارش تکمیلی' : 'گزارش'} درباره ${subject?.name ?? 'پرونده'} را تحویل داد (اعتبار ${reliabilityPercent}%).`,
    subject?.id
  );
  if (specialist.expertise) {
    specialist.expertise.reportsDelivered = (specialist.expertise.reportsDelivered ?? 0) + 1;
  }

  return {
    reportText,
    reliabilityPercent,
    revealedTraits,
    discoveredFactIds,
    isFallibleMiss,
  };
}

export function buildSpecialistFollowupSeed(
  specialist: ActorState,
  subject: ActorState | undefined,
  delayTurns = 1
): PendingAftermathSeed {
  const domainLabel = specialist.expertise?.domainLabel ?? specialist.roleTitle;
  return {
    kind: 'specialist_followup',
    delayMinutes: Math.max(15, delayTurns * 20),
    targetActorId: specialist.id,
    specialistActorId: specialist.id,
    subjectActorId: subject?.id,
    severity: 50,
    triggerSummary: `گزارش تکمیلی ${specialist.name} (${domainLabel}) درباره ${subject?.name ?? 'وضعیت صحنه و شواهد'}.`,
    effects: {},
  };
}
