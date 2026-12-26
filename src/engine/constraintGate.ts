import type { DecomposedSubTask } from './commandDecomposer.js';
import type {
  ActionIntent,
  ExtractedProhibition,
  GameSession,
  InterrogationTone,
  ProhibitionType,
} from './types';

export function normalizePersianGateText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[\u200c\u200f\u200e\u064B-\u065F]/g, ' ')
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[آأإ]/g, 'ا')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const BOUNDARY_START = '(?:^|[\\s،,.;:!?()«»"\'ـ\\-\\[\\]])';
const BOUNDARY_END = '(?=$|[\\s،,.;:!?()«»"\'ـ\\-\\[\\]])';

/**
 * Matches a Persian/Latin token strictly as a standalone word so substrings like
 * "مست" inside "مستقیم" / "مستقر" / "مستقل" NEVER falsely trigger!
 */
export function hasStandalonePersianToken(text: string, token: string): boolean {
  const normText = normalizePersianGateText(text);
  const normToken = normalizePersianGateText(token);
  if (!normText || !normToken) return false;
  const re = new RegExp(`${BOUNDARY_START}${escapeRegExp(normToken)}${BOUNDARY_END}`, 'i');
  return re.test(normText);
}

export function hasAnyStandalonePersianToken(text: string, tokens: string[]): boolean {
  const normText = normalizePersianGateText(text);
  if (!normText) return false;
  return tokens.some((tk) => hasStandalonePersianToken(normText, tk));
}

/**
 * Splits a raw Persian command into clean clauses while preserving bullet lines,
 * quoted dialogue awareness, and punctuation boundaries.
 */
export function splitCommandIntoClauses(raw: string): string[] {
  const cleaned = raw.replace(/\r/g, '\n');
  const lines = cleaned.split('\n');
  const out: string[] = [];

  for (const line of lines) {
    const trimmedLine = line.replace(/^\s*[-•*]\s*/, '').trim();
    if (!trimmedLine) continue;
    // Do not split inside guillemets «...» or quotes "..."
    const protectedParts: string[] = [];
    const masked = trimmedLine
      .replace(/«[^»]*»|"[^"]*"/g, (m) => {
        const idx = protectedParts.length;
        protectedParts.push(m);
        return `__QUOTED_${idx}__`;
      })
      // Protect standalone list markers like "۱." / "2." / "۳)" so dots don't spawn orphan clauses
      .replace(/(^|\s)([0-9۰-۹٠-٩]{1,2})\.(?=\s|$)/g, '$1$2__LISTDOT__');
    const parts = masked
      .split(/[.;؛؟!?،]+|\s+اما\s+|\s+ولی\s+/g)
      .map((p) =>
        p
          .replace(/__LISTDOT__/g, '.')
          .replace(/__QUOTED_(\d+)__/g, (_, i) => protectedParts[Number(i)] ?? '')
          .trim()
      )
      .filter((p) => p.length > 0 && !isBareListMarker(p));
    for (const p of parts) {
      out.push(p);
    }
  }
  return out;
}

const PROHIBITION_PATTERNS: Array<{
  type: ProhibitionType;
  label: string;
  re: RegExp;
}> = [
  {
    type: 'read_only',
    label: 'read_only',
    re: /صرفا\s*خواندنی|فقط\s*خواندنی|read[\s_-]*only(?:_query)?|فقط\s*یک\s*گزارش\s*وضعیت|وضعیت\s*جهان\s*نباید\s*تغییر\s*کند|جهان\s*نباید\s*تغییر\s*کند|بدون\s*تغییر\s*(?:هیچ\s*(?:یک\s*)?از\s*)?وضعیت\s*(?:های\s*)?جهان|صرفا\s*خواندن\s*وضعیت|فقط\s*وضعیت\s*فعلی\s*(?:session|جلسه|پرونده|جهان)?\s*را\s*بخوان|فقط\s*برای\s*اعتبارسنجی\s*و\s*خواندن\s*داده|نه\s*شروع\s*بازی\s*و\s*نه\s*اجرای\s*عملیات|فقط\s*همین\s*(?:event|رویداد)\s*بررسی\s*شود|بدون\s*ایجاد\s*تغییر\s*در\s*جهان|ممیزی\s*فقط\s*خواندنی/,
  },
  {
    type: 'no_summon',
    label: 'no_summon',
    re: /(?:هیچ\s+(?:شخص|شخصیت|شخصی|کسی|فردی|تیمی|گروهی).*?(?:احضار|فراخوان)|(?:احضار|فراخوان).*?(?:نکن|نکنید|نشو|نشود|نباشد|ممنوع)|کسی\s+را\s+(?:احضار|فراخوان)\s+نکن|گفت\s*و?\s*گو\s*یا\s*احضاری\s*انجام\s*نشود)/,
  },
  {
    type: 'no_report_request',
    label: 'no_report_request',
    re: /هیچ\s+گزارشی\s+از\s+شخصیت|گزارشی\s+از\s+شخصیت.*?(?:درخواست\s+نکن|نگیر)/,
  },
  {
    type: 'no_new_task',
    label: 'no_new_task',
    re: /(?:task|تسک|ماموریت).*?(?:جدیدی?\s*)?(?:ایجاد\s*نکن|ایجاد\s*نشود|نساز|ساخته\s*نشود|ثبت\s*نکن|ثبت\s*نشود)/,
  },
  {
    type: 'no_npc_activation',
    label: 'no_npc_activation',
    re: /شخصیت\s*مستقلی\s*را\s*(?:فعال|فراخوان).*?نکن|(?:هیچ\s*)?(?:شخصیت\s*(?:مستقل|یا\s*npc)|npc).*?(?:عمل\s*نکند|فعال\s*نشود|فعال\s*نکن|تغییر\s*نکن)/,
  },
  {
    type: 'no_npc_movement',
    label: 'no_npc_movement',
    re: /شخصیت\s*مستقلی\s*را.*?(?:جابه\s*جا|حرکت)\s*نکن|هیچ\s*شخصیتی\s*را\s*(?:جابه\s*جا|حرکت)\s*نکن|(?:هیچ\s*)?(?:شخصیت|npc).*?(?:حرکت(?:ی)?\s*(?:انجام\s*ندهد|نکند)|جابه\s*جا\s*نشود)/,
  },
  {
    type: 'no_new_event',
    label: 'no_new_event',
    re: /(?:event|رویداد|گفت\s*و?\s*گو|عملیات).*?(?:جدیدی?\s*)?(?:ایجاد\s*نکن|ایجاد\s*نشود|نساز|ساخته\s*نشود|ثبت\s*نکن|ثبت\s*نشود)/,
  },
  {
    type: 'no_time_advance',
    label: 'no_time_advance',
    re: /زمان\s*(?:بازی)?\s*(?:و\s*(?:وضعیت\s*جهان|منابع)\s*)?(?:نباید\s*تغییر\s*کند|جلو\s*نرود|تغییر\s*نکند|تغییر\s*نکنند|دست\s*نخورده\s*باقی\s*بماند|ثابت\s*بماند)/,
  },
  {
    type: 'no_search',
    label: 'no_search',
    re: /(?:هیچ\s+)?(?:جست\s*و?\s*جو|بازرسی|تفتیش|بررسی)(?:یی|ای|ی)?\s*(?:دیگری\s*|جدیدی?\s*)?(?:انجام\s*نده|نکن|نکنید|ممنوع)/,
  },
  {
    type: 'no_enter',
    label: 'no_enter',
    re: /(?:فعلا\s+)?وارد\s+(?:اتاق|سالن|محل|انبار|بخش|تالار|دفتر|مکان|گاوصندوق).*?(?:نشو|نشوید|نرو|نروید)|ورود\s*ممنوع|بدون\s*ورود/,
  },
  {
    type: 'no_touch_evidence',
    label: 'no_touch_evidence',
    re: /(?:قفل|شواهد|مدارک|اشیا|سرنخ).*?(?:دست\s*نزن|دستکاری\s*نکن|جابه\s*جا\s*نکن)|دست\s*نزن/,
  },
  {
    type: 'no_allocate_crew',
    label: 'no_allocate_crew',
    re: /هیچ\s+(?:نیرویی|نیرو|نفری|منبعی).*?(?:تخصیص\s*نده|اعزام\s*نکن|مصرف\s*نکن)|نیرو\s*(?:تخصیص\s*نده|اعزام\s*نکن)/,
  },
  {
    type: 'no_resource_spend',
    label: 'no_resource_spend',
    re: /(?:زمان\s*و\s*)?(?:هیچ\s+)?(?:بودجه|منبعی|منابع|هزینه).*?(?:مصرف\s*نکن|مصرف\s*نشود|کسر\s*نکن|کسر\s*نشود|خرج\s*نکن|تغییر\s*نکند|تغییر\s*نکنند|دست\s*نخورده)/,
  },
  {
    type: 'no_threat_or_pressure',
    label: 'no_threat_or_pressure',
    re: /(?:تهدید|تحت\s*فشار|فشار\s*روانی|ترساندن).*?(?:نکن|قرار\s*نده|نده)/,
  },
  {
    type: 'no_unverified_assumption',
    label: 'no_unverified_assumption',
    re: /فرض(?:ی|یه)?\s*(?:مطرح\s*نکن|نکن)|حدس\s*نزن|صریحا\s*بنویس\s*(?:نامشخص|ثبت\s*نشده)|اطلاعات\s*ثبت\s*نشده\s*را\s*با\s*حدس|هیچ\s*داده\s*ای\s*تولید\s*نکن|با\s*روایت\s*تکمیل\s*نکن/,
  },
];

const OUTPUT_SPEC_PATTERNS: RegExp[] = [
  /اطلاعات\s+موجود\s+را\s+در\s+شش\s+بخش/,
  /اگر\s+اطلاعاتی\s+در\s+وضعیت\s+فعلی\s+ثبت\s+نشده/,
  /اگر\s+امکان\s+بررسی\s+از\s+بیرون\s+وجود\s+ندارد/,
  /فقط\s+مشاهداتی\s+را\s+گزارش\s+کن\s+که/,
  /نتایج\s+را\s+به\s*عنوان\s+مشاهدات\s+بازیکن\s+ثبت\s+کن/,
  /میان\s+مشاهده\s+(?:قطعی|مستقیم)\s+و\s+(?:استنباط|برداشت)/,
  /مشخص\s+کن\s+کدام\s+بخش\s+مشاهده\s+مستقیم/,
  /پاسخ\s+.+?\s+را\s+بر\s+اساس\s+اطلاعات/,
  /در\s+پایان،?\s*فهرست\s+تمام\s+تغییرات/,
  /برای\s+هر\s+رویداد\s+مشخص\s+کن/,
  /ایا\s+رویداد\s+توسط\s+قانون\s+موتور/,
  /شناسه\s+رویداد|عامل\s+ایجادکننده\s+رویداد|دستور\s+یا\s+محرک\s+اولیه|وضعیت\s+جهان\s+قبل\s+و\s+بعد|زمان\s+ثبت\s+رویداد/,
  /درباره\s+کاغذ\s+احتمالی.*فرضی\s+مطرح\s+نکن/,
  /فعلا\s+فقط\s+گفت\s*و?\s*گو\s+می\s*کنم/,
  /هدف\s+من\s+فقط\s+بررسی\s+وضعیت\s+فیزیکی/,
  /هر\s+ادعا\s+را\s+با\s+یکی\s+از\s+برچسب/,
  /تطبیق\s+بده|مقایسه\s+کن\s+و\s+مشخص\s+کن|ارائه\s+کن\s*$/,
  /برچسب\s*های\s+(?:تایید|تأیید|متناقض|ثبت|غیرقابل)/,
  /^[1-6]\s+وضعیت\s+فعلی|^[1-6]\s+موقعیت\s+و\s+زمان|^[1-6]\s+شخصیت\s+های\s+حاضر|^[1-6]\s+دانسته\s+های|^[1-6]\s+هدف\s+اصلی|^[1-6]\s+منابع\s+و\s+اختیارات|^[1-6]\s+تسک\s+های\s+فعال/,
  /^[1-6]\s+افراد\s+حاضر|^[1-6]\s+اطلاعات\s+من|^[1-6]\s+هدف\s+مرحله|^[1-6]\s+منابع$|^[1-6]\s+تسک\s+ها$/,
];

const CLASSIFICATION_LABEL_TOKEN_RE =
  /^(?:تایید\s*شده|تأیید\s*شده|تایید\s*نشده|تأیید\s*نشده|متناقض|ثبت\s*نشده|غيرقابل\s*بررسی|غیرقابل\s*بررسی|غیر\s*قابل\s*بررسی|نامشخص|ناموجود|نامعلوم|مجهول|verified|contradicted|unverified|not[_\s-]*registered|unverifiable|read[_\s-]*only(?:[_\s-]*query)?|team[_\s-]*only|actor[_\s-]*only|public|completed|blocked|success|partial[_\s-]*success|on[_\s-]*site|off[_\s-]*site|in[_\s-]*person|phone[_\s-]*only|unavailable|ev_[a-z0-9_]+|loc_[a-z0-9_]+|act_[a-z0-9_]+|character_id|location_id|physical_presence_status|availability_status|last_location_change_event_id|last_location_change_time|stateversion|deliveredtoactorids|allowedactorids|eventlog)$/i;

export function isBareListMarker(clause: string): boolean {
  const cleaned = clause.trim();
  if (!cleaned) return true;
  return /^[\d۰-۹٠-٩\-•*.:()،؛«»"'\s]+$/.test(cleaned);
}

/**
 * Detects single or combined audit/classification/schema labels inside guillemets
 * (e.g. «تأییدشده»، «متناقض»، «ثبت‌نشده»، «غیرقابل‌بررسی», `NOT_REGISTERED`, `ev_...`).
 */
export function isClassificationOrStatusLabel(text: string): boolean {
  const raw = text
    .replace(/[«»"'`()[\]{}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!raw || isBareListMarker(raw)) return true;

  const norm = normalizePersianGateText(raw);
  if (!norm) return true;

  // Strip trailing meta verbs like "علامت بزن" / "ارائه کن" / "بنویس" when testing label clauses
  const stripped = norm
    .replace(/\s+(?:یا|و)\s+/g, ' ')
    .replace(/(?:را\s+)?(?:با\s+)?(?:برچسب\s*(?:های)?\s*)?(?:علامت\s*بزن|مشخص\s*کن|ارائه\s*کن|گزارش\s*کن|بنویس|ثبت\s*کن)\s*$/g, '')
    .trim();
  if (!stripped) return true;
  if (CLASSIFICATION_LABEL_TOKEN_RE.test(stripped)) return true;

  // Multi-word combinations made exclusively of status/classification labels (e.g. "تأییدشده متناقض ثبت‌نشده غیرقابل‌بررسی")
  const tokens = stripped
    .replace(/ثبت\s+نشده/g, 'ثبت‌نشده')
    .replace(/غیر\s+قابل\s+بررسی/g, 'غیرقابل‌بررسی')
    .replace(/تایید\s+شده/g, 'تاییدشده')
    .replace(/تأیید\s+شده/g, 'تأییدشده')
    .replace(/تایید\s+نشده/g, 'تاییدنشده')
    .replace(/تأیید\s+نشده/g, 'تأییدنشده')
    .split(/\s+/)
    .filter(Boolean);
  if (
    tokens.length > 0 &&
    tokens.every((tk) => CLASSIFICATION_LABEL_TOKEN_RE.test(tk) || tk === 'یا' || tk === 'و')
  ) {
    return true;
  }
  return false;
}

/**
 * Detects read-only / audit / validation questions or meta clauses so they never
 * turn into dialogueUtterance or bogus UNPARSED executable steps.
 */
export function isAuditOrMetaQuestionClause(clause: string): boolean {
  const norm = normalizePersianGateText(clause);
  if (!norm) return true;
  if (isBareListMarker(clause) || isClassificationOrStatusLabel(clause)) return true;

  if (
    /(?:ایا|آیا)\s+(?:اطلاعات|پیام|محتوای|جزئیات|رویداد|event|داده|وضعیت|زمان|منبع|بودجه|مکان|حافظه).{0,60}(?:منتقل\s*شده|ثبت\s*شده|تغییر\s*کرده|ساخته\s*شده|ایجاد\s*شده|مصرف\s*شده|کسر\s*شده|جابه\s*جا\s*شده)/.test(
      norm
    )
  ) {
    return true;
  }

  return /(?:گزارش\s*قبلی|اسنپ\s*شات|تطبیق\s*بده|اعتبارسنجی|ممیزی|read[_\s-]*only|not[_\s-]*registered|state\s*version|stateversion|deliveredtoactorids|allowedactorids|eventlog|ev_[a-z0-9_]+|منبع\s*ثبت|منبع\s*داده|فقط\s*همین\s*(?:event|رویداد)|داده\s*های\s*واقعی\s*session|وضعیت\s*فعلی\s*session|فقط\s*فیلدهای|character_id|location_id|physical_presence_status|availability_status|last_location_change)/.test(
    norm
  );
}

export function isOutputSpecOrMetaClause(clause: string): boolean {
  if (isBareListMarker(clause)) return true;
  const norm = normalizePersianGateText(clause).replace(/^[-•*\d.\s)]+/, '').trim();
  if (!norm) return true;
  if (isClassificationOrStatusLabel(clause) || isAuditOrMetaQuestionClause(clause)) return true;
  if (OUTPUT_SPEC_PATTERNS.some((re) => re.test(norm))) return true;
  // Numbered list headers inside status prompt like "۱. موقعیت و زمان فعلی بازیکن"
  const fullNorm = normalizePersianGateText(clause);
  if (/^[1-6][\s.)]+(?:موقعیت|شخصیت|افراد|دانسته|اطلاعات|هدف|منابع|تسک)/.test(fullNorm)) {
    return true;
  }
  return false;
}

export function isNegatedCommandClause(clause: string): boolean {
  const norm = normalizePersianGateText(clause);
  if (!norm) return false;
  if (PROHIBITION_PATTERNS.some((p) => p.re.test(norm))) return true;
  // Generic Persian imperative negation for operational commands (excluding quoted dialogue)
  const unquoted = norm.replace(/«[^»]*»|"[^"]*"/g, '').trim();
  if (
    unquoted.length > 0 &&
    /(?:^|\s)(?:نکن|نکنید|نده|ندهید|نشو|نشوید|نرو|نروید|نزن|نزنید|نساز|نباید|ممنوع)(?=$|\s)/.test(
      unquoted
    )
  ) {
    return true;
  }
  return false;
}

function findSingleTargetActorIdInClause(
  clauseNorm: string,
  session?: GameSession
): string | undefined {
  if (!session) return undefined;
  for (const actor of session.actors) {
    const fullNorm = normalizePersianGateText(actor.name);
    if (fullNorm && clauseNorm.includes(fullNorm)) return actor.id;
    const first = fullNorm.split(' ')[0];
    if (first && first.length >= 3 && hasStandalonePersianToken(clauseNorm, first)) {
      return actor.id;
    }
  }
  return undefined;
}

/**
 * Extracts explicit prohibitions and separates affirmative executable clauses
 * from negated/meta/output-format instructions.
 */
export function extractProhibitions(
  rawCommand: string,
  session?: GameSession
): {
  prohibitions: ExtractedProhibition[];
  affirmativeClauses: string[];
  negatedClauses: string[];
  metaClauses: string[];
} {
  const clauses = splitCommandIntoClauses(rawCommand);
  const prohibitions: ExtractedProhibition[] = [];
  const affirmativeClauses: string[] = [];
  const negatedClauses: string[] = [];
  const metaClauses: string[] = [];
  const seenKeys = new Set<string>();

  for (const clause of clauses) {
    // Strip quoted dialogue before testing operational prohibitions so NPC speech
    // like «لازم نیست مطمئن باشی» never accidentally sets a prohibition!
    const unquoted = clause.replace(/«[^»]*»|"[^"]*"/g, '').trim();
    const normUnquoted = normalizePersianGateText(unquoted);
    let matchedProhibition = false;

    for (const pat of PROHIBITION_PATTERNS) {
      if (pat.re.test(normUnquoted)) {
        matchedProhibition = true;
        const targetActorId =
          pat.type === 'no_summon' && !/هیچ|کسی|شخصی|فردی|تیمی|گروهی/.test(normUnquoted)
            ? findSingleTargetActorIdInClause(normUnquoted, session)
            : undefined;
        const dedupeKey = `${pat.type}:${targetActorId ?? '*'}`;
        if (!seenKeys.has(dedupeKey)) {
          seenKeys.add(dedupeKey);
          prohibitions.push({
            type: pat.type,
            rawClause: clause,
            matchedPattern: pat.label,
            targetActorId,
          });
        }
      }
    }

    if (matchedProhibition) {
      negatedClauses.push(clause);
    } else if (isOutputSpecOrMetaClause(clause)) {
      metaClauses.push(clause);
    } else if (isNegatedCommandClause(clause)) {
      negatedClauses.push(clause);
    } else {
      affirmativeClauses.push(clause);
    }
  }

  return { prohibitions, affirmativeClauses, negatedClauses, metaClauses };
}

export function hasProhibition(
  prohibitions: ExtractedProhibition[],
  type: ProhibitionType,
  targetActorId?: string
): boolean {
  return prohibitions.some((p) => {
    if (p.type !== type) return false;
    if (!p.targetActorId) return true;
    return targetActorId ? p.targetActorId === targetActorId : false;
  });
}

/**
 * Strips negated and meta clauses so downstream regex parsers only see
 * affirmative player intentions.
 */
export function stripNonActionClauses(rawCommand: string, session?: GameSession): string {
  const { affirmativeClauses } = extractProhibitions(rawCommand, session);
  return affirmativeClauses.join('. ').trim();
}

export function isDialogueOnlyCommand(rawCommand: string, prohibitions: ExtractedProhibition[]): boolean {
  const norm = normalizePersianGateText(rawCommand);
  if (/فعلا\s*فقط\s*گفت\s*و?\s*گو|فقط\s*گفت\s*و?\s*گو\s*می\s*کنم/.test(norm)) {
    return true;
  }
  const hasDialogueCue =
    /می\s*پرسم|بپرسم|صحبت\s*کن|گفت\s*و?\s*گو|نزدیک\s*می\s*شوم.*می\s*پرسم|می\s*گویم/.test(norm) ||
    /«[^»]+»/.test(rawCommand);
  return (
    hasDialogueCue &&
    hasProhibition(prohibitions, 'no_search') &&
    hasProhibition(prohibitions, 'no_summon')
  );
}

export interface ConstraintGateResult {
  allowedSubTasks: DecomposedSubTask[];
  vetoedSteps: Array<{ stepLabel: string; reason: string; rule: string }>;
  vetoedPrimaryIntent: boolean;
  vetoedPrimaryReason?: string;
  blockEnterLocation: boolean;
  blockSearch: boolean;
  blockSummon: boolean;
  blockTimeAdvance: boolean;
  blockResourceSpend: boolean;
  toneOverride?: InterrogationTone;
  blockedAllByUnparsed: boolean;
  unparsedFragments: string[];
}

/**
 * Phase 2 hard Prohibition, Authority & UNPARSED Gate.
 * Runs BEFORE any resource deduction, clock advancement, or world mutation —
 * even when an LLM actionPlanOverride mistakenly suggests a prohibited action!
 */
export function enforceCommandConstraints(params: {
  rawCommand: string;
  primaryIntent: ActionIntent;
  targetActorId?: string;
  subTasks: DecomposedSubTask[];
  prohibitions: ExtractedProhibition[];
  unparsedFragments: string[];
  isReadOnlyQuery: boolean;
  dialogueOnly: boolean;
}): ConstraintGateResult {
  const {
    primaryIntent,
    targetActorId,
    subTasks,
    prohibitions,
    unparsedFragments,
    isReadOnlyQuery,
    dialogueOnly,
  } = params;

  const isReadOnly = isReadOnlyQuery || hasProhibition(prohibitions, 'read_only');
  const blockSummonGlobal = isReadOnly || hasProhibition(prohibitions, 'no_summon');
  const blockSearch = isReadOnly || dialogueOnly || hasProhibition(prohibitions, 'no_search');
  const blockEnterLocation = isReadOnly || dialogueOnly || hasProhibition(prohibitions, 'no_enter');
  const blockTimeAdvance = isReadOnly || hasProhibition(prohibitions, 'no_time_advance');
  const blockResourceSpend =
    isReadOnly ||
    hasProhibition(prohibitions, 'no_resource_spend') ||
    hasProhibition(prohibitions, 'no_allocate_crew');
  const blockTaskCreate = isReadOnly || hasProhibition(prohibitions, 'no_new_task');
  const blockTouchEvidence = isReadOnly || hasProhibition(prohibitions, 'no_touch_evidence');
  const blockThreat = hasProhibition(prohibitions, 'no_threat_or_pressure');

  const allowedSubTasks: DecomposedSubTask[] = [];
  const vetoedSteps: Array<{ stepLabel: string; reason: string; rule: string }> = [];

  for (const st of subTasks) {
    let vetoRule: string | undefined;
    let vetoReason: string | undefined;

    if (isReadOnly) {
      vetoRule = 'read_only';
      vetoReason = 'به‌دلیل قید «فقط‌خواندنی / READ ONLY» این عملیات تغییردهنده وضعیت متوقف شد.';
    } else if (
      st.kind === 'summon_actor' &&
      hasProhibition(prohibitions, 'no_summon', st.targetActorId)
    ) {
      vetoRule = 'no_summon';
      vetoReason = 'طبق محدودیت صریح بازیکن، احضار یا فراخوان اشخاص مسدود شد.';
    } else if (
      (st.kind === 'scene_search' || st.kind === 'forensic_lock_fingerprint' || st.kind === 'camera_map') &&
      (blockSearch || (blockTouchEvidence && st.kind === 'forensic_lock_fingerprint'))
    ) {
      vetoRule = blockSearch ? 'no_search' : 'no_touch_evidence';
      vetoReason = blockSearch
        ? 'طبق محدودیت صریح بازیکن، هیچ جست‌وجو یا بازرسی دیگری اجرا نشد.'
        : 'طبق محدودیت صریح بازیکن، لمس یا آزمایش شواهد متوقف شد.';
    } else if (st.kind === 'move' && blockEnterLocation) {
      vetoRule = 'no_enter';
      vetoReason = 'طبق محدودیت صریح بازیکن، ورود به مکان هدف مسدود شد.';
    } else if (
      st.kind === 'allocate_crew' &&
      (blockResourceSpend || hasProhibition(prohibitions, 'no_allocate_crew'))
    ) {
      vetoRule = 'no_allocate_crew';
      vetoReason = 'طبق محدودیت صریح بازیکن، هیچ نیروی انسانی یا منبعی تخصیص داده نشد.';
    } else if (st.kind === 'create_task' && blockTaskCreate) {
      vetoRule = 'no_new_task';
      vetoReason = 'طبق محدودیت صریح بازیکن، تسک یا مأموریت جدیدی ایجاد نشد.';
    } else if (st.kind === 'psych_pressure' && blockThreat) {
      vetoRule = 'no_threat_or_pressure';
      vetoReason = 'طبق محدودیت صریح بازیکن، اعمال فشار یا تهدید متوقف شد.';
    } else if (
      dialogueOnly &&
      st.kind !== 'interrogate' &&
      st.kind !== 'profile_lookup' &&
      st.kind !== 'team_brief'
    ) {
      vetoRule = 'dialogue_only';
      vetoReason = 'در دستور «فقط گفت‌وگو»، عملیات فرعی غیردیالوگی اجرا نمی‌شود.';
    }

    if (vetoRule && vetoReason) {
      vetoedSteps.push({ stepLabel: st.title, reason: vetoReason, rule: vetoRule });
    } else {
      allowedSubTasks.push(
        blockThreat && (st.clauseTone === 'accusing' || st.clauseTone === 'pressuring')
          ? { ...st, clauseTone: 'friendly' }
          : st
      );
    }
  }

  let vetoedPrimaryIntent = false;
  let vetoedPrimaryReason: string | undefined;

  if (
    primaryIntent === 'SUMMON_ACTOR' &&
    hasProhibition(prohibitions, 'no_summon', targetActorId) &&
    allowedSubTasks.length === 0
  ) {
    vetoedPrimaryIntent = true;
    vetoedPrimaryReason = 'طبق محدودیت صریح بازیکن، فرمان احضار مسدود شد.';
  } else if (
    primaryIntent === 'INVESTIGATE' &&
    blockSearch &&
    allowedSubTasks.length === 0
  ) {
    vetoedPrimaryIntent = true;
    vetoedPrimaryReason = 'طبق محدودیت صریح بازیکن، عملیات بازرسی/جست‌وجو مسدود شد.';
  } else if (
    primaryIntent === 'MOVE' &&
    blockEnterLocation &&
    allowedSubTasks.length === 0
  ) {
    vetoedPrimaryIntent = true;
    vetoedPrimaryReason = 'طبق محدودیت صریح بازیکن، ورود به مکان هدف مسدود شد.';
  } else if (
    primaryIntent === 'ALLOCATE_RESOURCE' &&
    blockResourceSpend &&
    allowedSubTasks.length === 0
  ) {
    vetoedPrimaryIntent = true;
    vetoedPrimaryReason = 'طبق محدودیت صریح بازیکن، تخصیص نیرو یا مصرف منبع مسدود شد.';
  } else if (
    primaryIntent === 'CREATE_TASK' &&
    blockTaskCreate &&
    allowedSubTasks.length === 0
  ) {
    vetoedPrimaryIntent = true;
    vetoedPrimaryReason = 'طبق محدودیت صریح بازیکن، ایجاد تسک جدید مسدود شد.';
  } else if (vetoedSteps.length > 0 && allowedSubTasks.length === 0) {
    vetoedPrimaryIntent = true;
    vetoedPrimaryReason = vetoedSteps[0].reason;
  }

  // Filter out constraint/meta sentences that accidentally ended up in unparsedFragments
  const genuineUnparsed = Array.from(
    new Set(
      unparsedFragments
        .map((f) => f.trim())
        .filter((f) => f.length >= 6 && !isNegatedCommandClause(f) && !isOutputSpecOrMetaClause(f))
    )
  );

  // Strict UNPARSED block: when nothing actionable is left (all subtasks were unparsed or general w/ no real meaning)
  const hasExecutableSubTask = allowedSubTasks.some((s) => s.kind !== 'general');
  const blockedAllByUnparsed =
    !isReadOnly &&
    !dialogueOnly &&
    !vetoedPrimaryIntent &&
    !hasExecutableSubTask &&
    primaryIntent === 'CUSTOM' &&
    genuineUnparsed.length > 0;

  return {
    allowedSubTasks,
    vetoedSteps,
    vetoedPrimaryIntent,
    vetoedPrimaryReason,
    blockEnterLocation,
    blockSearch,
    blockSummon: blockSummonGlobal,
    blockTimeAdvance,
    blockResourceSpend,
    toneOverride: blockThreat ? 'friendly' : undefined,
    blockedAllByUnparsed,
    unparsedFragments: genuineUnparsed,
  };
}
