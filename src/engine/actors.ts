import { ensureRelationshipLedger, syncTargetFeeling } from './cognitiveStack';
import type {
  ActorState,
  ChannelSensitivity,
  CharacterDeepProfile,
  GameSession,
  LeverageChannel,
  MoodType,
  PsychologicalArchetype,
  RelationshipRecord,
} from './types';

export const MOOD_LABELS: Record<MoodType, string> = {
  CALM: 'آرام',
  ANGRY: 'عصبانی',
  ANXIOUS: 'مضطرب',
  CONFIDENT: 'مطمئن',
  SUSPICIOUS: 'مشکوک',
  DEFENSIVE: 'تدافعی',
  HOPEFUL: 'امیدوار',
  CONFUSED: 'گیج',
};

export const ARCHETYPE_LABELS: Record<PsychologicalArchetype, string> = {
  anxious_bureaucrat: 'ساختارگرا و مضطرب',
  calculating_manipulator: 'محاسبه‌گر و خونسرد',
  predatory_thrillseeker: 'شکارچی کنترل‌گر / بی‌تأثیر از فشار',
  loyal_protector: 'وفادار و محافظ',
  pragmatic_opportunist: 'عمل‌گرا و منفعت‌جو',
  paranoid_observer: 'محتاط و بدبین',
  honest_dutybound: 'وظیفه‌شناس و صادق',
  vulnerable_witness: 'شاهد حساس و نگران',
};

export const COMMUNICATION_STYLE_LABELS: Record<
  CharacterDeepProfile['communicationStyle'],
  string
> = {
  guarded: 'کوتاه، محتاط و حساب‌شده',
  verbose: 'پرحرف و جزئی‌نگر',
  sarcastic: 'کنایه‌آمیز و دفاعی',
  formal: 'رسمی و اداری',
  erratic: 'پراکنده و هیجانی',
  calm_chilling: 'خونسرد و کنترل‌گر',
};

export function clampMetric(val: number): number {
  return Math.max(0, Math.min(100, Math.round(val)));
}

function clampSigned(val: number): number {
  return Math.max(-100, Math.min(100, Math.round(val)));
}

export function getRelationship(
  session: GameSession,
  fromId: string,
  toId: string
): RelationshipRecord | undefined {
  return session.relationships.find((r) => r.fromId === fromId && r.toId === toId);
}

export function updateRelationship(
  session: GameSession,
  fromId: string,
  toId: string,
  deltas: Partial<
    Pick<
      RelationshipRecord,
      'trust' | 'suspicion' | 'loyalty' | 'respect' | 'fear' | 'anger' | 'affinity' | 'resentment'
    >
  >,
  reason: string
): RelationshipRecord {
  let rel = getRelationship(session, fromId, toId);
  if (!rel) {
    rel = {
      fromId,
      toId,
      trust: 50,
      suspicion: 20,
      loyalty: 50,
      respect: 50,
      fear: 10,
      anger: 10,
      affinity: 45,
      resentment: 10,
      historyNotes: [],
    };
    session.relationships.push(rel);
  }
  ensureRelationshipLedger(rel);
  if (deltas.trust !== undefined) rel.trust = clampMetric(rel.trust + deltas.trust);
  if (deltas.suspicion !== undefined) rel.suspicion = clampMetric(rel.suspicion + deltas.suspicion);
  if (deltas.loyalty !== undefined) rel.loyalty = clampMetric(rel.loyalty + deltas.loyalty);
  if (deltas.respect !== undefined) rel.respect = clampMetric(rel.respect + deltas.respect);
  if (deltas.fear !== undefined) rel.fear = clampMetric(rel.fear + deltas.fear);
  if (deltas.anger !== undefined) rel.anger = clampMetric(rel.anger + deltas.anger);
  if (deltas.affinity !== undefined) rel.affinity = clampMetric(rel.affinity + deltas.affinity);
  if (deltas.resentment !== undefined) rel.resentment = clampMetric(rel.resentment + deltas.resentment);
  rel.historyNotes.push(`نوبت ${session.turn}: ${reason}`);
  return rel;
}

export function updateActorMood(
  actor: ActorState,
  newMood: MoodType,
  turn: number,
  cause: string,
  source: string,
  targetActorId?: string
): void {
  if (targetActorId) {
    actor.moodTargets[targetActorId] = newMood;
    syncTargetFeeling(actor, targetActorId, newMood, {}, turn, cause);
  } else {
    const prev = actor.mood;
    actor.mood = newMood;
    actor.stateHistory.push({
      turn,
      field: 'mood',
      delta: `${prev} -> ${newMood}`,
      cause,
      source,
    });
  }
}

export function evaluateBetrayalRisk(
  session: GameSession,
  actor: ActorState,
  targetId: string
): {
  score: number;
  willBetray: boolean;
  factors: string[];
} {
  const rel = getRelationship(session, actor.id, targetId);
  const factors: string[] = [];
  let score = 0;

  // Personality contribution (weighted so calm actors stay below threshold)
  score += actor.personality.deception * 0.16;
  score += (100 - actor.personality.loyalty) * 0.16;
  score += actor.personality.ambition * 0.1;
  if (actor.hiddenAgenda) {
    score += 10;
    factors.push('دارای انگیزه پنهان ثبت‌شده');
  }

  // Relationship contribution
  if (rel) {
    score += (100 - rel.trust) * 0.16;
    score += rel.resentment * 0.2;
    score += rel.suspicion * 0.08;
    score += rel.fear * 0.06;
    if (rel.trust < 35) factors.push(`اعتماد پایین (${rel.trust}%)`);
    if (rel.resentment > 45) factors.push(`کینه بالا (${rel.resentment}%)`);
    if (rel.loyalty < 40) factors.push(`وفاداری شکننده (${rel.loyalty}%)`);
  }

  // Stress & opportunity
  if (actor.stress > 65) {
    score += 12;
    factors.push('فشار روانی و استرس بالا');
  }
  const hasSecret = session.knowledge.some(
    (k) => k.type === 'SECRET' && k.discoveredBy.includes(actor.id)
  );
  if (hasSecret) {
    score += 8;
    factors.push('دسترسی به اطلاعات حساس قابل معامله');
  }

  const finalScore = clampMetric(score);
  return {
    score: finalScore,
    willBetray: finalScore >= 72,
    factors,
  };
}

export function checkAndActivateHiddenCharacters(
  session: GameSession
): ActorState[] {
  const activated: ActorState[] = [];
  const discoveredClueIds = new Set(
    session.evidence
      .filter((e) => e.discoveredBy.length > 0)
      .map((e) => e.id)
  );
  const completedTaskIds = new Set(
    session.tasks
      .filter((t) => t.status === 'COMPLETED')
      .map((t) => t.id)
  );

  for (const actor of session.actors) {
    if (!actor.isHidden || actor.active || !actor.activationTrigger) continue;
    const t = actor.activationTrigger;
    const matchChapter = t.chapter !== undefined && session.chapter >= t.chapter;
    const matchTurn = t.minTurn !== undefined && session.turn >= t.minTurn;
    const matchClue = t.clueId !== undefined && discoveredClueIds.has(t.clueId);
    const matchTask = t.taskId !== undefined && completedTaskIds.has(t.taskId);

    if (matchChapter || matchTurn || matchClue || matchTask) {
      actor.active = true;
      actor.activatedAtTurn = session.turn;
      actor.stateHistory.push({
        turn: session.turn,
        field: 'activation',
        delta: 'hidden -> active',
        cause: `تحقق شرط فعال‌سازی: ${t.conditionLabel} (محل قبلی در Canon: ${actor.priorLocationId ?? actor.locationId})`,
        source: 'HiddenCharacterEngine',
      });
      activated.push(actor);
    }
  }
  return activated;
}

export function inferArchetypeFromActor(actor: ActorState): PsychologicalArchetype {
  const p = actor.personality;
  const text = `${actor.roleTitle} ${actor.backstory} ${actor.hiddenAgenda ?? ''}`;
  if (
    /قاتل|سریالی|زنجیره‌ای|سادیس|روان‌پریش/.test(text) ||
    (p.deception >= 85 && p.confidence >= 85 && p.riskTolerance >= 75 && p.caution <= 45)
  ) {
    return 'predatory_thrillseeker';
  }
  if (
    actor.hiddenType === 'anonymous_witness' ||
    /شاهد|ناشناس|منشی وحشت‌زده/.test(text) ||
    (p.caution >= 65 &&
      p.boldness <= 55 &&
      p.deception <= 45 &&
      !/اداری|بایگانی|مدیر|کارمند|مسئول/.test(text))
  ) {
    return 'vulnerable_witness';
  }
  if (p.deception >= 68 && p.caution >= 55) {
    return 'calculating_manipulator';
  }
  if (/نگهبان|پلیس|بازرس|سرباز|محافظ|دستیار/.test(actor.roleTitle) && p.loyalty >= 75) {
    return actor.kind === 'player' || actor.factionId === 'fac_bureau'
      ? 'loyal_protector'
      : 'honest_dutybound';
  }
  if (p.loyalty >= 75 && p.deception <= 35) {
    return 'honest_dutybound';
  }
  if (p.caution >= 72 && p.confidence <= 62) {
    return 'anxious_bureaucrat';
  }
  if (actor.decisionModel?.evidenceStyle === 'paranoid' || (p.caution >= 68 && p.cooperation <= 45)) {
    return 'paranoid_observer';
  }
  return 'pragmatic_opportunist';
}

function buildSensitivitiesForArchetype(
  archetype: PsychologicalArchetype,
  actor: ActorState
): Record<LeverageChannel, ChannelSensitivity> {
  const base = (
    sus: number,
    thr: number,
    back: number,
    dist: number
  ): ChannelSensitivity => ({
    susceptibility: clampSigned(sus),
    resistanceThreshold: clampMetric(thr),
    backfireRisk: clampMetric(back),
    distortionBias: clampMetric(dist),
  });

  switch (archetype) {
    case 'predatory_thrillseeker':
      return {
        psychological_pressure: base(-65, 92, 85, 90), // Cold room / pressure fuels ego instead of breaking
        intimidation_threat: base(-45, 90, 88, 85),
        empathy_safety: base(-20, 80, 45, 80),
        logical_evidence: base(62, 55, 35, 45),
        bribery_incentive: base(15, 75, 40, 75),
        flattery_ego: base(58, 35, 20, 60), // Vanity can trap them into boasting!
        social_intoxication: base(-15, 85, 65, 70),
        bluff_deception: base(10, 70, 55, 85),
        peer_pressure: base(-30, 85, 50, 75),
        authority_order: base(-40, 90, 80, 80),
      };
    case 'calculating_manipulator':
      return {
        psychological_pressure: base(24, 58, 52, 65),
        intimidation_threat: base(18, 62, 68, 70),
        empathy_safety: base(35, 45, 18, 45),
        logical_evidence: base(78, 38, 22, 20),
        bribery_incentive: base(42, 48, 30, 55),
        flattery_ego: base(46, 36, 20, 45),
        social_intoxication: base(32, 54, 42, 48),
        bluff_deception: base(40, 50, 58, 60),
        peer_pressure: base(48, 45, 32, 40),
        authority_order: base(30, 55, 45, 40),
      };
    case 'anxious_bureaucrat':
      return {
        psychological_pressure: base(72, 28, 25, 30),
        intimidation_threat: base(65, 34, 42, 35),
        empathy_safety: base(68, 22, 8, 12),
        logical_evidence: base(82, 25, 10, 10),
        bribery_incentive: base(18, 65, 55, 25),
        flattery_ego: base(35, 38, 12, 18),
        social_intoxication: base(58, 34, 30, 45),
        bluff_deception: base(62, 32, 36, 25),
        peer_pressure: base(66, 30, 22, 20),
        authority_order: base(78, 20, 15, 10),
      };
    case 'vulnerable_witness':
      return {
        psychological_pressure: base(-25, 68, 72, 50), // Pressure scares them into shutting down!
        intimidation_threat: base(-35, 72, 80, 55),
        empathy_safety: base(86, 18, 5, 10),        // Warmth & protection unlocks everything
        logical_evidence: base(58, 35, 12, 15),
        bribery_incentive: base(22, 58, 35, 30),
        flattery_ego: base(30, 35, 10, 15),
        social_intoxication: base(28, 55, 55, 60),
        bluff_deception: base(18, 55, 50, 40),
        peer_pressure: base(35, 45, 30, 25),
        authority_order: base(48, 38, 25, 18),
      };
    case 'honest_dutybound':
      return {
        psychological_pressure: base(-10, 65, 62, 12),
        intimidation_threat: base(-28, 75, 78, 15),
        empathy_safety: base(64, 24, 6, 8),
        logical_evidence: base(88, 18, 6, 5),
        bribery_incentive: base(-55, 92, 92, 15),
        flattery_ego: base(24, 48, 15, 10),
        social_intoxication: base(12, 68, 60, 35),
        bluff_deception: base(15, 62, 65, 20),
        peer_pressure: base(38, 45, 22, 10),
        authority_order: base(82, 22, 12, 6),
      };
    case 'loyal_protector':
      return {
        psychological_pressure: base(14, 64, 58, 28),
        intimidation_threat: base(-12, 74, 76, 30),
        empathy_safety: base(76, 22, 8, 12),
        logical_evidence: base(74, 26, 12, 10),
        bribery_incentive: base(8, 78, 65, 25),
        flattery_ego: base(28, 42, 14, 15),
        social_intoxication: base(26, 58, 46, 38),
        bluff_deception: base(28, 55, 48, 28),
        peer_pressure: base(52, 42, 26, 22),
        authority_order: base(62, 34, 24, 12),
      };
    case 'paranoid_observer':
      return {
        psychological_pressure: base(-15, 72, 75, 55),
        intimidation_threat: base(-30, 78, 84, 60),
        empathy_safety: base(70, 34, 14, 20),
        logical_evidence: base(76, 32, 18, 18),
        bribery_incentive: base(30, 56, 48, 45),
        flattery_ego: base(20, 52, 30, 35),
        social_intoxication: base(15, 72, 68, 52),
        bluff_deception: base(-10, 68, 76, 50),
        peer_pressure: base(25, 55, 42, 35),
        authority_order: base(42, 48, 38, 25),
      };
    case 'pragmatic_opportunist':
    default:
      return {
        psychological_pressure: base(32, 52, 42, 45),
        intimidation_threat: base(44, 48, 54, 48),
        empathy_safety: base(42, 38, 14, 25),
        logical_evidence: base(72, 32, 18, 18),
        bribery_incentive: base(78, 28, 18, 35),
        flattery_ego: base(48, 34, 16, 32),
        social_intoxication: base(62, 38, 32, 46),
        bluff_deception: base(46, 46, 44, 48),
        peer_pressure: base(52, 40, 28, 30),
        authority_order: base(46, 44, 34, 28),
      };
  }
}

export function buildDefaultDeepProfile(actor: ActorState): CharacterDeepProfile {
  const archetype = inferArchetypeFromActor(actor);
  const p = actor.personality;
  const communicationStyle: CharacterDeepProfile['communicationStyle'] =
    archetype === 'predatory_thrillseeker'
      ? 'calm_chilling'
      : archetype === 'calculating_manipulator'
        ? 'guarded'
        : archetype === 'anxious_bureaucrat' || archetype === 'honest_dutybound'
          ? 'formal'
          : archetype === 'vulnerable_witness'
            ? 'erratic'
            : p.boldness >= 70
              ? 'sarcastic'
              : 'verbose';

  const intoxicationTolerance = clampMetric(
    archetype === 'predatory_thrillseeker'
      ? 84
      : archetype === 'calculating_manipulator'
        ? 68
        : archetype === 'anxious_bureaucrat'
          ? 28
          : 40 + p.confidence * 0.32 - p.caution * 0.1
  );

  const disinhibitionLeakRate = clampMetric(
    archetype === 'predatory_thrillseeker'
      ? 18
      : archetype === 'honest_dutybound'
        ? 62
        : 35 + (100 - p.caution) * 0.45
  );

  const confabulationRisk = clampMetric(
    archetype === 'vulnerable_witness'
      ? 52
      : archetype === 'predatory_thrillseeker'
        ? 75
        : 18 + p.deception * 0.42
  );

  const composure = clampMetric(
    archetype === 'predatory_thrillseeker'
      ? 92
      : 30 + p.confidence * 0.45 + p.caution * 0.15
  );

  const reputationSensitivity = clampMetric(
    archetype === 'anxious_bureaucrat' || archetype === 'calculating_manipulator'
      ? 80
      : 35 + p.ambition * 0.4
  );

  const socialOpenness = clampMetric(
    archetype === 'vulnerable_witness' || archetype === 'paranoid_observer'
      ? 26
      : 28 + p.cooperation * 0.45 + p.riskTolerance * 0.15
  );

  const habits =
    archetype === 'predatory_thrillseeker'
      ? ['خونسردی غیرعادی در بحران', 'تحلیل رفتار طرف مقابل']
      : archetype === 'calculating_manipulator'
        ? ['قهوه سیاه در شیفت‌های دیرهنگام', 'مرتب‌سازی وسواس‌گونه یادداشت‌ها']
        : archetype === 'honest_dutybound'
          ? ['ثبت دقیق زمان و وقایع در دفترچه', 'پایبندی به آیین‌نامه']
          : archetype === 'vulnerable_witness'
            ? ['کار در سکوت شبانه', 'اجتناب از تنش مستقیم']
            : ['معاشرت حساب‌شده', 'سنجیدن سود و زیان پیش از تصمیم'];

  return {
    archetype,
    archetypeLabel: ARCHETYPE_LABELS[archetype],
    traitsSummary: `${ARCHETYPE_LABELS[archetype]} · ${COMMUNICATION_STYLE_LABELS[communicationStyle]}`,
    moralCode: actor.motivation.redLines[0] ?? 'حفظ امنیت و منافع شخصی',
    communicationStyle,
    triggers: actor.motivation.fears.slice(0, 3),
    comfortZones: actor.motivation.interests.slice(0, 3),
    channelSensitivities: buildSensitivitiesForArchetype(archetype, actor),
    physicalSocial: {
      intoxicationTolerance,
      disinhibitionLeakRate,
      confabulationRisk,
      composure,
      reputationSensitivity,
      socialOpenness,
      habits,
      currentCondition: {
        sobriety: 100,
        paranoia: clampMetric(p.caution * 0.45 + (archetype === 'paranoid_observer' ? 28 : 8)),
        patience: clampMetric(82 - actor.stress * 0.35),
        defiance: clampMetric(p.deception * 0.3 + (archetype === 'predatory_thrillseeker' ? 45 : 15)),
        egoSatisfaction: archetype === 'predatory_thrillseeker' ? 68 : 42,
      },
    },
    resistanceState: {},
    revealedTraitsForPlayer: actor.kind === 'player' ? ['archetype', 'habits', 'composure'] : [],
  };
}

export function ensureActorDeepProfile(actor: ActorState): CharacterDeepProfile {
  if (!actor.deepProfile) {
    actor.deepProfile = buildDefaultDeepProfile(actor);
  } else {
    const fallback = buildDefaultDeepProfile(actor);
    actor.deepProfile = {
      ...fallback,
      ...actor.deepProfile,
      channelSensitivities: {
        ...fallback.channelSensitivities,
        ...(actor.deepProfile.channelSensitivities ?? {}),
      },
      physicalSocial: {
        ...fallback.physicalSocial,
        ...(actor.deepProfile.physicalSocial ?? {}),
        currentCondition: {
          ...fallback.physicalSocial.currentCondition,
          ...(actor.deepProfile.physicalSocial?.currentCondition ?? {}),
        },
      },
      resistanceState: actor.deepProfile.resistanceState ?? {},
      revealedTraitsForPlayer: actor.deepProfile.revealedTraitsForPlayer ?? [],
    };
  }
  return actor.deepProfile;
}

export function ensureAllActorDeepProfiles(session: GameSession): void {
  for (const actor of session.actors) {
    ensureActorDeepProfile(actor);
  }
}

export function revealProfileTraitsFromObservation(
  actor: ActorState,
  traitKeys: string[]
): void {
  const dp = ensureActorDeepProfile(actor);
  for (const tk of traitKeys) {
    if (!dp.revealedTraitsForPlayer.includes(tk)) {
      dp.revealedTraitsForPlayer.push(tk);
    }
  }
}

