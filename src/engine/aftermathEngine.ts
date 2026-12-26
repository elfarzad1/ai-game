import {
  clampMetric,
  ensureActorDeepProfile,
  updateActorMood,
  updateRelationship,
} from './actors';
import { appendActorMemory } from './aiOpponent';
import { captureCompactSnapshot } from './audit';
import { generateSpecialistReport } from './entitySpawner';
import { applyResourceDelta } from './resources';
import { styleEventTextForTone } from './tone';
import type {
  ActorState,
  CaseSummaryEntry,
  GameEvent,
  GameSession,
  PendingAftermathItem,
  PendingAftermathSeed,
  VisibilityScope,
} from './types';

const AFTERMATH_KIND_LABELS: Record<PendingAftermathSeed['kind'], string> = {
  hangover_reckoning: 'بازتاب پس از مستی',
  complaint_escalation: 'شکایت رسمی به مدیریت',
  rumor_ripple: 'پخش شایعه میان شخصیت‌ها',
  retaliation_plan: 'برنامه‌ریزی واکنش متقابل',
  delayed_regret_confess: 'پشیمانی و همکاری داوطلبانه',
  specialist_followup: 'گزارش تکمیلی متخصص',
};

export function computeDelayTurnsForSeed(seed: PendingAftermathSeed): number {
  switch (seed.kind) {
    case 'hangover_reckoning':
      return 3;
    case 'retaliation_plan':
      return 3;
    case 'complaint_escalation':
      return 2;
    case 'delayed_regret_confess':
      return 2;
    case 'rumor_ripple':
      return 1;
    case 'specialist_followup':
      return 1;
    default:
      return 2;
  }
}

export function enqueueAftermathSeeds(
  session: GameSession,
  seeds: PendingAftermathSeed[],
  actorId: string,
  sourceEventId: string
): PendingAftermathItem[] {
  if (!seeds || seeds.length === 0) return [];
  if (!session.pendingAftermaths) session.pendingAftermaths = [];

  const created: PendingAftermathItem[] = [];
  for (const seed of seeds) {
    const existing = session.pendingAftermaths.find(
      (item) =>
        !item.resolved &&
        item.kind === seed.kind &&
        item.targetActorId === seed.targetActorId
    );
    if (existing) {
      existing.severity = Math.max(existing.severity, seed.severity);
      existing.triggerSummary = seed.triggerSummary;
      existing.triggerAtTurn = Math.min(
        existing.triggerAtTurn,
        session.turn + computeDelayTurnsForSeed(seed)
      );
      existing.effects = {
        ...existing.effects,
        trustDelta: Math.min(
          existing.effects.trustDelta ?? 0,
          seed.effects.trustDelta ?? 0
        ),
        suspicionDelta: Math.max(
          existing.effects.suspicionDelta ?? 0,
          seed.effects.suspicionDelta ?? 0
        ),
        angerDelta: Math.max(
          existing.effects.angerDelta ?? 0,
          seed.effects.angerDelta ?? 0
        ),
        reputationCost: Math.max(
          existing.effects.reputationCost ?? 0,
          seed.effects.reputationCost ?? 0
        ),
        sobrietyRestore:
          seed.effects.sobrietyRestore ?? existing.effects.sobrietyRestore,
      };
      continue;
    }

    const delayTurns = computeDelayTurnsForSeed(seed);
    const item: PendingAftermathItem = {
      ...seed,
      id: `aft_${seed.kind}_${session.turn}_${Math.random().toString(36).slice(2, 6)}`,
      sourceEventId,
      actorId,
      createdAtTurn: session.turn,
      createdAtMinutes: session.gameTimeMinutes,
      triggerAtTurn: session.turn + delayTurns,
      triggerAtMinutes: session.gameTimeMinutes + Math.max(15, seed.delayMinutes),
      triggerOnChapterAdvance:
        seed.kind === 'hangover_reckoning' ||
        seed.kind === 'complaint_escalation' ||
        seed.kind === 'retaliation_plan',
      resolved: false,
    };
    session.pendingAftermaths.push(item);
    created.push(item);
  }
  return created;
}

/**
 * Propagates quiet NPC-to-NPC rumor ripples whenever an incident involves
 * co-present witnesses or a target with high reputation sensitivity.
 */
export function propagateNpcRumorRipple(
  session: GameSession,
  sourceTarget: ActorState,
  originActorId: string,
  severity: number,
  causeNote: string,
  explicitWitnessIds?: string[]
): { affectedNpcIds: string[]; affectedNpcNames: string[] } {
  const originActor = session.actors.find((a) => a.id === originActorId);
  const dp = ensureActorDeepProfile(sourceTarget);
  const offSiteIds = new Set(
    (session.registries?.keyholders ?? [])
      .filter((k) => k.status === 'off_site')
      .map((k) => k.actorId)
      .filter((id): id is string => Boolean(id))
  );

  const candidates = session.actors.filter((a) => {
    if (!a.active || a.id === sourceTarget.id || a.id === originActorId) return false;
    if (a.kind === 'player' || a.kind === 'ai_opponent') return false;
    if (offSiteIds.has(a.id)) return false;
    if (explicitWitnessIds && explicitWitnessIds.includes(a.id)) return true;
    const sameLoc = a.locationId === sourceTarget.locationId;
    const sameFaction = a.factionId === sourceTarget.factionId;
    const sensitiveReach = dp.physicalSocial.reputationSensitivity >= 55;
    return sameLoc || sameFaction || sensitiveReach;
  });

  const affectedNpcIds: string[] = [];
  const affectedNpcNames: string[] = [];
  const trustDrop = severity >= 70 ? -7 : -4;
  const suspicionGain = severity >= 70 ? 9 : 6;

  for (const other of candidates.slice(0, 4)) {
    updateRelationship(
      session,
      other.id,
      originActorId,
      {
        trust: trustDrop,
        suspicion: suspicionGain,
        respect: -3,
      },
      `واکنش زنجیره‌ای پس از ${causeNote}`
    );

    // Subtle NPC-to-NPC solidarity / caution update
    updateRelationship(
      session,
      other.id,
      sourceTarget.id,
      { suspicion: 3 },
      `شنیدن حاشیه درباره ${sourceTarget.name}`
    );

    appendActorMemory(
      other,
      session.turn,
      `متوجه پیامد برخورد ${originActor?.name ?? 'بازرس'} با ${sourceTarget.name} شد و محتاط‌تر عمل می‌کند.`,
      originActorId
    );

    affectedNpcIds.push(other.id);
    affectedNpcNames.push(other.name);
  }

  return { affectedNpcIds, affectedNpcNames };
}

export interface TickAftermathOptions {
  previousChapter?: number;
  onSummary?: (entry: Omit<CaseSummaryEntry, 'id'>) => void;
}

/**
 * Resolves all pending aftermath items whose trigger turn, game time, or chapter transition has arrived.
 * Produces GameEvents ('AFTERMATH_EVENT'), updates deep profiles/relationships/memories,
 * applies reputation penalties, and drives NPC↔NPC ripple effects.
 */
export function tickPendingAftermaths(
  session: GameSession,
  options?: TickAftermathOptions
): GameEvent[] {
  if (!session.pendingAftermaths || session.pendingAftermaths.length === 0) {
    return [];
  }

  const chapterAdvanced =
    typeof options?.previousChapter === 'number' &&
    session.chapter > options.previousChapter;

  const dueItems = session.pendingAftermaths.filter(
    (item) =>
      !item.resolved &&
      item.createdAtTurn < session.turn &&
      (session.turn >= item.triggerAtTurn ||
        session.gameTimeMinutes >= item.triggerAtMinutes ||
        (chapterAdvanced && Boolean(item.triggerOnChapterAdvance)))
  );

  if (dueItems.length === 0) return [];

  const emittedEvents: GameEvent[] = [];

  for (const item of dueItems) {
    item.resolved = true;
    item.resolvedAtTurn = session.turn;

    const target = session.actors.find((a) => a.id === item.targetActorId);
    const originActor =
      session.actors.find((a) => a.id === item.actorId) ??
      session.actors.find((a) => a.id === session.activeActorId) ??
      session.actors[0];
    const originFaction =
      session.factions.find((f) => f.id === originActor.factionId) ??
      session.factions.find((f) => f.id === session.activeFactionId) ??
      session.factions[0];

    if (!target) {
      item.resolvedSummary = 'شخصیت هدف دیگر در صحنه حضور ندارد.';
      continue;
    }

    const dp = ensureActorDeepProfile(target);
    const cond = dp.physicalSocial.currentCondition;

    if (typeof item.effects.sobrietyRestore === 'number' && item.effects.sobrietyRestore > 0) {
      cond.sobriety = clampMetric(cond.sobriety + item.effects.sobrietyRestore);
    }

    const relDelta = {
      trust: item.effects.trustDelta ?? 0,
      suspicion: item.effects.suspicionDelta ?? 0,
      anger: item.effects.angerDelta ?? 0,
      fear: item.effects.fearDelta ?? 0,
      respect: item.effects.respectDelta ?? 0,
    };

    updateRelationship(
      session,
      target.id,
      originActor.id,
      relDelta,
      AFTERMATH_KIND_LABELS[item.kind]
    );

    const resourceChanges: GameEvent['resourceChanges'] = [];
    const consequences: string[] = [];
    const knowledgeUnlockedIds: string[] = [];
    let visibility: VisibilityScope = 'PUBLIC';
    let narrative = '';
    let resultTone: 'success' | 'failure' | 'partial' | 'info' = 'info';
    let resultStatus: GameEvent['resultStatus'] = 'PARTIAL_SUCCESS';
    let aiProviderUsed = 'aftermath_engine';

    if (item.kind === 'hangover_reckoning') {
      cond.defiance = clampMetric(cond.defiance + 12);
      cond.patience = clampMetric(cond.patience - 10);
      target.stress = clampMetric(target.stress + 8);
      const nextMood = (item.effects.angerDelta ?? 0) >= 12 ? 'ANGRY' : 'DEFENSIVE';
      updateActorMood(
        target,
        nextMood,
        session.turn,
        'پریدن مستی و بازبینی شب گذشته',
        originActor.id
      );
      appendActorMemory(
        target,
        session.turn,
        `به یاد آورد دیشب از حالت مستی‌اش سوءاستفاده شد و اعتمادش به ${originActor.name} به‌شدت آسیب دید.`,
        originActor.id
      );

      if (item.effects.reputationCost && item.effects.reputationCost > 0) {
        const social = session.resources.find(
          (r) => r.ownerId === originFaction.id && r.category === 'social_political'
        );
        if (social) {
          const repApplied = applyResourceDelta(
            session,
            social.id,
            -item.effects.reputationCost,
            item.id,
            `بازتاب منفی مست کردن ${target.name}`,
            'consume',
            { allowReserved: true }
          );
          if (repApplied.appliedDelta !== 0) {
            resourceChanges.push({
              resourceId: social.id,
              delta: repApplied.appliedDelta,
              label: social.name,
            });
          }
        }
      }

      const coPresent = session.actors.some(
        (a) =>
          a.active &&
          a.id !== target.id &&
          a.id !== originActor.id &&
          a.kind !== 'player' &&
          a.locationId === target.locationId
      );
      let rippleNote = '';
      if (dp.physicalSocial.reputationSensitivity >= 55 || coPresent) {
        const ripple = propagateNpcRumorRipple(
          session,
          target,
          originActor.id,
          item.severity,
          `ماجرای مستی ${target.name}`,
          item.secondaryActorIds
        );
        if (ripple.affectedNpcNames.length > 0) {
          rippleNote = ` زمزمه این اتفاق بین ${ripple.affectedNpcNames.join('، ')} هم پیچیده است.`;
          consequences.push(
            `نگرش ${ripple.affectedNpcNames.join('، ')} نسبت به شما محتاطانه‌تر و بدگمان‌تر شد.`
          );
        }
      }

      consequences.push(
        `هوشیاری ${target.name} به ${cond.sobriety}% برگشت؛ اعتماد (${relDelta.trust}) و سوءظن (+${relDelta.suspicion}).`
      );
      narrative = `${target.name} پس از پریدن مستی با سردرد و خشم به یاد آورد که دیشب در وضعیت غیرهوشیار از او حرف کشیده شده است؛ رابطه او با ${originActor.name} به‌شدت تیره شد.${rippleNote}`;
    } else if (item.kind === 'complaint_escalation') {
      cond.defiance = clampMetric(cond.defiance + 10);
      target.stress = clampMetric(target.stress + 4);
      updateActorMood(
        target,
        'ANGRY',
        session.turn,
        'ثبت شکایت رسمی علیه شیوه برخورد بازرس',
        originActor.id
      );
      appendActorMemory(
        target,
        session.turn,
        'شکایت رسمی خود از اصرار و فشار بیش از حد بازرس را به مدیر ارشد گزارش داد.',
        originActor.id
      );

      const repCost = Math.max(4, item.effects.reputationCost ?? 6);
      const social = session.resources.find(
        (r) => r.ownerId === originFaction.id && r.category === 'social_political'
      );
      if (social) {
        const repApplied = applyResourceDelta(
          session,
          social.id,
          -repCost,
          item.id,
          `شکایت رسمی ${target.name} به هیئت نظارت`,
          'consume',
          { allowReserved: true }
        );
        if (repApplied.appliedDelta !== 0) {
          resourceChanges.push({
            resourceId: social.id,
            delta: repApplied.appliedDelta,
            label: social.name,
          });
        }
      }

      const ripple = propagateNpcRumorRipple(
        session,
        target,
        originActor.id,
        item.severity,
        `شکایت رسمی ${target.name}`,
        item.secondaryActorIds
      );
      consequences.push(
        `شکایت رسمی ${target.name} اعتبار اجتماعی تیم را کاهش داد${
          ripple.affectedNpcNames.length > 0
            ? ` و بر دیدگاه ${ripple.affectedNpcNames.join('، ')} اثر منفی گذاشت`
            : ''
        }.`
      );
      narrative = `گزارش شکایت رسمی ${target.name} درباره فشار مکرر به هیئت نظارت و مدیریت رسید (${
        resourceChanges[0]?.delta ?? -repCost
      } اعتبار اجتماعی). جو عمومی ساختمان علیه روش‌های ${originActor.name} ملتهب‌تر شده است.`;
    } else if (item.kind === 'rumor_ripple') {
      const ripple = propagateNpcRumorRipple(
        session,
        target,
        originActor.id,
        item.severity,
        item.triggerSummary,
        item.secondaryActorIds
      );
      const isMinorQuietRipple =
        item.severity < 65 && dp.physicalSocial.reputationSensitivity < 70;
      visibility = isMinorQuietRipple ? 'GM_ONLY' : 'PUBLIC';
      resultTone = 'info';
      consequences.push(
        ripple.affectedNpcNames.length > 0
          ? `تغییر پنهان نگرش NPCها (${ripple.affectedNpcNames.join('، ')}) در پی شایعه.`
          : 'شایعه محیطی در راهروهای ساختمان ثبت شد.'
      );
      narrative =
        ripple.affectedNpcNames.length > 0
          ? `موج شایعات درباره برخورد با ${target.name} بین ${ripple.affectedNpcNames.join('، ')} چرخید و نگاهشان را نسبت به ادامه همکاری محتاط‌تر کرد.`
          : `زمزمه‌هایی درباره تنش با ${target.name} در لایه‌های پنهان پرونده پیچید.`;
    } else if (item.kind === 'retaliation_plan') {
      cond.defiance = clampMetric(cond.defiance + 10);
      cond.egoSatisfaction = clampMetric(cond.egoSatisfaction + 6);
      appendActorMemory(
        target,
        session.turn,
        'در واکنش به تقابل قبلی تصمیم گرفت ابتکار عمل را به زیان بازرس در دست بگیرد.',
        originActor.id
      );
      consequences.push(
        `${target.name} در حال طراحی واکنش متقابل است؛ حریف می‌تواند از این شکاف استفاده کند.`
      );
      narrative = `${target.name} که تقابل قبلی را به نفع خود می‌داند، با اعتمادبه‌نفس بیشتر در حال رایزنی پشت‌پرده و ایجاد مانع در مسیر تحقیقات است.`;
    } else if (item.kind === 'delayed_regret_confess') {
      target.stress = clampMetric(target.stress - 8);
      updateActorMood(
        target,
        'HOPEFUL',
        session.turn,
        'احساس پشیمانی و تماس داوطلبانه برای کمک',
        originActor.id
      );
      appendActorMemory(
        target,
        session.turn,
        `پس از تأمل درباره رفتار همدلانه ${originActor.name}، داوطلبانه تصمیم به همکاری گرفت.`,
        originActor.id
      );
      const secretFact = session.knowledge.find(
        (k) =>
          k.type !== 'PUBLIC' &&
          k.type !== 'MISINFORMATION' &&
          k.isTrue &&
          !k.discoveredBy.includes(originFaction.id) &&
          (k.discoveredBy.includes(target.id) || k.ownerIds.includes(target.id))
      );
      if (secretFact) {
        secretFact.discoveredBy.push(originActor.id, originFaction.id);
        secretFact.discoveryTime = session.gameTimeMinutes;
        knowledgeUnlockedIds.push(secretFact.id);
      }
      const confessionText = secretFact
        ? `تماس داوطلبانه از ${target.name}: «درباره برخورد آرام قبلی فکر کردم؛ نکته‌ای هست که باید بدانید: ${secretFact.title} — ${secretFact.content}»`
        : `${target.name} داوطلبانه پیام فرستاد که آماده پاسخ‌گویی صادقانه‌تر در گفت‌وگوی بعدی است.`;
      if (!target.statements) target.statements = [];
      target.statements.push({
        turn: session.turn,
        text: confessionText,
        mood: 'HOPEFUL',
        tone: 'friendly',
        reliabilityPercent: 84,
        distortionMode: 'none',
      });
      resultTone = 'success';
      resultStatus = 'SUCCESS';
      visibility = 'TEAM_ONLY';
      consequences.push(
        secretFact
          ? `اعتراف/گزارش داوطلبانه ${target.name}: «${secretFact.title}».`
          : `افزایش اعتماد داوطلبانه ${target.name}.`
      );
      narrative = confessionText;
    } else {
      // Phase 5: Real independent follow-up report from the dynamically spawned specialist
      const specialist =
        (item.specialistActorId
          ? session.actors.find((a) => a.id === item.specialistActorId)
          : undefined) ?? target;
      const subject = item.subjectActorId
        ? session.actors.find((a) => a.id === item.subjectActorId)
        : undefined;
      const report = generateSpecialistReport(session, specialist, subject, {
        isFollowup: true,
      });
      knowledgeUnlockedIds.push(...report.discoveredFactIds);
      resultTone = 'info';
      resultStatus = 'SUCCESS';
      visibility = 'TEAM_ONLY';
      aiProviderUsed = 'specialist_report';
      consequences.push(
        `گزارش مستقل ${specialist.name} (اعتبار ${report.reliabilityPercent}%)${
          report.revealedTraits.length > 0 ? ' · بخشی از پروفایل رفتاری فرد آشکار شد.' : ''
        }`
      );
      narrative = report.reportText;
    }

    item.resolvedSummary = narrative;

    const aftermathEvent: GameEvent = {
      id: `ev_aft_${item.id}`,
      sessionId: session.id,
      turn: session.turn,
      gameTimeMinutes: session.gameTimeMinutes,
      realTimestamp: new Date().toISOString(),
      actorId: target.id,
      actorName: target.name,
      factionId: target.factionId,
      targetId: originActor.id,
      eventType: 'AFTERMATH_EVENT',
      resultStatus,
      narrativeText: styleEventTextForTone(narrative, session.tone, resultTone),
      toneAtCreation: session.tone,
      visibility,
      allowedFactionIds:
        visibility === 'PUBLIC'
          ? session.factions.map((f) => f.id)
          : visibility === 'TEAM_ONLY'
            ? [originFaction.id]
            : [],
      allowedActorIds:
        visibility === 'PUBLIC'
          ? session.actors.map((a) => a.id)
          : visibility === 'TEAM_ONLY'
            ? [originActor.id, target.id]
            : [],
      resourceChanges,
      knowledgeUnlockedIds,
      evidenceUnlockedIds: [],
      observableEffect:
        visibility === 'PUBLIC' ? item.triggerSummary : undefined,
      triggeredEventIds: [],
      consequences,
      resolutionSteps: [],
      aiProviderUsed,
      snapshotState: captureCompactSnapshot(session),
    };

    session.eventLog.push(aftermathEvent);
    emittedEvents.push(aftermathEvent);

    if (
      options?.onSummary &&
      (visibility === 'PUBLIC' || visibility === 'TEAM_ONLY')
    ) {
      options.onSummary({
        turn: session.turn,
        gameTimeMinutes: session.gameTimeMinutes,
        kind: 'world',
        categoryLabel: 'پیامد تأخیری',
        summary: aftermathEvent.narrativeText,
      });
    }
  }

  return emittedEvents;
}
