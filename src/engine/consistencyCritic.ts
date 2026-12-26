import {
  checkTextAgainstHistoricalTechRegistry,
  isNegatedTechMention,
} from './historicalTechRegistry.js';
import type {
  CriticAuditResult,
  CriticViolation,
  GameSession,
} from './types';

export const PRE_DIGITAL_CUTOFF_YEAR = 1990;
export const HISTORICAL_FANTASY_CUTOFF_YEAR = 1700;

export function normalizePersianCritic(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u200c\u064B-\u065F]/g, ' ')
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[آأإ]/g, 'ا')
    .replace(/[^\u0600-\u06FF0-9a-zA-Z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normFa(text: string): string {
  return normalizePersianCritic(text);
}

function escapeRegex(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const PRE_DIGITAL_PATTERNS: Array<{ re: RegExp; label: string }> = [
  { re: /(موبایل|تلفن همراه|گوشی هوشمند)/i, label: 'تلفن همراه/موبایل' },
  { re: /(اینترنت|وای فای|wifi|ایمیل|سایت|وبسایت)/i, label: 'اینترنت/ایمیل' },
  { re: /(واتساپ|تلگرام|پیامک|اس ام اس|sms)/i, label: 'پیامک/شبکه اجتماعی' },
  { re: /(جی پی اس|gps|ماهواره|پهپاد)/i, label: 'GPS/ماهواره' },
  { re: /(دوربین مداربسته|دوربین امنیتی|دوربین دیجیتال)/i, label: 'دوربین مداربسته/دیجیتال' },
  { re: /(لپ تاپ|کامپیوتر|رایانه|هک|اسکنر دیجیتال|پلیس فتا)/i, label: 'رایانه/فناوری دیجیتال' },
  { re: /(تست dna|دی ان ای|dna)/i, label: 'آزمایش DNA' },
];

const MEDIEVAL_FANTASY_PATTERNS: Array<{ re: RegExp; label: string }> = [
  { re: /(^|\s)(برق|لامپ|آسانسور|خودرو|اتومبیل|تلفن|بی سیم|رادیو|هواپیما|قطار|تلگراف)(\s|$)/i, label: 'تجهیزات صنعتی/برقی مدرن' },
  { re: /(^|\s)(تفنگ|تپانچه|مسلسل|هفت تیر)(\s|$)/i, label: 'سلاح گرم مدرن' },
];

/**
 * Dynamically extracts locked spoiler phrases across ALL scenarios
 * (undiscovered secrets, unproven culprit identity claims, locked physical evidence traces).
 */
export function extractSessionForbiddenSpoilers(
  session: GameSession,
  factionId: string,
  actorId: string
): string[] {
  const terms = new Set<string>();

  for (const kn of session.knowledge) {
    const known =
      kn.type === 'PUBLIC' ||
      (kn.ownerIds.includes(factionId) && kn.discoveredBy.includes(factionId)) ||
      kn.discoveredBy.includes(actorId) ||
      kn.discoveredBy.includes(factionId);
    if (known) continue;

    // Static high-risk phrases (case_archive_7, silent_manor, ravenwood_murder, dragonspire_dnd)
    const combined = `${kn.title} ${kn.content}`;
    if (kn.id === 'kn_sec_cam' || /۲۳:۴۰|23:40|۱۵ دقیقه|بازنشانی دوربین/.test(combined)) {
      terms.add('وقفه ۱۵ دقیقه‌ای');
      terms.add('۱۵ دقیقه‌ای');
      terms.add('بازنشانی دوربین');
      terms.add('۲۳:۴۰');
      terms.add('23:40');
    }
    if (kn.id === 'kn_sec_key' || /کلید یدکی/.test(combined)) {
      terms.add('کلید یدکی');
    }
    if (kn.id === 'kn_riv_debt' || /بدهی سنگین/.test(combined)) {
      terms.add('بدهی سنگین');
      terms.add('شرکت پیمانکاری برادر');
    }
    if (/شب خواب|شب‌خواب/.test(combined)) {
      terms.add('گیاه شب خواب');
      terms.add('عصاره شب خواب');
    }
    if (/حساب صوری|کسری سنگین/.test(combined)) {
      terms.add('حساب صوری');
    }
    if (/نشان نگهبان دورف|طلسم معکوس/.test(combined)) {
      terms.add('نشان نگهبان دورف');
    }

    // Dynamic long-phrase safeguard: block verbatim secret knowledge title (>= 10 chars)
    if (kn.type === 'SECRET' && kn.title.trim().length >= 10) {
      terms.add(kn.title.trim());
    }
  }

  for (const ev of session.evidence) {
    const found = ev.discoveredBy.includes(factionId) || ev.discoveredBy.includes(actorId);
    if (found) continue;
    if (ev.id === 'ev_oil_trace') {
      terms.add('روغن تازه');
      terms.add('کلید برنجی');
    }
    if (ev.id === 'ev_camera_gap') {
      terms.add('بازنشانی دوربین ۲۳:۴۰');
      terms.add('ایستگاه محلی');
    }
    if (ev.title.trim().length >= 12) {
      terms.add(ev.title.trim());
    }
  }

  return Array.from(terms);
}

/**
 * Checks whether AI output prematurely declares an unproven culprit from scenario.canon.
 */
function checkPrematureCanonCulpritLeak(
  normAi: string,
  normFallback: string,
  session: GameSession
): string | null {
  const culpritCanons = session.canon.filter((c) => c.category === 'culprit');
  if (culpritCanons.length === 0) return null;

  const provenIds = new Set((session.provenClaimLinks ?? []).map((p) => p.truthNodeId));
  const culpritNodes = (session.truthNodes ?? []).filter((n) => n.category === 'culprit');
  const culpritProven =
    culpritNodes.length > 0 && culpritNodes.some((n) => provenIds.has(n.id));
  if (culpritProven) return null;

  const declarationRe = /(قاتل اصلی|مقصر واقعی|جنایتکار واقعی|عامل اصلی جنایت|قطعا کار .* بود)/;
  if (!declarationRe.test(normAi) || declarationRe.test(normFallback)) return null;

  for (const actor of session.actors) {
    if (actor.kind === 'player') continue;
    const actorNorm = normFa(actor.name);
    const firstToken = actorNorm.split(' ')[0];
    if (
      (actorNorm && normAi.includes(actorNorm)) ||
      (firstToken && firstToken.length >= 3 && normAi.includes(firstToken))
    ) {
      const mentionsInCanon = culpritCanons.some((c) =>
        normFa(c.truth).includes(firstToken || actorNorm)
      );
      if (mentionsInCanon) {
        return `افشای زودهنگام هویت مقصر/قاتل («${actor.name}») پیش از اثبات در گراف حقیقت`;
      }
    }
  }
  return null;
}

/**
 * Checks historical/genre technological consistency (e.g., no phones in 1982 or 1347 fantasy).
 */
export function checkTemporalEraText(
  text: string,
  storyYear: number,
  engineFallback = ''
): CriticViolation[] {
  const violations: CriticViolation[] = [];
  const normAi = normFa(text);
  const normFallback = normFa(engineFallback);

  const registryAudit = checkTextAgainstHistoricalTechRegistry(text, storyYear);
  const fallbackAudit = checkTextAgainstHistoricalTechRegistry(engineFallback, storyYear);
  const fallbackMatchedIds = new Set(fallbackAudit.blockedTechs.map((b) => b.entry.id));

  for (const blocked of registryAudit.blockedTechs) {
    if (!fallbackMatchedIds.has(blocked.entry.id)) {
      const useFantasyCode =
        storyYear < HISTORICAL_FANTASY_CUTOFF_YEAR &&
        blocked.entry.inventionYear < 1970 &&
        blocked.entry.category !== 'scifi';
      violations.push({
        code: useFantasyCode ? 'FANTASY_ERA_VIOLATION' : 'TEMPORAL_ERA_VIOLATION',
        severity: 'block',
        message: `ذکر فناوری نامرتبط با سال ${storyYear}: «${blocked.entry.label}»`,
      });
      break;
    }
  }

  if (violations.length === 0 && storyYear < PRE_DIGITAL_CUTOFF_YEAR) {
    for (const pat of PRE_DIGITAL_PATTERNS) {
      const m = pat.re.exec(normAi);
      if (m && !pat.re.test(normFallback) && !isNegatedTechMention(normAi, m.index, m[0].length)) {
        violations.push({
          code: 'TEMPORAL_ERA_VIOLATION',
          severity: 'block',
          message: `ذکر فناوری نامرتبط با سال ${storyYear}: «${pat.label}»`,
        });
        break;
      }
    }
  }

  if (violations.length === 0 && storyYear < HISTORICAL_FANTASY_CUTOFF_YEAR) {
    for (const pat of MEDIEVAL_FANTASY_PATTERNS) {
      const m = pat.re.exec(normAi);
      if (m && !pat.re.test(normFallback) && !isNegatedTechMention(normAi, m.index, m[0].length)) {
        violations.push({
          code: 'FANTASY_ERA_VIOLATION',
          severity: 'block',
          message: `ورود فناوری مدرن/صنعتی نامتناسب با دنیای سال ${storyYear}: «${pat.label}»`,
        });
        break;
      }
    }
  }

  return violations;
}

/**
 * Phase B Zero-Token Consistency Critic:
 * Validates AI-generated narration or character dialogue across 4 guards:
 * 1) Locked secrets & unproven Truth-Graph culprit isolation
 * 2) Historical / Fantasy era technological consistency
 * 3) Actor presence (no hidden/absent NPCs) & location consistency
 * 4) Low-reliability statement overstatement softening
 */
export function auditNarrationWithCritic(
  aiText: string,
  session: GameSession,
  actorId: string,
  factionId: string,
  engineFallback: string,
  extraForbiddenTerms: string[] = []
): CriticAuditResult {
  const cleanAi = aiText.trim();
  if (!cleanAi) {
    return {
      ok: false,
      violations: [
        {
          code: 'EMPTY_OUTPUT',
          severity: 'block',
          message: 'پاسخ خالی هوش مصنوعی',
        },
      ],
      sanitizedText: engineFallback,
    };
  }

  const violations: CriticViolation[] = [];
  const normAi = normFa(cleanAi);
  const normFallback = normFa(engineFallback);

  // Guard 1: Locked secret terms & premature culprit leak
  const forbidden = new Set([
    ...extractSessionForbiddenSpoilers(session, factionId, actorId),
    ...extraForbiddenTerms,
  ]);
  for (const term of forbidden) {
    const termNorm = normFa(term);
    if (termNorm && normAi.includes(termNorm) && !normFallback.includes(termNorm)) {
      violations.push({
        code: 'SPOILER_LEAK',
        severity: 'block',
        message: `افشای زودهنگام سرنخ یا دانش قفل‌شده («${term}»)`,
      });
      break;
    }
  }

  const prematureCulpritMsg = checkPrematureCanonCulpritLeak(normAi, normFallback, session);
  if (prematureCulpritMsg) {
    violations.push({
      code: 'PREMATURE_CULPRIT_LEAK',
      severity: 'block',
      message: prematureCulpritMsg,
    });
  }

  // Guard 2: Historical Era technology consistency
  violations.push(
    ...checkTemporalEraText(cleanAi, session.storyYear ?? 2026, engineFallback)
  );

  // Guard 3a: Wrong room presence hallucination (regex-escaped & prefix-disambiguated)
  const actor = session.actors.find((a) => a.id === actorId);
  const currentLoc = actor ? session.locations.find((l) => l.id === actor.locationId) : undefined;
  if (currentLoc) {
    const curLocNorm = normFa(currentLoc.name);
    const wrongRooms = session.locations.filter((l) => l.id !== currentLoc.id);
    for (const wr of wrongRooms) {
      const wrNorm = normFa(wr.name);
      if (!wrNorm) continue;
      // Use full normalized room name if another room shares the first two words (including currentLoc)
      const wrFirstTwo = wrNorm.split(' ').slice(0, 2).join(' ');
      const sharesPrefix =
        curLocNorm.startsWith(wrFirstTwo) ||
        session.locations.some(
          (other) => other.id !== wr.id && normFa(other.name).startsWith(wrFirstTwo)
        );
      const matchPhrase = sharesPrefix ? wrNorm : wrFirstTwo;
      if (!matchPhrase) continue;
      const saysInsideWrongRoom = new RegExp(
        `(وارد|در|توی)\\s+${escapeRegex(matchPhrase)}`
      ).test(normAi);
      const engineMentionsWrongRoom = normFallback.includes(matchPhrase);
      if (saysInsideWrongRoom && !engineMentionsWrongRoom) {
        violations.push({
          code: 'LOCATION_MISMATCH',
          severity: 'block',
          message: `تناقض مکانی (موقعیت واقعی: «${currentLoc.name}»)`,
        });
        break;
      }
    }
  }

  // Guard 3b: Undiscovered hidden actor hallucination
  for (const hidden of session.actors) {
    if (!hidden.isHidden || hidden.discoveredByPlayer || hidden.active) continue;
    const hNorm = normFa(hidden.name);
    const firstToken = hNorm.split(' ')[0];
    const mentionedInAi =
      (hNorm && normAi.includes(hNorm)) ||
      (firstToken && firstToken.length >= 4 && normAi.includes(firstToken));
    const mentionedInFallback =
      (hNorm && normFallback.includes(hNorm)) ||
      (firstToken && firstToken.length >= 4 && normFallback.includes(firstToken));
    if (mentionedInAi && !mentionedInFallback) {
      violations.push({
        code: 'HIDDEN_ACTOR_LEAK',
        severity: 'block',
        message: `حضور ناموجه شخصیت کشف‌نشده («${hidden.name}») در روایت`,
      });
      break;
    }
  }

  // Guard 3c: Off-site actor physical presence hallucination
  const offSiteEntries = (session.registries?.keyholders ?? []).filter(
    (k) => k.status === 'off_site' && k.actorId
  );
  for (const kh of offSiteEntries) {
    const offActor = session.actors.find((a) => a.id === kh.actorId);
    if (!offActor) continue;
    const oNorm = normFa(offActor.name);
    const oFirst = oNorm.split(' ')[0];
    const tokenPattern = escapeRegex(oFirst && oFirst.length >= 3 ? oFirst : oNorm);
    if (!tokenPattern) continue;
    const claimsPhysicalPresence = new RegExp(
      `(${tokenPattern}[^.،؛]{0,24}(وارد اتاق|وارد سالن|مقابل شما ایستاد|در کنار شما ایستاد|رو به روی شما نشست|در اتاق حضور دارد))`
    ).test(normAi);
    const isRemoteContext = /(تلفن|تماس|پیام|نامه|پشت خط|خارج از شهر|از راه دور)/.test(normAi);
    const fallbackMentions = oFirst ? normFallback.includes(oFirst) : false;
    if (claimsPhysicalPresence && !isRemoteContext && !fallbackMentions) {
      violations.push({
        code: 'OFF_SITE_ACTOR_PRESENCE',
        severity: 'block',
        message: `حضور فیزیکی ناممکن شخصیت خارج از صحنه («${offActor.name}»)`,
      });
      break;
    }
  }

  // Any block violation -> immediately fall back to deterministic engine narration (0 extra tokens)
  const hasBlock = violations.some((v) => v.severity === 'block');
  if (hasBlock) {
    return {
      ok: false,
      violations,
      sanitizedText: engineFallback,
    };
  }

  // Guard 4a: Warn-only softening when AI treats a low-reliability statement as absolute fact
  let adjustedText = cleanAi;
  const lowReliabilityActors = session.actors.filter((a) =>
    (a.statements ?? []).some(
      (s) => typeof s.reliabilityPercent === 'number' && s.reliabilityPercent < 55
    )
  );
  const certaintyRe = /(قطعا ثابت|بی تردید حقیقت|مدرک قطعی و غیرقابل انکار)/;
  if (certaintyRe.test(normAi) && !certaintyRe.test(normFallback)) {
    for (const lowActor of lowReliabilityActors) {
      const token = normFa(lowActor.name).split(' ')[0];
      if (token && normAi.includes(token)) {
        violations.push({
          code: 'UNRELIABLE_CERTAINTY_WARN',
          severity: 'warn',
          message: `تاکید قطعی روی اظهارات کم‌اعتبار «${lowActor.name}» تعدیل شد.`,
        });
        adjustedText = `${cleanAi} (توجه: این گفته هنوز اعتبار قطعی ندارد و نیازمند راستی‌آزمایی با شواهد است.)`;
        break;
      }
    }
  }

  // Guard 4b: Warn-only check if narration claims a sudden reversal/confession contradicting a recorded reliable statement
  if (adjustedText === cleanAi && !/(تناقض|برخلاف گفته قبلی|تغییر موضع)/.test(normAi)) {
    const reversalRe = /(اعتراف کرد|حرفش را پس گرفت|اظهارات قبلی خود را تکذیب کرد)/;
    if (reversalRe.test(normAi) && !reversalRe.test(normFallback)) {
      const hasReliableStatementActor = session.actors.find((a) => {
        if (!a.statements || a.statements.length === 0) return false;
        const hasReliable = a.statements.some(
          (s) => !s.isContradiction && (s.reliabilityPercent ?? 70) >= 70
        );
        if (!hasReliable) return false;
        const token = normFa(a.name).split(' ')[0];
        return Boolean(token && token.length >= 3 && normAi.includes(token));
      });
      if (hasReliableStatementActor) {
        violations.push({
          code: 'STATEMENT_CONTRADICTION_WARN',
          severity: 'warn',
          message: `نسبت‌دادن تغییر موضع به «${hasReliableStatementActor.name}» با اظهارات ثبت‌شده قبلی‌اش هم‌خوان نیست و نیازمند بررسی است.`,
        });
        adjustedText = `${cleanAi} (توجه: این بخش در تقابل با اظهارات ثبت‌شده قبلی است و تا ثبت رسمی تغییر موضع قطعی تلقی نمی‌شود.)`;
      }
    }
  }

  return {
    ok: true,
    violations,
    sanitizedText: adjustedText,
  };
}
