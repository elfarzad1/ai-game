import {
  decomposeCompoundCommand,
  detectInterrogationTone,
  findAllMentionedActorIds,
  isDirectDialogueRequest,
  normalizePersian,
} from './commandDecomposer';
import {
  extractProhibitions,
  hasAnyStandalonePersianToken,
  isAuditOrMetaQuestionClause,
  isBareListMarker,
  isClassificationOrStatusLabel,
  isDialogueOnlyCommand,
  isNegatedCommandClause,
  isOutputSpecOrMetaClause,
  splitCommandIntoClauses,
} from './constraintGate.js';
import { extractNumberToken } from './processEngine';
import type {
  ActionIntent,
  ActionStepType,
  ClassifiedClause,
  ClauseCategory,
  CommandEnvelope,
  CommandExecutionMode,
  ExtractedProhibition,
  GameSession,
  LeverageChannel,
  ParentActionPlan,
  PlannedActionStep,
  ProhibitionType,
  StructuredActionPlan,
  SubTaskKind,
} from './types';

function mapSubTaskKindToStepType(kind: SubTaskKind): ActionStepType {
  switch (kind) {
    case 'scene_search':
    case 'entry_routes_ducts':
    case 'stealth_act':
      return 'scene_search';
    case 'camera_map':
    case 'keyholders':
    case 'last_seen_witness':
    case 'alibi_timeline':
    case 'forensic_lock_fingerprint':
    case 'evidence_check':
      return 'forensic_check';
    case 'psych_pressure':
      return 'pressure_tactic';
    case 'summon_actor':
    case 'move':
      return 'summon_move';
    case 'interrogate':
      return 'interrogate_question';
    case 'psychologist_eval':
      return 'recruit_specialist';
    case 'allocate_crew':
    case 'share_knowledge':
    case 'request_approval':
    case 'accuse':
    case 'create_task':
    case 'sabotage':
    case 'rest_recover':
    case 'document_motive':
    case 'profile_lookup':
    case 'team_brief':
    default:
      return 'intel_synthesis';
  }
}

export function inferLeverageChannelFromText(norm: string): LeverageChannel | undefined {
  if (!norm || isNegatedCommandClause(norm)) return undefined;
  if (
    hasAnyStandalonePersianToken(norm, [
      'مست',
      'مستش',
      'مستی',
      'سیاه مست',
      'مشروب',
      'الکل',
      'نوشیدنی',
      'کافه',
      'بار',
      'شراب',
    ])
  ) {
    return 'social_intoxication';
  }
  if (
    /اتاق.*سرد|گرمایش|فشار روانی|تنها باشه|خاموش کنید/.test(norm) ||
    hasAnyStandalonePersianToken(norm, ['انزوا', 'سکوت'])
  ) {
    return 'psychological_pressure';
  }
  if (
    hasAnyStandalonePersianToken(norm, [
      'تهدید',
      'بازداشت',
      'دستگیر',
      'دستگیری',
      'افشا',
      'افشای',
      'محاکمه',
      'رسانه',
      'اخراج',
    ])
  ) {
    return 'intimidation_threat';
  }
  if (
    hasAnyStandalonePersianToken(norm, [
      'امنیت',
      'ارام',
      'آرام',
      'دوستانه',
      'حمایت',
      'نترس',
      'محافظت',
    ]) ||
    /قول میدم|قول می دهم|به ارامی|به آرامی/.test(norm)
  ) {
    return 'empathy_safety';
  }
  if (
    hasAnyStandalonePersianToken(norm, [
      'رشوه',
      'پول',
      'پاداش',
      'معامله',
      'امتیاز',
      'بخشش',
    ])
  ) {
    return 'bribery_incentive';
  }
  if (
    hasAnyStandalonePersianToken(norm, ['باهوش', 'تحسین', 'غرور', 'نابغه', 'ستایش']) ||
    /خودت بهتری/.test(norm)
  ) {
    return 'flattery_ego';
  }
  if (
    hasAnyStandalonePersianToken(norm, ['بلوف', 'وانمود']) ||
    /الکی بگو|دروغ بگو/.test(norm)
  ) {
    return 'bluff_deception';
  }
  if (
    hasAnyStandalonePersianToken(norm, ['مدرک', 'مدارک', 'سند', 'اسناد', 'تناقض', 'شاهد']) ||
    /گزارش فنی/.test(norm)
  ) {
    return 'logical_evidence';
  }
  if (
    hasAnyStandalonePersianToken(norm, ['حکم']) ||
    /دستور رسمی|مدیر کل|مقام بالاتر/.test(norm)
  ) {
    return 'authority_order';
  }
  return undefined;
}

function detectSpecialistRole(norm: string): string | undefined {
  if (/روانشناس|روانکاو|رفتارشناس|پروفایلر/.test(norm)) return 'روانشناس جنایی';
  if (/قفل ساز|متخصص قفل|کلیدساز/.test(norm)) return 'متخصص قفل و امنیت مکانیکی';
  if (/انگشت نگار|ازمایشگاه|آزمایشگاه|جرم شناس|سم شناس|پزشکی قانونی/.test(norm))
    return 'کارشناس پزشکی قانونی و سم‌شناسی';
  if (/هکر|متخصص دوربین|لاگ دیجیتال|ای تی|آی تی|سایبری/.test(norm))
    return 'متخصص لاگ و دوربین‌های دیجیتال';
  if (/حسابرس|متخصص مالی/.test(norm)) return 'حسابرس مالی مستقل';
  if (/وکیل|مشاور حقوقی/.test(norm)) return 'مشاور حقوقی پرونده';
  if (/ساقی|بارمن|مخبر|خبرچین/.test(norm)) return 'ساقی / خبرچین محلی';
  return undefined;
}

function inferIntensity(norm: string): number {
  if (/سیاه مست|شدید|قاطع|تمام توان|اجبار|فوری|سریع|حداکثر|خیلی/.test(norm)) return 85;
  if (/پافشاری|اصرار|دوباره|حتما/.test(norm)) return 75;
  if (/آرام|ملایم|کمی|دوستانه/.test(norm)) return 40;
  return 60;
}

const ACTION_CUE_RE =
  /بررسی|جستجو|جست وجو|بازرسی|بگرد|تفتیش|بپرس|بازجویی|صحبت|گفتگو|گفت وگو|مذاکره|احضار|بیاور|بیار|خبر کن|صدا کن|بفرست|اعزام|ببر|بریم|برویم|حرکت|برو|ببین|تماس|زنگ|چک کن|تحلیل|تطبیق|آزمایش|ازمایش|انگشت نگاری|درخواست|بگیر|تهدید|تطمیع|رشوه|مست|مشروب|الکل|بخوریم|میخواهم|می خواهم|اصرار|پافشاری|فشار|ثبت|گزارش|متهم|دستگیر|بازداشت|استراحت|مراقب|پیدا|استعلام|پروفایل|بسیج|تخصیص/;

const CONTEXT_PREFIX_RE = /^(?:چون|زیرا|با توجه به|در حال حاضر|همانطور که|طبق گزارش|به نظر)(?:\s|$)/;
const IMPERATIVE_VERB_RE = /بده|بفرست|ارسال|ثبت کن|تهیه کن|بگیر|بررسی کن|بازجویی کن|برو|اعزام|بپرس|بگو|بیاور/;

export function classifyPersianClause(clause: string): ClauseCategory {
  const cNorm = normalizePersian(clause);
  if (/بدون\s*سر\s*و\s*صدا|بی\s*سر\s*و\s*صدا|مخفیانه|دزدکی|نباید|بدون اینکه|فقط با|حداکثر|حداقل|زیر \d+|سریع|فوری|با احتیاط|قبل از|تا ساعت|مواظب باش/.test(cNorm) && !ACTION_CUE_RE.test(cNorm)) {
    return 'constraint';
  }
  if (/تا بفهمیم|برای اینکه|هدف این|به امید|شاید معلوم|انتظار میرود|تا مشخص شود|برای کشف حقیقت|جهت اطمینان/.test(cNorm) && !ACTION_CUE_RE.test(cNorm)) {
    return 'expected_outcome';
  }
  if (CONTEXT_PREFIX_RE.test(cNorm) && !IMPERATIVE_VERB_RE.test(cNorm)) {
    return 'context';
  }
  if (ACTION_CUE_RE.test(cNorm)) {
    return 'action';
  }
  if (/چون|زیرا|با توجه به|در حال حاضر|همانطور که|طبق گزارش|به نظر/.test(cNorm)) {
    return 'context';
  }
  return 'context';
}

/**
 * Smart Persian clause splitter:
 * Splits on punctuation/sequential connectors, and ONLY splits on «و» when
 * BOTH sides look like independent clauses/actions (prevents tearing noun phrases apart).
 */
export function splitPersianClauses(raw: string): string[] {
  const protectedParts: string[] = [];
  const masked = raw
    .replace(/«[^»]*»|"[^"]*"/g, (m) => {
      const idx = protectedParts.length;
      protectedParts.push(m);
      return `__QUOTED_${idx}__`;
    })
    // Protect standalone numbered list dots like "۱." / "2." so they don't break into orphan fragments
    .replace(/(^|[\s\n])([0-9۰-۹٠-٩]{1,2})\.(?=\s|$)/g, '$1$2__LISTDOT__');

  const primaryParts = masked
    .replace(/[،؛\n.]/g, '|')
    .replace(/\s+(?:بعد|سپس|آنگاه|انگاه)\s+/g, '|')
    .split('|')
    .map((s) =>
      s
        .replace(/__LISTDOT__/g, '.')
        .replace(/__QUOTED_(\d+)__/g, (_, i) => protectedParts[Number(i)] ?? '')
        .trim()
    )
    .filter((s) => s.length >= 4 && !isBareListMarker(s));

  const result: string[] = [];
  for (const part of primaryParts) {
    const andSegments = part.split(/\s+و\s+/);
    if (andSegments.length <= 1) {
      if (part.length >= 6) result.push(part);
      continue;
    }

    let current = andSegments[0].trim();
    for (let i = 1; i < andSegments.length; i++) {
      const next = andSegments[i].trim();
      if (!next) continue;
      const curNorm = normalizePersian(current);
      const nextNorm = normalizePersian(next);
      const chNext = inferLeverageChannelFromText(nextNorm);
      const hasKnownChannelOrSpecialist =
        Boolean(chNext && (chNext !== 'logical_evidence' || nextNorm.split(/\s+/).length >= 2)) ||
        Boolean(detectSpecialistRole(nextNorm)) ||
        ACTION_CUE_RE.test(nextNorm);
      const bothHaveAction =
        (ACTION_CUE_RE.test(curNorm) || Boolean(inferLeverageChannelFromText(curNorm))) &&
        hasKnownChannelOrSpecialist;
      const bothAreLongClauses =
        current.split(/\s+/).length >= 4 && next.split(/\s+/).length >= 3 && hasKnownChannelOrSpecialist;

      if (bothHaveAction || bothAreLongClauses) {
        if (current.length >= 6) result.push(current);
        current = next;
      } else {
        // Keep noun phrases / modifiers intact (e.g. "بررسی دفتر و مدارک")
        current = `${current} و ${next}`;
      }
    }
    if (current.length >= 6) result.push(current);
  }

  return result;
}

/**
 * Deterministic semantic fallback planner: guarantees multi-clause commands
 * never lose steps, marks leverage channels, persistence flags, and unparsed clauses explicitly.
 */
export function buildRuleBasedActionPlan(
  raw: string,
  session?: GameSession,
  excludeActorId?: string
): StructuredActionPlan {
  const norm = normalizePersian(raw);
  const detectedTone = detectInterrogationTone(raw);
  const subTasks = decomposeCompoundCommand(raw, session, excludeActorId);
  const clauses = splitPersianClauses(raw);
  const isPersistence = /دوباره|پافشاری|اصرار|هنوز قبول|باز هم ازش/.test(norm);

  const steps: PlannedActionStep[] = subTasks.map((st, idx) => {
    const stepNorm = normalizePersian(st.rawSnippet + ' ' + st.title);
    const channel =
      st.kind === 'psych_pressure'
        ? 'psychological_pressure'
        : inferLeverageChannelFromText(stepNorm);
    const specialistRole =
      st.kind === 'psychologist_eval'
        ? 'روانشناس جنایی'
        : detectSpecialistRole(stepNorm);
    return {
      id: `step_${idx + 1}_${st.kind}`,
      order: idx + 1,
      label: st.title,
      rawClause: st.rawSnippet,
      actionType: mapSubTaskKindToStepType(st.kind),
      subTaskKind: st.kind,
      leverageChannel: channel,
      targetActorRefs: st.targetActorId ? [st.targetActorId] : [],
      targetLocationRef: st.targetLocationId,
      intensity: inferIntensity(stepNorm || norm),
      isPersistenceAttempt: isPersistence,
      desiredGoal: st.rawSnippet,
      estimatedTurns: st.etaTurns,
      specialistRole,
      clauseTone: st.clauseTone,
      requestedManpower: st.requestedManpower,
      stepIntent: st.stepIntent,
      sequenceIndex: st.sequenceIndex ?? idx,
    };
  });

  // Pre-collect actor mentions across the whole command so chained clauses inherit target actor refs
  const allCmdActors = findAllMentionedActorIds(raw, session, excludeActorId);
  const hasIntoxClause = clauses.some(
    (c) => inferLeverageChannelFromText(normalizePersian(c)) === 'social_intoxication'
  );

  const parentActionId = `pact_${Math.abs(raw.length * 31 + subTasks.length)}`;
  const classifiedClauses: ClassifiedClause[] = clauses.map((text) => {
    const unquoted = text.replace(/«[^»]*»|"[^"]*"/g, '').trim();
    if (isNegatedCommandClause(unquoted)) return { text, category: 'constraint' };
    if (isOutputSpecOrMetaClause(text)) return { text, category: 'expected_outcome' };
    return { text, category: classifyPersianClause(text) };
  });
  const constraints = classifiedClauses
    .filter((c) => c.category === 'constraint')
    .map((c) => c.text);
  const contexts = classifiedClauses
    .filter((c) => c.category === 'context')
    .map((c) => c.text);
  const expectedResults = classifiedClauses
    .filter((c) => c.category === 'expected_outcome')
    .map((c) => c.text);

  // Check for creative/novel clauses not captured by subTasks (e.g. "ببرمش بیرون مستش کنم")
  const unparsedFragments: string[] = [];
  for (const clauseObj of classifiedClauses) {
    const clause = clauseObj.text;
    if (clauseObj.category !== 'action') {
      // Non-action clauses enrich parentAction metadata instead of generating fake executable steps
      continue;
    }
    const cNorm = normalizePersian(clause);
    const channel = inferLeverageChannelFromText(cNorm);
    const specialist = detectSpecialistRole(cNorm);
    const clauseActors = findAllMentionedActorIds(clause, session, excludeActorId);

    const isPurePersistenceModifier =
      !channel &&
      !specialist &&
      clauseActors.length === 0 &&
      /^(پافشاری|اصرار|دوباره|باز هم|حتما)/.test(cNorm) &&
      cNorm.length <= 28;

    const isPairedSocialOuting =
      hasIntoxClause && !channel && !specialist && /بیرون|بریم|برویم|با هم/.test(cNorm);

    const matchesSubTaskSemantics =
      isPurePersistenceModifier ||
      isPairedSocialOuting ||
      (steps.some((s) => s.subTaskKind === 'scene_search') &&
        /جستوجو|جست وجو|جستجو|بازرسی محیط|بررسی صحنه|بگرد|تفتیش محیط/.test(cNorm)) ||
      (steps.some((s) => s.subTaskKind === 'camera_map') &&
        /دوربین|پوشش نظارت|نقشه/.test(cNorm)) ||
      (steps.some((s) => s.subTaskKind === 'keyholders') &&
        /کلیددار|دارندگان کلید|دسترسی گاوصندوق|افرادی که کلید|چند نفر.*کلید/.test(cNorm)) ||
      (steps.some((s) => s.subTaskKind === 'last_seen_witness') &&
        /اخرین کسی|آخرین کسی|اخرین بار|آخرین بار|شاهد/.test(cNorm));

    const alreadyCovered = channel
      ? steps.some((s) => s.leverageChannel === channel)
      : specialist
        ? steps.some((s) => s.specialistRole === specialist)
        : matchesSubTaskSemantics ||
          steps.some((s) => {
            if (s.subTaskKind === 'general' && !s.leverageChannel && !s.specialistRole) {
              return false;
            }
            const labelTokens = normalizePersian(s.label)
              .split(' ')
              .filter((w) => w.length >= 4);
            const matchCount = labelTokens.filter((w) => cNorm.includes(w)).length;
            return matchCount >= 2;
          });

    if (!alreadyCovered && (channel || specialist || /ببر|تطمیع|معامله|بیرون|تهدید/.test(cNorm))) {
      const nextOrder = steps.length + 1;
      steps.push({
        id: `step_${nextOrder}_novel`,
        order: nextOrder,
        label: clause.slice(0, 68),
        rawClause: clause,
        actionType: specialist
          ? 'recruit_specialist'
          : channel === 'social_intoxication' ||
              channel === 'bribery_incentive' ||
              channel === 'empathy_safety' ||
              channel === 'flattery_ego'
            ? 'social_approach'
            : channel === 'psychological_pressure' ||
                channel === 'intimidation_threat' ||
                channel === 'bluff_deception'
              ? 'pressure_tactic'
              : 'intel_synthesis',
        subTaskKind: specialist
          ? 'psychologist_eval'
          : channel === 'psychological_pressure'
            ? 'psych_pressure'
            : 'general',
        leverageChannel: channel,
        targetActorRefs: clauseActors.length > 0 ? clauseActors : allCmdActors,
        intensity: inferIntensity(cNorm),
        isPersistenceAttempt: isPersistence,
        desiredGoal: clause,
        estimatedTurns: 1,
        specialistRole: specialist,
        clauseType: 'action',
        stepStatus: channel || specialist ? 'READY' : 'UNPARSED',
        parentActionId,
      });
    } else if (
      !alreadyCovered &&
      cNorm.length >= 10 &&
      !isBareListMarker(clause) &&
      !isClassificationOrStatusLabel(clause) &&
      !isAuditOrMetaQuestionClause(clause) &&
      !isOutputSpecOrMetaClause(clause) &&
      (steps.length > 0 || !/بررسی|جستجو|جست وجو|بازرسی|بگرد/.test(cNorm))
    ) {
      unparsedFragments.push(clause);
    }
  }

  for (const s of steps) {
    s.clauseType = s.clauseType ?? 'action';
    s.parentActionId = s.parentActionId ?? parentActionId;
    s.stepStatus =
      s.stepStatus ??
      (s.subTaskKind === 'general' && !s.leverageChannel && !s.specialistRole
        ? 'UNPARSED'
        : 'READY');
  }

  const parsedNum = extractNumberToken(raw, true);
  const reqCrew = parsedNum !== undefined && /نفر|نیرو|مامور|مأمور|تیم/.test(norm) ? parsedNum : undefined;
  const parentAction: ParentActionPlan = {
    id: parentActionId,
    primaryObjective: steps[0]?.label ?? raw.trim().slice(0, 80),
    targetActorIds: allCmdActors,
    targetLocationId: steps.find((s) => s.targetLocationRef)?.targetLocationRef,
    constraints,
    contexts,
    expectedResults,
    resourceRequirements: reqCrew ? { manpower: reqCrew } : {},
    timeConstraints: /فوری|سریع|همین الان/.test(norm) ? { urgency: 'urgent' } : { urgency: 'normal' },
    visibility: /مخفی|فقط خودم|دزدکی/.test(norm)
      ? 'ACTOR_ONLY'
      : /عمومی|علنی/.test(norm)
        ? 'PUBLIC'
        : 'TEAM_ONLY',
    dependencies: [],
    priority: /فوری|بحرانی|سریع/.test(norm) ? 'high' : 'normal',
  };

  return {
    steps,
    source: 'rule_fallback',
    detectedTone,
    unparsedFragments,
    parentAction,
    classifiedClauses,
  };
}

/**
 * Safely merges optional AI-planned atomic steps with deterministic validation
 * so AI never fabricates hidden IDs or drops valid rule steps.
 */
export function mergeAiActionPlanWithFallback(
  raw: string,
  aiPlanRaw: unknown,
  session?: GameSession,
  excludeActorId?: string
): StructuredActionPlan {
  const fallback = buildRuleBasedActionPlan(raw, session, excludeActorId);
  if (!aiPlanRaw || typeof aiPlanRaw !== 'object') return fallback;

  const obj = aiPlanRaw as { steps?: unknown[]; unparsedFragments?: unknown[] };
  const aiUnparsed = Array.isArray(obj.unparsedFragments)
    ? obj.unparsedFragments.filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
    : [];
  if (!Array.isArray(obj.steps) || obj.steps.length === 0) {
    if (aiUnparsed.length > 0) {
      return {
        ...fallback,
        unparsedFragments: Array.from(new Set([...fallback.unparsedFragments, ...aiUnparsed])),
      };
    }
    return fallback;
  }

  const validTypes = new Set<ActionStepType>([
    'social_approach',
    'interrogate_question',
    'pressure_tactic',
    'forensic_check',
    'scene_search',
    'recruit_specialist',
    'summon_move',
    'intel_synthesis',
  ]);
  const validChannels = new Set<LeverageChannel>([
    'psychological_pressure',
    'intimidation_threat',
    'empathy_safety',
    'logical_evidence',
    'bribery_incentive',
    'flattery_ego',
    'social_intoxication',
    'bluff_deception',
    'peer_pressure',
    'authority_order',
  ]);

  const sanitizedAiSteps: PlannedActionStep[] = [];
  for (let i = 0; i < obj.steps.length; i++) {
    const item = obj.steps[i] as Record<string, unknown>;
    if (!item || typeof item !== 'object') continue;
    const label = typeof item.label === 'string' ? item.label.trim().slice(0, 90) : '';
    const rawClause = typeof item.rawClause === 'string' ? item.rawClause.trim().slice(0, 140) : label;
    if (!label) continue;

    const actionType: ActionStepType = validTypes.has(item.actionType as ActionStepType)
      ? (item.actionType as ActionStepType)
      : 'intel_synthesis';
    const textInferredChannel = inferLeverageChannelFromText(normalizePersian(`${rawClause} ${label}`));
    const leverageChannel =
      textInferredChannel ??
      (validChannels.has(item.leverageChannel as LeverageChannel)
        ? (item.leverageChannel as LeverageChannel)
        : undefined);

    const targetActorRefs = Array.isArray(item.targetActorRefs)
      ? item.targetActorRefs.filter((r): r is string => typeof r === 'string' && r.trim().length > 0)
      : findAllMentionedActorIds(rawClause, session, excludeActorId);

    const aiTokens = normalizePersian(`${rawClause} ${label}`)
      .split(/\s+/)
      .filter((t) => t.length >= 3);
    // Semantic match against fallback steps (never blind array-index coupling!)
    let bestSemanticFallback: PlannedActionStep | undefined;
    let bestScore = 0;
    for (const f of fallback.steps) {
      let score = 0;
      if (leverageChannel && f.leverageChannel === leverageChannel) score += 5;
      if (item.specialistRole && f.specialistRole === item.specialistRole) score += 5;
      if (f.actionType === actionType) score += 3;
      if (
        targetActorRefs.length > 0 &&
        f.targetActorRefs.some((r) => targetActorRefs.includes(r))
      ) {
        score += 2;
      }
      const fNorm = normalizePersian(`${f.label} ${f.rawClause}`);
      for (const tk of aiTokens) {
        if (fNorm.includes(tk)) score += 1;
      }
      if (score > bestScore && score >= 3) {
        bestScore = score;
        bestSemanticFallback = f;
      }
    }

    const validSubTaskKinds = new Set<SubTaskKind>([
      'scene_search',
      'camera_map',
      'keyholders',
      'last_seen_witness',
      'alibi_timeline',
      'forensic_lock_fingerprint',
      'entry_routes_ducts',
      'document_motive',
      'psych_pressure',
      'summon_actor',
      'interrogate',
      'psychologist_eval',
      'profile_lookup',
      'team_brief',
      'move',
      'allocate_crew',
      'stealth_act',
      'share_knowledge',
      'request_approval',
      'accuse',
      'create_task',
      'sabotage',
      'rest_recover',
      'evidence_check',
    ]);
    const explicitSubTaskKind =
      typeof item.subTaskKind === 'string' && validSubTaskKinds.has(item.subTaskKind as SubTaskKind)
        ? (item.subTaskKind as SubTaskKind)
        : undefined;
    const mappedKind: SubTaskKind =
      explicitSubTaskKind ??
      bestSemanticFallback?.subTaskKind ??
      (actionType === 'scene_search'
        ? 'scene_search'
        : actionType === 'pressure_tactic'
          ? 'psych_pressure'
          : actionType === 'interrogate_question'
            ? 'interrogate'
            : actionType === 'summon_move'
              ? 'summon_actor'
              : actionType === 'recruit_specialist'
                ? 'psychologist_eval'
                : 'general');

    const clauseType: ClauseCategory =
      item.clauseType === 'constraint' ||
      item.clauseType === 'context' ||
      item.clauseType === 'expected_outcome' ||
      item.clauseType === 'action'
        ? item.clauseType
        : classifyPersianClause(rawClause);

    sanitizedAiSteps.push({
      id: `ai_step_${i + 1}`,
      order: i + 1,
      label,
      rawClause,
      actionType,
      subTaskKind: mappedKind,
      leverageChannel,
      targetActorRefs,
      targetLocationRef:
        typeof item.targetLocationRef === 'string' ? item.targetLocationRef : undefined,
      intensity:
        typeof item.intensity === 'number' && Number.isFinite(item.intensity)
          ? Math.max(10, Math.min(100, Math.round(item.intensity)))
          : 60,
      isPersistenceAttempt: Boolean(item.isPersistenceAttempt) || fallback.steps.some((f) => f.isPersistenceAttempt),
      desiredGoal:
        typeof item.desiredGoal === 'string' && item.desiredGoal.trim()
          ? item.desiredGoal.trim()
          : rawClause,
      estimatedTurns:
        typeof item.estimatedTurns === 'number' && item.estimatedTurns >= 1
          ? Math.min(3, Math.round(item.estimatedTurns))
          : 1,
      specialistRole:
        typeof item.specialistRole === 'string' ? item.specialistRole.trim() : undefined,
      clauseType,
      stepStatus:
        mappedKind === 'general' && !leverageChannel && !item.specialistRole
          ? 'UNPARSED'
          : 'READY',
      parentActionId: fallback.parentAction?.id,
    });
  }

  if (sanitizedAiSteps.length === 0) return fallback;

  // Ensure no deterministic subTask from fallback is lost and AI cannot inject a conflicting channel for the same clause/target
  const merged = [...fallback.steps];
  const clausesCount = splitPersianClauses(raw).length;
  for (const aiStep of sanitizedAiSteps) {
    const conflictsWithFallbackLeverage =
      clausesCount <= 1 &&
      Boolean(aiStep.leverageChannel) &&
      merged.some((f) => Boolean(f.leverageChannel));
    const exists =
      conflictsWithFallbackLeverage ||
      merged.some(
        (f) =>
          (aiStep.leverageChannel && f.leverageChannel === aiStep.leverageChannel) ||
          (aiStep.specialistRole && f.specialistRole === aiStep.specialistRole) ||
          (aiStep.actionType === f.actionType &&
            aiStep.subTaskKind === f.subTaskKind &&
            (aiStep.targetActorRefs.length === 0 ||
              f.targetActorRefs.length === 0 ||
              aiStep.targetActorRefs.some((r) => f.targetActorRefs.includes(r))))
      );
    if (!exists) {
      merged.push({ ...aiStep, order: merged.length + 1 });
    }
  }

  return {
    steps: merged,
    source: 'ai_planner',
    detectedTone: fallback.detectedTone,
    unparsedFragments: Array.from(new Set([...fallback.unparsedFragments, ...aiUnparsed])),
    parentAction: fallback.parentAction,
    classifiedClauses: fallback.classifiedClauses,
  };
}

const VALID_PROHIBITION_TYPES = new Set<ProhibitionType>([
  'read_only',
  'no_summon',
  'no_report_request',
  'no_new_task',
  'no_npc_activation',
  'no_npc_movement',
  'no_new_event',
  'no_time_advance',
  'no_search',
  'no_enter',
  'no_touch_evidence',
  'no_allocate_crew',
  'no_resource_spend',
  'no_threat_or_pressure',
  'no_unverified_assumption',
]);

const VALID_STEP_TYPES = new Set<ActionStepType>([
  'social_approach',
  'interrogate_question',
  'pressure_tactic',
  'forensic_check',
  'scene_search',
  'recruit_specialist',
  'summon_move',
  'intel_synthesis',
]);

const VALID_CHANNELS = new Set<LeverageChannel>([
  'psychological_pressure',
  'intimidation_threat',
  'empathy_safety',
  'logical_evidence',
  'bribery_incentive',
  'flattery_ego',
  'social_intoxication',
  'bluff_deception',
  'peer_pressure',
  'authority_order',
]);

const VALID_SUBTASK_KINDS = new Set<SubTaskKind>([
  'scene_search',
  'camera_map',
  'keyholders',
  'last_seen_witness',
  'alibi_timeline',
  'forensic_lock_fingerprint',
  'entry_routes_ducts',
  'document_motive',
  'psych_pressure',
  'summon_actor',
  'interrogate',
  'psychologist_eval',
  'profile_lookup',
  'team_brief',
  'move',
  'allocate_crew',
  'stealth_act',
  'share_knowledge',
  'request_approval',
  'accuse',
  'create_task',
  'sabotage',
  'rest_recover',
  'evidence_check',
  'general',
]);

function mapChannelToStepType(channel?: LeverageChannel): ActionStepType {
  if (!channel) return 'interrogate_question';
  if (channel === 'psychological_pressure' || channel === 'intimidation_threat' || channel === 'bluff_deception') {
    return 'pressure_tactic';
  }
  return 'social_approach';
}

/**
 * Cleanly separates direct spoken dialogue utterance from meta/formatting directives
 * so instructions like «مشخص کن کدام بخش مشاهده مستقیم اوست...» NEVER turn into bogus NPC offers.
 */
export function extractDialogueAndSoftConstraints(rawCommand: string): {
  dialogueUtterance?: string;
  softConstraints: string[];
  expectedOutputShape: string[];
} {
  const clauses = splitCommandIntoClauses(rawCommand);
  const softConstraints: string[] = [];
  const expectedOutputShape = new Set<string>();
  const utteranceParts: string[] = [];

  for (const clause of clauses) {
    const trimmed = clause.trim();
    if (!trimmed || isBareListMarker(trimmed) || isClassificationOrStatusLabel(trimmed)) {
      continue;
    }
    const cNorm = normalizePersian(trimmed);
    if (!cNorm) continue;

    if (
      /مشاهده\s+مستقیم|استنباط|حدس|نادانسته|موارد\s+نامشخص|صریحاً\s+بنویس/.test(cNorm) ||
      isOutputSpecOrMetaClause(trimmed)
    ) {
      // Only keep meaningful constraint/spec phrases (never bare list markers or single status tags)
      if (!isBareListMarker(trimmed) && !isClassificationOrStatusLabel(trimmed) && trimmed.length >= 6) {
        softConstraints.push(trimmed);
      }
      if (/مشاهده/.test(cNorm)) expectedOutputShape.add('direct_observations');
      if (/استنباط|حدس|برداشت/.test(cNorm)) expectedOutputShape.add('inferences');
      if (/نامشخص|نادانسته|نمی\s*داند/.test(cNorm)) expectedOutputShape.add('unknowns');
      continue;
    }

    if (/لحن\s+(?:ارام|آرام|دوستانه|محترمانه|حمایتی)|بدون\s+تهدید|فشار\s+روانی\s+وارد\s+نکن|فضای\s+امن/.test(cNorm)) {
      softConstraints.push(trimmed);
    }

    if (isNegatedCommandClause(trimmed) || isAuditOrMetaQuestionClause(trimmed)) continue;

    if (
      /بپرس|صحبت|گفتگو|گفت\s*وگو|مذاکره|چه\s+دیده|چه\s+شنیده|چرا|چه\s+کسی|میدونی|اطلاعی/.test(
        cNorm
      )
    ) {
      utteranceParts.push(trimmed);
    }
  }

  // Prefer quoted direct speech only if it isn't a formatting directive, status tag, or audit question
  const quoted = Array.from(rawCommand.matchAll(/[«"]([^»"]+)[»"]/g))
    .map((m) => m[1].trim())
    .filter(
      (q) =>
        q.length >= 6 &&
        !isBareListMarker(q) &&
        !isClassificationOrStatusLabel(q) &&
        !isAuditOrMetaQuestionClause(q) &&
        !isOutputSpecOrMetaClause(q) &&
        !/نامشخص|مشاهده مستقیم/.test(normalizePersian(q))
    );

  const dialogueUtterance =
    quoted.length > 0
      ? quoted.join(' ')
      : utteranceParts.length > 0
        ? utteranceParts.join('؛ ')
        : undefined;

  return {
    dialogueUtterance,
    softConstraints: Array.from(
      new Set(
        softConstraints.filter(
          (sc) => !isBareListMarker(sc) && !isClassificationOrStatusLabel(sc)
        )
      )
    ),
    expectedOutputShape: Array.from(expectedOutputShape),
  };
}

/**
 * Deterministic Phase 3 CommandEnvelope builder.
 */
export function buildRuleCommandEnvelope(
  raw: string,
  session?: GameSession,
  excludeActorId?: string,
  explicitMode?: CommandExecutionMode
): CommandEnvelope {
  const { prohibitions } = extractProhibitions(raw, session);
  const plan = buildRuleBasedActionPlan(raw, session, excludeActorId);
  const { dialogueUtterance, softConstraints, expectedOutputShape } =
    extractDialogueAndSoftConstraints(raw);
  const dialogueOnly = isDialogueOnlyCommand(raw, prohibitions);

  const actions = plan.steps.filter(
    (s) =>
      s.clauseType !== 'constraint' &&
      s.clauseType !== 'expected_outcome' &&
      !isNegatedCommandClause(s.rawClause)
  );

  const inferredMode: CommandExecutionMode = explicitMode
    ? explicitMode
    : dialogueOnly
      ? 'DIALOGUE'
      : actions.length >= 2
        ? 'COMPOUND'
        : actions.length === 0 && plan.unparsedFragments.length > 0
          ? 'CLARIFICATION_REQUIRED'
          : 'ACTION';

  return {
    mode: inferredMode,
    primaryObjective: plan.parentAction?.primaryObjective ?? raw.trim().slice(0, 80),
    actions,
    prohibitions,
    softConstraints: Array.from(
      new Set([...(plan.parentAction?.constraints ?? []), ...softConstraints])
    ),
    expectedOutputShape: expectedOutputShape.length > 0 ? expectedOutputShape : undefined,
    contexts: plan.parentAction?.contexts ?? [],
    unparsedFragments: plan.unparsedFragments,
    dialogueUtterance,
    source: 'rule_engine',
    confidence: actions.length > 0 ? 82 : 45,
  };
}

function sanitizeAiEnvelopeSteps(
  raw: string,
  rawSteps: unknown[],
  session?: GameSession,
  excludeActorId?: string
): PlannedActionStep[] {
  const actorIds = new Set(session?.actors.map((a) => a.id) ?? []);
  const locIds = new Set(session?.locations.map((l) => l.id) ?? []);
  const sanitized: PlannedActionStep[] = [];

  for (let i = 0; i < rawSteps.length; i++) {
    const item = rawSteps[i] as Record<string, unknown>;
    if (!item || typeof item !== 'object') continue;
    const label = typeof item.label === 'string' ? item.label.trim().slice(0, 90) : '';
    const rawClause = typeof item.rawClause === 'string' ? item.rawClause.trim().slice(0, 140) : label;
    if (!label && !rawClause) continue;

    // Never allow negated prohibition clauses, classification labels, or output-spec/audit clauses to masquerade as executable steps
    const checkText = rawClause || label;
    if (
      isNegatedCommandClause(checkText) ||
      isBareListMarker(checkText) ||
      isClassificationOrStatusLabel(checkText) ||
      isAuditOrMetaQuestionClause(checkText) ||
      isOutputSpecOrMetaClause(checkText)
    ) {
      continue;
    }

    const actionType: ActionStepType = VALID_STEP_TYPES.has(item.actionType as ActionStepType)
      ? (item.actionType as ActionStepType)
      : 'intel_synthesis';

    const rawClauseNorm = normalizePersian(`${rawClause} ${label}`);
    const wordSafeChannel = inferLeverageChannelFromText(rawClauseNorm);
    const explicitChannel = VALID_CHANNELS.has(item.leverageChannel as LeverageChannel)
      ? (item.leverageChannel as LeverageChannel)
      : undefined;
    // Block bogus social_intoxication when rawClause clearly meant something else (e.g. "مستقیم")
    const leverageChannel =
      explicitChannel === 'social_intoxication' && wordSafeChannel !== 'social_intoxication'
        ? wordSafeChannel
        : wordSafeChannel ?? explicitChannel;

    const targetActorRefs = Array.isArray(item.targetActorRefs)
      ? item.targetActorRefs.filter(
          (r): r is string =>
            typeof r === 'string' && r.trim().length > 0 && (actorIds.size === 0 || actorIds.has(r))
        )
      : findAllMentionedActorIds(checkText, session, excludeActorId);

    const rawLoc = typeof item.targetLocationRef === 'string' ? item.targetLocationRef.trim() : '';
    const targetLocationRef =
      rawLoc && (locIds.size === 0 || locIds.has(rawLoc)) ? rawLoc : undefined;

    const explicitSubTaskKind =
      typeof item.subTaskKind === 'string' && VALID_SUBTASK_KINDS.has(item.subTaskKind as SubTaskKind)
        ? (item.subTaskKind as SubTaskKind)
        : undefined;
    const subTaskKind: SubTaskKind =
      explicitSubTaskKind ??
      (actionType === 'scene_search'
        ? 'scene_search'
        : actionType === 'pressure_tactic'
          ? 'psych_pressure'
          : actionType === 'interrogate_question'
            ? 'interrogate'
            : actionType === 'summon_move'
              ? 'summon_actor'
              : actionType === 'recruit_specialist'
                ? 'psychologist_eval'
                : 'general');

    const stepIntent: ActionIntent | undefined =
      subTaskKind === 'summon_actor'
        ? 'SUMMON_ACTOR'
        : subTaskKind === 'interrogate' || subTaskKind === 'psych_pressure'
          ? 'NEGOTIATE'
          : subTaskKind === 'scene_search'
            ? 'INVESTIGATE'
            : undefined;

    sanitized.push({
      id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `ai_step_${sanitized.length + 1}`,
      order: typeof item.order === 'number' && Number.isFinite(item.order) ? item.order : sanitized.length + 1,
      label: label || rawClause.slice(0, 80),
      rawClause: rawClause || label,
      actionType: leverageChannel && actionType === 'intel_synthesis'
        ? mapChannelToStepType(leverageChannel)
        : actionType,
      subTaskKind,
      leverageChannel,
      targetActorRefs,
      targetLocationRef,
      intensity:
        typeof item.intensity === 'number' && Number.isFinite(item.intensity)
          ? Math.max(10, Math.min(100, Math.round(item.intensity)))
          : 60,
      isPersistenceAttempt: Boolean(item.isPersistenceAttempt),
      desiredGoal:
        typeof item.desiredGoal === 'string' && item.desiredGoal.trim()
          ? item.desiredGoal.trim()
          : rawClause || label,
      estimatedTurns:
        typeof item.estimatedTurns === 'number' && item.estimatedTurns >= 1
          ? Math.min(3, Math.round(item.estimatedTurns))
          : 1,
      specialistRole:
        typeof item.specialistRole === 'string' && item.specialistRole.trim()
          ? item.specialistRole.trim()
          : undefined,
      clauseType: 'action',
      stepStatus:
        subTaskKind === 'general' && !leverageChannel && !item.specialistRole ? 'UNPARSED' : 'READY',
      stepIntent,
      sequenceIndex: sanitized.length,
    });
  }

  return sanitized;
}

/**
 * Phase 3 Non-Union AI Resolver:
 * - Prohibitions ALWAYS merge as conservative union (local deterministic extractor ∪ AI prohibitions).
 * - Actions NEVER blindly union regex subtasks on top of a valid AI plan!
 *   When AI returns valid planned steps/actions, ONLY those validated AI steps become `envelope.actions`.
 */
export function resolveCommandEnvelope(params: {
  rawCommand: string;
  aiPlanRaw?: unknown;
  envelopeOverride?: Partial<CommandEnvelope>;
  session?: GameSession;
  excludeActorId?: string;
  localProhibitions: ExtractedProhibition[];
  explicitMode?: CommandExecutionMode;
}): CommandEnvelope {
  const {
    rawCommand,
    aiPlanRaw,
    envelopeOverride,
    session,
    excludeActorId,
    localProhibitions,
    explicitMode,
  } = params;

  const { dialogueUtterance: localUtterance, softConstraints: localSoft, expectedOutputShape: localShape } =
    extractDialogueAndSoftConstraints(rawCommand);

  // Gather prohibitions from both local deterministic extractor and optional AI plan (Conservative UNION)
  const mergedProhibitions: ExtractedProhibition[] = [...localProhibitions];
  const seenProh = new Set(mergedProhibitions.map((p) => `${p.type}:${p.targetActorId ?? ''}`));
  const addProhibition = (p: Partial<ExtractedProhibition> | string) => {
    const pType = (typeof p === 'string' ? p : p.type) as ProhibitionType | undefined;
    if (!pType || !VALID_PROHIBITION_TYPES.has(pType)) return;
    const targetId = typeof p === 'string' ? undefined : p.targetActorId;
    const key = `${pType}:${targetId ?? ''}`;
    if (seenProh.has(key)) return;
    seenProh.add(key);
    mergedProhibitions.push({
      type: pType,
      rawClause: typeof p === 'string' ? p : (p.rawClause ?? pType),
      matchedPattern: typeof p === 'string' ? 'ai_envelope' : (p.matchedPattern ?? 'ai_envelope'),
      targetActorId: targetId,
    });
  };

  if (envelopeOverride?.prohibitions) {
    for (const p of envelopeOverride.prohibitions) addProhibition(p);
  }

  const aiObj = aiPlanRaw && typeof aiPlanRaw === 'object' ? (aiPlanRaw as Record<string, unknown>) : undefined;
  if (aiObj && Array.isArray(aiObj.prohibitions)) {
    for (const p of aiObj.prohibitions) {
      if (typeof p === 'string' || (p && typeof p === 'object')) {
        addProhibition(p as Partial<ExtractedProhibition> | string);
      }
    }
  }

  if (envelopeOverride?.actions && envelopeOverride.actions.length > 0) {
    const sanitizedOverrideActions = sanitizeAiEnvelopeSteps(
      rawCommand,
      envelopeOverride.actions,
      session,
      excludeActorId
    );
    const dialogueOnly = isDialogueOnlyCommand(rawCommand, mergedProhibitions);
    return {
      mode: explicitMode ?? envelopeOverride.mode ?? (dialogueOnly ? 'DIALOGUE' : sanitizedOverrideActions.length >= 2 ? 'COMPOUND' : 'ACTION'),
      primaryObjective: envelopeOverride.primaryObjective ?? rawCommand.trim().slice(0, 80),
      actions: sanitizedOverrideActions,
      prohibitions: mergedProhibitions,
      softConstraints: Array.from(new Set([...(envelopeOverride.softConstraints ?? []), ...localSoft])),
      expectedOutputShape: envelopeOverride.expectedOutputShape ?? (localShape.length > 0 ? localShape : undefined),
      contexts: envelopeOverride.contexts ?? [],
      unparsedFragments: envelopeOverride.unparsedFragments ?? [],
      dialogueUtterance: envelopeOverride.dialogueUtterance ?? localUtterance,
      source: envelopeOverride.source ?? 'ai_plan',
      confidence: envelopeOverride.confidence ?? 88,
    };
  }

  const aiRawSteps = aiObj
    ? Array.isArray(aiObj.actions)
      ? aiObj.actions
      : Array.isArray(aiObj.steps)
        ? aiObj.steps
        : null
    : null;

  const aiHasExplicitUnparsed =
    Array.isArray(aiObj?.unparsedFragments) && aiObj!.unparsedFragments.length > 0;
  if ((aiRawSteps && aiRawSteps.length > 0) || (aiRawSteps !== null && aiHasExplicitUnparsed)) {
    const sanitizedAiSteps = sanitizeAiEnvelopeSteps(rawCommand, aiRawSteps, session, excludeActorId);
    const aiUnparsed = Array.isArray(aiObj?.unparsedFragments)
      ? aiObj!.unparsedFragments.filter(
          (u): u is string =>
            typeof u === 'string' &&
            u.trim().length > 0 &&
            !isBareListMarker(u) &&
            !isClassificationOrStatusLabel(u) &&
            !isAuditOrMetaQuestionClause(u) &&
            !isNegatedCommandClause(u) &&
            !isOutputSpecOrMetaClause(u)
        )
      : [];
    const aiMisclassifiedDialogue =
      sanitizedAiSteps.length === 0 &&
      aiUnparsed.some((u) => isDirectDialogueRequest(u));
    if (!aiMisclassifiedDialogue && (sanitizedAiSteps.length > 0 || aiUnparsed.length > 0)) {
      const aiSoft = Array.isArray(aiObj?.softConstraints)
        ? aiObj!.softConstraints.filter(
            (s): s is string =>
              typeof s === 'string' &&
              s.trim().length > 0 &&
              !isBareListMarker(s) &&
              !isClassificationOrStatusLabel(s)
          )
        : [];
      const aiContexts = Array.isArray(aiObj?.contexts)
        ? aiObj!.contexts.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        : [];
      const aiShape = Array.isArray(aiObj?.expectedOutputShape)
        ? aiObj!.expectedOutputShape.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        : [];
      const dialogueOnly = isDialogueOnlyCommand(rawCommand, mergedProhibitions);
      const validModes = new Set<CommandExecutionMode>([
        'READ_ONLY',
        'OBSERVE_EXTERNAL',
        'DIALOGUE',
        'ACTION',
        'COMPOUND',
        'CLARIFICATION_REQUIRED',
      ]);
      const aiMode =
        typeof aiObj?.mode === 'string' && validModes.has(aiObj.mode as CommandExecutionMode)
          ? (aiObj.mode as CommandExecutionMode)
          : undefined;
      const resolvedMode: CommandExecutionMode = explicitMode
        ? explicitMode
        : dialogueOnly
          ? 'DIALOGUE'
          : aiMode ?? (sanitizedAiSteps.length >= 2 ? 'COMPOUND' : sanitizedAiSteps.length === 0 ? 'CLARIFICATION_REQUIRED' : 'ACTION');

      const aiDialogueUtterance =
        typeof aiObj?.dialogueUtterance === 'string' &&
        aiObj.dialogueUtterance.trim() &&
        !isBareListMarker(aiObj.dialogueUtterance) &&
        !isClassificationOrStatusLabel(aiObj.dialogueUtterance) &&
        !isAuditOrMetaQuestionClause(aiObj.dialogueUtterance) &&
        !isOutputSpecOrMetaClause(aiObj.dialogueUtterance)
          ? aiObj.dialogueUtterance.trim()
          : undefined;

      return {
        mode: resolvedMode,
        primaryObjective:
          typeof aiObj?.primaryObjective === 'string' && aiObj.primaryObjective.trim()
            ? aiObj.primaryObjective.trim().slice(0, 100)
            : sanitizedAiSteps[0]?.label ?? rawCommand.trim().slice(0, 80),
        // CRITICAL: Strictly AI steps only — NO regex fallback steps injected on top of valid AI output!
        actions: sanitizedAiSteps,
        prohibitions: mergedProhibitions,
        softConstraints: Array.from(new Set([...aiSoft, ...localSoft])),
        expectedOutputShape:
          aiShape.length > 0 ? aiShape : localShape.length > 0 ? localShape : undefined,
        contexts: aiContexts,
        unparsedFragments: aiUnparsed,
        dialogueUtterance: aiDialogueUtterance ?? localUtterance,
        source: 'ai_plan',
        confidence:
          typeof aiObj?.confidence === 'number' && Number.isFinite(aiObj.confidence)
            ? Math.round(aiObj.confidence <= 1 ? aiObj.confidence * 100 : aiObj.confidence)
            : 85,
      };
    }
  }

  // Fallback to deterministic rule envelope ONLY when AI returned no valid plan
  const ruleEnv = buildRuleCommandEnvelope(rawCommand, session, excludeActorId, explicitMode);
  return {
    ...ruleEnv,
    prohibitions: mergedProhibitions,
    softConstraints: Array.from(new Set([...ruleEnv.softConstraints, ...localSoft])),
    expectedOutputShape:
      ruleEnv.expectedOutputShape ?? (localShape.length > 0 ? localShape : undefined),
    dialogueUtterance: ruleEnv.dialogueUtterance ?? localUtterance,
  };
}
