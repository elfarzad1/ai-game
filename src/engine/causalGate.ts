import { buildDefaultDeepProfile, clampMetric } from './actors';
import { normalizePersian } from './commandDecomposer';
import { checkTextAgainstHistoricalTechRegistry } from './historicalTechRegistry';
import { evaluateActionProbability } from './probabilityEngine';
import type {
  ActorState,
  CausalConsentOutcome,
  DistortionMode,
  GameSession,
  KnowledgeRecord,
  LeverageChannel,
  NpcTestimonyDef,
  PendingAftermathSeed,
  PlannedActionStep,
  RelationshipRecord,
} from './types';

export const LEVERAGE_CHANNEL_LABELS: Record<LeverageChannel, string> = {
  psychological_pressure: 'فشار روانی و محیطی',
  intimidation_threat: 'تهدید و فشار مستقیم',
  empathy_safety: 'همدلی و ایجاد امنیت',
  logical_evidence: 'ارائه استدلال و مدرک',
  bribery_incentive: 'تطمیع و پیشنهاد امتیاز',
  flattery_ego: 'تعریف و تحریک غرور',
  social_intoxication: 'هم‌صحبتی و نوشیدن غیررسمی',
  bluff_deception: 'بلوف و فریب تاکتیکی',
  peer_pressure: 'فشار همکاران و جمع',
  authority_order: 'حکم و دستور رسمی',
};

export interface CausalGateInput {
  session: GameSession;
  actor: ActorState;
  target: ActorState;
  step: PlannedActionStep;
  relationship: RelationshipRecord;
  targetKnownSecrets: KnowledgeRecord[];
  priorResistanceAttempts: number;
}

export interface CausalGateDecision {
  feasible: boolean;
  feasibilityReason: string;
  requiredMinutes: number;
  utilityScore: number;
  utilityReason: string;
  consentOutcome: CausalConsentOutcome;
  acceptanceChance: number;
  channel: LeverageChannel;
  escalationDelta: {
    stress: number;
    sobriety: number;
    patience: number;
    defiance: number;
    egoSatisfaction: number;
    paranoia: number;
    trust: number;
    suspicion: number;
    anger: number;
    respect: number;
    fear: number;
  };
  intelYield: {
    canYieldUsefulInfo: boolean;
    reliabilityPercent: number;
    distortionMode: DistortionMode;
    explanation: string;
  };
  aftermathSeeds: PendingAftermathSeed[];
  playerFacingReasoning: string[];
  scoreFactors?: Array<{ label: string; delta: number }>;
}

export function estimateStepDurationMinutes(step: PlannedActionStep): number {
  const ch = step.leverageChannel;
  if (ch === 'social_intoxication') return 45;
  if (ch === 'psychological_pressure') return 25;
  if (step.actionType === 'recruit_specialist') return 25;
  if (step.actionType === 'scene_search') return 30;
  return 20;
}

export function findTargetKnownSecrets(
  session: GameSession,
  targetId: string,
  factionId: string
): KnowledgeRecord[] {
  const target = session.actors.find((a) => a.id === targetId);
  return session.knowledge.filter(
    (k) =>
      k.type !== 'PUBLIC' &&
      k.type !== 'MISINFORMATION' &&
      k.isTrue &&
      !k.discoveredBy.includes(factionId) &&
      (k.discoveredBy.includes(targetId) ||
        k.ownerIds.includes(targetId) ||
        Boolean(
          target &&
            target.factionId !== factionId &&
            k.type === 'TEAM' &&
            k.discoveredBy.includes(target.factionId)
        ))
  );
}

export function findTargetUnrevealedTestimonies(
  session: GameSession,
  targetId: string
): NpcTestimonyDef[] {
  return (session.registries?.npcTestimonies ?? []).filter(
    (t) => t.actorId === targetId && !t.revealed
  );
}

/**
 * 5-Layer Universal Causal Action Gate (Pure TypeScript kernel — zero side effects):
 * Layer 1: Feasibility (presence, custody/security, remaining time, historical era)
 * Layer 2: Utility & Knowledge Check (does target know actionable secrets? distortion risk?)
 * Layer 3: Profile, Consent & Resistance (channel sensitivities, inverse/thrillseeker immunity)
 * Layer 4: Persistence & Escalation Loop (multi-turn insistence, anger/walk-out vs break)
 * Layer 5: Reliability & Distortion Tagging (computes credibility score & aftermath seeds)
 */
export function evaluateCausalGate(input: CausalGateInput): CausalGateDecision {
  const { session, target, step, relationship, targetKnownSecrets, priorResistanceAttempts } = input;
  const dp = target.deepProfile ?? buildDefaultDeepProfile(target);
  const channel: LeverageChannel = step.leverageChannel ?? 'logical_evidence';
  const sens = dp.channelSensitivities[channel];
  const cond = dp.physicalSocial.currentCondition;
  const requiredMinutes = estimateStepDurationMinutes(step);
  const reasoning: string[] = [];

  const zeroDelta: CausalGateDecision['escalationDelta'] = {
    stress: 0,
    sobriety: 0,
    patience: 0,
    defiance: 0,
    egoSatisfaction: 0,
    paranoia: 0,
    trust: 0,
    suspicion: 0,
    anger: 0,
    respect: 0,
    fear: 0,
  };

  // =========================================================================
  // LAYER 1: FEASIBILITY (Presence, Time, Custody/Security, Historical Era)
  // =========================================================================
  if (!target.active || (target.isHidden && !target.active)) {
    const reason = `${target.name} در حال حاضر در صحنه پرونده فعال یا قابل دسترس نیست.`;
    return {
      feasible: false,
      feasibilityReason: reason,
      requiredMinutes,
      utilityScore: 0,
      utilityReason: 'دسترسی مستقیم به هدف ممکن نیست.',
      consentOutcome: 'resisted',
      acceptanceChance: 0,
      channel,
      escalationDelta: zeroDelta,
      intelYield: {
        canYieldUsefulInfo: false,
        reliabilityPercent: 0,
        distortionMode: 'none',
        explanation: reason,
      },
      aftermathSeeds: [],
      playerFacingReasoning: [`لایه امکان‌پذیری: ${reason}`],
    };
  }

  const keyholderEntry = session.registries?.keyholders?.find((k) => k.actorId === target.id);
  const requiresPhysicalPresence =
    channel === 'social_intoxication' ||
    channel === 'psychological_pressure' ||
    channel === 'empathy_safety' ||
    channel === 'intimidation_threat' ||
    channel === 'bribery_incentive' ||
    channel === 'flattery_ego' ||
    channel === 'bluff_deception';

  if (requiresPhysicalPresence && keyholderEntry?.status === 'off_site') {
    const reason = `${target.name} خارج از ساختمان است؛ پیش از اقدام حضوری (${step.label}) باید احضار یا هماهنگی تلفنی انجام شود.`;
    return {
      feasible: false,
      feasibilityReason: reason,
      requiredMinutes,
      utilityScore: 0,
      utilityReason: 'هدف در محل حضور ندارد.',
      consentOutcome: 'resisted',
      acceptanceChance: 0,
      channel,
      escalationDelta: zeroDelta,
      intelYield: {
        canYieldUsefulInfo: false,
        reliabilityPercent: 0,
        distortionMode: 'none',
        explanation: reason,
      },
      aftermathSeeds: [],
      playerFacingReasoning: [`لایه امکان‌پذیری: ${reason}`],
    };
  }

  const remainingMinutes = Math.max(0, session.totalTimeMinutes - session.gameTimeMinutes);
  if (remainingMinutes < requiredMinutes) {
    const reason = `زمان باقی‌مانده (${remainingMinutes} دقیقه) برای اجرای «${step.label}» که حداقل ${requiredMinutes} دقیقه زمان می‌برد کافی نیست.`;
    return {
      feasible: false,
      feasibilityReason: reason,
      requiredMinutes,
      utilityScore: 0,
      utilityReason: 'کمبود وقت تا پایان مهلت پرونده.',
      consentOutcome: 'resisted',
      acceptanceChance: 0,
      channel,
      escalationDelta: zeroDelta,
      intelYield: {
        canYieldUsefulInfo: false,
        reliabilityPercent: 0,
        distortionMode: 'none',
        explanation: reason,
      },
      aftermathSeeds: [],
      playerFacingReasoning: [`لایه امکان‌پذیری (زمان): ${reason}`],
    };
  }

  const targetLoc = session.locations.find((l) => l.id === target.locationId);
  const clauseNorm = normalizePersian(step.rawClause);
  if (
    channel === 'social_intoxication' &&
    ((targetLoc && targetLoc.securityLevel >= 5) ||
      /بازداشت|زندان|سلول|حبس/.test(clauseNorm) ||
      /بازداشت/.test(target.roleTitle))
  ) {
    const reason = `${target.name} در وضعیت تحت نظر شدید/بازداشت است و قانوناً امکان بیرون بردن او برای نوشیدن وجود ندارد.`;
    return {
      feasible: false,
      feasibilityReason: reason,
      requiredMinutes,
      utilityScore: 0,
      utilityReason: 'منع قانونی و امنیتی جابه‌جایی.',
      consentOutcome: 'resisted',
      acceptanceChance: 0,
      channel,
      escalationDelta: zeroDelta,
      intelYield: {
        canYieldUsefulInfo: false,
        reliabilityPercent: 0,
        distortionMode: 'none',
        explanation: reason,
      },
      aftermathSeeds: [],
      playerFacingReasoning: [`لایه امکان‌پذیری (قانونی): ${reason}`],
    };
  }

  const storyYear = session.storyYear ?? 2026;
  const eraAudit = checkTextAgainstHistoricalTechRegistry(step.rawClause, storyYear);
  if (!eraAudit.ok) {
    const reason =
      eraAudit.summaryReason ??
      `فناوری اشاره‌شده در بند «${step.label}» با سال وقوع پرونده (${storyYear}) سازگار نیست.`;
    return {
      feasible: false,
      feasibilityReason: reason,
      requiredMinutes,
      utilityScore: 0,
      utilityReason: 'ناسازگاری تاریخی.',
      consentOutcome: 'resisted',
      acceptanceChance: 0,
      channel,
      escalationDelta: zeroDelta,
      intelYield: {
        canYieldUsefulInfo: false,
        reliabilityPercent: 0,
        distortionMode: 'none',
        explanation: reason,
      },
      aftermathSeeds: [],
      playerFacingReasoning: [`لایه امکان‌پذیری (بستر تاریخی): ${reason}`],
    };
  }

  const feasibilityReason = `امکان‌سنجی اجرا برای «${target.name}» (${requiredMinutes} دقیقه) تأیید شد.`;
  reasoning.push(feasibilityReason);

  // =========================================================================
  // LAYER 2: UTILITY & KNOWLEDGE CHECK (Does the target hold secrets or unrevealed testimonies?)
  // =========================================================================
  const unrevealedTestimonies = findTargetUnrevealedTestimonies(session, target.id);
  const hasUsefulSecrets = targetKnownSecrets.length > 0 || unrevealedTestimonies.length > 0;
  let utilityScore = hasUsefulSecrets ? 78 : 20;
  let utilityReason = '';

  const projectedSobrietyDrop =
    channel === 'social_intoxication'
      ? Math.max(
          18,
          Math.round(step.intensity * 0.72 - dp.physicalSocial.intoxicationTolerance * 0.42)
        )
      : 0;
  const projectedSobriety = Math.max(5, cond.sobriety - projectedSobrietyDrop);

  if (!hasUsefulSecrets) {
    utilityScore = channel === 'social_intoxication' ? 18 : 28;
    utilityReason =
      channel === 'social_intoxication'
        ? `هشدار سودمندی (Utility ${utilityScore}%): ${target.name} اطلاع پنهان ثبت‌شده‌ای ندارد (و شهادت افشانشده‌ای هم در پرونده ثبت نشده)؛ فشار یا مستی اطلاعات تازه‌ای تولید نمی‌کند و اعتماد را تخریب می‌کند.`
        : `سودمندی محدود (${utilityScore}%): ${target.name} داده یا شهادت پنهان جدیدی در اختیار ندارد.`;
    reasoning.push(utilityReason);
  } else if (
    channel === 'social_intoxication' &&
    (dp.physicalSocial.confabulationRisk > 60 || projectedSobriety < 25)
  ) {
    utilityScore = 44;
    utilityReason = `ریسک تحریف بالا (Utility ${utilityScore}%): هوشیاری احتمالی (${projectedSobriety}%) یا ریسک هذیان/اغراق (${dp.physicalSocial.confabulationRisk}%) ممکن است خروجی را از نظر حقوقی غیرقابل‌استناد کند.`;
    reasoning.push(utilityReason);
  } else if (targetKnownSecrets.length > 0) {
    utilityReason = `${target.name} به ${targetKnownSecrets.length} سرنخ/دانایی کشف‌نشده${unrevealedTestimonies.length > 0 ? ` و ${unrevealedTestimonies.length} شهادت افشانشده` : ''} مرتبط است (Utility ${utilityScore}%).`;
    reasoning.push(utilityReason);
  } else {
    utilityScore = Math.max(
      42,
      Math.min(
        82,
        Math.round(
          64 +
            (relationship.trust - 50) * 0.25 -
            relationship.suspicion * 0.15 -
            (channel === 'social_intoxication' ? 18 : 0)
        )
      )
    );
    utilityReason = `${target.name} دارای ${unrevealedTestimonies.length} مشاهده/شهادت افشانشده در پرونده است (سودمندی ${utilityScore}% · مشروط به اعتماد ${relationship.trust}% و ریسک افشا).`;
    reasoning.push(utilityReason);
  }

  // =========================================================================
  // LAYER 3 & 4: PROFILE SENSITIVITY, CONSENT, PERSISTENCE & ESCALATION
  // =========================================================================
  const priorState = dp.resistanceState[channel];
  const effectivePriorAttempts = Math.max(priorResistanceAttempts, priorState?.attempts ?? 0);
  const isPersistenceRound =
    effectivePriorAttempts >= 1 &&
    (step.isPersistenceAttempt ||
      priorState?.lastOutcome === 'refused' ||
      priorState?.lastOutcome === 'stalled' ||
      priorState?.lastOutcome === 'walked_out');

  const contextProb = evaluateActionProbability({
    session,
    actor: input.actor,
    rawCommand: step.rawClause,
    targetActor: target,
    location: targetLoc,
    channel,
  });
  const abilityDelta = contextProb.factors
    .filter((f) => f.source === 'ability')
    .reduce((sum, f) => sum + f.delta, 0);
  const evidenceDelta = Math.min(
    10,
    contextProb.factors
      .filter((f) => f.source === 'evidence')
      .reduce((sum, f) => sum + f.delta, 0)
  );
  if (abilityDelta !== 0) {
    reasoning.push(
      `ضریب ویژگی‌های فردی در «${contextProb.domainLabel}»: ${abilityDelta > 0 ? `+${abilityDelta}` : abilityDelta}%`
    );
  }

  const rawAcceptance =
    relationship.trust * 0.45 +
    dp.physicalSocial.socialOpenness * 0.25 +
    sens.susceptibility * 0.35 -
    relationship.suspicion * 0.35 -
    dp.physicalSocial.composure * 0.2 -
    cond.defiance * 0.25 -
    sens.resistanceThreshold * 0.25 +
    abilityDelta +
    evidenceDelta +
    (step.isPersistenceAttempt ? Math.min(20, step.intensity * 0.25) : 0) +
    (step.intensity >= 75 ? 6 : 0) +
    22;

  const acceptanceChance = clampMetric(rawAcceptance);
  const scoreFactors: Array<{ label: string; delta: number }> = [
    {
      label: `اعتماد فعلی (${relationship.trust}%)`,
      delta: Math.round((relationship.trust - 50) * 0.45),
    },
    {
      label: `حساسیت به «${LEVERAGE_CHANNEL_LABELS[channel]}»`,
      delta: Math.round(sens.susceptibility * 0.35),
    },
    {
      label: `احتیاط و بدگمانی (${relationship.suspicion}%)`,
      delta: -Math.round(relationship.suspicion * 0.35 + sens.resistanceThreshold * 0.2),
    },
  ]
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
    .slice(0, 3);

  // Check if subject already walked out previously on this channel
  if (priorState?.lastOutcome === 'walked_out' && effectivePriorAttempts >= 1) {
    const walkMsg = `${target.name} پیش‌تر در واکنش به پافشاری مکرر روی این روش جلسه را ترک کرده است و دیگر حاضر به ادامه گفت‌وگو در این قالب نیست.`;
    reasoning.push(walkMsg);
    return {
      feasible: true,
      feasibilityReason,
      requiredMinutes,
      utilityScore,
      utilityReason,
      consentOutcome: 'walked_out',
      acceptanceChance: 0,
      channel,
      escalationDelta: {
        ...zeroDelta,
        patience: -10,
        defiance: 8,
        trust: -8,
        suspicion: 10,
        anger: 14,
        respect: -8,
      },
      intelYield: {
        canYieldUsefulInfo: false,
        reliabilityPercent: 0,
        distortionMode: 'none',
        explanation: walkMsg,
      },
      aftermathSeeds: [
        {
          kind: 'complaint_escalation',
          delayMinutes: 40,
          targetActorId: target.id,
          severity: 78,
          triggerSummary: `تکرار اصرار روی ${target.name} پس از ترک جلسه؛ گزارش شکایت به مدیریت ارشد.`,
          effects: {
            trustDelta: -10,
            angerDelta: 12,
            reputationCost: 8,
          },
        },
      ],
      playerFacingReasoning: reasoning,
    };
  }

  let consentOutcome: CausalConsentOutcome = 'resisted';
  const delta = { ...zeroDelta };
  let distortionMode: DistortionMode = 'none';
  let reliabilityPercent = hasUsefulSecrets ? 78 : 25;
  let canYieldUsefulInfo = false;
  let intelExplanation = '';
  const aftermathSeeds: PendingAftermathSeed[] = [];

  // Case A: Inverse susceptibility on predatory thrillseeker -> immune & ego-boosted!
  if (sens.susceptibility <= -30 && dp.archetype === 'predatory_thrillseeker') {
    consentOutcome = 'immune_amused';
    delta.stress = -4;
    delta.egoSatisfaction = 18;
    delta.defiance = 8;
    delta.respect = -5;
    delta.trust = -4;
    delta.suspicion = 4;
    distortionMode = 'deliberate_mislead';
    reliabilityPercent = 18;
    intelExplanation = `فشار محیطی/انزوا بر «${target.name}» (${dp.archetypeLabel}) بی‌اثر بود؛ نه تنها مضطرب نشد، بلکه از این نمایش احساس برتری کرد و ممکن است آگاهانه مسیر غلط بدهد.`;
    reasoning.push(intelExplanation);

    return {
      feasible: true,
      feasibilityReason,
      requiredMinutes,
      utilityScore,
      utilityReason,
      consentOutcome,
      acceptanceChance: Math.min(acceptanceChance, 15),
      channel,
      escalationDelta: delta,
      intelYield: {
        canYieldUsefulInfo: false,
        reliabilityPercent,
        distortionMode,
        explanation: intelExplanation,
      },
      aftermathSeeds: [
        {
          kind: 'retaliation_plan',
          delayMinutes: 90,
          targetActorId: target.id,
          severity: 62,
          triggerSummary: `${target.name} پس از بازی روانی نافرجام، خود را برنده تقابل می‌داند.`,
          effects: { respectDelta: -6, suspicionDelta: 8 },
        },
      ],
      playerFacingReasoning: reasoning,
    };
  }

  // Case B: Inverse susceptibility on non-predatory archetypes (e.g., bribery on honest_dutybound or intimidation on vulnerable_witness)
  if (sens.susceptibility <= -25) {
    consentOutcome = 'backfired';
    delta.stress = 12;
    delta.patience = -22;
    delta.defiance = 16;
    delta.trust = -14;
    delta.suspicion = 14;
    delta.anger = dp.archetype === 'honest_dutybound' ? 20 : 8;
    delta.fear = dp.archetype === 'vulnerable_witness' ? 16 : 0;
    delta.respect = -10;
    reliabilityPercent = 20;
    intelExplanation =
      dp.archetype === 'vulnerable_witness'
        ? `${target.name} در برابر این شیوه به‌شدت ترسید و کاملاً در خودش بسته شد؛ با فضای امن همکاری بسیار بهتری خواهد داشت.`
        : `این اقدام با اصول شخصیتی ${target.name} (${dp.archetypeLabel}) در تضاد بود، اعتمادش افت کرد و صراحتاً آن را رد کرد.`;
    reasoning.push(intelExplanation);

    aftermathSeeds.push({
      kind: 'complaint_escalation',
      delayMinutes: 60,
      targetActorId: target.id,
      severity: 55,
      triggerSummary: `واکنش منفی ${target.name} نسبت به شیوه برخورد ناهمساز با شخصیتش.`,
      effects: { trustDelta: -6, reputationCost: 5 },
    });

    return {
      feasible: true,
      feasibilityReason,
      requiredMinutes,
      utilityScore,
      utilityReason,
      consentOutcome,
      acceptanceChance: Math.min(acceptanceChance, 22),
      channel,
      escalationDelta: delta,
      intelYield: {
        canYieldUsefulInfo: false,
        reliabilityPercent,
        distortionMode: 'omission',
        explanation: intelExplanation,
      },
      aftermathSeeds,
      playerFacingReasoning: reasoning,
    };
  }

  // Case C: Layer 4 — Persistence & Escalation Loop (Player insists after prior refusal!)
  if (isPersistenceRound) {
    delta.patience = -24;
    delta.trust = -12;
    delta.respect = -10;
    delta.anger = 18;
    delta.suspicion = 14;

    const resistantArchetype =
      dp.archetype === 'calculating_manipulator' ||
      dp.archetype === 'honest_dutybound' ||
      dp.archetype === 'paranoid_observer' ||
      dp.archetype === 'loyal_protector';
    const nextPatience = cond.patience + delta.patience;

    if (resistantArchetype || nextPatience <= 18 || (sens.backfireRisk >= 55 && dp.physicalSocial.composure >= 60)) {
      consentOutcome = 'walked_out';
      delta.defiance = 20;
      delta.stress = 12;
      intelExplanation = `${target.name} در برابر پافشاری مکرر شما صبرش را از دست داد (${Math.max(0, nextPatience)}%)، عصبانی شد و جلسه را ترک کرد؛ ممکن است موضوع را به مدیر ارشد یا رقیب گزارش دهد.`;
      reasoning.push(intelExplanation);
      aftermathSeeds.push({
        kind: 'complaint_escalation',
        delayMinutes: 45,
        targetActorId: target.id,
        severity: 74,
        triggerSummary: `شکایت رسمی ${target.name} بابت اصرار و فشار مکرر بازرس.`,
        effects: {
          trustDelta: -10,
          suspicionDelta: 12,
          angerDelta: 10,
          reputationCost: 8,
        },
      });
      return {
        feasible: true,
        feasibilityReason,
        requiredMinutes,
        utilityScore,
        utilityReason,
        consentOutcome,
        acceptanceChance: Math.max(5, acceptanceChance - 15),
        channel,
        escalationDelta: delta,
        intelYield: {
          canYieldUsefulInfo: false,
          reliabilityPercent: 0,
          distortionMode: 'none',
          explanation: intelExplanation,
        },
        aftermathSeeds,
        playerFacingReasoning: reasoning,
      };
    }

    // Anxious / vulnerable / opportunist under persistence: breaks reluctantly or clams up
    const coercedThreshold = acceptanceChance + 14;
    if (
      (dp.archetype === 'anxious_bureaucrat' ||
        dp.archetype === 'vulnerable_witness' ||
        dp.archetype === 'pragmatic_opportunist') &&
      coercedThreshold >= 48
    ) {
      consentOutcome = 'accepted';
      delta.stress = 18;
      delta.fear = 14;
      if (channel === 'social_intoxication') {
        delta.sobriety = -projectedSobrietyDrop;
      }
      const nextSobriety = Math.max(5, cond.sobriety + delta.sobriety);
      const leakThreshold = clampMetric(18 + dp.physicalSocial.disinhibitionLeakRate * 0.68);
      const drunkEnoughToLeak =
        channel !== 'social_intoxication' || nextSobriety <= leakThreshold;

      distortionMode =
        nextSobriety < 25 || dp.physicalSocial.confabulationRisk >= 65
          ? 'confabulation'
          : 'exaggeration';
      reliabilityPercent = clampMetric(
        (hasUsefulSecrets ? 62 : 22) -
          Math.round(dp.physicalSocial.confabulationRisk * 0.35) -
          12
      );
      canYieldUsefulInfo = hasUsefulSecrets && drunkEnoughToLeak;
      intelExplanation = canYieldUsefulInfo
        ? `${target.name} سرانجام در برابر اصرار پیاپی کوتاه آمد، اما تحت تنش بالا و کاهش اعتماد (${delta.trust}) صحبت کرد؛ گفته او دارای ضریب اعتبار پایین (${reliabilityPercent}%) است و باید راستی‌آزمایی شود.`
        : `${target.name} زیر اصرار مجبور به همراهی شد، ولی در این وضعیت تنش‌زا نکته قابل اتکای تازه‌ای فاش نکرد.`;
      reasoning.push(intelExplanation);
    } else {
      consentOutcome = 'backfired';
      delta.defiance = 14;
      delta.stress = 10;
      reliabilityPercent = 15;
      intelExplanation = `پافشاری دوباره نتیجه معکوس داد؛ ${target.name} از اصرار شما بدبین‌تر شد (خشم +${delta.anger}) و همکاری را متوقف کرد.`;
      reasoning.push(intelExplanation);
    }

    if (channel === 'social_intoxication' && delta.sobriety < 0) {
      aftermathSeeds.push({
        kind: 'hangover_reckoning',
        delayMinutes: 120,
        targetActorId: target.id,
        severity: 70,
        triggerSummary: `فردای پس از مستی: ${target.name} به هوش می‌آید و متوجه می‌شود زیر فشار/مستی از او حرف کشیده شده است.`,
        effects: {
          trustDelta: -18,
          suspicionDelta: 22,
          angerDelta: 16,
          sobrietyRestore: 100,
          reputationCost: 6,
        },
      });
    }

    return {
      feasible: true,
      feasibilityReason,
      requiredMinutes,
      utilityScore,
      utilityReason,
      consentOutcome,
      acceptanceChance,
      channel,
      escalationDelta: delta,
      intelYield: {
        canYieldUsefulInfo,
        reliabilityPercent,
        distortionMode,
        explanation: intelExplanation,
      },
      aftermathSeeds,
      playerFacingReasoning: reasoning,
      scoreFactors,
    };
  }

  // Case D: First-attempt acceptance / conditional / resistance based on profile & trust
  const requiresVoluntaryConsent =
    channel === 'social_intoxication' ||
    channel === 'bribery_incentive' ||
    channel === 'empathy_safety' ||
    channel === 'flattery_ego' ||
    channel === 'peer_pressure';

  if (!requiresVoluntaryConsent) {
    // Unilateral action (cold room, interrogation pressure, presenting evidence, official order):
    // If susceptibility is mildly negative (-24 .. -1), subject closes up defensively; otherwise applies!
    consentOutcome = sens.susceptibility < 0 ? 'resisted' : 'accepted';
  } else if (acceptanceChance >= 48) {
    consentOutcome = 'accepted';
  } else if (acceptanceChance >= 36) {
    consentOutcome = step.intensity >= 75 ? 'conditional' : 'resisted';
  } else {
    consentOutcome = 'resisted';
  }

  if (consentOutcome === 'resisted') {
    if (channel === 'psychological_pressure') {
      // Unilateral cold-room pressure still stresses/agitates non-predatory defensive targets
      delta.stress = 10;
      delta.patience = -15;
      delta.defiance = 12;
      delta.trust = -10;
      delta.fear = 12;
      delta.suspicion = 10;
      intelExplanation = `${target.name} در واکنش به فشار اتاق سرد و تنش‌زا کاملاً تدافعی و بسته شد و از همکاری خودداری کرد؛ این فرد با فضای امن یا استدلال بهتر پاسخ می‌دهد.`;
    } else {
      delta.patience = -10;
      delta.trust = -4;
      delta.suspicion = 8;
      delta.defiance = 6;
      intelExplanation = `${target.name} (شانس پذیرش ${acceptanceChance}% · اعتماد ${relationship.trust}%) به پیشنهاد «${step.label}» بدبین است و فعلاً امتناع کرد؛ اصرار بیشتر در نوبت‌های بعدی ریسک خشم یا ترک گفتگو را بالا می‌برد.`;
    }
    reasoning.push(intelExplanation);
    return {
      feasible: true,
      feasibilityReason,
      requiredMinutes,
      utilityScore,
      utilityReason,
      consentOutcome,
      acceptanceChance,
      channel,
      escalationDelta: delta,
      intelYield: {
        canYieldUsefulInfo: false,
        reliabilityPercent: 0,
        distortionMode: 'none',
        explanation: intelExplanation,
      },
      aftermathSeeds,
      playerFacingReasoning: reasoning,
      scoreFactors,
    };
  }

  if (consentOutcome === 'conditional') {
    delta.patience = -6;
    delta.suspicion = 4;
    if (channel === 'social_intoxication') {
      delta.sobriety = -Math.round(projectedSobrietyDrop * 0.55);
      const nextSob = Math.max(25, cond.sobriety + delta.sobriety);
      reliabilityPercent = clampMetric(
        (hasUsefulSecrets ? 68 : 24) - Math.round(dp.physicalSocial.confabulationRisk * 0.4)
      );
      intelExplanation = `${target.name} با احتیاط و به‌صورت مشروط همراهی کرد (هوشیاری ${nextSob}% · شانس پذیرش ${acceptanceChance}%)؛ اما هنوز به مرز شکست کامل دفاع نرسیده است.`;
      if (delta.sobriety <= -10) {
        aftermathSeeds.push({
          kind: 'hangover_reckoning',
          delayMinutes: 90,
          targetActorId: target.id,
          severity: 52,
          triggerSummary: `بازگشت هوشیاری ${target.name} پس از نوشیدن مشروط و تردید درباره نیت بازرس.`,
          effects: {
            trustDelta: -12,
            suspicionDelta: 15,
            angerDelta: 8,
            sobrietyRestore: 100,
            reputationCost: 3,
          },
        });
      }
    } else {
      reliabilityPercent = hasUsefulSecrets ? 65 : 25;
      intelExplanation = `${target.name} پاسخ مشروط داد (پذیرش ${acceptanceChance}%) و خواستار تضمین امنیت یا دلیل روشن‌تر است.`;
      if (channel === 'empathy_safety' && hasUsefulSecrets) {
        aftermathSeeds.push({
          kind: 'delayed_regret_confess',
          delayMinutes: 35,
          targetActorId: target.id,
          severity: 45,
          triggerSummary: `${target.name} پس از تأمل روی برخورد آرام شما ممکن است داوطلبانه تماس بگیرد.`,
          effects: {
            trustDelta: 8,
            fearDelta: -6,
            respectDelta: 5,
          },
        });
      }
    }
    reasoning.push(intelExplanation);
    return {
      feasible: true,
      feasibilityReason,
      requiredMinutes,
      utilityScore,
      utilityReason,
      consentOutcome,
      acceptanceChance,
      channel,
      escalationDelta: delta,
      intelYield: {
        canYieldUsefulInfo: false,
        reliabilityPercent,
        distortionMode: 'omission',
        explanation: intelExplanation,
      },
      aftermathSeeds,
      playerFacingReasoning: reasoning,
      scoreFactors,
    };
  }

  // Accepted!
  if (channel === 'social_intoxication') {
    delta.sobriety = -projectedSobrietyDrop;
    delta.suspicion = 4;
    delta.fear = -4;
    const nextSobriety = Math.max(5, cond.sobriety + delta.sobriety);
    const leakThreshold = clampMetric(18 + dp.physicalSocial.disinhibitionLeakRate * 0.68);
    const leaked = nextSobriety <= leakThreshold;

    if (nextSobriety < 25 || dp.physicalSocial.confabulationRisk > 60) {
      distortionMode = 'confabulation';
      reliabilityPercent = Math.max(
        18,
        Math.min(42, 60 - Math.round(dp.physicalSocial.confabulationRisk * 0.55))
      );
    } else {
      distortionMode = dp.physicalSocial.confabulationRisk >= 35 ? 'omission' : 'none';
      reliabilityPercent = clampMetric(
        (hasUsefulSecrets ? 82 : 25) - Math.round(dp.physicalSocial.confabulationRisk * 0.55)
      );
    }

    canYieldUsefulInfo = hasUsefulSecrets && leaked;
    if (!hasUsefulSecrets) {
      canYieldUsefulInfo = false;
      reliabilityPercent = Math.min(reliabilityPercent, 25);
      intelExplanation = `${target.name} همراهی کرد و هوشیاری‌اش به ${nextSobriety}% کاهش یافت، اما چون اطلاعات پنهانی ندارد خروجی مفیدی برای حل پرونده تولید نشد.`;
    } else if (!leaked) {
      intelExplanation = `${target.name} نوشید و هوشیاری‌اش به ${nextSobriety}% رسید، اما به‌دلیل تحمل بالای الکل (${dp.physicalSocial.intoxicationTolerance}%) هنوز زیر آستانه لغزش زبان (${leakThreshold}%) نرفته است.`;
    } else if (distortionMode === 'confabulation') {
      intelExplanation = `${target.name} بیش‌ازحد مست شد (هوشیاری ${nextSobriety}%) و با ریسک هذیان/تحریف حرف زد؛ اطلاعات بیرون‌آمده تنها ${reliabilityPercent}% اعتبار دارد و بدون مدرک قابل استناد نیست.`;
    } else {
      intelExplanation = `${target.name} در فضای غیررسمی (هوشیاری ${nextSobriety}%) زبان گشود و سرنخی با اعتبار ${reliabilityPercent}% بروز داد؛ نیاز به تطبیق با شواهد پرونده دارد.`;
    }

    aftermathSeeds.push({
      kind: 'hangover_reckoning',
      delayMinutes: 120,
      targetActorId: target.id,
      severity: Math.min(95, 45 + Math.round(projectedSobrietyDrop * 0.6)),
      triggerSummary: `پریدن مستی ${target.name} در ادامه پرونده و واکنش نسبت به سوءاستفاده از وضعیتش.`,
      effects: {
        trustDelta: -18,
        suspicionDelta: 22,
        angerDelta: 14,
        sobrietyRestore: 100,
        reputationCost: 5,
      },
    });

    const coWitnessIds = session.actors
      .filter(
        (a) =>
          a.active &&
          a.id !== target.id &&
          a.id !== input.actor.id &&
          a.kind !== 'player' &&
          a.locationId === target.locationId
      )
      .map((a) => a.id);

    if (dp.physicalSocial.reputationSensitivity >= 65 || coWitnessIds.length > 0) {
      aftermathSeeds.push({
        kind: 'rumor_ripple',
        delayMinutes: 30,
        targetActorId: target.id,
        secondaryActorIds: coWitnessIds,
        severity: coWitnessIds.length > 0 ? 68 : 56,
        triggerSummary: `پخش خبر بیرون بردن و مست کردن ${target.name} در بین سایر افراد ساختمان.`,
        effects: {
          trustDelta: -4,
          suspicionDelta: 6,
        },
      });
    }
  } else {
    // Non-intoxication accepted channel (flattery_ego, empathy_safety, logical_evidence, bribery_incentive, psychological_pressure on anxious, etc.)
    if (channel === 'psychological_pressure') {
      delta.stress = sens.susceptibility >= 60 ? 16 : 11;
      delta.patience = -(sens.susceptibility >= 60 ? 18 : 10);
      delta.trust = -6;
      delta.fear = 10;
      delta.suspicion = 6;
    } else if (channel === 'empathy_safety') {
      delta.trust = 10;
      delta.fear = -12;
      delta.stress = -10;
      delta.suspicion = -6;
    } else if (channel === 'flattery_ego') {
      delta.egoSatisfaction = 16;
      delta.trust = 5;
      delta.defiance = -6;
    } else if (channel === 'bribery_incentive') {
      delta.trust = 4;
      delta.suspicion = 6;
      delta.respect = -4;
    } else if (channel === 'intimidation_threat') {
      delta.fear = 16;
      delta.stress = 14;
      delta.trust = -12;
      delta.anger = 10;
    } else {
      delta.trust = sens.susceptibility >= 50 ? 6 : 2;
    }

    distortionMode = sens.distortionBias >= 60 ? 'exaggeration' : sens.distortionBias >= 30 ? 'omission' : 'none';
    reliabilityPercent = clampMetric(
      (hasUsefulSecrets ? 86 : 30) - Math.round(sens.distortionBias * 0.45)
    );
    canYieldUsefulInfo = hasUsefulSecrets;
    const channelLabel = LEVERAGE_CHANNEL_LABELS[channel];
    intelExplanation = hasUsefulSecrets
      ? `${target.name} از طریق «${channelLabel}» تحت تأثیر قرار گرفت (اعتبار اطلاعاتی ${reliabilityPercent}%).`
      : `اقدام روی ${target.name} اجرا شد، اما داده پنهان جدیدی نزد او نبود.`;
  }

  reasoning.push(intelExplanation);

  return {
    feasible: true,
    feasibilityReason,
    requiredMinutes,
    utilityScore,
    utilityReason,
    consentOutcome,
    acceptanceChance,
    channel,
    escalationDelta: delta,
    intelYield: {
      canYieldUsefulInfo,
      reliabilityPercent,
      distortionMode,
      explanation: intelExplanation,
    },
    aftermathSeeds,
    playerFacingReasoning: reasoning,
    scoreFactors,
  };
}
