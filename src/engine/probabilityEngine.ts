import { clampMetric } from './actors';
import { ABILITY_LABELS, formatModifier } from './characterCreation';
import { normalizePersian } from './commandDecomposer';
import { checkTextAgainstHistoricalTechRegistry } from './historicalTechRegistry';
import type {
  AbilityKey,
  ActionIntent,
  ActorState,
  GameSession,
  LeverageChannel,
  LocationDef,
  ProbabilityAssessment,
  ProbabilityDomain,
  ProbabilityFactor,
  ProbabilityOutcomeBand,
} from './types';

export const PROBABILITY_DOMAIN_LABELS: Record<ProbabilityDomain, string> = {
  persuasion: 'اقناع و مذاکره',
  deception: 'فریب و بلوف تاکتیکی',
  insight: 'تشخیص نیت و روان‌پژوهی',
  investigation: 'تحقیق و کشف سرنخ',
  stealth: 'مخفی‌کاری و نفوذ بی‌صدا',
  force: 'برخورد فیزیکی و شکستن مانع',
  lore_tech: 'تحلیل دانش، طومار و فناوری',
  endurance: 'تاب‌آوری و کنترل فشار',
  coordination: 'هماهنگی، احضار و مدیریت تیم',
};

export const OUTCOME_BAND_LABELS: Record<ProbabilityOutcomeBand, string> = {
  clean_success: 'شانس بالای موفقیت تمیز',
  partial_with_cost: 'موفقیت احتمالی همراه هزینه',
  blocked_or_backfire: 'ریسک بالای مقاومت یا شکست',
};

export function inferProbabilityDomain(input: {
  intent?: ActionIntent;
  rawCommand?: string;
  channel?: LeverageChannel;
}): ProbabilityDomain {
  const norm = normalizePersian(input.rawCommand ?? '');
  const ch = input.channel;

  if (ch === 'bluff_deception') return 'deception';
  if (ch === 'empathy_safety' || ch === 'flattery_ego' || ch === 'bribery_incentive' || ch === 'social_intoxication') {
    return 'persuasion';
  }
  if (ch === 'intimidation_threat' || ch === 'psychological_pressure') {
    return /تهدید|بشکن|زور|حمله|درگیری/.test(norm) ? 'force' : 'persuasion';
  }
  if (ch === 'logical_evidence') return 'investigation';

  if (/مخفی|دزدکی|بیصدا|بی صدا|تله|نفوذ|باز کردن قفل|قفل/.test(norm)) return 'stealth';
  if (/شکن|شکستن|ضربه|نبرد|حمله|درگیری|مقاومت|زور|شمشیر|سپر/.test(norm)) return 'force';
  if (/طومار|کتیبه|طلسم|آیین|رمز|داده|آزمایش|سم|سند|پرونده|دفتر/.test(norm)) return 'lore_tech';
  if (/تشخیص|دروغ|حس|نیت|روان|رفتار|مشکوک/.test(norm)) return 'insight';
  if (/فریب|بلوف|دروغ|وانمود/.test(norm)) return 'deception';

  switch (input.intent) {
    case 'STEALTH_ACT':
      return 'stealth';
    case 'ACCUSE':
      return /فشار|تهدید|اعتماد/.test(norm) ? 'persuasion' : 'insight';
    case 'NEGOTIATE':
    case 'SHARE_KNOWLEDGE':
    case 'REQUEST_APPROVAL':
    case 'ALLOCATE_RESOURCE':
      return 'persuasion';
    case 'SABOTAGE_BETRAY':
      return 'deception';
    case 'REST_RECOVER':
      return 'endurance';
    case 'SUMMON_ACTOR':
    case 'CONSULT_ADVISOR':
    case 'TEAM_BRIEF':
    case 'MOVE':
    case 'CREATE_TASK':
      return 'coordination';
    case 'INVESTIGATE':
    case 'CUSTOM':
    default:
      return 'investigation';
  }
}

function scoreFromBand(score: number): ProbabilityOutcomeBand {
  if (score >= 72) return 'clean_success';
  if (score >= 42) return 'partial_with_cost';
  return 'blocked_or_backfire';
}

function domainPrimaryAbilities(domain: ProbabilityDomain): Array<{ key: AbilityKey; weight: number }> {
  switch (domain) {
    case 'persuasion':
      return [
        { key: 'CHA', weight: 6 },
        { key: 'WIS', weight: 2 },
      ];
    case 'deception':
      return [
        { key: 'CHA', weight: 6 },
        { key: 'INT', weight: 2 },
      ];
    case 'insight':
      return [
        { key: 'WIS', weight: 6 },
        { key: 'INT', weight: 2 },
      ];
    case 'investigation':
      return [
        { key: 'INT', weight: 5 },
        { key: 'WIS', weight: 3 },
      ];
    case 'stealth':
      return [
        { key: 'DEX', weight: 6 },
        { key: 'WIS', weight: 2 },
      ];
    case 'force':
      return [
        { key: 'STR', weight: 6 },
        { key: 'CON', weight: 3 },
      ];
    case 'lore_tech':
      return [
        { key: 'INT', weight: 6 },
        { key: 'WIS', weight: 2 },
      ];
    case 'endurance':
      return [{ key: 'CON', weight: 7 }];
    case 'coordination':
      return [
        { key: 'CHA', weight: 4 },
        { key: 'WIS', weight: 3 },
      ];
  }
}

/**
 * Zero-dice multi-factor contextual probability evaluator.
 * Combines D&D ability modifiers (when present), actor personality & deep profile,
 * target relationship trust/suspicion, fatigue/stress, discovered evidence,
 * location security level, and historical era coherence.
 */
export function evaluateActionProbability(input: {
  session: GameSession;
  actor: ActorState;
  intent?: ActionIntent;
  rawCommand?: string;
  targetActor?: ActorState;
  location?: LocationDef;
  channel?: LeverageChannel;
}): ProbabilityAssessment {
  const { session, actor, intent, rawCommand, targetActor, channel } = input;
  const domain = inferProbabilityDomain({ intent, rawCommand, channel });
  const domainLabel = PROBABILITY_DOMAIN_LABELS[domain];
  const loc =
    input.location ?? session.locations.find((l) => l.id === actor.locationId);

  const factors: ProbabilityFactor[] = [];
  let score = 58;

  // 1. D&D Ability Scores (when player character profile is active)
  const rpg =
    actor.id === session.activeActorId ? session.playerCharacterProfile : undefined;
  if (rpg) {
    for (const { key, weight } of domainPrimaryAbilities(domain)) {
      const mod = rpg.modifiers[key] ?? 0;
      const delta = mod * weight;
      if (delta !== 0) {
        score += delta;
        factors.push({
          label: `ویژگی ${ABILITY_LABELS[key]} (${rpg.finalStats[key]} / ${formatModifier(mod)})`,
          delta,
          source: 'ability',
        });
      }
    }
  }

  // 2. Personality baseline (all scenarios)
  const p = actor.personality;
  let traitMetric = p.adaptability;
  let traitName = 'انطباق‌پذیری';
  if (domain === 'persuasion' || domain === 'coordination') {
    traitMetric = Math.round((p.cooperation + p.confidence) / 2);
    traitName = 'اعتمادبه‌نفس و همکاری';
  } else if (domain === 'deception') {
    traitMetric = Math.round((p.deception + p.boldness) / 2);
    traitName = 'زیرکی و جسارت';
  } else if (domain === 'investigation' || domain === 'lore_tech' || domain === 'insight') {
    traitMetric = Math.round((p.caution + p.adaptability) / 2);
    traitName = 'دقت و تحلیل‌گری';
  } else if (domain === 'stealth') {
    traitMetric = Math.round((p.caution + p.adaptability) / 2);
    traitName = 'احتیاط و چابکی';
  } else if (domain === 'force') {
    traitMetric = Math.round((p.boldness + p.riskTolerance) / 2);
    traitName = 'جسارت و توان ریسک';
  }
  const traitDelta = Math.round((traitMetric - 55) * 0.22);
  if (Math.abs(traitDelta) >= 2) {
    score += traitDelta;
    factors.push({
      label: `ویژگی شخصیتی (${traitName})`,
      delta: traitDelta,
      source: 'personality',
    });
  }

  // 3. Fatigue & Stress penalties
  if (actor.fatigue >= 45) {
    const fatPen = -Math.min(15, Math.round((actor.fatigue - 35) * 0.22));
    score += fatPen;
    factors.push({
      label: `خستگی (${actor.fatigue}%)`,
      delta: fatPen,
      source: 'state',
    });
  }
  if (actor.stress >= 60 && domain !== 'endurance') {
    const stPen = -Math.min(12, Math.round((actor.stress - 50) * 0.2));
    score += stPen;
    factors.push({
      label: `استرس بالا (${actor.stress}%)`,
      delta: stPen,
      source: 'state',
    });
  }

  // 4. Target Relationship & Deep Profile resistance
  if (targetActor && targetActor.id !== actor.id) {
    const rel = session.relationships.find(
      (r) => r.fromId === targetActor.id && r.toId === actor.id
    );
    if (rel) {
      if (rel.trust >= 65) {
        const d = Math.min(14, Math.round((rel.trust - 55) * 0.35));
        score += d;
        factors.push({
          label: `اعتماد بالای ${targetActor.name} (${rel.trust}%)`,
          delta: d,
          source: 'relationship',
        });
      } else if (rel.trust <= 32) {
        const d = -Math.min(16, Math.round((45 - rel.trust) * 0.4));
        score += d;
        factors.push({
          label: `بی‌اعتمادی ${targetActor.name} (${rel.trust}%)`,
          delta: d,
          source: 'relationship',
        });
      }
      if (rel.suspicion >= 55) {
        const d = -Math.min(12, Math.round((rel.suspicion - 45) * 0.28));
        score += d;
        factors.push({
          label: `سوءظن ${targetActor.name}`,
          delta: d,
          source: 'relationship',
        });
      }
      if (rel.anger >= 50) {
        const d = -Math.min(12, Math.round((rel.anger - 40) * 0.28));
        score += d;
        factors.push({
          label: `خشم ${targetActor.name}`,
          delta: d,
          source: 'relationship',
        });
      }
    }

    const dp = targetActor.deepProfile;
    if (dp) {
      if (dp.physicalSocial.currentCondition.defiance >= 65) {
        const d = -8;
        score += d;
        factors.push({
          label: `مقاومت روانی ${targetActor.name}`,
          delta: d,
          source: 'personality',
        });
      }
      if (channel) {
        const sens = dp.channelSensitivities[channel];
        if (sens && Math.abs(sens.susceptibility) >= 15) {
          const d = Math.max(-18, Math.min(16, Math.round(sens.susceptibility * 0.2)));
          score += d;
          factors.push({
            label: `حساسیت شخصیتی هدف به این رویکرد`,
            delta: d,
            source: 'personality',
          });
        }
      }
    }
  }

  // 5. Supporting Discovered Evidence
  const factionEvidence = session.evidence.filter((e) =>
    e.discoveredBy.includes(actor.factionId)
  );
  const relevantEvidenceCount = factionEvidence.filter((e) => {
    if (loc && e.locationId === loc.id) return true;
    if (targetActor) {
      const firstName = targetActor.name.split(/\s+/)[0];
      if (firstName && (e.summary.includes(firstName) || e.title.includes(firstName))) {
        return true;
      }
    }
    return false;
  }).length;
  if (relevantEvidenceCount > 0) {
    const evBoost = Math.min(16, relevantEvidenceCount * 7);
    score += evBoost;
    factors.push({
      label: `پشتوانه ${relevantEvidenceCount} مدرک مرتبط کشف‌شده`,
      delta: evBoost,
      source: 'evidence',
    });
  }

  // 6. Environment & Location Security
  if (loc) {
    if ((domain === 'stealth' || domain === 'force') && loc.securityLevel >= 4) {
      const secPen = -((loc.securityLevel - 3) * 6);
      score += secPen;
      factors.push({
        label: `سطح امنیتی بالای ${loc.name} (${loc.securityLevel})`,
        delta: secPen,
        source: 'environment',
      });
    } else if (loc.securityLevel <= 1 && (domain === 'investigation' || domain === 'stealth')) {
      score += 5;
      factors.push({
        label: `دسترسی باز در ${loc.name}`,
        delta: 5,
        source: 'environment',
      });
    }
  }

  // 7. Temporal Era Penalty
  const eraAudit = checkTextAgainstHistoricalTechRegistry(
    rawCommand ?? '',
    session.storyYear ?? 2026
  );
  if (!eraAudit.ok) {
    score -= 40;
    factors.push({
      label: `ناسازگاری فناوری با سال ${session.storyYear}`,
      delta: -40,
      source: 'era',
    });
  }

  const finalScore = clampMetric(Math.max(5, Math.min(95, score)));
  const band = scoreFromBand(finalScore);

  const topFactors = [...factors]
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
    .slice(0, 3);
  const factorsText =
    topFactors.length > 0
      ? topFactors
          .map((f) => `${f.label} (${f.delta > 0 ? `+${f.delta}` : f.delta})`)
          .join('، ')
      : 'شرایط متعادل پایه';

  const summary = `${domainLabel}: ${finalScore}% (${OUTCOME_BAND_LABELS[band]}) — ${factorsText}`;

  return {
    domain,
    domainLabel,
    score: finalScore,
    band,
    factors,
    summary,
  };
}
