import {
  auditNarrationWithCritic,
  extractSessionForbiddenSpoilers,
} from './consistencyCritic';
import {
  extractProhibitions,
  hasAnyStandalonePersianToken,
  isNegatedCommandClause,
  isOutputSpecOrMetaClause,
} from './constraintGate.js';
import type {
  ActionIntent,
  CommandCategoryId,
  GameSession,
  InterrogationTone,
  LocationDef,
  ParsedActionIntent,
  SubTaskKind,
} from './types';

export function normalizePersian(str: string): string {
  return str
    .toLowerCase()
    .replace(/[ي]/g, 'ی')
    .replace(/[ك]/g, 'ک')
    .replace(/[آأإ]/g, 'ا')
    .replace(/[\u200c]/g, ' ')
    .replace(/[؟?،,؛;:.!]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const PERSIAN_ACTOR_ALIASES: Record<string, string[]> = {
  'ارتور ونس': ['arthur', 'vance', 'آرتور', 'ارتور', 'ونس'],
  'سارا بروکس': ['sarah', 'brooks', 'سارا', 'بروکس'],
  'ویکتور مرسر': ['victor', 'mercer', 'ویکتور', 'مرسر'],
  'مارکوس هیل': ['marcus', 'hale', 'مارکوس', 'هیل'],
  'مایا لین': ['maya', 'lin', 'مایا', 'لین'],
  'جولین کرافت': ['julian', 'croft', 'جولین', 'کرافت'],
  'دکتر اولین شاو': ['evelyn', 'shaw', 'اولین', 'دکتر شاو', 'شاو'],
  'توماس ویتاکر': ['thomas', 'whitaker', 'توماس', 'ویتاکر'],
  'الیور گرنت': ['oliver', 'grant', 'اولیور', 'الیور', 'گرنت'],
  'سم میلر': ['sam', 'miller', 'سم', 'میلر'],
  'ویکتور ثورن': ['victor', 'thorne', 'ویکتور', 'ثورن'],
  'کلارا ونس': ['clara', 'vance', 'کلارا', 'ونس'],
  'مارکوس رید': ['marcus', 'reed', 'مارکوس', 'رید'],
  'جولین گریوز': ['julian', 'graves', 'جولین', 'گریوز'],
};

const ACTOR_TITLE_STOPWORDS = new Set([
  'دکتر',
  'آقای',
  'خانم',
  'مهندس',
  'سرگرد',
  'سروان',
  'بازرس',
  'dr.',
  'dr',
  'mr.',
  'mr',
  'ms.',
  'ms',
  'lord',
]);

function splitNormalizedTokens(norm: string): string[] {
  return norm.split(/\s+/).filter(Boolean);
}

function findTokenPos(norm: string, token: string): number {
  const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(?:^|\\s)${escaped}(?:\\s|$)`);
  const m = re.exec(norm);
  if (m) return m.index;
  return norm.indexOf(token);
}

export function detectActorReferenceAmbiguity(
  raw: string,
  session?: GameSession,
  excludeActorId?: string
): Array<{ token: string; candidateIds: string[] }> {
  if (!session) return [];
  const norm = normalizePersian(raw);
  const compactNorm = norm.replace(/\s+/g, '');
  const eligible = session.actors.filter(
    (a) => a.id !== excludeActorId && !(a.isHidden && !a.active)
  );

  // If an actor's full name appears explicitly in the prompt, their tokens are already disambiguated
  const explicitlyFullMatchedIds = new Set<string>();
  for (const a of eligible) {
    const nName = normalizePersian(a.name);
    const compactName = nName.replace(/\s+/g, '');
    if (
      norm.includes(nName) ||
      (compactName.length >= 5 && compactNorm.includes(compactName))
    ) {
      explicitlyFullMatchedIds.add(a.id);
    }
  }

  const tokenToActors = new Map<string, Set<string>>();
  for (const a of eligible) {
    const tokens = normalizePersian(a.name)
      .split(/\s+/)
      .filter((t) => t.length >= 3 && !ACTOR_TITLE_STOPWORDS.has(t));
    for (const tk of tokens) {
      if (!tokenToActors.has(tk)) tokenToActors.set(tk, new Set());
      tokenToActors.get(tk)!.add(a.id);
    }
  }

  const normTokens = new Set(splitNormalizedTokens(norm));
  const ambiguities: Array<{ token: string; candidateIds: string[] }> = [];

  for (const [tk, idsSet] of tokenToActors.entries()) {
    if (idsSet.size < 2) continue;
    const tokenPresent = normTokens.has(tk) || findTokenPos(norm, tk) >= 0;
    if (!tokenPresent) continue;

    const candidateIds = Array.from(idsSet);
    // Check if any candidate in this ambiguity group was disambiguated by another distinguishing token or full name
    const anyDisambiguated = candidateIds.some((cid) => {
      if (explicitlyFullMatchedIds.has(cid)) return true;
      const actor = eligible.find((a) => a.id === cid);
      if (!actor) return false;
      const otherTokens = normalizePersian(actor.name)
        .split(/\s+/)
        .filter((ot) => ot !== tk && ot.length >= 3 && !ACTOR_TITLE_STOPWORDS.has(ot));
      return otherTokens.some((ot) => normTokens.has(ot) || findTokenPos(norm, ot) >= 0);
    });

    if (!anyDisambiguated) {
      ambiguities.push({ token: tk, candidateIds });
    }
  }

  return ambiguities;
}

export function findAllMentionedActorIds(
  raw: string,
  session?: GameSession,
  excludeActorId?: string
): string[] {
  if (!session) return [];
  const norm = normalizePersian(raw);
  const compactNorm = norm.replace(/\s+/g, '');
  const matched: Array<{ id: string; score: number; pos: number }> = [];

  for (const a of session.actors) {
    if (a.id === excludeActorId || (a.isHidden && !a.active)) continue;
    const nName = normalizePersian(a.name);
    const compactName = nName.replace(/\s+/g, '');
    let bestScore = 0;
    let earliest = -1;

    const fullIdx = norm.indexOf(nName);
    if (fullIdx >= 0) {
      bestScore = 100;
      earliest = fullIdx;
    } else if (compactName.length >= 5) {
      const cIdx = compactNorm.indexOf(compactName);
      if (cIdx >= 0) {
        bestScore = 95;
        earliest = cIdx;
      }
    }

    if (bestScore === 0) {
      const aliases = PERSIAN_ACTOR_ALIASES[nName] ?? [];
      for (const al of aliases) {
        const nAl = normalizePersian(al);
        const idx = findTokenPos(norm, nAl);
        if (idx >= 0) {
          const alScore = nAl.includes(' ') ? 85 : 55;
          if (alScore > bestScore || (alScore === bestScore && (earliest < 0 || idx < earliest))) {
            bestScore = alScore;
            earliest = idx;
          }
        }
      }
    }

    const tokens = nName
      .split(/\s+/)
      .filter((t) => t.length >= 3 && !ACTOR_TITLE_STOPWORDS.has(t));
    for (let tIdx = 0; tIdx < tokens.length; tIdx++) {
      const t = tokens[tIdx];
      const idx = findTokenPos(norm, t);
      if (idx >= 0) {
        // Prefer surname / last token slightly over first token when both tie, or exact full match above
        const tScore = tIdx === tokens.length - 1 ? 65 : 55;
        if (tScore > bestScore) {
          bestScore = tScore;
          earliest = idx;
        } else if (earliest < 0 || idx < earliest) {
          earliest = idx;
        }
      }
    }

    if (bestScore > 0 && earliest >= 0) {
      matched.push({ id: a.id, score: bestScore, pos: earliest });
    }
  }

  return matched
    .sort((a, b) => (b.score !== a.score ? b.score - a.score : a.pos - b.pos))
    .map((m) => m.id);
}

export function findMentionedActorId(
  raw: string,
  session?: GameSession,
  excludeActorId?: string
): string | undefined {
  return findAllMentionedActorIds(raw, session, excludeActorId)[0];
}

export function findMentionedLocationId(
  raw: string,
  session?: GameSession
): string | undefined {
  if (!session) return undefined;
  const norm = normalizePersian(raw);
  const found = session.locations.find((l) => {
    const nLoc = normalizePersian(l.name);
    if (norm.includes(nLoc)) return true;
    const tokens = nLoc
      .split(' ')
      .filter((t) => t.length >= 4 && !['اتاق', 'بخش', 'شماره', 'اصلی', 'قدیمی', 'مکان'].includes(t));
    return tokens.some((t) => norm.includes(t));
  });
  return found?.id;
}

export function detectInterrogationTone(raw: string): InterrogationTone {
  const norm = normalizePersian(raw).replace(
    /(?:بدون|نه|دور از|عاری از)\s+(?:هرگونه\s+|هیچ\s+)?(?:تهدید|فشار|اتهام|ارعاب|اجبار|خشم|بازجویی)/g,
    ' '
  );
  if (/روانشناس|روانکاو|استرس|زبان بدن|نشانه دروغ|تحلیل رفتار|psycholog/.test(norm)) {
    return 'psychologist';
  }
  if (/متهم|دروغ|اعتراف|مقصر|دستگیر|تهدید|پنهان کردی|گیر افتادی|accuse|lying/.test(norm)) {
    return 'accusing';
  }
  if (/فشار|سریع بگو|جداگانه|سختگیر|جدی|چرا دیر|بازجویی|تفتیش|صریح بگو|pressure|interrogat/.test(norm)) {
    return 'pressuring';
  }
  if (/دوستانه|محترمانه|ارام|آرام|امنیت|تضمین|کمک کن|لطفاً|لطفا|ممنون|اعتماد|friendly|please/.test(norm)) {
    return 'friendly';
  }
  return 'neutral';
}

export function isTeamBriefRequest(raw: string): boolean {
  const norm = normalizePersian(raw);
  return (
    /خلاصه اتفاقات|خلاصه وضعیت|خلاصه پرونده|تا الان چی شده|گزارش وضعیت|مرور اتفاقات|توضیح بده چی شد|نفر اصلی گروه.*(خلاصه|توضیح|گزارش)|گزارش.*تیم/.test(
      norm
    ) ||
    (/خلاصه/.test(norm) && /پرونده|اتفاق|نوبت|مدرک|وضعیت|گروه|تیم|تا الان/.test(norm))
  );
}

export function isSummonRequest(raw: string): boolean {
  const norm = normalizePersian(raw);
  if (isNegatedCommandClause(raw)) return false;
  return /احضار|بگین بیان|بگو بیاد|بیارین|بیارید|حاضر کن|بفرستید بیاد|فراخوان|summon|call in/.test(
    norm
  );
}

export function isProfileLookupRequest(raw: string): boolean {
  const norm = normalizePersian(raw);
  return /اطلاعات\s+.+?(رو|را|میخوام|می خوام|بده|بیار|بگو)|چی میدونیم (از|درباره)|سوابق\s+|پروفایل\s+|درباره\s+\S+\s+(اطلاعات|بگو|بده)|راجب\s+\S+|راجع به\s+\S+/.test(
    norm
  );
}

export function isDirectDialogueRequest(raw: string): boolean {
  const norm = normalizePersian(raw);
  return (
    /صحبت با|حرف بزن|حرف بزنم|گفت\s*و?\s*گو با|مذاکره با|بازجویی از|بازجویی|پرس وجو|پرسوجو|سوال از|بپرس از|برم پیش|برو پیش|ملاقات با|روانشناس/.test(
      norm
    ) ||
    /با\s+.{2,40}?\s*(?:صحبت|گفت\s*و?\s*گو|حرف|مذاکره|مصاحبه|ملاقات)/.test(norm) ||
    /از\s+.{2,40}?\s*(?:بپرس|سوال|بازجویی|پرس وجو|پرسوجو)/.test(norm)
  );
}

export interface DecomposedSubTask {
  id?: string;
  kind: SubTaskKind;
  title: string;
  rawSnippet: string;
  category: CommandCategoryId;
  categoryLabel: string;
  targetActorId?: string;
  targetActorName?: string;
  targetLocationId?: string;
  targetLocationName?: string;
  requiresMultiTurn: boolean;
  etaTurns: number;
  clauseTone?: InterrogationTone;
  requestedManpower?: number;
  stepIntent?: ActionIntent;
  sequenceIndex?: number;
}

const DECOMPOSER_ACTION_CUE_RE =
  /بررسی|جستجو|جست وجو|بازرسی|بگرد|تفتیش|بپرس|بازجویی|صحبت|گفتگو|گفت وگو|مذاکره|احضار|بیاور|بیار|خبر کن|صدا کن|بفرست|اعزام|ببر|بریم|برویم|حرکت|برو|بروم|ببین|تماس|زنگ|چک کن|تحلیل|تطبیق|آزمایش|ازمایش|انگشت نگاری|درخواست|بگیر|تهدید|تطمیع|رشوه|مست|مشروب|الکل|بخوریم|اصرار|پافشاری|فشار|ثبت|گزارش|متهم|دستگیر|بازداشت|استراحت|مراقب|پیدا|استعلام|پروفایل|بسیج|تخصیص|سرد کنید|خاموش کنید|بگید|بگو/;

/**
 * Splits compound Persian/English commands into sequential clauses while keeping
 * noun phrases (e.g. "بررسی دفتر و مدارک") and compound verbs (e.g. "متهم و تهدید کن") intact.
 */
export function splitCommandClauses(raw: string): string[] {
  const primaryParts = raw
    .replace(/[،؛\n.]/g, '|')
    .replace(/\s+(?:و\s+)?(?:بعدش?|بعد\s+از\s+آن|سپس|آنگاه|انگاه)\s+/g, '|')
    .split('|')
    .map((s) => s.trim())
    .filter((s) => s.length >= 4);

  const result: string[] = [];
  for (const part of primaryParts) {
    const andSegments = part.split(/\s+و\s+/);
    if (andSegments.length <= 1) {
      result.push(part);
      continue;
    }

    let current = andSegments[0].trim();
    for (let i = 1; i < andSegments.length; i++) {
      const next = andSegments[i].trim();
      if (!next) continue;
      const curNorm = normalizePersian(current);
      const nextNorm = normalizePersian(next);
      const curHasCue = DECOMPOSER_ACTION_CUE_RE.test(curNorm);
      const nextHasCue = DECOMPOSER_ACTION_CUE_RE.test(nextNorm);
      const isModifierPair = next.split(/\s+/).length <= 2 && /^(?:تهدید|تطمیع|مست|تنها|دوباره|فوری)/.test(nextNorm);
      if (curHasCue && nextHasCue && !isModifierPair && current.split(/\s+/).length >= 2) {
        result.push(current);
        current = next;
      } else {
        current = `${current} و ${next}`;
      }
    }
    if (current.length >= 4) result.push(current);
  }

  return result.length > 0 ? result : [raw.trim()];
}

/**
 * Splits compound Persian/English player orders into structured, numbered sub-tasks
 * so multi-part directives (search + cameras + keyholders + summon + last-seen/witness)
 * are tracked independently on the Live Mission Board instead of collapsing into 1 intent.
 */
export function decomposeCompoundCommand(
  raw: string,
  session?: GameSession,
  excludeActorId?: string
): DecomposedSubTask[] {
  const norm = normalizePersian(raw);
  const subTasks: DecomposedSubTask[] = [];
  const addedKinds = new Set<string>();

  const globalActorId = findMentionedActorId(raw, session, excludeActorId);
  const globalActorObj = globalActorId
    ? session?.actors.find((a) => a.id === globalActorId)
    : undefined;
  const globalLocId = findMentionedLocationId(raw, session);
  const globalLocObj = globalLocId
    ? session?.locations.find((l) => l.id === globalLocId)
    : undefined;

  const clauses = splitCommandClauses(raw);
  const isMultiClause = clauses.length > 1;
  const allActorIdsGlobal = findAllMentionedActorIds(raw, session, excludeActorId);

  const pushUnique = (item: DecomposedSubTask, dedupeKey?: string) => {
    const seqPart = item.sequenceIndex !== undefined ? `c${item.sequenceIndex}` : 'g';
    const goalSig = normalizePersian(item.rawSnippet || item.title).slice(0, 24);
    const key =
      dedupeKey ??
      `${seqPart}_${item.kind}_${item.targetActorId ?? ''}_${item.targetLocationId ?? ''}_${goalSig}`;
    if (addedKinds.has(key)) return;
    addedKinds.add(key);
    subTasks.push(item);
  };

  // Track last explicitly bound location ONLY forward across sequential clauses so
  // room mentions in later clauses never contaminate earlier clauses.
  let lastBoundLoc: LocationDef | undefined = undefined;

  const extractedForFilter = extractProhibitions(raw, session);
  const affirmativeJoinedNorm = normalizePersian(extractedForFilter.affirmativeClauses.join(' '));

  for (let cIdx = 0; cIdx < clauses.length; cIdx++) {
    const clause = clauses[cIdx];
    const unquotedClause = clause.replace(/«[^»]*»|"[^"]*"/g, '').trim();
    if (isNegatedCommandClause(unquotedClause) || isOutputSpecOrMetaClause(clause)) {
      continue;
    }
    const cNorm = normalizePersian(clause);
    const cActorIds = findAllMentionedActorIds(clause, session, excludeActorId);
    const cActorId = cActorIds[0] ?? (isMultiClause ? undefined : globalActorId);
    const cActorObj = cActorId
      ? session?.actors.find((a) => a.id === cActorId)
      : undefined;
    const cLocId = findMentionedLocationId(clause, session);
    const cLocObj: LocationDef | undefined = cLocId
      ? session?.locations.find((l) => l.id === cLocId)
      : isMultiClause
        ? lastBoundLoc
        : globalLocObj;
    if (cLocId && cLocObj) {
      lastBoundLoc = cLocObj;
    }
    const cTone = detectInterrogationTone(clause);

    // Explicit physical movement clause (exclude escorting another NPC like "ویکتور را ببرید..." or "راه ورود")
    const isEscortClause = /ببر(?:ید|ش|مش)?/.test(cNorm) && cActorIds.length > 0;
    const isExplicitMoveClause =
      !isEscortClause &&
      !/راه ورود|وارد صحنه/.test(cNorm) &&
      (/(?:^|\s)(?:برو|بروم|بریم|برویم|حرکت کن|منتقل شو|وارد شو|جابه جا شو|جابه‌جا شو)(?:\s|$)/.test(
        cNorm
      ) ||
        /به\s+(?:سمت\s+)?(?:اتاق|تالار|بخش|راهرو|انبار|آرشیو|سردخانه|دفتر).*(?:برو|بریم|وارد|حرکت)/.test(
          cNorm
        ));
    const clauseAlsoHasSearch = /جستوجو|جست وجو|جستجو|بازرسی محیط|بررسی صحنه|بگرد|تفتیش محیط/.test(
      cNorm
    );

    if (isExplicitMoveClause && !clauseAlsoHasSearch) {
      const moveTargetLoc = cLocId
        ? session?.locations.find((l) => l.id === cLocId)
        : cLocObj;
      if (moveTargetLoc || cLocId || /اتاق|بخش|سالن|دفتر|تالار/.test(cNorm)) {
        pushUnique({
          kind: 'move',
          title: moveTargetLoc
            ? `حرکت به «${moveTargetLoc.name}»`
            : 'جابه‌جایی به موقعیت هدف',
          rawSnippet: clause,
          category: 'movement',
          categoryLabel: 'جابه‌جایی تاکتیکی',
          targetLocationId: moveTargetLoc?.id,
          targetLocationName: moveTargetLoc?.name,
          requiresMultiTurn: false,
          etaTurns: 1,
          stepIntent: 'MOVE',
          sequenceIndex: cIdx,
        });
      }
    }

    // Explicit stealth clause (not merely passive "بدون دستکاری")
    if (
      /مخفیانه|دزدکی|بی سر و صدا|بی سروصدا|نفوذ مخفی/.test(cNorm) &&
      !/دستکاری نکنید|بدون اینکه.*دستکاری/.test(cNorm)
    ) {
      pushUnique({
        kind: 'stealth_act',
        title: cLocObj ? `اقدام مخفیانه در «${cLocObj.name}»` : 'اقدام مخفیانه',
        rawSnippet: clause,
        category: 'stealth_ops',
        categoryLabel: 'عملیات مخفیانه',
        targetLocationId: cLocObj?.id,
        targetLocationName: cLocObj?.name,
        targetActorId: cActorObj?.id,
        targetActorName: cActorObj?.name,
        requiresMultiTurn: false,
        etaTurns: 1,
        stepIntent: 'STEALTH_ACT',
        sequenceIndex: cIdx,
      });
    }

    // Explicit manpower/resource allocation clause
    if (
      /(?:تخصیص|اعزام|بسیج|بفرست)\s*.*(?:نفر|نیرو|مامور|مأمور|تیم)/.test(cNorm) ||
      /(?:نفر|نیرو|مامور|مأمور)\s*(?:بفرست|اعزام|تخصیص)/.test(cNorm)
    ) {
      const normalizedDigits = clause.replace(/[۰-۹]/g, (d) =>
        String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
      );
      const numMatch = normalizedDigits.match(/(\d+)/);
      const reqManpower = numMatch ? Math.max(1, Number(numMatch[1])) : undefined;
      pushUnique({
        kind: 'allocate_crew',
        title: reqManpower
          ? `اعزام و تخصیص ${reqManpower} نیروی عملیاتی`
          : 'تخصیص و اعزام نیروی عملیاتی',
        rawSnippet: clause,
        category: 'logistics_staff',
        categoryLabel: 'تخصیص نیرو و تدارکات',
        targetLocationId: cLocObj?.id,
        targetLocationName: cLocObj?.name,
        requestedManpower: reqManpower,
        requiresMultiTurn: true,
        etaTurns: 2,
        stepIntent: 'ALLOCATE_RESOURCE',
        sequenceIndex: cIdx,
      });
    }

    // Rest / recover clause
    if (/استراحت کن|تجدید قوا|ریکاوری|نفس تازه/.test(cNorm)) {
      pushUnique({
        kind: 'rest_recover',
        title: 'استراحت کوتاه و بازیابی تمرکز',
        rawSnippet: clause,
        category: 'recovery',
        categoryLabel: 'استراحت و بازیابی',
        requiresMultiTurn: false,
        etaTurns: 1,
        stepIntent: 'REST_RECOVER',
        sequenceIndex: cIdx,
      });
    }

    // Share knowledge clause
    if (/اشتراک بگذار|به اشتراک|اطلاعات را بفرست|اطلاعات را منتقل کن/.test(cNorm)) {
      pushUnique({
        kind: 'share_knowledge',
        title: cActorObj ? `انتقال اطلاعات به ${cActorObj.name}` : 'اشتراک‌گذاری اطلاعات',
        rawSnippet: clause,
        category: 'intel_sharing',
        categoryLabel: 'انتقال و اشتراک‌گذاری سند',
        targetActorId: cActorObj?.id,
        targetActorName: cActorObj?.name,
        requiresMultiTurn: false,
        etaTurns: 1,
        stepIntent: 'SHARE_KNOWLEDGE',
        sequenceIndex: cIdx,
      });
    }

    // Request approval clause
    if (/درخواست مجوز|اخذ مجوز|مجوز رسمی بگیر|تاییدیه رسمی/.test(cNorm)) {
      pushUnique({
        kind: 'request_approval',
        title: 'درخواست مجوز و هماهنگی رسمی',
        rawSnippet: clause,
        category: 'clearance_permit',
        categoryLabel: 'اخذ مجوز و هماهنگی',
        targetLocationId: cLocObj?.id,
        targetLocationName: cLocObj?.name,
        requiresMultiTurn: false,
        etaTurns: 1,
        stepIntent: 'REQUEST_APPROVAL',
        sequenceIndex: cIdx,
      });
    }

    // Create task clause
    if (/ماموریت جدید|مأموریت جدید|ساخت ماموریت|تسک جدید/.test(cNorm)) {
      pushUnique({
        kind: 'create_task',
        title: `ایجاد مأموریت: ${clause.slice(0, 36)}`,
        rawSnippet: clause,
        category: 'planning_task',
        categoryLabel: 'برنامه‌ریزی مأموریت',
        requiresMultiTurn: false,
        etaTurns: 1,
        stepIntent: 'CREATE_TASK',
        sequenceIndex: cIdx,
      });
    }

    // Scene search clause
    if (clauseAlsoHasSearch) {
      const targetLoc =
        cLocObj ??
        (session
          ? session.locations.find(
              (l) => l.id === session.actors.find((a) => a.id === session.activeActorId)?.locationId
            )
          : undefined);
      pushUnique({
        kind: 'scene_search',
        title: `جست‌وجوی میدانی ${targetLoc ? `«${targetLoc.name}»` : 'صحنه'}`,
        rawSnippet: isMultiClause ? clause : 'بازرسی اولیه و کشف سرنخ‌های محیطی',
        category: 'investigation_scene',
        categoryLabel: 'بررسی میدانی صحنه',
        targetLocationId: targetLoc?.id,
        targetLocationName: targetLoc?.name,
        requiresMultiTurn: true,
        etaTurns: 2,
        stepIntent: 'INVESTIGATE',
        sequenceIndex: cIdx,
      });
    }

    // Camera map check
    const asksCameraCoverage =
      /نقشه پوشش|نقشه دوربین|چه دوربین|کدوم مناطق|کدام مناطق|پوشش نظارت|مناطق ساختمان|پایش ساختمان|علت قطع|چطوری دوربین|خاموش شده|با دوربین.{0,12}چک|دوربین.{0,10}خاموش/.test(
        cNorm
      );
    if (asksCameraCoverage) {
      const serverLoc = session?.locations.find((l) =>
        /دوربین|لاگ|سرور|امنیت/.test(normalizePersian(l.name))
      );
      pushUnique({
        kind: 'camera_map',
        title: 'بررسی نقشه پوشش دوربین‌ها و نقاط کور',
        rawSnippet: 'استخراج فهرست مناطق دارای نظارت یا نقطه کور ساختمان',
        category: 'investigation_forensic',
        categoryLabel: 'تحلیل فنی و آزمایشگاهی',
        targetLocationId: serverLoc?.id ?? cLocObj?.id,
        targetLocationName: serverLoc?.name ?? cLocObj?.name,
        requiresMultiTurn: false,
        etaTurns: 1,
        stepIntent: 'INVESTIGATE',
        sequenceIndex: cIdx,
      });
    }

    // Keyholders check
    const asksExitTimesOnly =
      /ساعت خروج/.test(cNorm) && !/چند نفر|فهرست|لیست|بگین بیان/.test(cNorm);
    if (
      !asksExitTimesOnly &&
      /کلیددار|دارندگان کلید|دسترسی گاوصندوق|چند نفر.*کلید|کی کلید|افرادی که کلید|تمام افرادی که کلید/.test(
        cNorm
      )
    ) {
      pushUnique({
        kind: 'keyholders',
        title: 'فهرست و تعداد دارندگان کلید گاوصندوق',
        rawSnippet: 'بررسی افراد دارای کلید مجاز و وضعیت حضور هرکدام',
        category: 'investigation_forensic',
        categoryLabel: 'تحلیل فنی و آزمایشگاهی',
        targetLocationId: cLocObj?.id,
        targetLocationName: cLocObj?.name,
        requiresMultiTurn: false,
        etaTurns: 1,
        stepIntent: 'INVESTIGATE',
        sequenceIndex: cIdx,
      });
    }

    // Alibi timeline
    if (
      /ساعت خروج|کجا بودن|۲۳ تا ۲۴|23 تا 24|اضافه کار|برنگشتن|الیبای|آلیبای|مدیر بالا دست|بالادست|تسکی که ادعا/.test(
        cNorm
      )
    ) {
      pushUnique({
        kind: 'alibi_timeline',
        title: 'راستی‌آزمایی ساعت خروج، حضور ۲۳–۲۴ و اضافه‌کاری',
        rawSnippet: 'بررسی زمان خروج دارندگان کلید، شاهدها و استعلام اضافه‌کاری از مدیر ارشد',
        category: 'investigation_forensic',
        categoryLabel: 'تحلیل فنی و آزمایشگاهی',
        requiresMultiTurn: false,
        etaTurns: 1,
        stepIntent: 'INVESTIGATE',
        sequenceIndex: cIdx,
      });
    }

    // Lock / fingerprint forensics
    if (
      /قفل گاوصندوق|متخصص.*قفل|انگشت نگاری|دستگیره|به صورت عادی.*باز|عادی باز شده|اثر انگشت/.test(
        cNorm
      )
    ) {
      pushUnique({
        kind: 'forensic_lock_fingerprint',
        title: 'بررسی تخصصی قفل گاوصندوق و انگشت‌نگاری اتاق',
        rawSnippet: 'ارزیابی سلامت قفل و برداشت آثار انگشت پیش از دستکاری',
        category: 'investigation_forensic',
        categoryLabel: 'تحلیل فنی و آزمایشگاهی',
        requiresMultiTurn: false,
        etaTurns: 1,
        stepIntent: 'INVESTIGATE',
        sequenceIndex: cIdx,
      });
    }

    // Windows / ducts
    if (/پنجره|کانال هوا|کانال تهویه|راه ورود|مسیر دیگه|مسیر دیگر|عبور انسانی/.test(cNorm)) {
      pushUnique({
        kind: 'entry_routes_ducts',
        title: 'بررسی راه‌های ورودی جایگزین، پنجره و کانال‌های هوا',
        rawSnippet: 'سنجش امکان ورود از مسیر غیر از در اصلی گاوصندوق',
        category: 'investigation_scene',
        categoryLabel: 'بررسی میدانی صحنه',
        requiresMultiTurn: false,
        etaTurns: 1,
        stepIntent: 'INVESTIGATE',
        sequenceIndex: cIdx,
      });
    }

    // Document & motive
    if (/مدارک درباره چی|درباره چی بوده|محتوای مدارک|انگیزه|علتی میتونسته|علتی داشته|چرا.*برداشته/.test(cNorm)) {
      pushUnique({
        kind: 'document_motive',
        title: 'بررسی ماهیت مدارک مفقودی و انگیزه‌های احتمالی',
        rawSnippet: 'تحلیل موضوع صفحات قرارداد بندر و انگیزه‌های محتمل افراد گروه',
        category: 'team_briefing',
        categoryLabel: 'گزارش داخلی تیم',
        requiresMultiTurn: false,
        etaTurns: 1,
        stepIntent: 'INVESTIGATE',
        sequenceIndex: cIdx,
      });
    }

    // Psychological / environmental pressure
    if (
      /اتاق.*سرد|سرد کنید|گرمایشی|خاموش کنید|فشار روانی|لیوان اب|لیوان آب|در رو روش ببندید|ببرید.*تنها/.test(
        cNorm
      )
    ) {
      const firstTarget = cActorObj ?? (isMultiClause ? undefined : globalActorObj);
      pushUnique({
        kind: 'psych_pressure',
        title: firstTarget
          ? `اعمال فشار محیطی و روانی بر ${firstTarget.name}`
          : 'اعمال فشار محیطی در اتاق بازجویی',
        rawSnippet: clause,
        category: 'interrogation',
        categoryLabel: 'بازجویی و مذاکره',
        targetActorId: firstTarget?.id,
        targetActorName: firstTarget?.name,
        requiresMultiTurn: false,
        etaTurns: 1,
        clauseTone: 'pressuring',
        stepIntent: 'NEGOTIATE',
        sequenceIndex: cIdx,
      });
    }

    // Summon or escort-actor request in this clause (e.g., "ویکتور مرسر رو ببرید..." or "مایا لین رو بیارید")
    const isEscortActorClause = /ببر(?:ید|ش|مش)?/.test(cNorm) && cActorIds.length > 0;
    if (isSummonRequest(clause) || isEscortActorClause) {
      const summonTargets = cActorIds.length > 0 ? cActorIds : !isMultiClause ? allActorIdsGlobal : [];
      if (summonTargets.length >= 2) {
        for (const aid of summonTargets) {
          const aObj = session?.actors.find((a) => a.id === aid);
          if (!aObj) continue;
          pushUnique({
            kind: 'summon_actor',
            title: `انتقال / احضار ${aObj.name}`,
            rawSnippet: `آماده‌سازی ${aObj.name} در محل تعیین‌شده برای بررسی`,
            category: 'summon_order',
            categoryLabel: 'احضار و هماهنگی',
            targetActorId: aObj.id,
            targetActorName: aObj.name,
            requiresMultiTurn: false,
            etaTurns: 1,
            stepIntent: 'SUMMON_ACTOR',
            sequenceIndex: cIdx,
          });
        }
      } else {
        const sTarget =
          summonTargets.length === 1
            ? session?.actors.find((a) => a.id === summonTargets[0])
            : isMultiClause
              ? undefined
              : globalActorObj;
        pushUnique({
          kind: 'summon_actor',
          title: sTarget
            ? `احضار ${sTarget.name} برای پرس‌وجو`
            : 'احضار افراد مرتبط و دارندگان کلید',
          rawSnippet: sTarget
            ? `فراخوان ${sTarget.name} به اتاق تحقیق`
            : 'فراخوان افراد فهرست‌شده برای حضور و پاسخ‌گویی',
          category: 'summon_order',
          categoryLabel: 'احضار و هماهنگی',
          targetActorId: sTarget?.id,
          targetActorName: sTarget?.name,
          requiresMultiTurn: false,
          etaTurns: 1,
          stepIntent: 'SUMMON_ACTOR',
          sequenceIndex: cIdx,
        });
      }
    }

    // Last seen witness
    if (
      /اخرین کسی|آخرین کسی|اخرین بار|آخرین بار|به طور کامل دیده|بگو.*کی مدارک|تاییدش کن/.test(
        cNorm
      )
    ) {
      pushUnique({
        kind: 'last_seen_witness',
        title: 'بررسی آخرین مشاهده مدارک و وضعیت شاهد',
        rawSnippet: 'تعیین آخرین فرد مشاهده‌کننده اسناد و وجود یا نبود شاهد',
        category: 'investigation_forensic',
        categoryLabel: 'تحلیل فنی و آزمایشگاهی',
        requiresMultiTurn: false,
        etaTurns: 1,
        stepIntent: 'INVESTIGATE',
        sequenceIndex: cIdx,
      });
    }

    // Psychologist eval
    if (/روانشناس|روانکاو|نشانه دروغ|زبان بدن/.test(cNorm)) {
      const pTarget = cActorObj ?? (isMultiClause ? undefined : globalActorObj);
      pushUnique({
        kind: 'psychologist_eval',
        title: pTarget
          ? `ارزیابی روانشناسی و نشانه‌های استرس ${pTarget.name}`
          : 'به‌کارگیری روانشناس برای تحلیل رفتاری',
        rawSnippet: 'خواندن سطح استرس، حالت دفاعی و تناقض‌های گفتاری',
        category: 'interrogation',
        categoryLabel: 'بازجویی و مذاکره',
        targetActorId: pTarget?.id,
        targetActorName: pTarget?.name,
        requiresMultiTurn: false,
        etaTurns: 1,
        clauseTone: 'psychologist',
        stepIntent: 'NEGOTIATE',
        sequenceIndex: cIdx,
      });
    }

    // Per-clause interrogation / dialogue (supports both friendly dialogue & confronting/accusing!)
    const wantsDialogueClause =
      /بازجویی جداگانه|جداگانه بازجویی|بازجویی از|صحبت کنیم|صحبت با|صحبت کن|حرف بزن|گفتگو با|گفتگو کن|مذاکره با|مذاکره کن|پرس وجو|پرسوجو|پرسیده بشه|نظرش چیه|ازش میپرسم|چه چیزایی میدونی|احساس امنیت|میخوام بدونم.*میدونی|متهم و تهدید|تهدیدش کن|تهدید کن|بازخواست کن|بپرس/.test(
        cNorm
      ) ||
      isDirectDialogueRequest(clause) ||
      (cActorIds.length > 0 && /متهم کن|سرزنش کن|با .+ برخورد/.test(cNorm));

    if (wantsDialogueClause) {
      const clauseDialogueActors =
        cActorIds.length > 0 ? cActorIds : !isMultiClause ? allActorIdsGlobal : [];
      if (clauseDialogueActors.length > 0) {
        for (const aid of clauseDialogueActors) {
          const aObj = session?.actors.find((a) => a.id === aid);
          if (!aObj) continue;
          const firstNameNorm = normalizePersian(aObj.name.split(' ')[0]);
          const isPressuredInSameTurn = subTasks.some(
            (s) => s.kind === 'psych_pressure' && s.targetActorId === aObj.id
          );
          const explicitlyQuestioned = new RegExp(
            `${firstNameNorm}.{0,35}(میدونی|نظرش|بپرس|صحبت|گفتگو|حرف|متهم|تهدید)`
          ).test(cNorm);
          const isOnlyBeingIsolated =
            (isPressuredInSameTurn && !explicitlyQuestioned) ||
            (clauseDialogueActors.length >= 2 &&
              /اتاق.{0,12}(سرد|دوربین|ببندید)/.test(cNorm) &&
              new RegExp(
                `(اتاق|گرمایش|فشار).{0,25}${firstNameNorm}|${firstNameNorm}.{0,25}(سرد|تنها باشه|در رو روش)`
              ).test(cNorm) &&
              !explicitlyQuestioned);
          if (isOnlyBeingIsolated) continue;

          pushUnique({
            kind: 'interrogate',
            title: `بازجویی و گفت‌وگو با ${aObj.name}`,
            rawSnippet: isMultiClause ? clause : `دریافت نظر، مشاهدات و پاسخ ${aObj.name}`,
            category: 'interrogation',
            categoryLabel: 'بازجویی و مذاکره',
            targetActorId: aObj.id,
            targetActorName: aObj.name,
            requiresMultiTurn: false,
            etaTurns: 1,
            clauseTone: cTone,
            stepIntent: 'NEGOTIATE',
            sequenceIndex: cIdx,
          });
        }
      } else if (!isSummonRequest(clause)) {
        pushUnique({
          kind: 'interrogate',
          title: 'بازجویی و گفت‌وگو با افراد حاضر',
          rawSnippet: clause.slice(0, 72),
          category: 'interrogation',
          categoryLabel: 'بازجویی و مذاکره',
          requiresMultiTurn: false,
          etaTurns: 1,
          clauseTone: cTone,
          stepIntent: 'NEGOTIATE',
          sequenceIndex: cIdx,
        });
      }
    }

    // Profile lookup
    if (isProfileLookupRequest(clause) && (cActorObj ?? globalActorObj)) {
      const pActor = cActorObj ?? globalActorObj!;
      pushUnique({
        kind: 'profile_lookup',
        title: `گردآوری پرونده و سوابق ${pActor.name}`,
        rawSnippet: `استخراج تمام اطلاعات شناخته‌شده درباره ${pActor.name}`,
        category: 'team_briefing',
        categoryLabel: 'گزارش داخلی تیم',
        targetActorId: pActor.id,
        targetActorName: pActor.name,
        requiresMultiTurn: false,
        etaTurns: 1,
        stepIntent: 'TEAM_BRIEF',
        sequenceIndex: cIdx,
      });
    }

    // Team brief
    if (isTeamBriefRequest(clause)) {
      pushUnique({
        kind: 'team_brief',
        title: 'گزارش خلاصه وضعیت پرونده تا این لحظه',
        rawSnippet: 'مرور شواهد کشف‌شده، عملیات در جریان و گام‌های باز',
        category: 'team_briefing',
        categoryLabel: 'گزارش داخلی تیم',
        requiresMultiTurn: false,
        etaTurns: 1,
        stepIntent: 'TEAM_BRIEF',
        sequenceIndex: cIdx,
      });
    }
  }

  // Global cross-clause safety catches for affirmative multi-clause phrasing ONLY
  if (
    !subTasks.some((s) => s.kind === 'keyholders') &&
    /کلیددار|دارندگان کلید|دسترسی گاوصندوق|چند نفر.*کلید|کی کلید|افرادی که کلید|تمام افرادی که کلید/.test(
      affirmativeJoinedNorm
    ) &&
    !(/ساعت خروج/.test(affirmativeJoinedNorm) && !/چند نفر|فهرست|لیست|بگین بیان/.test(affirmativeJoinedNorm))
  ) {
    pushUnique({
      kind: 'keyholders',
      title: 'فهرست و تعداد دارندگان کلید گاوصندوق',
      rawSnippet: 'بررسی افراد دارای کلید مجاز و وضعیت حضور هرکدام',
      category: 'investigation_forensic',
      categoryLabel: 'تحلیل فنی و آزمایشگاهی',
      targetLocationId: globalLocObj?.id,
      targetLocationName: globalLocObj?.name,
      requiresMultiTurn: false,
      etaTurns: 1,
      stepIntent: 'INVESTIGATE',
      sequenceIndex: subTasks.length,
    });
  }

  if (subTasks.length === 0) {
    return [];
  }

  return subTasks.sort((a, b) => (a.sequenceIndex ?? 999) - (b.sequenceIndex ?? 999));
}

/**
 * Prevents blind AI parser overrides from hijacking unambiguous Persian intents
 * (e.g., Turn 2 profile lookup -> CONSULT_ADVISOR, Turn 3 summon/psychologist -> CONSULT_ADVISOR,
 * Turn 4/5 talking to Maya Lin -> INVESTIGATE, Turn 6 team recap -> SHARE_KNOWLEDGE).
 */
export function reconcileParsedIntent(
  raw: string,
  localParsed: ParsedActionIntent,
  aiParsed?: ParsedActionIntent,
  session?: GameSession,
  actorId?: string
): ParsedActionIntent {
  const localActor = localParsed.targetActorId ?? findMentionedActorId(raw, session, actorId);
  const localLoc = localParsed.targetLocationId ?? findMentionedLocationId(raw, session);
  const subTasks = decomposeCompoundCommand(raw, session, actorId);

  // Strong deterministic overrides for known failure modes in Persian phrasing
  if (isTeamBriefRequest(raw)) {
    return {
      intent: 'TEAM_BRIEF',
      targetActorId: localActor ?? aiParsed?.targetActorId,
      targetLocationId: localLoc ?? aiParsed?.targetLocationId,
      visibilityHint: 'TEAM_ONLY',
      confidence: 0.94,
      source: 'rule_engine',
      reasoning: 'درخواست خلاصه وضعیت و گزارش داخلی تیم تشخیص داده شد.',
    };
  }

  // Specialized registry/forensic/timeline sub-tasks always route to INVESTIGATE even when alone (e.g. Turn 4 "تسکی که ادعا میکنه اضافه کار بوده")
  const hasSpecializedInvestigative = subTasks.some(
    (s) =>
      s.kind === 'camera_map' ||
      s.kind === 'keyholders' ||
      s.kind === 'last_seen_witness' ||
      s.kind === 'alibi_timeline' ||
      s.kind === 'forensic_lock_fingerprint' ||
      s.kind === 'entry_routes_ducts' ||
      s.kind === 'document_motive' ||
      s.kind === 'psych_pressure'
  );
  const hasSceneCore = subTasks.some((s) => s.kind === 'scene_search');
  const distinctSubTaskActors = new Set(
    subTasks.map((s) => s.targetActorId).filter((id): id is string => Boolean(id))
  );

  // Route to INVESTIGATE for any specialized sub-task, compound scene+parts, or multi-actor compound turns (e.g. Turn 5: Victor + Maya)
  // while keeping single-actor summon+psychologist+interrogate as SUMMON_ACTOR!
  if (
    hasSpecializedInvestigative ||
    (subTasks.length >= 2 && hasSceneCore) ||
    (distinctSubTaskActors.size >= 2 &&
      subTasks.some((s) => s.kind === 'interrogate' || s.kind === 'summon_actor'))
  ) {
    return {
      intent: 'INVESTIGATE',
      targetActorId: localActor ?? aiParsed?.targetActorId,
      targetLocationId: localLoc ?? aiParsed?.targetLocationId,
      requestedManpower: localParsed.requestedManpower ?? aiParsed?.requestedManpower,
      visibilityHint: localParsed.visibilityHint ?? aiParsed?.visibilityHint ?? 'TEAM_ONLY',
      confidence: 0.94,
      source: 'rule_engine',
      reasoning: `فرمان ${subTasks.length > 1 ? `چندبخشی با ${subTasks.length} زیرمأموریت شماره‌گذاری‌شده` : 'تحقیقاتی تخصصی'} تفکیک شد.`,
    };
  }

  if (isSummonRequest(raw) && !isDirectDialogueRequest(raw)) {
    return {
      intent: 'SUMMON_ACTOR',
      targetActorId: localActor ?? aiParsed?.targetActorId,
      targetLocationId: localLoc ?? aiParsed?.targetLocationId,
      visibilityHint: 'TEAM_ONLY',
      confidence: 0.92,
      source: 'rule_engine',
      reasoning: 'درخواست احضار یا فراخوان شخصیت تشخیص داده شد.',
    };
  }

  if (isSummonRequest(raw) && isDirectDialogueRequest(raw)) {
    return {
      intent: 'SUMMON_ACTOR',
      targetActorId: localActor ?? aiParsed?.targetActorId,
      targetLocationId: localLoc ?? aiParsed?.targetLocationId,
      visibilityHint: 'TEAM_ONLY',
      confidence: 0.91,
      source: 'rule_engine',
      reasoning: 'احضار همراه با بازجویی/ارزیابی روانشناس تشخیص داده شد.',
    };
  }

  if (isProfileLookupRequest(raw) && (aiParsed?.targetActorId || localActor)) {
    const validAiActor =
      aiParsed?.targetActorId && session?.actors.some((a) => a.id === aiParsed.targetActorId)
        ? aiParsed.targetActorId
        : undefined;
    return {
      intent: 'TEAM_BRIEF',
      targetActorId: validAiActor ?? localActor,
      targetLocationId: localLoc ?? aiParsed?.targetLocationId,
      visibilityHint: 'TEAM_ONLY',
      confidence: 0.9,
      source: validAiActor ? (aiParsed?.source ?? 'ai_parser') : 'rule_engine',
      reasoning: 'درخواست دریافت اطلاعات و سوابق یک شخصیت تشخیص داده شد.',
    };
  }

  const normForSpec = normalizePersian(raw);
  const requestsNewSpecialist =
    /روانشناس|روانکاو|قفل ساز|کلیدساز|متخصص قفل|متخصص لاگ|لاگ دیجیتال|هکر|حسابرس|متخصص مالی|مشاور حقوقی|وکیل|سم شناس|پزشکی قانونی|ساقی|بارمن|مخبر|خبرچین/.test(
      normForSpec
    ) && !/احضار|بگین بیان|بگو بیاد/.test(normForSpec);
  if (requestsNewSpecialist) {
    return {
      intent: 'CUSTOM',
      targetActorId: localActor ?? aiParsed?.targetActorId,
      targetLocationId: localLoc ?? aiParsed?.targetLocationId,
      visibilityHint: localParsed.visibilityHint ?? aiParsed?.visibilityHint ?? 'TEAM_ONLY',
      confidence: 0.92,
      source: 'rule_engine',
      reasoning: 'درخواست دعوت یا به‌کارگیری متخصص/منبع جدید تشخیص داده شد.',
    };
  }

  if (isDirectDialogueRequest(raw) && (localActor || /بازجویی|روانشناس|صحبت|گفتگو|حرف/.test(normalizePersian(raw)))) {
    return {
      intent: 'NEGOTIATE',
      targetActorId: localActor ?? aiParsed?.targetActorId,
      targetLocationId: localLoc ?? aiParsed?.targetLocationId,
      visibilityHint: localParsed.visibilityHint ?? aiParsed?.visibilityHint ?? 'TEAM_ONLY',
      confidence: 0.9,
      source: 'rule_engine',
      reasoning: 'درخواست گفت‌وگو یا بازجویی مستقیم از شخصیت تشخیص داده شد.',
    };
  }

  if (!aiParsed) {
    return {
      ...localParsed,
      targetActorId: localActor,
      targetLocationId: localLoc,
    };
  }

  // Prevent AI from misrouting non-advisor commands into CONSULT_ADVISOR or SHARE_KNOWLEDGE
  const explicitlyAdvisor = /مشاور|مشورت|راهنما|advisor/.test(normalizePersian(raw));
  const explicitlyShare = /اشتراک|بفرست برای|منتقل کن به|لو بده/.test(normalizePersian(raw));
  if (
    (aiParsed.intent === 'CONSULT_ADVISOR' && !explicitlyAdvisor) ||
    (aiParsed.intent === 'SHARE_KNOWLEDGE' && !explicitlyShare)
  ) {
    return {
      ...localParsed,
      targetActorId: localActor ?? aiParsed.targetActorId,
      targetLocationId: localLoc ?? aiParsed.targetLocationId,
      source: 'rule_engine',
      reasoning: 'مفسر داخلی از ارجاع اشتباه به مشاور یا انتقال اطلاعات جلوگیری کرد.',
    };
  }

  const normRaw = normalizePersian(raw);
  if (
    localParsed.intent === 'CUSTOM' &&
    hasAnyStandalonePersianToken(normRaw, [
      'مست',
      'مستش',
      'مستی',
      'مشروب',
      'الکل',
      'نوشیدنی',
      'کافه',
      'بار',
      'شراب',
      'رشوه',
      'تطمیع',
      'پافشاری',
    ])
  ) {
    return {
      ...localParsed,
      targetActorId: localActor ?? aiParsed.targetActorId,
      targetLocationId: localLoc ?? aiParsed.targetLocationId,
      source: 'rule_engine',
      reasoning: 'فرمان اهرم اجتماعی یا پافشاری مستقیماً به موتور علّی سپرده شد.',
    };
  }

  // Use AI parser when local is ambiguous/CUSTOM or agrees with valid confidence
  const chosenIntent: ActionIntent =
    localParsed.intent === 'CUSTOM' || aiParsed.intent === localParsed.intent
      ? aiParsed.intent
      : localParsed.confidence >= 0.78 && aiParsed.confidence < 0.85
        ? localParsed.intent
        : aiParsed.intent;

  return {
    intent: chosenIntent,
    targetActorId: localActor ?? aiParsed.targetActorId,
    targetLocationId: localLoc ?? aiParsed.targetLocationId,
    requestedManpower: localParsed.requestedManpower ?? aiParsed.requestedManpower,
    visibilityHint: localParsed.visibilityHint ?? aiParsed.visibilityHint,
    confidence: Math.max(localParsed.confidence, aiParsed.confidence),
    source: aiParsed.source,
    reasoning: aiParsed.reasoning,
  };
}

/**
 * Extracts secret/un-unlocked keywords that AI narration MUST NOT mention before discovery.
 */
export function buildForbiddenSpoilerTerms(
  session: GameSession,
  factionId: string,
  actorId: string
): string[] {
  return extractSessionForbiddenSpoilers(session, factionId, actorId);
}

/**
 * Validates AI-generated narration against Phase B Consistency Critic rules
 * (locked spoilers, unproven culprits, historical era, hidden actors, wrong rooms).
 */
export function sanitizeAiNarration(
  aiText: string,
  session: GameSession,
  actorId: string,
  factionId: string,
  engineFallback: string
): { text: string; sanitized: boolean; reason?: string } {
  const audit = auditNarrationWithCritic(
    aiText,
    session,
    actorId,
    factionId,
    engineFallback
  );
  if (!audit.ok) {
    return {
      text: audit.sanitizedText,
      sanitized: true,
      reason: audit.violations.map((v) => v.message).join(' · '),
    };
  }
  return {
    text: audit.sanitizedText,
    sanitized: audit.violations.length > 0,
    reason:
      audit.violations.length > 0
        ? audit.violations.map((v) => v.message).join(' · ')
        : undefined,
  };
}
