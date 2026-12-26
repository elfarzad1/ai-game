import { checkTextAgainstHistoricalTechRegistry } from './historicalTechRegistry';
import type {
  ActionIntent,
  ActorQuestionItem,
  ActorState,
  BeliefRecord,
  CharacterCognitiveProfile,
  CharacterIdentityEvolution,
  CharacterReactionProposal,
  EpistemicStatus,
  GameEvent,
  GameSession,
  InterrogationTone,
  L0GateResult,
  L1ImmutablePersonality,
  L2InterestProfile,
  L3ExtendedState,
  LocationDef,
  MemoryTierEntry,
  MoodType,
  RelationshipLedger,
  RelationshipRecord,
  ResolvedStepEffect,
  WorldHighlightEntry,
} from './types';

function stableHash36(text: string): string {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function clamp01(val: number): number {
  return Math.max(0, Math.min(100, Math.round(val)));
}

function clampSigned(val: number): number {
  return Math.max(-100, Math.min(100, Math.round(val)));
}

export function buildL1PersonalityFromActor(actor: ActorState): L1ImmutablePersonality {
  const p = actor.personality;
  const dm = actor.decisionModel;
  const arch = actor.deepProfile?.archetype;

  const isAnalytical = dm?.evidenceStyle === 'analytical';
  const isIntuitive = dm?.evidenceStyle === 'intuitive';
  const isParanoid = dm?.evidenceStyle === 'paranoid';
  const isPredatory = arch === 'predatory_thrillseeker';
  const isDuty = arch === 'honest_dutybound' || arch === 'loyal_protector';
  const isAnxious = arch === 'anxious_bureaucrat' || arch === 'vulnerable_witness';

  const calmness = clamp01(
    isPredatory ? 90 : isAnxious ? 32 : 45 + p.caution * 0.25 + p.confidence * 0.2 - p.riskTolerance * 0.1
  );
  const irritability = clamp01(
    isPredatory ? 28 : isAnxious ? 55 : 35 + (100 - p.cooperation) * 0.35 + (100 - p.caution) * 0.15
  );
  const emotionalStability = clamp01(
    isPredatory ? 86 : isAnxious ? 36 : 40 + p.confidence * 0.3 + p.loyalty * 0.2
  );
  const honesty = clamp01(100 - p.deception * 0.85 + (isDuty ? 10 : 0));
  const altruism = clamp01(
    isDuty ? 78 : isPredatory ? 15 : 30 + p.loyalty * 0.35 + p.cooperation * 0.25 - p.ambition * 0.15
  );
  const selfInterest = clamp01(
    isPredatory ? 88 : 30 + (dm?.selfInterestWeight ?? 0.5) * 50 + p.ambition * 0.2 - altruism * 0.15
  );

  return Object.freeze({
    immutable: true,
    calmness,
    irritability,
    emotionalStability,
    boldness: clamp01(p.boldness),
    caution: clamp01(p.caution),
    impulsivity: clamp01(100 - p.caution * 0.65 + p.riskTolerance * 0.25),
    patience: clamp01(isAnxious ? 42 : 40 + p.caution * 0.4 + p.adaptability * 0.15),
    empathy: clamp01(isPredatory ? 14 : 28 + p.cooperation * 0.4 + p.loyalty * 0.2),
    cooperation: clamp01(p.cooperation),
    independence: clamp01(35 + p.boldness * 0.35 + (100 - p.cooperation) * 0.25),
    dominance: clamp01(25 + p.confidence * 0.4 + p.ambition * 0.3),
    honesty,
    loyalty: clamp01(p.loyalty),
    responsibility: clamp01(isDuty ? 85 : 38 + p.loyalty * 0.35 + p.caution * 0.2),
    moralCodeStrength: clamp01(isPredatory ? 12 : isDuty ? 88 : 32 + honesty * 0.35 + p.loyalty * 0.25),
    analytical: clamp01(isAnalytical ? 82 : 45 + p.caution * 0.3),
    intuition: clamp01(isIntuitive ? 80 : 42 + p.adaptability * 0.3),
    curiosity: clamp01(40 + p.adaptability * 0.3 + p.riskTolerance * 0.2),
    cognitiveFlexibility: clamp01(p.adaptability),
    ambition: clamp01(p.ambition),
    achievementDrive: clamp01(35 + p.ambition * 0.45 + p.confidence * 0.2),
    selfInterest,
    altruism,
    resilience: clamp01(38 + p.confidence * 0.35 + p.adaptability * 0.2),
    selfControl: clamp01(isPredatory ? 88 : 36 + p.caution * 0.45),
    ambiguityTolerance: clamp01(isParanoid ? 28 : 35 + p.adaptability * 0.4 + p.riskTolerance * 0.15),
    formality: clamp01(isDuty || arch === 'anxious_bureaucrat' ? 76 : 45 + p.caution * 0.2),
    verbosity: clamp01(arch === 'calculating_manipulator' ? 36 : 42 + p.cooperation * 0.3),
    sarcasm: clamp01(isPredatory ? 68 : 20 + p.deception * 0.3 + p.boldness * 0.15),
    directness: clamp01(100 - p.deception * 0.55 + p.boldness * 0.2),
  } satisfies L1ImmutablePersonality);
}

/**
 * Returns effective trait value: immutable L1 baseline + any rare recorded IdentityEvolution shifts.
 */
export function getEffectiveL1Trait(
  actor: ActorState,
  traitKey: keyof Omit<L1ImmutablePersonality, 'immutable'>
): number {
  const cog = actor.cognitive;
  const base = cog?.l1Personality
    ? Number(cog.l1Personality[traitKey])
    : Number(buildL1PersonalityFromActor(actor)[traitKey]);
  const deltaSum = (actor.identityEvolution ?? [])
    .filter((ev) => ev.traitKey === traitKey)
    .reduce((acc, ev) => acc + ev.delta, 0);
  return clamp01(base + deltaSum);
}

/**
 * Pure read-only view of an actor's cognitive stack (NEVER mutates `actor`).
 */
export function getReadOnlyCognitiveView(
  actor: ActorState,
  session?: GameSession
): CharacterCognitiveProfile {
  if (actor.cognitive && actor.cognitive.l1Personality && actor.cognitive.l2Interests && actor.cognitive.l3State && actor.cognitive.memoryStore) {
    return actor.cognitive;
  }
  const legacyMemories = (actor.memory ?? []).map((m, idx): MemoryTierEntry => ({
    id: `mem_leg_${actor.id}_${idx}`,
    turn: m.turn,
    gameTimeMinutes: session?.gameTimeMinutes ?? m.turn * 15,
    tier: idx < (actor.memory?.length ?? 0) - 4 ? 'long_term' : 'short_term',
    summary: m.summary,
    actorIds: m.actorId ? [m.actorId] : [],
    emotionalImpact: 25,
    weight: 40,
    tags: ['legacy'],
  }));
  const defaultMem = {
    shortTerm: legacyMemories.filter((m) => m.tier === 'short_term'),
    longTerm: legacyMemories.filter((m) => m.tier === 'long_term'),
    personalHighlights: [] as MemoryTierEntry[],
    archivedHighlights: [] as MemoryTierEntry[],
  };
  return {
    version: actor.cognitive?.version ?? 1,
    l1Personality: actor.cognitive?.l1Personality ?? buildL1PersonalityFromActor(actor),
    l2Interests: actor.cognitive?.l2Interests ?? buildDefaultL2Interests(actor),
    l3State: actor.cognitive?.l3State
      ? {
          ...actor.cognitive.l3State,
          perTargetFeelings: actor.cognitive.l3State.perTargetFeelings ?? {},
        }
      : buildDefaultL3State(actor),
    memoryStore: actor.cognitive?.memoryStore
      ? {
          shortTerm: actor.cognitive.memoryStore.shortTerm ?? [],
          longTerm: actor.cognitive.memoryStore.longTerm ?? [],
          personalHighlights: actor.cognitive.memoryStore.personalHighlights ?? [],
          archivedHighlights: actor.cognitive.memoryStore.archivedHighlights ?? [],
        }
      : defaultMem,
    activeGoals:
      actor.cognitive?.activeGoals ??
      [actor.motivation.primaryGoal, ...actor.motivation.secondaryGoals.slice(0, 2)].filter(Boolean),
    openQuestions: actor.cognitive?.openQuestions ?? [],
    lastUpdatedTurn: actor.cognitive?.lastUpdatedTurn ?? session?.turn ?? 0,
  };
}

/**
 * Pure read-only relationship snapshot (NEVER mutates `rel`).
 */
export function getReadOnlyRelationshipView(rel: RelationshipRecord): RelationshipRecord & { ledger: RelationshipLedger } {
  return {
    ...rel,
    gratitude: rel.gratitude ?? Math.round(rel.affinity * 0.5),
    attachment: rel.attachment ?? Math.round((rel.affinity + rel.loyalty) * 0.4),
    dependence: rel.dependence ?? Math.round(rel.loyalty * 0.35),
    protectiveness: rel.protectiveness ?? Math.round((rel.loyalty + rel.affinity) * 0.35),
    rivalry: rel.rivalry ?? Math.round(rel.suspicion * 0.4),
    jealousy: rel.jealousy ?? Math.round(rel.resentment * 0.35),
    obligation: rel.obligation ?? Math.round(rel.loyalty * 0.3),
    ledger: rel.ledger ?? {
      favorsReceived: [],
      harmsSuffered: [],
      debtsOwed: [],
      promisesMade: [],
      sharedMemories: [],
      sharedInterests: [],
      conflictingInterests: [],
    },
  };
}

/**
 * Records rare deep personality shifts in the separate CharacterIdentityEvolution layer
 * without ever mutating L1ImmutablePersonality.
 */
export function recordCharacterIdentityEvolution(
  actor: ActorState,
  session: GameSession,
  params: {
    traitKey: keyof Omit<L1ImmutablePersonality, 'immutable'>;
    delta: number;
    reason: string;
    sourceEventId?: string;
  }
): CharacterIdentityEvolution {
  const cog = ensureActorCognitiveStack(actor, session);
  actor.identityEvolution ??= [];
  const fromValue = getEffectiveL1Trait(actor, params.traitKey);
  const toValue = clamp01(fromValue + params.delta);
  const entry: CharacterIdentityEvolution = {
    id: `idev_${actor.id}_${params.traitKey}_${session.turn}_${actor.identityEvolution.length}`,
    turn: session.turn,
    gameTimeMinutes: session.gameTimeMinutes,
    traitKey: params.traitKey,
    delta: params.delta,
    fromValue,
    toValue,
    reason: params.reason,
    sourceEventId: params.sourceEventId,
  };
  actor.identityEvolution.push(entry);
  cog.lastUpdatedTurn = session.turn;
  return entry;
}

function buildDefaultL2Interests(actor: ActorState): L2InterestProfile {
  const m = actor.motivation;
  const selfVsGroupPriority = clamp01(
    Math.round(
      ((actor.decisionModel?.selfInterestWeight ?? 0.5) /
        Math.max(0.1, (actor.decisionModel?.selfInterestWeight ?? 0.5) + (actor.decisionModel?.groupInterestWeight ?? 0.5))) *
        100
    )
  );
  return {
    currentNeeds: m.interests.length > 0 ? [...m.interests.slice(0, 4)] : [m.primaryGoal],
    atRiskAssets: m.fears.length > 0 ? [...m.fears.slice(0, 4)] : ['امنیت و جایگاه حرفه‌ای'],
    potentialGains: m.secondaryGoals.length > 0 ? [...m.secondaryGoals.slice(0, 4)] : [m.primaryGoal],
    decisionSwitchCost: clamp01(35 + actor.personality.caution * 0.4),
    selfVsGroupPriority,
    survivalInstinct: clamp01(45 + actor.personality.caution * 0.35 - actor.personality.riskTolerance * 0.15),
  };
}

function buildDefaultL3State(actor: ActorState): L3ExtendedState {
  const perTargetFeelings: L3ExtendedState['perTargetFeelings'] = {};
  for (const [targetId, targetMood] of Object.entries(actor.moodTargets ?? {})) {
    perTargetFeelings[targetId] = {
      mood: targetMood,
      warmth: targetMood === 'HOPEFUL' || targetMood === 'CALM' ? 60 : 35,
      hostility: targetMood === 'ANGRY' || targetMood === 'DEFENSIVE' ? 55 : 15,
      caution: targetMood === 'SUSPICIOUS' || targetMood === 'ANXIOUS' ? 65 : 30,
      updatedAtTurn: 0,
    };
  }
  return {
    fear: clamp01(actor.mood === 'ANXIOUS' ? 58 : actor.stress * 0.45),
    anger: clamp01(actor.mood === 'ANGRY' ? 68 : actor.stress * 0.25),
    calmness: clamp01(Math.max(10, 88 - actor.stress * 0.72)),
    hope: clamp01(actor.mood === 'HOPEFUL' ? 72 : Math.max(18, 60 - actor.stress * 0.3)),
    injury: 0,
    pressureTolerance: clamp01(40 + actor.personality.confidence * 0.35 + actor.readiness * 0.2),
    perTargetFeelings,
  };
}

export function ensureRelationshipLedger(rel: RelationshipRecord): RelationshipRecord {
  if (rel.gratitude === undefined) rel.gratitude = Math.round(rel.affinity * 0.5);
  if (rel.attachment === undefined) rel.attachment = Math.round((rel.affinity + rel.loyalty) * 0.4);
  if (rel.dependence === undefined) rel.dependence = Math.round(rel.loyalty * 0.35);
  if (rel.protectiveness === undefined) rel.protectiveness = Math.round((rel.loyalty + rel.affinity) * 0.35);
  if (rel.rivalry === undefined) rel.rivalry = Math.round(rel.suspicion * 0.4);
  if (rel.jealousy === undefined) rel.jealousy = Math.round(rel.resentment * 0.35);
  if (rel.obligation === undefined) rel.obligation = Math.round(rel.loyalty * 0.3);
  if (!rel.ledger) {
    rel.ledger = {
      favorsReceived: [],
      harmsSuffered: [],
      debtsOwed: [],
      promisesMade: [],
      sharedMemories: [],
      sharedInterests: [],
      conflictingInterests: [],
    };
  }
  return rel;
}

export function ensureActorCognitiveStack(
  actor: ActorState,
  session?: GameSession
): CharacterCognitiveProfile {
  if (!actor.cognitive) {
    const legacyMemories = (actor.memory ?? []).map((m, idx): MemoryTierEntry => ({
      id: `mem_leg_${actor.id}_${idx}`,
      turn: m.turn,
      gameTimeMinutes: (session?.gameTimeMinutes ?? m.turn * 15),
      tier: idx < (actor.memory?.length ?? 0) - 4 ? 'long_term' : 'short_term',
      summary: m.summary,
      actorIds: m.actorId ? [m.actorId] : [],
      emotionalImpact: 25,
      weight: 40,
      tags: ['legacy'],
    }));

    actor.cognitive = {
      version: 1,
      l1Personality: buildL1PersonalityFromActor(actor),
      l2Interests: buildDefaultL2Interests(actor),
      l3State: buildDefaultL3State(actor),
      memoryStore: {
        shortTerm: legacyMemories.filter((m) => m.tier === 'short_term'),
        longTerm: legacyMemories.filter((m) => m.tier === 'long_term'),
        personalHighlights: [],
        archivedHighlights: [],
      },
      activeGoals: [
        actor.motivation.primaryGoal,
        ...actor.motivation.secondaryGoals.slice(0, 2),
      ].filter(Boolean),
      openQuestions: [],
      lastUpdatedTurn: session?.turn ?? 0,
    };
  } else {
    // Hydrate partial cognitive payloads safely and enforce runtime freeze on L1
    if (!actor.cognitive.l1Personality) {
      actor.cognitive.l1Personality = buildL1PersonalityFromActor(actor);
    } else if (!Object.isFrozen(actor.cognitive.l1Personality)) {
      actor.cognitive.l1Personality = Object.freeze({
        ...actor.cognitive.l1Personality,
        immutable: true,
      });
    }
    if (!actor.cognitive.l2Interests) {
      actor.cognitive.l2Interests = buildDefaultL2Interests(actor);
    }
    if (!actor.cognitive.l3State) {
      actor.cognitive.l3State = buildDefaultL3State(actor);
    }
    if (!actor.cognitive.l3State.perTargetFeelings) {
      actor.cognitive.l3State.perTargetFeelings = {};
    }
    if (!actor.cognitive.memoryStore) {
      actor.cognitive.memoryStore = {
        shortTerm: [],
        longTerm: [],
        personalHighlights: [],
        archivedHighlights: [],
      };
    } else {
      actor.cognitive.memoryStore.shortTerm ??= [];
      actor.cognitive.memoryStore.longTerm ??= [];
      actor.cognitive.memoryStore.personalHighlights ??= [];
      actor.cognitive.memoryStore.archivedHighlights ??= [];
    }
    actor.cognitive.activeGoals ??= [actor.motivation.primaryGoal].filter(Boolean);
    actor.cognitive.openQuestions ??= [];
  }
  actor.identityEvolution ??= [];
  return actor.cognitive;
}

export function hydrateActorCognitiveStack(
  actor: ActorState,
  session?: GameSession
): CharacterCognitiveProfile {
  return ensureActorCognitiveStack(actor, session);
}

export function ensureAllActorsCognitiveStack(session: GameSession): void {
  session.worldHighlights ??= [];
  session.processedCognitiveEventIds ??= [];
  for (const actor of session.actors) {
    ensureActorCognitiveStack(actor, session);
  }
  for (const rel of session.relationships) {
    ensureRelationshipLedger(rel);
  }
}

/**
 * L0 — World Logic, 8-Gate Reality Check (Capability, Accessibility, Skill, Authority, Resource, Era, InfoAccess, Time).
 * Checks objective reality constraints BEFORE any L1-L7 preference or motivation logic.
 */
export function evaluateL0ActorGate(
  session: GameSession,
  actor: ActorState,
  intent: ActionIntent,
  rawClause: string,
  targetLocation?: LocationDef,
  targetActor?: ActorState
): L0GateResult {
  const cog = ensureActorCognitiveStack(actor, session);
  const reasons: string[] = [];
  const warnings: string[] = [];
  let actorCapabilityOk = actor.active;
  let accessibilityOk = true;
  let skillOk = true;
  let authorityOk = true;
  let resourceOk = true;
  let eraOk = true;
  let informationAccessOk = true;
  let timeFeasibilityOk = true;
  let riskModifier = 0;

  // 1. Actor Capability
  if (!actor.active) {
    reasons.push(`شخصیت «${actor.name}» در حال حاضر فعال نیست.`);
  }

  const injury = cog.l3State.injury ?? 0;
  const isPhysicalIntent =
    intent === 'MOVE' ||
    intent === 'STEALTH_ACT' ||
    intent === 'INVESTIGATE' ||
    intent === 'ALLOCATE_RESOURCE' ||
    intent === 'SABOTAGE_BETRAY';

  if (injury >= 85 && isPhysicalIntent) {
    actorCapabilityOk = false;
    reasons.push(
      `مصدومیت شدید (${injury}%) امکان انجام اقدام میدانی یا حرکت برای ${actor.name} را سلب کرده است.`
    );
  } else if (injury >= 55 && isPhysicalIntent) {
    riskModifier += 22;
    warnings.push(`مصدومیت (${injury}%) باعث افت توان عملیاتی می‌شود.`);
  }

  if (actor.fatigue >= 95 && intent !== 'REST_RECOVER' && intent !== 'TEAM_BRIEF') {
    actorCapabilityOk = false;
    reasons.push(`خستگی مفرط (${actor.fatigue}%) اجازه ادامه اقدام را بدون استراحت نمی‌دهد.`);
  } else if (actor.fatigue >= 75 && isPhysicalIntent) {
    riskModifier += 15;
    warnings.push(`خستگی بالا (${actor.fatigue}%) ریسک خطا را افزایش می‌دهد.`);
  }

  // 2. Location & Target Accessibility (strict: STEALTH_ACT cannot blindly bypass inaccessible locations!)
  if (targetLocation && !targetLocation.accessible) {
    accessibilityOk = false;
    reasons.push(`دسترسی به «${targetLocation.name}» مسدود یا قفل است.`);
  }

  if (targetActor) {
    const isHiddenUndiscovered =
      actor.kind === 'player' &&
      (targetActor.kind === 'hidden_npc' || targetActor.isHidden === true) &&
      targetActor.discoveredByPlayer === false &&
      targetActor.locationId !== actor.locationId;
    if (!targetActor.active || isHiddenUndiscovered) {
      accessibilityOk = false;
      reasons.push(`شخصیت «${targetActor.name}» در صحنه فعال یا کشف‌شده نیست.`);
    }
  }

  // 3. Authority check (P0-06): strictly separate REQUEST_APPROVAL (always allowed),
  // GRANT_APPROVAL (requires sufficient authority), and EXECUTE_AUTHORIZED_ORDER.
  const norm = rawClause.toLowerCase();
  const org = session.organizations.find((o) => o.factionId === actor.factionId);
  const isGrantingApproval =
    /صدور\s*مجوز|تأیید\s*رسمی\s*می‌کنم|تایید\s*رسمی\s*می‌کنم|مجوز\s*صادر\s*می‌کنم|اجازه\s*رسمی\s*می‌دهم|grant\s*approval/.test(norm);
  const isExecutingRestrictedOrder =
    /بازداشت\s*رسمی|دستگیری\s*رسمی|حکم\s*قضایی|مصادره\s*رسمی|توقیف\s*اموال\s*کلان|بازداشت\s*بدون\s*حکم|مصادره\s*فوری/.test(norm);
  const isRequestingApproval =
    intent === 'REQUEST_APPROVAL' && !isGrantingApproval && !isExecutingRestrictedOrder;

  if (org && !isRequestingApproval) {
    if (org.authorityLevel <= 1 && (isGrantingApproval || isExecutingRestrictedOrder)) {
      authorityOk = false;
      reasons.push(
        `سطح اختیار سازمانی ${actor.name} (${org.authorityLevel}) برای صدور مجوز یا اجرای حکم رسمی کافی نیست؛ ابتدا درخواست مجوز (REQUEST_APPROVAL) بدهید.`
      );
    } else if (
      org.authorityLevel <= 2 &&
      /حکم\s*قضایی\s*قطعی|بازداشت\s*بدون\s*حکم|توقیف\s*اموال\s*کلان|مصادره\s*فوری/.test(norm)
    ) {
      authorityOk = false;
      reasons.push(
        `سطح اختیار فعلی (${org.authorityLevel}) اجازه اجرای این فرمان قطعی را بدون درخواست مجوز بالاتر نمی‌دهد.`
      );
    }
  }

  // 4. Era check (L0 Historical World Logic via shared historicalTechRegistry)
  const eraAudit = checkTextAgainstHistoricalTechRegistry(rawClause, session.storyYear ?? 2026);
  if (!eraAudit.ok) {
    eraOk = false;
    reasons.push(
      eraAudit.summaryReason ??
        `فناوری ذکرشده با سال وقوع داستان (${session.storyYear ?? 2026}) سازگار نیست.`
    );
  }

  // 5. Resource check
  const budget = session.resources.find(
    (r) => r.ownerId === actor.factionId && r.category === 'financial'
  );
  if (budget && budget.currentAmount <= budget.reservedAmount && intent === 'ALLOCATE_RESOURCE') {
    resourceOk = false;
    reasons.push('بودجه آزاد برای اعزام یا تخصیص نیروی جدید وجود ندارد.');
  }

  // 6. Skill check for complex technical/forensic actions
  const needsSpecialist = /کالبدشکافی|سم‌شناسی|سم شناسی|تحلیل مالی پیچیده|رمزگشایی|هک پیشرفته|جراحی/.test(norm);
  const hasTeamSpecialist =
    Boolean(actor.expertise) ||
    session.actors.some(
      (a) => a.active && a.factionId === actor.factionId && a.isDynamicallySpawned && Boolean(a.expertise)
    );
  const intScore = session.playerCharacterProfile?.finalStats?.INT ?? 12;
  if (needsSpecialist && !hasTeamSpecialist && (actor.kind !== 'player' || intScore < 10)) {
    skillOk = false;
    reasons.push('این اقدام تخصصی نیازمند حضور کارشناس ذی‌صلاح یا مهارت تخصصی کافی است.');
  } else if (/قفل گاوصندوق|انگشت نگاری|سم شناسی|تحلیل مالی/.test(norm) && !hasTeamSpecialist) {
    riskModifier += 10;
    warnings.push('اقدام تخصصی بدون حضور کارشناس رسمی ریسک دقت پایین‌تر دارد.');
  }

  // 7. Information access check for knowledge sharing
  if (intent === 'SHARE_KNOWLEDGE') {
    const actorHasShareableFact = session.knowledge.some(
      (k) =>
        k.type !== 'PUBLIC' &&
        (k.ownerIds.includes(actor.id) ||
          k.ownerIds.includes(actor.factionId) ||
          k.discoveredBy.includes(actor.id) ||
          k.discoveredBy.includes(actor.factionId))
    );
    if (!actorHasShareableFact) {
      warnings.push('داده اختصاصی یا کشف‌شده‌ای برای اشتراک‌گذاری در دسترس نیست.');
    }
  }

  // 8. Time feasibility check
  const remainingMinutes = Math.max(0, (session.totalTimeMinutes ?? 240) - (session.gameTimeMinutes ?? 0));
  const minIntentMinutes =
    intent === 'INVESTIGATE' || intent === 'ALLOCATE_RESOURCE' || intent === 'REST_RECOVER'
      ? 10
      : intent === 'STEALTH_ACT' || intent === 'NEGOTIATE' || intent === 'MOVE'
        ? 5
        : 0;
  if ((session.totalTimeMinutes ?? 0) > 0 && remainingMinutes < minIntentMinutes) {
    timeFeasibilityOk = false;
    reasons.push(`زمان باقی‌مانده پرونده (${remainingMinutes} دقیقه) برای شروع این اقدام کافی نیست.`);
  }

  const physicalOk = actorCapabilityOk && accessibilityOk;
  const allowed =
    actorCapabilityOk &&
    accessibilityOk &&
    skillOk &&
    authorityOk &&
    resourceOk &&
    eraOk &&
    informationAccessOk &&
    timeFeasibilityOk;

  return {
    allowed,
    actorCapabilityOk,
    accessibilityOk,
    physicalOk,
    skillOk,
    authorityOk,
    resourceOk,
    eraOk,
    informationAccessOk,
    timeFeasibilityOk,
    reasons,
    warnings,
    riskModifier,
  };
}

/**
 * L2 × L4 Utility Calculation for helping, cooperating with, or resisting a target actor.
 */
export function evaluateActorUtilityForTarget(
  session: GameSession,
  actor: ActorState,
  targetActorId: string,
  actionKind: 'cooperate' | 'share_secret' | 'obey' | 'defend' = 'cooperate'
): {
  netUtility: number;
  cooperationScore: number;
  resistanceScore: number;
  reasons: string[];
} {
  const cog = getReadOnlyCognitiveView(actor, session);
  const relRaw = session.relationships.find(
    (r) => r.fromId === actor.id && r.toId === targetActorId
  );
  const rel = relRaw ? getReadOnlyRelationshipView(relRaw) : undefined;
  const reasons: string[] = [];

  const trust = rel?.trust ?? 50;
  const affinity = rel?.affinity ?? 45;
  const gratitude = rel?.gratitude ?? 20;
  const obligation = rel?.obligation ?? 15;
  const suspicion = rel?.suspicion ?? 20;
  const anger = rel?.anger ?? 10;
  const resentment = rel?.resentment ?? 10;
  const rivalry = rel?.rivalry ?? 10;

  let cooperationScore =
    trust * 0.35 +
    affinity * 0.2 +
    gratitude * 0.18 +
    obligation * 0.17 +
    cog.l1Personality.cooperation * 0.15;

  if (rel?.ledger?.sharedInterests?.length) {
    cooperationScore += Math.min(18, rel.ledger.sharedInterests.length * 6);
    reasons.push('هم‌راستایی منافع مشترک');
  }
  if (actionKind === 'share_secret') {
    cooperationScore += cog.l1Personality.honesty * 0.12 - cog.l2Interests.selfVsGroupPriority * 0.15;
  }

  let resistanceScore =
    suspicion * 0.32 +
    anger * 0.24 +
    resentment * 0.24 +
    rivalry * 0.14 +
    cog.l3State.fear * 0.12;

  if (rel?.ledger?.conflictingInterests?.length) {
    resistanceScore += Math.min(20, rel.ledger.conflictingInterests.length * 7);
    reasons.push('تعارض منافع فعال');
  }
  if (rel?.ledger?.harmsSuffered?.length) {
    resistanceScore += Math.min(15, rel.ledger.harmsSuffered.length * 5);
    reasons.push('سابقه آسیب دیده‌شده از طرف مقابل');
  }

  if (trust >= 65) reasons.push(`اعتماد بالا (${trust}%)`);
  if (suspicion >= 55) reasons.push(`بدبینی بالا (${suspicion}%)`);

  const netUtility = clampSigned(cooperationScore - resistanceScore);
  return {
    netUtility,
    cooperationScore: clamp01(cooperationScore),
    resistanceScore: clamp01(resistanceScore),
    reasons,
  };
}

/**
 * L4 × L1 × L2 × L0 Multi-Factor Sacrifice Willingness Calculator (P1-06).
 * Strictly separates `emotionalWillingness` (attachment/moralCode/altruism vs barriers)
 * from `physicalFeasibility` (capability + location reachability between actor and beneficiary).
 */
export function evaluateSacrificeWillingness(
  session: GameSession,
  actor: ActorState,
  beneficiaryId: string,
  threatSeverity = 60
): {
  willing: boolean;
  emotionalWillingness: boolean;
  physicalFeasibility: boolean;
  physicallyCapable: boolean;
  invalidTarget?: boolean;
  score: number;
  reason: string;
} {
  const beneficiary = beneficiaryId
    ? session.actors.find((a) => a.id === beneficiaryId)
    : undefined;
  if (!beneficiary || !beneficiary.active) {
    return {
      willing: false,
      emotionalWillingness: false,
      physicalFeasibility: false,
      physicallyCapable: false,
      invalidTarget: true,
      score: 0,
      reason: `شخصیت مقصد با شناسه «${beneficiaryId}» در صحنه فعال یا موجود نیست (INVALID_TARGET).`,
    };
  }

  const cog = getReadOnlyCognitiveView(actor, session);
  const injury = cog.l3State.injury ?? 0;

  const relRaw = session.relationships.find(
    (r) => r.fromId === actor.id && r.toId === beneficiaryId
  );
  const rel = relRaw ? getReadOnlyRelationshipView(relRaw) : undefined;

  const bond =
    (rel?.attachment ?? 20) * 0.28 +
    (rel?.protectiveness ?? 20) * 0.28 +
    (rel?.gratitude ?? 15) * 0.16 +
    (rel?.obligation ?? 15) * 0.18 +
    (rel?.loyalty ?? 40) * 0.15;
  const altruismEff = getEffectiveL1Trait(actor, 'altruism');
  const moralEff = getEffectiveL1Trait(actor, 'moralCodeStrength');
  const boldnessEff = getEffectiveL1Trait(actor, 'boldness');
  const characterDrive = altruismEff * 0.25 + moralEff * 0.22 + boldnessEff * 0.15;
  const barriers =
    cog.l2Interests.survivalInstinct * 0.28 +
    threatSeverity * 0.25 +
    injury * 0.22 +
    (rel?.resentment ?? 0) * 0.25;

  const score = clamp01(bond + characterDrive - barriers + 22);
  const emotionalWillingness = score >= 62;

  const actorLoc = session.locations.find((l) => l.id === actor.locationId);
  const targetLoc = session.locations.find((l) => l.id === beneficiary.locationId);
  const sameRoom = actor.locationId === beneficiary.locationId;
  const adjacentAccessible = Boolean(
    targetLoc &&
      targetLoc.accessible &&
      actorLoc?.connectedTo.includes(targetLoc.id) &&
      (targetLoc.securityLevel ?? 1) <= 4
  );
  const hasReactionTime = actor.fatigue < 90 && (session.totalTimeMinutes === 0 || session.gameTimeMinutes < session.totalTimeMinutes);
  const withinReach = (sameRoom || adjacentAccessible) && hasReactionTime;

  const physicalCapableBase = actor.active && injury < 85 && actor.fatigue < 95;
  const physicalFeasibility = physicalCapableBase && withinReach;

  if (!physicalCapableBase) {
    return {
      willing: false,
      emotionalWillingness,
      physicalFeasibility: false,
      physicallyCapable: false,
      score: 0,
      reason: `${actor.name} از نظر فیزیکی توان مداخله یا فداکاری ندارد (مصدومیت ${injury}%، خستگی ${actor.fatigue}%).`,
    };
  }

  if (!withinReach) {
    return {
      willing: false,
      emotionalWillingness,
      physicalFeasibility: false,
      physicallyCapable: false,
      score,
      reason: `${actor.name} به دلیل فاصله مکانی، انسداد مسیر یا نبود فرصت واکنش امکان مداخله فوری برای نجات ${beneficiary.name} را ندارد.`,
    };
  }

  const willing = emotionalWillingness && physicalFeasibility;
  const reason = willing
    ? `پیوند عاطفی و تعهد اخلاقی ${actor.name} بر غریزه حفظ بقا غلبه کرد (امتیاز ${score}/100).`
    : `سودمندی ریسک جانی، غریزه بقا یا نبودِ پیوند کافی مانع از پذیرش خطر شد (امتیاز ${score}/100).`;

  return {
    willing,
    emotionalWillingness,
    physicalFeasibility,
    physicallyCapable: physicalFeasibility,
    score,
    reason,
  };
}

/**
 * L5 — Epistemic Provenance Recorder (P1-01 bidirectional belief revision + history).
 */
export function recordActorEpistemicBelief(
  session: GameSession,
  params: {
    actorId: string;
    factId: string;
    epistemicStatus: EpistemicStatus;
    sourceActorId?: string;
    sourceLabel?: string;
    channel?: string;
    reliability?: number;
    note?: string;
    stance?: BeliefRecord['stance'];
  }
): BeliefRecord {
  const existing = session.beliefs.find(
    (b) => b.actorId === params.actorId && b.factId === params.factId
  );
  const fact = session.knowledge.find((k) => k.id === params.factId);
  const reliability = clamp01(params.reliability ?? fact?.reliability ?? 70);
  const defaultStance: BeliefRecord['stance'] =
    params.stance ??
    (params.epistemicStatus === 'false_belief'
      ? 'misinformed'
      : params.epistemicStatus === 'known_truth' || params.epistemicStatus === 'observed'
        ? 'knows_truth'
        : reliability >= 65
          ? 'knows_truth'
          : 'suspects_truth');
  const computedConfidence = clamp01(
    params.epistemicStatus === 'known_truth'
      ? Math.max(80, reliability)
      : params.epistemicStatus === 'observed'
        ? Math.max(75, reliability)
        : params.epistemicStatus === 'heard_from'
          ? reliability * 0.85
          : params.epistemicStatus === 'inferred'
            ? reliability * 0.72
            : 55
  );

  if (existing) {
    const prevStance = existing.stance;
    const prevConfidence = existing.confidence;
    const prevReliability = existing.reliability ?? prevConfidence;

    let nextConfidence = computedConfidence;
    let nextStance = defaultStance;

    const isContradictoryOrWeak =
      params.epistemicStatus === 'false_belief' ||
      defaultStance === 'misinformed' ||
      (reliability < 50 && prevConfidence > reliability);

    if (isContradictoryOrWeak) {
      // Conflicting or weak signal lowers confidence instead of preserving stale certainty
      nextConfidence = clamp01(Math.round(prevConfidence * 0.45 + Math.min(45, reliability) * 0.55));
      if (params.epistemicStatus === 'false_belief' || nextStance === 'misinformed') {
        nextStance = 'misinformed';
      } else if (prevStance === 'knows_truth' && nextConfidence < 62) {
        nextStance = 'suspects_truth';
      }
    } else if (
      params.epistemicStatus === 'known_truth' ||
      params.epistemicStatus === 'observed' ||
      reliability >= prevReliability
    ) {
      nextConfidence = clamp01(Math.max(prevConfidence, computedConfidence));
    } else {
      nextConfidence = clamp01(Math.round(prevConfidence * 0.6 + computedConfidence * 0.4));
    }

    existing.revisionHistory ??= [];
    if (prevStance !== nextStance || prevConfidence !== nextConfidence) {
      existing.revisionHistory.push({
        turn: session.turn,
        gameTimeMinutes: session.gameTimeMinutes,
        previousStance: prevStance,
        nextStance,
        previousConfidence: prevConfidence,
        nextConfidence,
        reason: params.note ?? `بازنگری باور بر پایه ${params.channel ?? params.epistemicStatus}`,
        sourceLabel: params.sourceLabel,
      });
      if (existing.revisionHistory.length > 15) {
        existing.revisionHistory = existing.revisionHistory.slice(-15);
      }
    }

    existing.epistemicStatus = params.epistemicStatus;
    existing.sourceActorId = params.sourceActorId ?? existing.sourceActorId;
    existing.sourceLabel = params.sourceLabel ?? existing.sourceLabel;
    existing.channel = params.channel ?? existing.channel;
    existing.reliability = reliability;
    existing.receivedAtTurn = session.turn;
    existing.receivedAtMinutes = session.gameTimeMinutes;
    existing.stance = nextStance;
    existing.confidence = nextConfidence;
    if (params.note) existing.note = params.note;
    return existing;
  }

  const created: BeliefRecord = {
    actorId: params.actorId,
    factId: params.factId,
    stance: defaultStance,
    confidence: computedConfidence,
    note:
      params.note ??
      `ثبت‌شده با وضعیت ${params.epistemicStatus}${params.sourceLabel ? ` از ${params.sourceLabel}` : ''} در نوبت ${session.turn}.`,
    epistemicStatus: params.epistemicStatus,
    sourceActorId: params.sourceActorId,
    sourceLabel: params.sourceLabel,
    channel: params.channel,
    reliability,
    receivedAtTurn: session.turn,
    receivedAtMinutes: session.gameTimeMinutes,
    revisionHistory: [],
  };
  session.beliefs.push(created);
  return created;
}

export function getActorEpistemicBelief(
  session: GameSession,
  actorId: string,
  factId: string
): BeliefRecord | undefined {
  return session.beliefs.find((b) => b.actorId === actorId && b.factId === factId);
}

/**
 * L6 — 3-Tier Character Memory & Pinned Personal Highlights (P1-03 deterministic IDs + P1-05 soft archival cap).
 */
export function appendCognitiveMemory(
  actor: ActorState,
  entry: Omit<MemoryTierEntry, 'id'>
): MemoryTierEntry {
  const cog = ensureActorCognitiveStack(actor);
  const existingPool =
    entry.tier === 'personal_highlight' || entry.pinned
      ? cog.memoryStore.personalHighlights
      : entry.tier === 'long_term'
        ? cog.memoryStore.longTerm
        : cog.memoryStore.shortTerm;

  const normalizedSummary = entry.summary.trim();
  const duplicate = existingPool.find(
    (m) =>
      (entry.sourceEventId && m.sourceEventId === entry.sourceEventId && m.tier === (entry.pinned ? 'personal_highlight' : entry.tier)) ||
      (m.turn === entry.turn && m.summary.trim() === normalizedSummary)
  );
  if (duplicate) {
    return duplicate;
  }

  const seq =
    cog.memoryStore.shortTerm.length +
    cog.memoryStore.longTerm.length +
    cog.memoryStore.personalHighlights.length;
  const fullEntry: MemoryTierEntry = {
    id: `mem_${actor.id}_${entry.turn}_${entry.tier}_${stableHash36(normalizedSummary)}_${seq}`,
    ...entry,
  };

  if (entry.tier === 'personal_highlight' || entry.pinned) {
    fullEntry.tier = 'personal_highlight';
    fullEntry.pinned = true;
    cog.memoryStore.personalHighlights.push(fullEntry);
    cog.memoryStore.archivedHighlights ??= [];
    // Soft cap 20 active highlights: archive lowest-weight oldest entries without silent loss
    while (cog.memoryStore.personalHighlights.length > 20) {
      cog.memoryStore.personalHighlights.sort(
        (a, b) => b.weight - a.weight || b.emotionalImpact - a.emotionalImpact || b.turn - a.turn
      );
      const evicted = cog.memoryStore.personalHighlights.pop();
      if (evicted) {
        cog.memoryStore.archivedHighlights.push(evicted);
        if (cog.memoryStore.archivedHighlights.length > 40) {
          cog.memoryStore.archivedHighlights = cog.memoryStore.archivedHighlights.slice(-40);
        }
      }
    }
  } else if (entry.tier === 'long_term') {
    cog.memoryStore.longTerm.push(fullEntry);
    if (cog.memoryStore.longTerm.length > 24) {
      cog.memoryStore.longTerm = cog.memoryStore.longTerm
        .sort((a, b) => b.weight - a.weight || b.turn - a.turn)
        .slice(0, 24);
    }
  } else {
    cog.memoryStore.shortTerm.push(fullEntry);
    while (cog.memoryStore.shortTerm.length > 12) {
      const oldest = cog.memoryStore.shortTerm.shift();
      if (oldest && (oldest.weight >= 55 || oldest.emotionalImpact >= 55)) {
        cog.memoryStore.longTerm.push({ ...oldest, tier: 'long_term' });
        if (cog.memoryStore.longTerm.length > 24) {
          cog.memoryStore.longTerm = cog.memoryStore.longTerm
            .sort((a, b) => b.weight - a.weight || b.turn - a.turn)
            .slice(0, 24);
        }
      }
    }
  }

  // Keep legacy actor.memory synchronized for existing UI / anti-repetition code
  if (!actor.memory) actor.memory = [];
  const legacySummary = entry.summary.slice(0, 120);
  const legacyDup = actor.memory.some(
    (m) => m.turn === entry.turn && m.summary.trim() === legacySummary.trim()
  );
  if (!legacyDup) {
    actor.memory.push({
      turn: entry.turn,
      summary: legacySummary,
      actorId: entry.actorIds?.[0],
    });
    if (actor.memory.length > 16) {
      actor.memory = actor.memory.slice(actor.memory.length - 16);
    }
  }

  cog.lastUpdatedTurn = entry.turn;
  return fullEntry;
}

export function promotePersonalHighlight(
  actor: ActorState,
  entry: Omit<MemoryTierEntry, 'id' | 'tier' | 'pinned'>
): MemoryTierEntry {
  return appendCognitiveMemory(actor, {
    ...entry,
    tier: 'personal_highlight',
    pinned: true,
    weight: Math.max(80, entry.weight),
  });
}

/**
 * L10 — World Highlights Chronicle (P1-04 exact duplicate lookup via .find & deterministic ID).
 */
export function appendWorldHighlight(
  session: GameSession,
  entry: Omit<WorldHighlightEntry, 'id'>
): WorldHighlightEntry {
  session.worldHighlights ??= [];
  const normSum = entry.summary.trim();
  const existing = session.worldHighlights.find(
    (w) => w.turn === entry.turn && w.summary.trim() === normSum
  );
  if (existing) {
    return existing;
  }
  const created: WorldHighlightEntry = {
    id: `wh_${entry.turn}_${stableHash36(normSum)}_${session.worldHighlights.length}`,
    ...entry,
  };
  session.worldHighlights.push(created);
  if (session.worldHighlights.length > 50) {
    session.worldHighlights = session.worldHighlights.slice(session.worldHighlights.length - 50);
  }
  return created;
}

function hasListenerContactChannel(
  session: GameSession,
  npc: ActorState,
  listenerActorId?: string
): boolean {
  if (!listenerActorId) return true;
  const listener = session.actors.find((a) => a.id === listenerActorId);
  if (!listener) return false;
  if (listener.locationId === npc.locationId) return true;
  return session.eventLog.some(
    (ev) =>
      session.turn - ev.turn <= 1 &&
      ((ev.actorId === npc.id && ev.targetId === listenerActorId) ||
        (ev.actorId === listenerActorId && ev.targetId === npc.id)) &&
      (ev.intent === 'NEGOTIATE' || ev.intent === 'SUMMON_ACTOR' || ev.intent === 'SHARE_KNOWLEDGE')
  );
}

/**
 * PURE L7 Question Suggester (P0-03):
 * Zero state mutation on `npc.cognitive.openQuestions`; verifies NPC personal knowledge
 * of local evidence (NEVER leaks player-only discoveries!), filtered contradictions,
 * and valid communication channel reachability.
 */
export function suggestNpcOpenQuestions(
  session: GameSession,
  npc: ActorState,
  listenerActorId?: string
): ActorQuestionItem[] {
  const cog = getReadOnlyCognitiveView(npc, session);
  const existing = (cog.openQuestions ?? []).filter((q) => !q.answered);
  const suggestions: ActorQuestionItem[] = [];

  const pushCandidate = (q: ActorQuestionItem) => {
    if (
      existing.some((o) => o.question === q.question) ||
      suggestions.some((o) => o.question === q.question)
    ) {
      return;
    }
    suggestions.push(q);
  };

  const listenerReachable = hasListenerContactChannel(session, npc, listenerActorId);
  const primaryGoal = cog.activeGoals[0] || npc.motivation.primaryGoal;

  // 1. Contradiction or tense suspicion toward reachable listener
  if (listenerActorId && listenerReachable) {
    const rel = session.relationships.find(
      (r) => r.fromId === npc.id && r.toId === listenerActorId
    );
    const hasRelevantContradiction = (npc.statements ?? []).some(
      (s) =>
        s.isContradiction &&
        (s.turn >= Math.max(0, session.turn - 5) ||
          (rel?.suspicion ?? 0) >= 35 ||
          npc.factionId === session.actors.find((a) => a.id === listenerActorId)?.factionId)
    );
    if (rel && rel.suspicion >= 48) {
      pushCandidate({
        id: `q_susp_${npc.id}_${listenerActorId}_${session.turn}`,
        targetActorId: listenerActorId,
        question:
          npc.personality.deception >= 60
            ? 'دقیقاً چه مدرکی در دست دارید که الان این موضوع را از من می‌پرسید؟'
            : 'اگر واقعیت را بگویم، امنیت و جایگاه من در پرونده چگونه تضمین می‌شود؟',
        reason: 'suspicion',
        linkedGoal: primaryGoal,
        priority: 84,
        createdAtTurn: session.turn,
      });
    } else if (hasRelevantContradiction && cog.l1Personality.curiosity >= 45) {
      pushCandidate({
        id: `q_cont_${npc.id}_${session.turn}`,
        targetActorId: listenerActorId,
        question: 'چرا اظهارات قبلی با زمان‌بندی واقعی تناقض دارد و چه کسی آن ساعت را تأیید می‌کند؟',
        reason: 'contradiction',
        linkedGoal: primaryGoal,
        priority: 78,
        createdAtTurn: session.turn,
      });
    }
  }

  // 2. Epistemic gap: ONLY evidence this NPC personally discovered or belongs to NPC's own faction!
  const npcVisibleUnverifiedEv = session.evidence.find(
    (e) =>
      e.locationId === npc.locationId &&
      !e.verified &&
      (e.discoveredBy.includes(npc.id) || e.discoveredBy.includes(npc.factionId))
  );
  if (npcVisibleUnverifiedEv && listenerReachable) {
    pushCandidate({
      id: `q_gap_${npc.id}_${npcVisibleUnverifiedEv.id}`,
      targetActorId: listenerActorId,
      question: `درباره «${npcVisibleUnverifiedEv.title}» چه چیزی هنوز نامشخص مانده و آخرین بار چه کسی به آن دسترسی داشت؟`,
      reason: 'epistemic_gap',
      sourceFactId: npcVisibleUnverifiedEv.linkedKnowledgeId,
      linkedGoal: primaryGoal,
      priority: 72,
      createdAtTurn: session.turn,
    });
  }

  // 3. Goal-linked cognitive questions (P1-03): decision prerequisite, blocker, failure risk
  if (primaryGoal && listenerReachable) {
    const knownFactCount = session.beliefs.filter((b) => b.actorId === npc.id).length;
    if (knownFactCount < 2) {
      pushCandidate({
        id: `q_dec_${npc.id}_${stableHash36(primaryGoal)}`,
        targetActorId: listenerActorId,
        question: `قبل از اقدام درباره «${primaryGoal.slice(0, 48)}»، چه اطلاعات قطعی دیگری را باید بدانم؟`,
        reason: 'decision_prereq',
        linkedGoal: primaryGoal,
        priority: 68,
        createdAtTurn: session.turn,
      });
    }
    if (npc.stress >= 40) {
      pushCandidate({
        id: `q_risk_${npc.id}_${stableHash36(primaryGoal)}`,
        targetActorId: listenerActorId,
        question: `اگر این مسیر در تحقق «${primaryGoal.slice(0, 44)}» شکست بخورد، چه پیامدی متوجه من و تیم می‌شود؟`,
        reason: 'risk_outcome',
        linkedGoal: primaryGoal,
        priority: 65,
        createdAtTurn: session.turn,
      });
    }
  }

  // 4. L2 Personal interest/need question tied to active goal relevance
  if (cog.l2Interests.atRiskAssets.length > 0 && npc.stress >= 45 && listenerReachable) {
    const fearTopic = cog.l2Interests.atRiskAssets[0];
    if (fearTopic) {
      pushCandidate({
        id: `q_need_${npc.id}_${stableHash36(fearTopic)}`,
        targetActorId: listenerActorId,
        question: `با توجه به در خطر بودن «${fearTopic}»، تصمیم بعدی تیم روی چه کسی متمرکز است؟`,
        reason: 'need',
        linkedGoal: primaryGoal,
        priority: 62,
        createdAtTurn: session.turn,
      });
    }
  }

  return [...existing, ...suggestions].sort((a, b) => b.priority - a.priority);
}

/**
 * L7 — Proactive NPC Question Persister.
 * Uses pure `suggestNpcOpenQuestions` and commits newly surfaced questions onto `npc.cognitive.openQuestions`.
 */
export function generateNpcOpenQuestions(
  session: GameSession,
  npc: ActorState,
  listenerActorId?: string
): ActorQuestionItem[] {
  const cog = ensureActorCognitiveStack(npc, session);
  const combined = suggestNpcOpenQuestions(session, npc, listenerActorId);

  for (const q of combined) {
    if (!cog.openQuestions.some((o) => o.question === q.question)) {
      cog.openQuestions.push(q);
    }
  }

  if (cog.openQuestions.length > 10) {
    cog.openQuestions = cog.openQuestions
      .sort((a, b) => Number(Boolean(a.answered)) - Number(Boolean(b.answered)) || b.priority - a.priority)
      .slice(0, 10);
  }

  return cog.openQuestions
    .filter((q) => !q.answered)
    .sort((a, b) => b.priority - a.priority);
}

/**
 * Syncs per-target feeling on L3 without altering L1.
 */
export function syncTargetFeeling(
  actor: ActorState,
  targetActorId: string,
  mood: MoodType,
  deltas: { warmth?: number; hostility?: number; caution?: number },
  turn: number,
  reason?: string
): void {
  const cog = ensureActorCognitiveStack(actor);
  const prev = cog.l3State.perTargetFeelings[targetActorId] ?? {
    mood,
    warmth: 45,
    hostility: 15,
    caution: 30,
    updatedAtTurn: turn,
  };
  cog.l3State.perTargetFeelings[targetActorId] = {
    mood,
    warmth: clamp01(prev.warmth + (deltas.warmth ?? 0)),
    hostility: clamp01(prev.hostility + (deltas.hostility ?? 0)),
    caution: clamp01(prev.caution + (deltas.caution ?? 0)),
    updatedAtTurn: turn,
    reason: reason ?? prev.reason,
  };
}

function resolveEpistemicChannelStatus(
  factIsTrue: boolean,
  intent: ActionIntent | undefined,
  actionKind: string | undefined,
  rawCommand?: string
): { status: EpistemicStatus; channel: string } {
  if (!factIsTrue) {
    const isSpoken = intent === 'NEGOTIATE' || intent === 'SHARE_KNOWLEDGE' || actionKind === 'interrogate' || actionKind === 'direct_dialogue';
    return { status: 'false_belief', channel: isSpoken ? 'direct_dialogue' : 'misleading_clue' };
  }
  if (intent === 'SHARE_KNOWLEDGE') {
    return { status: 'heard_from', channel: 'direct_transfer' };
  }
  if (
    intent === 'NEGOTIATE' ||
    actionKind === 'interrogate' ||
    actionKind === 'interrogate_question' ||
    actionKind === 'social_approach' ||
    actionKind === 'psychologist_eval'
  ) {
    return { status: 'heard_from', channel: 'direct_dialogue' };
  }
  if (intent === 'CONSULT_ADVISOR' || (rawCommand && /استنتاج|تحلیل منطقی|الگو/.test(rawCommand))) {
    return { status: 'inferred', channel: 'deduction' };
  }
  if (rawCommand && /نامه|گزارش مکتوب|پرونده|دفتر/.test(rawCommand)) {
    return { status: 'heard_from', channel: 'written_report' };
  }
  return { status: 'observed', channel: 'field_investigation' };
}

export interface TargetAwarenessResolution {
  awareOfAction: boolean;
  knowsActorIdentity: boolean;
  sawEffectOnly: boolean;
  channel: 'direct' | 'co_located' | 'observable_effect' | 'unaware';
}

/**
 * Awareness Resolution Gate (P1-04):
 * Determines whether a target character genuinely perceived an action and knows who did it
 * BEFORE applying any mood/anger/resentment/relationship delta.
 */
export function resolveTargetAwarenessOfEvent(
  session: GameSession,
  ev: GameEvent,
  target: ActorState,
  stepVisibility?: GameEvent['visibility'],
  stepIntent?: ActionIntent
): TargetAwarenessResolution {
  const vis = stepVisibility ?? ev.visibility;
  const effIntent = stepIntent ?? ev.intent;
  if (effIntent === 'NEGOTIATE' || effIntent === 'ACCUSE' || effIntent === 'SUMMON_ACTOR' || effIntent === 'SHARE_KNOWLEDGE') {
    return { awareOfAction: true, knowsActorIdentity: true, sawEffectOnly: false, channel: 'direct' };
  }
  if (vis === 'PUBLIC' || vis === 'TARGETED') {
    return { awareOfAction: true, knowsActorIdentity: true, sawEffectOnly: false, channel: 'direct' };
  }
  const actor = session.actors.find((a) => a.id === ev.actorId);
  if (vis === 'ACTOR_ONLY') {
    if ((ev.allowedActorIds ?? []).includes(target.id)) {
      return { awareOfAction: true, knowsActorIdentity: true, sawEffectOnly: false, channel: 'direct' };
    }
    return { awareOfAction: false, knowsActorIdentity: false, sawEffectOnly: false, channel: 'unaware' };
  }
  if (actor && actor.locationId === target.locationId && effIntent !== 'STEALTH_ACT') {
    return { awareOfAction: true, knowsActorIdentity: true, sawEffectOnly: false, channel: 'co_located' };
  }
  if (ev.observableEffect) {
    return { awareOfAction: true, knowsActorIdentity: false, sawEffectOnly: true, channel: 'observable_effect' };
  }
  return { awareOfAction: false, knowsActorIdentity: false, sawEffectOnly: false, channel: 'unaware' };
}

function applyStepTargetFeedback(
  session: GameSession,
  ev: GameEvent,
  target: ActorState,
  isHostile: boolean,
  isSupportive: boolean,
  sourceEventId: string,
  awareness?: TargetAwarenessResolution
): void {
  const resolvedAwareness = awareness ?? resolveTargetAwarenessOfEvent(session, ev, target);
  if (!resolvedAwareness.awareOfAction) {
    // Target is completely unaware (e.g., hidden/stealth action) — zero mood/resentment leak!
    return;
  }

  const tCog = ensureActorCognitiveStack(target, session);
  const relRaw = resolvedAwareness.knowsActorIdentity
    ? session.relationships.find((r) => r.fromId === target.id && r.toId === ev.actorId)
    : undefined;
  const rel = relRaw ? ensureRelationshipLedger(relRaw) : undefined;
  tCog.l3State.calmness = clamp01(Math.max(8, 88 - target.stress * 0.72));

  if (resolvedAwareness.sawEffectOnly) {
    // Target only noticed an unexplained effect — general unease, NO blame assigned to actor!
    if (isHostile) {
      tCog.l3State.fear = clamp01(tCog.l3State.fear + 6);
      appendCognitiveMemory(target, {
        turn: ev.turn,
        gameTimeMinutes: ev.gameTimeMinutes,
        tier: 'short_term',
        summary: `متوجه اثر غیرعادی شد اما هویت عامل را ندانست: ${(ev.observableEffect ?? '').slice(0, 70)}`,
        locationId: target.locationId,
        emotionalImpact: 42,
        weight: 45,
        tags: ['mystery_effect'],
        sourceEventId,
      });
    }
    return;
  }

  if (isHostile) {
    tCog.l3State.anger = clamp01(tCog.l3State.anger + 10);
    tCog.l3State.fear = clamp01(tCog.l3State.fear + 8);
    if (rel) {
      rel.resentment = clamp01(rel.resentment + 5);
      rel.ledger?.harmsSuffered.push(`نوبت ${ev.turn}: برخورد پرفشار یا اتهام‌زننده از ${ev.actorName}`);
    }
    syncTargetFeeling(
      target,
      ev.actorId,
      target.mood,
      { warmth: -10, hostility: 14, caution: 12 },
      ev.turn,
      'برخورد پرفشار'
    );
    appendCognitiveMemory(target, {
      turn: ev.turn,
      gameTimeMinutes: ev.gameTimeMinutes,
      tier: 'long_term',
      summary: `تنش و فشار از سوی ${ev.actorName}`,
      actorIds: [ev.actorId],
      locationId: target.locationId,
      emotionalImpact: 68,
      weight: 72,
      tags: ['conflict'],
      sourceEventId,
    });
  } else if (isSupportive) {
    tCog.l3State.fear = clamp01(tCog.l3State.fear - 10);
    tCog.l3State.hope = clamp01(tCog.l3State.hope + 8);
    if (rel) {
      rel.gratitude = clamp01((rel.gratitude ?? 20) + 10);
      rel.attachment = clamp01((rel.attachment ?? 20) + 6);
      rel.ledger?.favorsReceived.push(`نوبت ${ev.turn}: رفتار حمایتی و ایجاد امنیت از ${ev.actorName}`);
    }
    syncTargetFeeling(
      target,
      ev.actorId,
      target.mood,
      { warmth: 12, hostility: -8, caution: -8 },
      ev.turn,
      'ایجاد حس امنیت'
    );
  }

  if (rel) {
    rel.ledger?.sharedMemories.push(`نوبت ${ev.turn}: تعامل با ${ev.actorName}`);
    if (rel.ledger && rel.ledger.sharedMemories.length > 20) {
      rel.ledger.sharedMemories = rel.ledger.sharedMemories.slice(-20);
    }
  }
}

/**
 * L9 -> L6 -> L5 -> L4 -> L3 -> L10 Cognitive Feedback Loop (P0-06, P1-02, P1-04, P1-05, P1-06).
 * Strictly idempotent via `session.processedCognitiveEventIds`.
 */
export function applyCognitiveFeedbackFromEvent(
  session: GameSession,
  ev: GameEvent
): void {
  ensureAllActorsCognitiveStack(session);
  session.processedCognitiveEventIds ??= [];
  if (ev.id && session.processedCognitiveEventIds.includes(ev.id)) {
    return;
  }
  if (ev.id) {
    session.processedCognitiveEventIds.push(ev.id);
    if (session.processedCognitiveEventIds.length > 300) {
      session.processedCognitiveEventIds = session.processedCognitiveEventIds.slice(-300);
    }
  }

  const actor = session.actors.find((a) => a.id === ev.actorId);
  const target = ev.targetId ? session.actors.find((a) => a.id === ev.targetId) : undefined;

  if (actor) {
    const cog = ensureActorCognitiveStack(actor, session);
    const isFailure = ev.resultStatus === 'BLOCKED' || ev.resultStatus === 'FAILURE';
    cog.l3State.calmness = clamp01(
      Math.max(10, 88 - actor.stress * 0.72) + (ev.intent === 'REST_RECOVER' ? 12 : 0)
    );
    cog.l3State.fear = clamp01(cog.l3State.fear + (isFailure ? 6 : ev.intent === 'REST_RECOVER' ? -10 : 0));
    cog.l3State.hope = clamp01(
      cog.l3State.hope + (ev.evidenceUnlockedIds.length > 0 || ev.knowledgeUnlockedIds.length > 0 ? 8 : isFailure ? -5 : 0)
    );

    if (ev.intent === 'REST_RECOVER') {
      cog.l3State.injury = clamp01(cog.l3State.injury - 12);
    }

    if (ev.evidenceUnlockedIds.length > 0) {
      promotePersonalHighlight(actor, {
        turn: ev.turn,
        gameTimeMinutes: ev.gameTimeMinutes,
        summary: `کشف مدرک مهم: ${ev.evidenceUnlockedIds
          .map((id) => session.evidence.find((e) => e.id === id)?.title ?? id)
          .join('، ')}`,
        actorIds: target ? [target.id] : [],
        locationId: ev.targetLocationId ?? actor.locationId,
        emotionalImpact: 72,
        weight: 85,
        tags: ['clue', 'discovery'],
        sourceEventId: ev.id,
      });
    } else if (ev.eventType === 'ACTION' && ev.resultStatus !== 'BLOCKED') {
      appendCognitiveMemory(actor, {
        turn: ev.turn,
        gameTimeMinutes: ev.gameTimeMinutes,
        tier: 'short_term',
        summary: ev.rawCommand ? ev.rawCommand.slice(0, 90) : ev.narrativeText.slice(0, 90),
        actorIds: target ? [target.id] : [],
        locationId: ev.targetLocationId ?? actor.locationId,
        emotionalImpact: 35,
        weight: 45,
        tags: [ev.intent ?? 'action'],
        sourceEventId: ev.id,
      });
    }
  }

  const steps = ev.resolvedStepEffects;
  if (steps && steps.length > 0) {
    for (const step of steps) {
      const blockedStep = step.resultStatus === 'BLOCKED' || step.resultStatus === 'FAILURE';
      if (blockedStep && step.actualEffects.length === 0) continue;

      const stepTarget = step.targetId
        ? session.actors.find((a) => a.id === step.targetId)
        : undefined;
      if (stepTarget) {
        const stepHostile =
          Boolean(step.isHostile) ||
          step.tone === 'accusing' ||
          step.tone === 'pressuring' ||
          step.stepIntent === 'ACCUSE' ||
          step.stepIntent === 'SABOTAGE_BETRAY';
        const stepSupportive =
          !stepHostile &&
          (Boolean(step.isSupportive) || step.tone === 'friendly');
        const awareness = resolveTargetAwarenessOfEvent(
          session,
          ev,
          stepTarget,
          step.visibility,
          step.stepIntent
        );
        applyStepTargetFeedback(
          session,
          ev,
          stepTarget,
          stepHostile,
          stepSupportive,
          `${ev.id}_${step.stepId}`,
          awareness
        );
      }

      for (const knId of step.knowledgeTransferredIds) {
        const fact = session.knowledge.find((k) => k.id === knId);
        const { status, channel } = resolveEpistemicChannelStatus(
          fact ? fact.isTrue : true,
          step.stepIntent ?? ev.intent,
          step.actionKind,
          ev.rawCommand
        );
        if (actor) {
          recordActorEpistemicBelief(session, {
            actorId: actor.id,
            factId: knId,
            epistemicStatus: status,
            sourceActorId: stepTarget?.id ?? actor.id,
            sourceLabel: stepTarget?.name ?? actor.name,
            channel,
            reliability: fact?.reliability,
          });
        }
      }
    }
  } else {
    if (target && ev.resultStatus !== 'BLOCKED' && ev.resultStatus !== 'FAILURE') {
      const isHostile =
        ev.intent === 'SABOTAGE_BETRAY' ||
        ev.intent === 'ACCUSE' ||
        Boolean(ev.rawCommand && /اتهام|تهدید|فشار|سرد|متهم/.test(ev.rawCommand));
      const isSupportive =
        !isHostile &&
        ev.intent === 'NEGOTIATE' &&
        Boolean(ev.rawCommand && /دوستانه|امنیت|ارام|آرام|حمایت|نترس/.test(ev.rawCommand));
      const awareness = resolveTargetAwarenessOfEvent(session, ev, target);
      applyStepTargetFeedback(session, ev, target, isHostile, isSupportive, ev.id, awareness);
    }

    for (const knId of ev.knowledgeUnlockedIds) {
      if (actor) {
        const fact = session.knowledge.find((k) => k.id === knId);
        const { status, channel } = resolveEpistemicChannelStatus(
          fact ? fact.isTrue : true,
          ev.intent,
          ev.eventType,
          ev.rawCommand
        );
        recordActorEpistemicBelief(session, {
          actorId: actor.id,
          factId: knId,
          epistemicStatus: status,
          sourceActorId: target?.id ?? actor.id,
          sourceLabel: target?.name ?? actor.name,
          channel,
          reliability: fact?.reliability,
        });
      }
    }
  }

  // L10 World Highlights (strictly public/world milestones, separate from personal character highlights)
  if (
    ev.eventType === 'BETRAYAL' ||
    ev.eventType === 'HIDDEN_ACTOR_ACTIVATED' ||
    ev.evidenceUnlockedIds.length > 0 ||
    (ev.intent === 'ACCUSE' && ev.resultStatus === 'SUCCESS') ||
    ev.intent === 'SABOTAGE_BETRAY'
  ) {
    const category: WorldHighlightEntry['category'] =
      ev.eventType === 'BETRAYAL' || ev.intent === 'SABOTAGE_BETRAY'
        ? 'betrayal'
        : ev.evidenceUnlockedIds.length > 0
          ? 'clue'
          : ev.intent === 'ACCUSE'
            ? 'milestone'
            : 'world';
    appendWorldHighlight(session, {
      turn: ev.turn,
      gameTimeMinutes: ev.gameTimeMinutes,
      chapter: session.chapter,
      category,
      summary: (ev.observableEffect ?? ev.narrativeText).slice(0, 140),
      participantActorIds: [ev.actorId, ...(ev.targetId ? [ev.targetId] : [])],
      locationId: ev.targetLocationId,
      visibility: ev.visibility,
    });
  }
}

export interface ActorCognitiveContext {
  actorId: string;
  actorName: string;
  roleTitle: string;
  summaryText: string;
  structured: {
    l1Personality: Record<string, number | string>;
    l2Interests: L2InterestProfile;
    l3State: {
      fear: number;
      anger: number;
      calmness: number;
      hope: number;
      injury: number;
      stress: number;
      fatigue: number;
      mood: MoodType;
      feelingTowardTarget?: L3ExtendedState['perTargetFeelings'][string];
    };
    l4Relationships: Array<{
      targetId: string;
      targetName: string;
      trust: number;
      suspicion: number;
      loyalty: number;
      respect: number;
      fear: number;
      dependence: number;
      protectiveness: number;
      rivalry: number;
      jealousy: number;
      obligation: number;
      gratitude: number;
      attachment: number;
      resentment: number;
      favors: string[];
      harms: string[];
      promises: string[];
    }>;
    l5Beliefs: Array<{
      factId: string;
      title: string;
      stance: BeliefRecord['stance'];
      epistemicStatus?: EpistemicStatus;
      confidence: number;
      sourceLabel?: string;
    }>;
    l6Memories: {
      personalHighlights: string[];
      longTerm: string[];
      shortTerm: string[];
    };
    l7GoalsAndQuestions: {
      activeGoals: string[];
      openQuestions: string[];
    };
  };
}

/**
 * Pure read-only unified Cognitive Context Builder (P0-02, P1-01, P2-02, P2-03).
 * GUARANTEED zero mutation on `session`, `actor`, or `session.relationships`.
 */
export function buildActorCognitiveContext(
  session: GameSession,
  actorId: string,
  targetActorId?: string,
  taskFocus: 'general' | 'negotiation' | 'sacrifice' | 'strategy' = 'general'
): ActorCognitiveContext | null {
  const actor = session.actors.find((a) => a.id === actorId);
  if (!actor) return null;

  const cog = getReadOnlyCognitiveView(actor, session);
  const targetActor = targetActorId
    ? session.actors.find((a) => a.id === targetActorId)
    : undefined;

  // Filter unknown hidden actors out of relationship slice (P2-03) and rank by relevance (P2-02)
  const rels = session.relationships
    .filter((r) => r.fromId === actor.id)
    .filter((r) => {
      const peer = session.actors.find((a) => a.id === r.toId);
      if (!peer) return false;
      if (peer.id === targetActorId || peer.factionId === actor.factionId) return true;
      const isHiddenUnknown =
        (peer.isHidden || peer.kind === 'hidden_npc') &&
        peer.discoveredByPlayer === false &&
        actor.kind === 'player';
      return !isHiddenUnknown;
    })
    .map((r) => getReadOnlyRelationshipView(r))
    .sort((a, b) => {
      const targetBias = (b.toId === targetActorId ? 1000 : 0) - (a.toId === targetActorId ? 1000 : 0);
      if (targetBias !== 0) return targetBias;
      const score = (x: RelationshipRecord) =>
        (x.attachment ?? 0) + (x.protectiveness ?? 0) + x.suspicion + x.resentment + (x.obligation ?? 0) + Math.abs(x.trust - 50);
      return score(b) - score(a);
    })
    .slice(0, 8);

  const l4Relationships = rels.map((r) => {
    const peer = session.actors.find((a) => a.id === r.toId);
    return {
      targetId: r.toId,
      targetName: peer?.name ?? r.toId,
      trust: r.trust,
      suspicion: r.suspicion,
      loyalty: r.loyalty,
      respect: r.respect ?? 50,
      fear: r.fear ?? 0,
      dependence: r.dependence ?? 0,
      protectiveness: r.protectiveness ?? 0,
      rivalry: r.rivalry ?? 0,
      jealousy: r.jealousy ?? 0,
      obligation: r.obligation ?? 0,
      gratitude: r.gratitude ?? 0,
      attachment: r.attachment ?? 0,
      resentment: r.resentment,
      favors: (r.ledger?.favorsReceived ?? []).slice(-2),
      harms: (r.ledger?.harmsSuffered ?? []).slice(-2),
      promises: (r.ledger?.promisesMade ?? []).slice(-2).map((p) => p.summary),
    };
  });

  const actorBeliefs = session.beliefs
    .filter((b) => b.actorId === actor.id)
    .slice(-8)
    .map((b) => {
      const k = session.knowledge.find((item) => item.id === b.factId);
      return {
        factId: b.factId,
        title: k?.title ?? b.factId,
        stance: b.stance,
        epistemicStatus: b.epistemicStatus,
        confidence: b.confidence,
        sourceLabel: b.sourceLabel,
      };
    });

  const openQuestions = suggestNpcOpenQuestions(session, actor, targetActorId)
    .slice(0, 4)
    .map((q) => q.question);

  const util = targetActor
    ? evaluateActorUtilityForTarget(session, actor, targetActor.id, 'cooperate')
    : null;

  const personalHighlights = cog.memoryStore.personalHighlights.slice(-4).map((m) => m.summary);
  const longTerm = cog.memoryStore.longTerm.slice(-4).map((m) => m.summary);
  const shortTerm = cog.memoryStore.shortTerm.slice(-4).map((m) => m.summary);

  const l1Eff = {
    honesty: getEffectiveL1Trait(actor, 'honesty'),
    caution: getEffectiveL1Trait(actor, 'caution'),
    loyalty: getEffectiveL1Trait(actor, 'loyalty'),
    altruism: getEffectiveL1Trait(actor, 'altruism'),
    moralCodeStrength: getEffectiveL1Trait(actor, 'moralCodeStrength'),
    selfControl: getEffectiveL1Trait(actor, 'selfControl'),
    empathy: getEffectiveL1Trait(actor, 'empathy'),
    ambition: getEffectiveL1Trait(actor, 'ambition'),
    boldness: getEffectiveL1Trait(actor, 'boldness'),
    impulsivity: getEffectiveL1Trait(actor, 'impulsivity'),
    patience: getEffectiveL1Trait(actor, 'patience'),
    dominance: getEffectiveL1Trait(actor, 'dominance'),
    analytical: getEffectiveL1Trait(actor, 'analytical'),
    intuition: getEffectiveL1Trait(actor, 'intuition'),
    curiosity: getEffectiveL1Trait(actor, 'curiosity'),
    cognitiveFlexibility: getEffectiveL1Trait(actor, 'cognitiveFlexibility'),
    resilience: getEffectiveL1Trait(actor, 'resilience'),
    ambiguityTolerance: getEffectiveL1Trait(actor, 'ambiguityTolerance'),
    sarcasm: getEffectiveL1Trait(actor, 'sarcasm'),
    directness: getEffectiveL1Trait(actor, 'directness'),
    communicationStyle: actor.deepProfile?.communicationStyle ?? 'formal',
  };

  const feelingTowardTarget = targetActorId
    ? cog.l3State.perTargetFeelings[targetActorId]
    : undefined;

  const focusTraitLine =
    taskFocus === 'sacrifice'
      ? `ایثار ${l1Eff.altruism}% · جسارت ${l1Eff.boldness}% · کد اخلاقی ${l1Eff.moralCodeStrength}% · حفظ بقا ${cog.l2Interests.survivalInstinct}%`
      : taskFocus === 'strategy'
        ? `تحلیل‌گری ${l1Eff.analytical}% · احتیاط ${l1Eff.caution}% · انعطاف ${l1Eff.cognitiveFlexibility}% · سلطه‌جویی ${l1Eff.dominance}% · جاه‌طلبی ${l1Eff.ambition}%`
        : `صداقت ${l1Eff.honesty}% · احتیاط ${l1Eff.caution}% · جسارت ${l1Eff.boldness}% · تکانشگری ${l1Eff.impulsivity}% · صبر ${l1Eff.patience}% · تحلیل‌گری ${l1Eff.analytical}% · سبک: ${l1Eff.communicationStyle}`;

  const summaryText = [
    `[L1 شخصیت پایه] ${focusTraitLine}`,
    `[L2 منافع و نیاز] نیازها: ${cog.l2Interests.currentNeeds.slice(0, 3).join('، ')} · دارایی در خطر: ${cog.l2Interests.atRiskAssets.slice(0, 2).join('، ')} · فرد/گروه: ${cog.l2Interests.selfVsGroupPriority}%`,
    `[L3 وضعیت روانی/جسمی] ترس ${cog.l3State.fear}% · خشم ${cog.l3State.anger}% · آرامش ${cog.l3State.calmness}% · امید ${cog.l3State.hope}% · مصدومیت ${cog.l3State.injury}% · استرس ${actor.stress}%`,
    util && targetActor
      ? `[L4 رابطه با ${targetActor.name}] سودمندی همکاری: ${util.netUtility} (${util.reasons.join('، ') || 'عادی'})${feelingTowardTarget ? ` · حس لحظه‌ای: ${feelingTowardTarget.mood}` : ''}`
      : l4Relationships[0]
        ? `[L4 روابط کلیدی] ${l4Relationships.slice(0, 2).map((r) => `${r.targetName}: اعتماد ${r.trust}%/سوءظن ${r.suspicion}%/احترام ${r.respect}%`).join(' | ')}`
        : '',
    actorBeliefs.length > 0
      ? `[L5 باورها و دانایی] ${actorBeliefs.slice(0, 4).map((b) => `${b.title} (${b.stance}/${b.confidence}%)`).join('؛ ')}`
      : '',
    personalHighlights.length > 0 ? `[L6 هایلایت شخصی] ${personalHighlights.join('؛ ')}` : '',
    longTerm.length > 0 ? `[L6 حافظه بلندمدت] ${longTerm.join('؛ ')}` : '',
    shortTerm.length > 0 ? `[L6 حافظه کوتاه‌مدت] ${shortTerm.join('؛ ')}` : '',
    `[L7 اهداف] ${cog.activeGoals.slice(0, 3).join('، ')}`,
    openQuestions.length > 0 ? `[L7 پرسش‌های باز] ${openQuestions.join(' | ')}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  return {
    actorId: actor.id,
    actorName: actor.name,
    roleTitle: actor.roleTitle,
    summaryText,
    structured: {
      l1Personality: l1Eff,
      l2Interests: cog.l2Interests,
      l3State: {
        fear: cog.l3State.fear,
        anger: cog.l3State.anger,
        calmness: cog.l3State.calmness,
        hope: cog.l3State.hope,
        injury: cog.l3State.injury,
        stress: actor.stress,
        fatigue: actor.fatigue,
        mood: actor.mood,
        feelingTowardTarget,
      },
      l4Relationships,
      l5Beliefs: actorBeliefs,
      l6Memories: {
        personalHighlights,
        longTerm,
        shortTerm,
      },
      l7GoalsAndQuestions: {
        activeGoals: cog.activeGoals.slice(0, 4),
        openQuestions,
      },
    },
  };
}

/**
 * Compact cognitive context string for optional AI character/opponent prompts (pure, read-only).
 */
export function buildCompactCognitiveSlice(
  session: GameSession,
  actor: ActorState,
  targetActor?: ActorState
): string {
  return buildActorCognitiveContext(session, actor.id, targetActor?.id)?.summaryText ?? '';
}

const VALID_REACTION_STANCES = new Set<CharacterReactionProposal['stance']>([
  'cooperate',
  'conditional',
  'deflect',
  'refuse',
  'counter_question',
  'escalate',
]);
const VALID_TONES = new Set<InterrogationTone>([
  'friendly',
  'neutral',
  'pressuring',
  'accusing',
  'psychologist',
]);

/**
 * Validates and clamps a pre-action LLM `CharacterReactionProposal` (P0-01)
 * so the engine checks feasibility before mutating actor mood, trust, or secrets.
 */
export function validateCharacterReactionProposal(
  raw: unknown,
  session: GameSession,
  actorId: string
): CharacterReactionProposal | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const actor = session.actors.find((a) => a.id === actorId && a.active);
  if (!actor) return null;

  const stanceRaw = String(obj.stance ?? '').trim() as CharacterReactionProposal['stance'];
  if (!VALID_REACTION_STANCES.has(stanceRaw)) return null;

  const clampDelta = (v: unknown, min: number, max: number): number | undefined => {
    if (typeof v !== 'number' || !Number.isFinite(v)) return undefined;
    return Math.max(min, Math.min(max, Math.round(v)));
  };

  const rawTone = String(obj.tone ?? '').trim() as InterrogationTone;
  const internalReasoning =
    typeof obj.internalReasoning === 'string' && obj.internalReasoning.trim()
      ? obj.internalReasoning.trim().slice(0, 260)
      : `تصمیم پیشنهادی ${actor.name}: ${stanceRaw}`;

  const sanitizeList = (val: unknown): string[] | undefined => {
    if (!Array.isArray(val)) return undefined;
    const cleaned = val
      .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
      .map((x) => x.trim().slice(0, 220))
      .slice(0, 4);
    return cleaned.length > 0 ? cleaned : undefined;
  };

  return {
    actorId,
    stance: stanceRaw,
    tone: VALID_TONES.has(rawTone) ? rawTone : undefined,
    trustDelta: clampDelta(obj.trustDelta, -20, 15),
    suspicionDelta: clampDelta(obj.suspicionDelta, -12, 22),
    stressDelta: clampDelta(obj.stressDelta, -12, 24),
    angerDelta: clampDelta(obj.angerDelta, -10, 25),
    willingToShareSecret:
      typeof obj.willingToShareSecret === 'boolean' ? obj.willingToShareSecret : undefined,
    willingToSacrifice:
      typeof obj.willingToSacrifice === 'boolean' ? obj.willingToSacrifice : undefined,
    internalReasoning,
    spokenHint:
      typeof obj.spokenHint === 'string' && obj.spokenHint.trim()
        ? obj.spokenHint.trim().slice(0, 240)
        : undefined,
    questionToAsk:
      typeof obj.questionToAsk === 'string' && obj.questionToAsk.trim()
        ? obj.questionToAsk.trim().slice(0, 180)
        : undefined,
    directObservations: sanitizeList(obj.directObservations),
    inferences: sanitizeList(obj.inferences),
    unknowns: sanitizeList(obj.unknowns),
    withheldReason:
      typeof obj.withheldReason === 'string' && obj.withheldReason.trim()
        ? obj.withheldReason.trim().slice(0, 200)
        : undefined,
    source: 'llm',
  };
}
