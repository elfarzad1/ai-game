import { checkTextAgainstHistoricalTechRegistry } from './historicalTechRegistry';
import { getAvailableAmount } from './resources';
import {
  estimateOperation,
  extractNumberToken,
  getLocationMaxOccupants,
  type OperationEstimate,
  type ThreeTierManpowerResult,
} from './processEngine';
import type {
  ActionIntent,
  ActorState,
  DomainDecision,
  GameSession,
  LocationDef,
  RulePackName,
} from './types';

export const RULE_PACK_LABELS: Record<RulePackName, string> = {
  population: 'جمعیت و نیروی انسانی',
  economics: 'اقتصاد و بودجه',
  organization: 'ساختار سازمانی و فرماندهی',
  time_logistics: 'زمان و لجستیک',
  social: 'قواعد اجتماعی و اعتبار',
  investigation: 'منطق تحقیق و شواهد',
  physical_environmental: 'محیطی و فیزیکی',
  legal_institutional: 'قانونی و اختیارات',
  temporal_era: 'انسجام تاریخی و فناوری عصر داستان',
};

export interface DomainEvaluation {
  decision: DomainDecision;
  ruleChecks: Array<{
    pack: RulePackName;
    status: 'pass' | 'warn' | 'fail';
    detail: string;
  }>;
  estimatedDurationMinutes: number;
  resourceCosts: Record<string, number>;
  allowedManpower?: number;
  riskScore: number;
  requiresApproval: boolean;
  summary: string;
  manpowerBreakdown?: ThreeTierManpowerResult;
  operationEstimate?: OperationEstimate;
}

export function evaluateDomainRules(
  session: GameSession,
  actor: ActorState,
  intent: ActionIntent,
  rawCommand: string,
  targetLocation?: LocationDef,
  requestedManpower?: number
): DomainEvaluation {
  const checks: DomainEvaluation['ruleChecks'] = [];
  const enabled = new Set(session.domainRules.enabledPacks);
  const resourceCosts: Record<string, number> = {};
  let estimatedDurationMinutes = 15;
  let riskScore = 15;
  let decision: DomainDecision = 'ACCEPTED';
  let requiresApproval = false;
  let allowedManpower: number | undefined;

  const factionBudget = session.resources.find(
    (r) => r.ownerId === actor.factionId && r.category === 'financial'
  );
  const factionHuman = session.resources.find(
    (r) => r.ownerId === actor.factionId && r.category === 'human'
  );
  const factionOps = session.resources.find(
    (r) => r.ownerId === actor.factionId && r.category === 'operational'
  );
  const factionSocial = session.resources.find(
    (r) => r.ownerId === actor.factionId && r.category === 'social_political'
  );
  const actorLocation = session.locations.find((l) => l.id === actor.locationId);
  const operationalLocation = targetLocation ?? actorLocation;

  // Extract explicit manpower request from Persian/English command text if not supplied
  const parsedNum = extractNumberToken(rawCommand, true);
  const extractedCount =
    requestedManpower ??
    (intent === 'ALLOCATE_RESOURCE' || /نیرو|نفر|مامور|مأمور|تیم|بسیج/.test(rawCommand)
      ? parsedNum
      : undefined);

  const operationEstimate = estimateOperation(session, {
    factionId: actor.factionId,
    intent,
    rawCommand,
    targetLocation: operationalLocation,
    requestedManpower: extractedCount ?? 1,
    fatigue: actor.fatigue,
  });
  let manpowerBreakdown: ThreeTierManpowerResult | undefined;

  // 1. Population & 3-Tier Manpower + Destination Location Capacity rules
  if (enabled.has('population') && extractedCount && extractedCount > 0) {
    manpowerBreakdown = operationEstimate.manpower;
    allowedManpower = manpowerBreakdown.allocatableCrew;
    const roomMaxOccupants = getLocationMaxOccupants(operationalLocation);

    if (
      extractedCount > Math.max(roomMaxOccupants, manpowerBreakdown.locationMaxCrew) &&
      manpowerBreakdown.allocatableCrew === 0
    ) {
      checks.push({
        pack: 'population',
        status: 'fail',
        detail: `تعداد درخواستی (${extractedCount}) فراتر از ظرفیت مکانی «${operationalLocation?.name ?? 'محل'}» (${manpowerBreakdown.locationMaxCrew} نفر عملیاتی) است و هیچ نیروی آزادی قابل استقرار نیست.`,
      });
      decision = 'REJECTED';
      riskScore += 45;
    } else if (manpowerBreakdown.capped) {
      checks.push({
        pack: 'population',
        status: manpowerBreakdown.allocatableCrew === 0 ? 'fail' : 'warn',
        detail: manpowerBreakdown.explanation,
      });
      decision =
        manpowerBreakdown.allocatableCrew === 0 ? 'REJECTED' : 'PARTIALLY_ACCEPTED';
      riskScore += 22;
    } else {
      checks.push({
        pack: 'population',
        status: 'pass',
        detail: manpowerBreakdown.explanation,
      });
    }
    // Manpower is NON-CONSUMABLE: tracked via OperationAssignment lifecycle instead of permanent resource deduction
    void factionHuman;
  }

  // 2. Economics rules
  if (enabled.has('economics')) {
    let cost = 0;
    if (intent === 'NEGOTIATE') cost = 10;
    else if (intent === 'INVESTIGATE') cost = 5;
    else if (intent === 'ALLOCATE_RESOURCE') cost = 18;
    else if (intent === 'STEALTH_ACT') cost = 8;
    else if (intent === 'SABOTAGE_BETRAY') cost = 15;
    else if (intent === 'CREATE_TASK') cost = 12;
    else if (intent === 'SUMMON_ACTOR') cost = 4;
    else if (intent === 'TEAM_BRIEF') cost = 0;
    else if (intent === 'REST_RECOVER') cost = 0;

    if (factionBudget && cost > 0) {
      const free = getAvailableAmount(factionBudget);
      if (free < cost) {
        checks.push({
          pack: 'economics',
          status: 'fail',
          detail: `بودجه آزاد کافی نیست (نیاز: ${cost} ${factionBudget.unit}، آزاد: ${free} ${factionBudget.unit}).`,
        });
        decision = 'REJECTED';
      } else if (free - cost < session.domainRules.minBudgetReserve) {
        checks.push({
          pack: 'economics',
          status: 'warn',
          detail: `انجام این اقدام ذخیره بودجه را زیر آستانه ایمن (${session.domainRules.minBudgetReserve}) می‌برد.`,
        });
        if (decision === 'ACCEPTED') decision = 'ACCEPTED_WITH_COST';
        riskScore += 15;
        resourceCosts[factionBudget.id] = cost;
      } else {
        checks.push({
          pack: 'economics',
          status: 'pass',
          detail: `هزینه برآوردی ${cost} ${factionBudget.unit} در توان بودجه است.`,
        });
        resourceCosts[factionBudget.id] = cost;
      }
    }
  }

  // 3. Organization & command capacity
  if (enabled.has('organization')) {
    const activeTasks = session.tasks.filter(
      (t) => t.ownerFactionId === actor.factionId && t.status === 'IN_PROGRESS'
    ).length;
    if (
      intent === 'CREATE_TASK' &&
      activeTasks >= session.domainRules.maxConcurrentTasksPerFaction
    ) {
      checks.push({
        pack: 'organization',
        status: 'warn',
        detail: `ظرفیت مأموریت هم‌زمان گروه (${session.domainRules.maxConcurrentTasksPerFaction}) پر شده است؛ اجرای جدید با تأخیر ثبت می‌شود.`,
      });
      if (decision === 'ACCEPTED') decision = 'DELAYED';
    } else if (
      extractedCount &&
      extractedCount >= session.domainRules.approvalThresholdAmount &&
      intent !== 'REQUEST_APPROVAL'
    ) {
      checks.push({
        pack: 'organization',
        status: 'warn',
        detail: `تخصیص بیش از ${session.domainRules.approvalThresholdAmount} واحد نیازمند تأیید فرمانده/مدیریت ارشد است.`,
      });
      requiresApproval = true;
      if (decision === 'ACCEPTED') decision = 'REQUIRES_APPROVAL';
    } else {
      checks.push({
        pack: 'organization',
        status: 'pass',
        detail: 'ساختار فرماندهی و هماهنگی گروه برای این اقدام مناسب است.',
      });
    }
  }

  // 4. Time & Logistics (uses dynamic OperationEstimate with diminishing returns & minimum physical time)
  if (enabled.has('time_logistics')) {
    estimatedDurationMinutes = operationEstimate.estimatedDurationMinutes;

    if (actor.fatigue >= session.domainRules.fatiguePenaltyThreshold && intent !== 'REST_RECOVER') {
      riskScore += 18;
      checks.push({
        pack: 'time_logistics',
        status: 'warn',
        detail: `خستگی شخصیت (${actor.fatigue}%) زمان اجرا را ۱۵ دقیقه افزایش می‌دهد.`,
      });
      if (decision === 'ACCEPTED') decision = 'ACCEPTED_WITH_COST';
    }
    if (operationEstimate.diminishingReturnsNote) {
      checks.push({
        pack: 'time_logistics',
        status: 'pass',
        detail: operationEstimate.diminishingReturnsNote,
      });
    }

    const remaining = session.totalTimeMinutes - session.gameTimeMinutes;
    if (remaining < estimatedDurationMinutes) {
      checks.push({
        pack: 'time_logistics',
        status: 'fail',
        detail: `زمان باقی‌مانده (${remaining} دقیقه) کمتر از زمان لازم (${estimatedDurationMinutes} دقیقه) است.`,
      });
      decision = 'REJECTED';
    } else {
      const exemptFromOpsSlot =
        intent === 'REST_RECOVER' ||
        intent === 'CONSULT_ADVISOR' ||
        intent === 'TEAM_BRIEF' ||
        intent === 'NEGOTIATE' ||
        intent === 'SUMMON_ACTOR';

      if (
        factionOps &&
        getAvailableAmount(factionOps) < 1 &&
        !exemptFromOpsSlot
      ) {
        checks.push({
          pack: 'time_logistics',
          status: 'warn',
          detail: 'ظرفیت عملیاتی آزاد در دسترس نیست؛ دستور با تأخیر اجرا خواهد شد.',
        });
        if (decision === 'ACCEPTED') decision = 'DELAYED';
      } else {
        checks.push({
          pack: 'time_logistics',
          status: 'pass',
          detail: `مدت برآوردی ${estimatedDurationMinutes} دقیقه با زمان‌بندی بازی سازگار است.`,
        });
        if (factionOps && !exemptFromOpsSlot) {
          resourceCosts[factionOps.id] = 1;
        }
      }
    }
  }

  // 5. Physical & Environmental
  if (enabled.has('physical_environmental')) {
    if (targetLocation && !targetLocation.accessible) {
      checks.push({
        pack: 'physical_environmental',
        status: 'fail',
        detail: `دسترسی فیزیکی به «${targetLocation.name}» در حال حاضر مسدود است.`,
      });
      decision = 'REJECTED';
    } else if (
      targetLocation &&
      actorLocation &&
      targetLocation.id !== actorLocation.id &&
      !actorLocation.connectedTo.includes(targetLocation.id)
    ) {
      checks.push({
        pack: 'physical_environmental',
        status: 'warn',
        detail: `مسیر مستقیم از ${actorLocation.name} به ${targetLocation.name} وجود ندارد؛ انتقال زمان بیشتری می‌برد.`,
      });
      estimatedDurationMinutes += 15;
      if (decision === 'ACCEPTED') decision = 'DELAYED';
    } else {
      checks.push({
        pack: 'physical_environmental',
        status: 'pass',
        detail: `شرایط محیطی (${actorLocation?.environmentalCondition ?? 'عادی'}) مانعی ایجاد نمی‌کند.`,
      });
    }
  }

  // 6. Social rules
  if (enabled.has('social')) {
    if (intent === 'SABOTAGE_BETRAY' || intent === 'ACCUSE') {
      riskScore += 30;
      if (factionSocial && factionSocial.currentAmount < 20) {
        checks.push({
          pack: 'social',
          status: 'warn',
          detail: 'اعتبار اجتماعی گروه بسیار پایین است و این حرکت می‌تواند باعث بی‌اعتمادی عمومی شود.',
        });
        if (decision === 'ACCEPTED') decision = 'ACCEPTED_WITH_COST';
      } else {
        checks.push({
          pack: 'social',
          status: 'warn',
          detail: 'این اقدام ریسک تغییر منفی روابط و افکار عمومی دارد.',
        });
      }
    } else {
      checks.push({
        pack: 'social',
        status: 'pass',
        detail: 'اثر اجتماعی اقدام در محدوده قابل کنترل است.',
      });
    }
  }

  // 7. Investigation rules (includes Phase 3 Layer 5 credibility & distortion check)
  if (enabled.has('investigation') && intent === 'ACCUSE') {
    const discoveredEvidence = session.evidence.filter(
      (e) =>
        (e.discoveredBy.includes(actor.id) || e.discoveredBy.includes(actor.factionId)) &&
        e.kind !== 'false_lead'
    );
    const strongEvidence = discoveredEvidence.filter((e) => e.credibility >= 70);
    const lowReliabilityClaims = session.actors.flatMap((a) =>
      (a.statements ?? []).filter(
        (s) => typeof s.reliabilityPercent === 'number' && s.reliabilityPercent < 55
      )
    );

    if (discoveredEvidence.length < 2) {
      const claimWarn =
        lowReliabilityClaims.length > 0
          ? ` (اتکا به گفته‌های کم‌اعتبار با ضریب ${lowReliabilityClaims[0].reliabilityPercent}% بدون مدرک متقن، خطر خطای قضایی دارد)`
          : '';
      checks.push({
        pack: 'investigation',
        status: 'warn',
        detail: `اتهام‌زنی تنها با ${discoveredEvidence.length} مدرک کشف‌شده ریسک خطای بالا دارد.${claimWarn}`,
      });
      riskScore += lowReliabilityClaims.length > 0 ? 45 : 35;
      if (decision === 'ACCEPTED') decision = 'ACCEPTED_WITH_COST';
    } else if (strongEvidence.length < 2 && lowReliabilityClaims.length > 0) {
      checks.push({
        pack: 'investigation',
        status: 'warn',
        detail: `بخشی از پرونده متکی بر گفته‌های کم‌اعتبار (مثل حالت مستی یا تحریف با اعتبار زیر ۵۵٪) است و نیازمند مدرک فیزیکی یا فنی پشتیبان است.`,
      });
      riskScore += 28;
      if (decision === 'ACCEPTED') decision = 'ACCEPTED_WITH_COST';
    } else {
      checks.push({
        pack: 'investigation',
        status: 'pass',
        detail: `${discoveredEvidence.length} مدرک معتبر برای ارزیابی فرضیه در دسترس است.`,
      });
    }
  }

  // 8. Legal & Institutional rules
  if (enabled.has('legal_institutional') && targetLocation && targetLocation.securityLevel >= 4) {
    const hasHighCred = (factionSocial?.currentAmount ?? 0) >= 45;
    if (!hasHighCred && intent !== 'STEALTH_ACT' && intent !== 'REQUEST_APPROVAL') {
      checks.push({
        pack: 'legal_institutional',
        status: 'warn',
        detail: `منطقه «${targetLocation.name}» سطح حفاظتی بالا (${targetLocation.securityLevel}) دارد و ورود رسمی نیازمند مجوز یا اعتبار بیشتر است.`,
      });
      requiresApproval = true;
      if (decision === 'ACCEPTED') decision = 'REQUIRES_APPROVAL';
    }
  }

  // 9. Historical Era & Technology coherence (storyYear via shared historicalTechRegistry)
  const storyYear = session.storyYear ?? 2026;
  if (enabled.has('temporal_era') || session.storyYear !== undefined) {
    const eraCheck = checkTextAgainstHistoricalTechRegistry(rawCommand, storyYear);
    if (!eraCheck.ok) {
      checks.push({
        pack: 'temporal_era',
        status: 'fail',
        detail:
          eraCheck.summaryReason ??
          `فناوری اشاره‌شده با منطق تاریخی سال ${storyYear} سازگار نیست.`,
      });
      decision = 'REJECTED';
      riskScore += 30;
    } else {
      checks.push({
        pack: 'temporal_era',
        status: 'pass',
        detail: `اقدام با بستر تاریخی و فناوری سال ${storyYear} کاملاً سازگار است.`,
      });
    }
  }

  // Guard against anti-magic / impossible god-mode commands
  if (/بی‌نهایت|نامحدود|تغییر جمعیت|حذف همه|برنده شو|همه پول|god mode|infinite/i.test(rawCommand)) {
    checks.push({
      pack: 'legal_institutional',
      status: 'fail',
      detail: 'طبق اصل محوری موتور، هیچ بازیکنی نمی‌تواند قوانین جهان یا منابع را بدون رویداد معتبر تغییر دهد.',
    });
    decision = 'REJECTED';
  }

  const summaryMap: Record<DomainDecision, string> = {
    ACCEPTED: 'تمام قوانین مرتبط تأیید شدند و دستور قابل اجراست.',
    ACCEPTED_WITH_COST: 'دستور قابل اجراست اما با هزینه یا ریسک اضافی همراه می‌شود.',
    PARTIALLY_ACCEPTED: 'بخش مجاز دستور در چارچوب محدودیت منابع پذیرفته شد.',
    DELAYED: 'دستور معتبر است اما به‌دلیل ظرفیت یا مسیر با تأخیر ثبت شد.',
    REQUIRES_APPROVAL: 'دستور نیازمند مجوز یا هماهنگی با سطح بالاتر است.',
    REJECTED: 'دستور با محدودیت‌های علمی، منابعی یا قانونی جهان در تعارض است و رد شد.',
  };

  return {
    decision,
    ruleChecks: checks,
    estimatedDurationMinutes,
    resourceCosts,
    allowedManpower,
    riskScore: Math.min(100, riskScore),
    requiresApproval,
    summary: summaryMap[decision],
    manpowerBreakdown,
    operationEstimate,
  };
}
