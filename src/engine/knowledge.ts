import { recordActorEpistemicBelief } from './cognitiveStack';
import { isPrePhoneEraYear } from './historicalTechRegistry';
import type {
  ActorState,
  EpistemicTransferMode,
  EvidenceRecord,
  GameEvent,
  GameSession,
  KnowledgeRecord,
  TaskDef,
} from './types';

export const KNOWLEDGE_TYPE_LABELS: Record<KnowledgeRecord['type'], string> = {
  PUBLIC: 'عمومی',
  PRIVATE: 'شخصی',
  TEAM: 'گروهی',
  SECRET: 'محرمانه',
  UNKNOWN: 'نامشخص',
  INFERRED: 'استنباط‌شده',
  MISINFORMATION: 'اطلاعات گمراه‌کننده',
};

export const EVIDENCE_KIND_LABELS: Record<EvidenceRecord['kind'], string> = {
  direct: 'شاهد مستقیم',
  indirect: 'شاهد غیرمستقیم',
  witness: 'اظهارات شاهد',
  digital: 'رکورد دیجیتال',
  physical: 'ردپای فیزیکی',
  conflicting: 'مدرک متناقض',
  false_lead: 'سرنخ انحرافی',
};

export function canActorKnow(
  record: KnowledgeRecord,
  actorId: string,
  factionId: string
): boolean {
  if (record.type === 'PUBLIC') return true;
  if (record.ownerIds.includes(actorId) || record.ownerIds.includes(factionId)) return true;
  if (record.discoveredBy.includes(actorId) || record.discoveredBy.includes(factionId)) return true;
  return false;
}

export function getVisibleKnowledgeForActor(
  session: GameSession,
  actorId: string,
  factionId: string
): KnowledgeRecord[] {
  return session.knowledge.filter(
    (k) =>
      canActorKnow(k, actorId, factionId) &&
      (k.expiresAtTurn === undefined || k.expiresAtTurn >= session.turn)
  );
}

export function getVisibleEvidenceForActor(
  session: GameSession,
  actorId: string,
  factionId: string
): EvidenceRecord[] {
  return session.evidence.filter(
    (e) => e.discoveredBy.includes(actorId) || e.discoveredBy.includes(factionId)
  );
}

export function getVisibleTasksForFaction(
  session: GameSession,
  factionId: string,
  actorId: string
): TaskDef[] {
  return session.tasks.filter((t) => {
    if (t.visibility === 'GM_ONLY') return false;
    if (t.visibility === 'PUBLIC') return true;
    if (t.visibility === 'ACTOR_ONLY') return t.assignedActorId === actorId;
    return t.ownerFactionId === factionId;
  });
}

function normForDiscovery(str: string): string {
  return str
    .toLowerCase()
    .replace(/[ي]/g, 'ی')
    .replace(/[ك]/g, 'ک')
    .replace(/[آأإ]/g, 'ا')
    .replace(/[\u200c]/g, ' ')
    .trim();
}

function isActorIntroducedInVisibleEvents(
  actor: ActorState,
  visibleEvents: GameEvent[]
): boolean {
  const fullNameNorm = normForDiscovery(actor.name);
  return visibleEvents.some((ev) => {
    if (ev.actorId === actor.id || ev.targetId === actor.id) return true;
    if (
      ev.eventType === 'HIDDEN_ACTOR_ACTIVATED' &&
      (ev.actorId === actor.id ||
        normForDiscovery(ev.narrativeText ?? '').includes(fullNameNorm))
    ) {
      return true;
    }
    if (!fullNameNorm) return false;
    if (ev.actorName && normForDiscovery(ev.actorName).includes(fullNameNorm)) return true;
    if (ev.narrativeText && normForDiscovery(ev.narrativeText).includes(fullNameNorm)) return true;
    if (
      ev.consequences?.some((c) => normForDiscovery(c).includes(fullNameNorm))
    ) {
      return true;
    }
    return false;
  });
}

/**
 * Synchronizes `discoveredByPlayer` flags on actors based strictly on what has
 * actually appeared in visible story events. The player themselves is always known.
 */
export function syncDiscoveredActorsFromEvents(session: GameSession): string[] {
  const activeActor =
    session.actors.find((a) => a.id === session.activeActorId) ?? session.actors[0];
  if (!activeActor) return [];
  const visibleEvents = getVisibleEventsForPlayer(
    session,
    activeActor.id,
    session.activeFactionId || activeActor.factionId
  );

  const newlyDiscovered: string[] = [];

  for (const actor of session.actors) {
    if (actor.isHidden && !actor.active) {
      actor.discoveredByPlayer = false;
      continue;
    }
    if (actor.id === session.activeActorId || actor.kind === 'player') {
      if (!actor.discoveredByPlayer) {
        actor.discoveredByPlayer = true;
        actor.discoveredAtTurn = actor.discoveredAtTurn ?? 0;
      }
      continue;
    }
    if (actor.discoveredByPlayer === true) continue;

    if (isActorIntroducedInVisibleEvents(actor, visibleEvents)) {
      actor.discoveredByPlayer = true;
      const firstEv = visibleEvents.find(
        (ev) =>
          ev.actorId === actor.id ||
          ev.targetId === actor.id ||
          (ev.narrativeText &&
            ev.narrativeText.toLowerCase().includes(actor.name.trim().toLowerCase())) ||
          (ev.actorName &&
            ev.actorName.toLowerCase().includes(actor.name.trim().toLowerCase()))
      );
      actor.discoveredAtTurn = firstEv?.turn ?? session.turn;
      newlyDiscovered.push(actor.id);
    } else if (actor.discoveredByPlayer === undefined) {
      actor.discoveredByPlayer = false;
    }
  }

  return newlyDiscovered;
}

export function getVisibleActorsForPlayer(session: GameSession): ActorState[] {
  const activeActor =
    session.actors.find((a) => a.id === session.activeActorId) ?? session.actors[0];
  const visibleEvents = activeActor
    ? getVisibleEventsForPlayer(
        session,
        activeActor.id,
        session.activeFactionId || activeActor.factionId
      )
    : [];

  return session.actors.filter((a) => {
    if (a.isHidden && !a.active) return false;
    if (a.id === session.activeActorId || a.kind === 'player') return true;
    if (a.discoveredByPlayer === true) return true;
    return isActorIntroducedInVisibleEvents(a, visibleEvents);
  });
}

export function getVisibleEventsForPlayer(
  session: GameSession,
  actorId: string,
  factionId: string
): GameEvent[] {
  const projected: GameEvent[] = [];
  for (const ev of session.eventLog) {
    const level = getEventObservationLevel(session, ev, actorId, factionId);
    if (level === 'none') continue;
    projected.push(projectEventForObserver(ev, level));
  }
  return projected;
}

export function transferKnowledge(
  session: GameSession,
  factId: string,
  fromActorId: string,
  toActorId: string,
  toFactionId: string,
  mode: EpistemicTransferMode = 'ACTOR_TO_ACTOR'
): { ok: boolean; message: string } {
  const fact = session.knowledge.find((k) => k.id === factId);
  if (!fact) return { ok: false, message: 'رکورد دانایی یافت نشد.' };

  const fromActor = session.actors.find((a) => a.id === fromActorId);
  if (!fromActor || !canActorKnow(fact, fromActorId, fromActor.factionId)) {
    return {
      ok: false,
      message: 'شخصیت مبدأ به این اطلاعات دسترسی ندارد و نمی‌تواند آن را منتقل کند.',
    };
  }

  if (
    fact.allowedRecipients.length > 0 &&
    !fact.allowedRecipients.includes(toActorId) &&
    !fact.allowedRecipients.includes(toFactionId) &&
    !fact.allowedRecipients.includes('ALL')
  ) {
    return { ok: false, message: 'شرایط انتقال این اطلاعات برای گیرنده انتخابی مجاز نیست.' };
  }

  if (!fact.discoveredBy.includes(toActorId)) {
    fact.discoveredBy.push(toActorId);
  }

  if (mode === 'ACTOR_TO_TEAM' || mode === 'BROADCAST') {
    if (!fact.discoveredBy.includes(toFactionId)) {
      fact.discoveredBy.push(toFactionId);
    }
  }

  if (mode === 'BROADCAST' && fact.allowedRecipients.includes('ALL')) {
    for (const actor of session.actors) {
      if (actor.active && !fact.discoveredBy.includes(actor.id)) {
        fact.discoveredBy.push(actor.id);
      }
    }
  }

  const stance: 'knows_truth' | 'suspects_truth' | 'misinformed' = fact.isTrue
    ? fact.reliability >= 70
      ? 'knows_truth'
      : 'suspects_truth'
    : 'misinformed';

  recordActorEpistemicBelief(session, {
    actorId: toActorId,
    factId,
    epistemicStatus: fact.isTrue ? 'heard_from' : 'false_belief',
    sourceActorId: fromActorId,
    sourceLabel: fromActor.name,
    channel: mode === 'BROADCAST' ? 'broadcast' : 'direct_transfer',
    reliability: fact.reliability,
    note: `منتقل‌شده از ${fromActor.name} (${mode}) در نوبت ${session.turn}.`,
    stance,
  });

  if (mode === 'ACTOR_TO_TEAM') {
    for (const mate of session.actors) {
      if (
        mate.active &&
        mate.factionId === toFactionId &&
        mate.id !== toActorId &&
        mate.id !== fromActorId
      ) {
        if (!fact.discoveredBy.includes(mate.id)) {
          fact.discoveredBy.push(mate.id);
        }
        recordActorEpistemicBelief(session, {
          actorId: mate.id,
          factId,
          epistemicStatus: fact.isTrue ? 'heard_from' : 'false_belief',
          sourceActorId: fromActorId,
          sourceLabel: fromActor.name,
          channel: 'team_briefing',
          reliability: fact.reliability,
          note: `در گزارش داخلی تیم از ${fromActor.name} ثبت شد (نوبت ${session.turn}).`,
          stance,
        });
      }
    }
  }

  return {
    ok: true,
    message:
      mode === 'ACTOR_TO_TEAM'
        ? `اطلاعات «${fact.title}» با تمام اعضای تیم گیرنده هم‌رسانی شد.`
        : mode === 'BROADCAST'
          ? `اطلاعات «${fact.title}» به‌صورت عمومی منتشر شد.`
          : `اطلاعات «${fact.title}» به‌صورت مستقیم به گیرنده منتقل شد.`,
  };
}

/**
 * Returns ONLY facts an AI NPC/Advisor is legally allowed to know.
 * Prevents leaking Canon truths or other factions' secrets to AI prompts!
 */
export function buildScopedKnowledgePayload(
  session: GameSession,
  actorId: string,
  factionId: string
): Array<{ title: string; content: string; reliability: number; type: string }> {
  return getVisibleKnowledgeForActor(session, actorId, factionId).map((k) => ({
    title: k.title,
    content: k.content,
    reliability: k.reliability,
    type: KNOWLEDGE_TYPE_LABELS[k.type],
  }));
}

export type EventObservationLevel = 'full' | 'observable_effect' | 'none';

/**
 * Stage 1 of canonical epistemic observation (P0-03):
 * Distinguishes `'full'` access from `'observable_effect'` (indirect sensory ripple only)
 * and `'none'`. Co-location NEVER grants `'full'` access to private `TEAM_ONLY` events.
 */
export function getEventObservationLevel(
  sessionOrActors: GameSession | ActorState[],
  ev: GameEvent,
  observerActorId: string,
  observerFactionId?: string
): EventObservationLevel {
  const actors = Array.isArray(sessionOrActors)
    ? sessionOrActors
    : sessionOrActors.actors;
  const observer = actors.find((a) => a.id === observerActorId);
  const effectiveFactionId = observerFactionId ?? observer?.factionId ?? '';

  if (ev.visibility === 'GM_ONLY') return 'none';
  if (ev.visibility === 'PUBLIC') return 'full';

  if (ev.visibility === 'ACTOR_ONLY') {
    return ev.actorId === observerActorId ||
      (ev.allowedActorIds ?? []).includes(observerActorId)
      ? 'full'
      : 'none';
  }

  if (ev.visibility === 'TARGETED') {
    return ev.actorId === observerActorId ||
      ev.targetId === observerActorId ||
      (ev.allowedActorIds ?? []).includes(observerActorId) ||
      Boolean(effectiveFactionId && (ev.allowedFactionIds ?? []).includes(effectiveFactionId))
      ? 'full'
      : 'none';
  }

  // TEAM_ONLY or scoped operational events: full access ONLY for authorized actor/faction
  if (ev.actorId === observerActorId || ev.targetId === observerActorId) return 'full';
  if (effectiveFactionId && ev.factionId === effectiveFactionId) return 'full';
  if (effectiveFactionId && (ev.allowedFactionIds ?? []).includes(effectiveFactionId)) return 'full';
  if ((ev.allowedActorIds ?? []).includes(observerActorId)) return 'full';

  if (!observer || !ev.observableEffect) return 'none';

  // Stage 1 indirect ripple: observer only perceives explicit physical `observableEffect`
  // when sharing the room/event location or witnessing an NPC/world ripple.
  const sameLocation =
    (ev.targetLocationId && ev.targetLocationId === observer.locationId) ||
    Boolean(ev.actorId && actors.find((a) => a.id === ev.actorId)?.locationId === observer.locationId) ||
    Boolean(ev.targetId && actors.find((a) => a.id === ev.targetId)?.locationId === observer.locationId);
  if (
    sameLocation ||
    ev.eventType === 'NPC_ACTION' ||
    ev.eventType === 'HIDDEN_ACTOR_ACTIVATED'
  ) {
    return 'observable_effect';
  }
  return 'none';
}

/**
 * Stage 2 of canonical epistemic observation (P0-03):
 * Projects an indirectly observed event to strictly its public `observableEffect`,
 * stripping private narrative text, raw commands, clues, knowledge IDs, and snapshots.
 */
export function projectEventForObserver(
  ev: GameEvent,
  level: EventObservationLevel
): GameEvent {
  if (level === 'full') return ev;
  const rippleText = ev.observableEffect?.trim() || 'یک اثر فیزیکی نامشخص در صحنه حس شد.';
  return {
    ...ev,
    actorId: ev.eventType === 'HIDDEN_ACTOR_ACTIVATED' ? ev.actorId : 'unknown_observer_source',
    actorName: ev.eventType === 'HIDDEN_ACTOR_ACTIVATED' ? ev.actorName : 'منبع نامشخص',
    targetId: undefined,
    rawCommand: undefined,
    narrativeText: rippleText,
    resourceChanges: [],
    knowledgeUnlockedIds: [],
    evidenceUnlockedIds: [],
    triggeredEventIds: [],
    consequences: [],
    resolutionSteps: [],
    resolvedStepEffects: undefined,
    snapshotState: undefined,
    aiProviderUsed: undefined,
  };
}

/**
 * CANONICAL EPISTEMIC OBSERVER PREDICATE (P0-03 / P0-05):
 * Single source of truth used by both player timeline (`getVisibleEventsForPlayer`)
 * and rival/NPC perception (`isEventObservableByFaction`).
 */
export function canActorObserveEvent(
  sessionOrActors: GameSession | ActorState[],
  ev: GameEvent,
  observerActorId: string,
  observerFactionId?: string
): boolean {
  return getEventObservationLevel(sessionOrActors, ev, observerActorId, observerFactionId) !== 'none';
}

/**
 * STRICT EPISTEMIC FIREWALL:
 * Delegates directly to canonical `canActorObserveEvent`.
 */
export function isEventObservableByFaction(
  ev: GameEvent,
  observerFactionId: string,
  observerActorId: string,
  actors: ActorState[]
): boolean {
  return canActorObserveEvent(actors, ev, observerActorId, observerFactionId);
}

/**
 * Determines whether a target actor (especially a hidden_npc) is legally known
 * to the observing faction/actor without omniscient peeking.
 */
export function isActorKnownToFaction(
  session: GameSession,
  targetActor: ActorState,
  observerFactionId: string,
  observerActorId: string
): boolean {
  if (!targetActor.active) return false;
  if (targetActor.id === observerActorId) return true;
  if (targetActor.factionId === observerFactionId) return true;

  const isHiddenArchetype = targetActor.kind === 'hidden_npc' || targetActor.isHidden === true;
  if (!isHiddenArchetype) return true;

  const observer = session.actors.find((a) => a.id === observerActorId);
  if (observer && observer.locationId === targetActor.locationId) {
    return true;
  }

  return session.eventLog.some((ev) => {
    if (!isEventObservableByFaction(ev, observerFactionId, observerActorId, session.actors)) {
      return false;
    }
    return ev.actorId === targetActor.id || ev.targetId === targetActor.id;
  });
}

export type CommunicationChannelKind =
  | 'same_location'
  | 'phone_call'
  | 'remote_message'
  | 'summon'
  | 'none';

/**
 * Verifies that an NPC has a legitimate physical or era-appropriate communication
 * channel to directly hand knowledge to the player.
 */
export function hasValidCommunicationChannel(
  session: GameSession,
  fromActor: ActorState,
  toActor: ActorState
): { valid: boolean; channel: CommunicationChannelKind } {
  if (fromActor.locationId === toActor.locationId) {
    return { valid: true, channel: 'same_location' };
  }

  const isPreDigital = isPrePhoneEraYear(session.storyYear ?? 2026);
  const recentContact = [...session.eventLog].reverse().find((ev) => {
    if (session.turn - ev.turn > 1) return false;
    const connectsPair =
      (ev.actorId === fromActor.id && ev.targetId === toActor.id) ||
      (ev.actorId === toActor.id && ev.targetId === fromActor.id);
    if (!connectsPair) return false;
    return (
      ev.intent === 'NEGOTIATE' ||
      ev.intent === 'SUMMON_ACTOR' ||
      ev.intent === 'SHARE_KNOWLEDGE' ||
      ev.intent === 'REQUEST_APPROVAL'
    );
  });

  if (recentContact) {
    if (recentContact.intent === 'SUMMON_ACTOR') {
      return { valid: true, channel: 'summon' };
    }
    return {
      valid: true,
      channel: isPreDigital ? 'remote_message' : 'phone_call',
    };
  }

  return { valid: false, channel: 'none' };
}

