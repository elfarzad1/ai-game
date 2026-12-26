import { updateActorMood, updateRelationship } from './actors';
import { auditNarrationWithCritic } from './consistencyCritic';
import { isEventObservableByFaction } from './knowledge';
import { evaluateActionProbability } from './probabilityEngine';
import type {
  ActorState,
  EventStateDelta,
  GameEvent,
  GameSession,
  KnowledgeTransferRecord,
  NpcGossipEvent,
} from './types';

function recordShortSocialMemory(actor: ActorState, turn: number, summary: string, peerId: string) {
  if (!actor.memory) actor.memory = [];
  if (actor.memory.some((m) => m.turn === turn && m.summary === summary)) return;
  actor.memory.push({ turn, summary, actorId: peerId });
  if (actor.memory.length > 24) {
    actor.memory = actor.memory.slice(-24);
  }
}

function deterministicScore(seed: number): number {
  const x = Math.sin(seed * 19.31 + 41.7) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * STRICT ZERO-SPOILER FIREWALL:
 * Only returns NON-SECRET knowledge items (PUBLIC or MISINFORMATION).
 * Never returns SECRET facts, Canon culprits, or unproven Truth-Graph answers.
 */
export function selectSafePropagatableKnowledgeId(
  session: GameSession,
  fromActor: ActorState,
  toActor: ActorState
): { id: string; mode: 'distort' | 'share' } | undefined {
  const candidates = session.knowledge.filter(
    (k) =>
      k.type !== 'SECRET' &&
      k.type !== 'TEAM' &&
      !k.linkedCanonTruthId &&
      k.isTrue === (k.type === 'PUBLIC') &&
      (k.discoveredBy.includes(fromActor.id) ||
        k.discoveredBy.includes(fromActor.factionId) ||
        k.ownerIds.includes(fromActor.id) ||
        k.ownerIds.includes(fromActor.factionId)) &&
      !k.discoveredBy.includes(toActor.id)
  );
  if (candidates.length === 0) return undefined;
  const misinfo = candidates.find((k) => k.type === 'MISINFORMATION');
  if (misinfo) return { id: misinfo.id, mode: 'distort' };
  return { id: candidates[0].id, mode: 'share' };
}

export interface SocialPropagationResult {
  gossipEvents: NpcGossipEvent[];
  emittedEvents: GameEvent[];
}

/**
 * Runs controlled NPC-to-NPC social propagation once per turn:
 * - Zero-spoiler firewall: NEVER transfers SECRET facts, Canon truths, or ending clues.
 * - Max 1 gossip/collusion event per turn + 2-turn cooldown per actor pair.
 * - Uses Phase A zero-dice probability & Phase B Consistency Critic before emission.
 */
export function runControlledSocialPropagation(
  session: GameSession,
  playerActorId: string
): SocialPropagationResult {
  if (!session.gossipLog) session.gossipLog = [];
  const emittedEvents: GameEvent[] = [];
  const gossipEvents: NpcGossipEvent[] = [];

  if (session.turn < 1) return { gossipEvents, emittedEvents };

  const activeNpcs = session.actors.filter(
    (a) =>
      a.active &&
      a.id !== playerActorId &&
      a.kind !== 'player' &&
      a.kind !== 'ai_opponent' &&
      !session.registries?.keyholders?.some(
        (k) => k.actorId === a.id && k.status === 'off_site'
      )
  );
  if (activeNpcs.length < 2) return { gossipEvents, emittedEvents };

  // Find eligible pairs: same location OR same opposing faction, respecting 2-turn cooldown
  const pairs: Array<{ from: ActorState; to: ActorState; sameLocation: boolean }> = [];
  for (let i = 0; i < activeNpcs.length; i++) {
    for (let j = i + 1; j < activeNpcs.length; j++) {
      const a = activeNpcs[i];
      const b = activeNpcs[j];
      const sameLocation = a.locationId === b.locationId;
      const sameRivalFaction =
        a.factionId === b.factionId && a.factionId !== session.activeFactionId;
      if (!sameLocation && !sameRivalFaction) continue;

      const onCooldown = session.gossipLog.some(
        (g) =>
          session.turn - g.turn < 3 &&
          ((g.fromActorId === a.id && g.toActorId === b.id) ||
            (g.fromActorId === b.id && g.toActorId === a.id))
      );
      if (onCooldown) continue;

      pairs.push({ from: a, to: b, sameLocation });
    }
  }

  if (pairs.length === 0) return { gossipEvents, emittedEvents };

  // Deterministic pick based on turn
  const chosenIdx =
    Math.floor(deterministicScore(session.turn * 13 + pairs.length * 7) * pairs.length) %
    pairs.length;
  const pair = pairs[chosenIdx];
  const fromActor = pair.from;
  const toActor = pair.to;

  // Determine mode strictly without touching hidden canon/secrets
  const playerRecentAction = [...session.eventLog]
    .reverse()
    .find(
      (e) =>
        e.eventType === 'ACTION' &&
        e.actorId === playerActorId &&
        session.turn - e.turn <= 2 &&
        isEventObservableByFaction(e, fromActor.factionId, fromActor.id, session.actors)
    );
  const targetRelToPlayer = session.relationships.find(
    (r) => r.fromId === fromActor.id && r.toId === playerActorId
  );

  const safeFact = selectSafePropagatableKnowledgeId(session, fromActor, toActor);
  const isHostileOrGuarded =
    fromActor.factionId !== session.activeFactionId ||
    (targetRelToPlayer?.suspicion ?? 0) >= 48 ||
    (targetRelToPlayer?.trust ?? 50) <= 38 ||
    fromActor.personality.deception >= 62;

  const hasConcreteTrigger = Boolean(
    playerRecentAction ||
      safeFact ||
      isHostileOrGuarded ||
      fromActor.stress >= 48 ||
      toActor.stress >= 48
  );
  if (!hasConcreteTrigger) {
    return { gossipEvents, emittedEvents };
  }

  let mode: NpcGossipEvent['mode'] = 'share';
  if (
    playerRecentAction &&
    (playerRecentAction.targetId === fromActor.id ||
      playerRecentAction.targetId === toActor.id ||
      playerRecentAction.intent === 'ACCUSE') &&
    isHostileOrGuarded
  ) {
    mode = 'warn';
  } else if (isHostileOrGuarded && fromActor.personality.deception >= 58) {
    mode = 'collude';
  } else if (safeFact?.mode === 'distort') {
    mode = 'distort';
  }

  // Evaluate persuasion/deception likelihood without dice
  const prob = evaluateActionProbability({
    session,
    actor: fromActor,
    intent: mode === 'collude' || mode === 'distort' ? 'SABOTAGE_BETRAY' : 'NEGOTIATE',
    targetActor: toActor,
    rawCommand: `انتقال برداشت اجتماعی (${mode})`,
  });

  const accepted = prob.score >= 42;
  const locName =
    session.locations.find((l) => l.id === toActor.locationId)?.name ?? 'محل';

  let rawSummary = '';
  let factId: string | undefined;
  const stateDeltas: EventStateDelta[] = [];
  const toPlayerRelBefore = session.relationships.find(
    (r) => r.fromId === toActor.id && r.toId === playerActorId
  )?.trust ?? 50;
  const pairRelBefore = session.relationships.find(
    (r) => r.fromId === fromActor.id && r.toId === toActor.id
  )?.trust ?? 50;

  if (!accepted) {
    rawSummary = `${fromActor.name} کوشید در «${locName}» درباره فضای پرونده با ${toActor.name} هم‌فکری کند، اما ${toActor.name} با احتیاط فاصله گرفت.`;
  } else if (mode === 'warn') {
    const nextToRel = updateRelationship(
      session,
      toActor.id,
      playerActorId,
      { suspicion: 6, trust: -4 },
      `هشدار غیررسمی از سوی ${fromActor.name}`
    );
    stateDeltas.push({
      field: 'relationship.trust',
      entityId: `${toActor.id}->${playerActorId}`,
      before: toPlayerRelBefore,
      after: nextToRel.trust,
    });
    const moodBefore = toActor.mood;
    updateActorMood(
      toActor,
      'SUSPICIOUS',
      session.turn,
      `شنیدن هشدار محتاطانه از ${fromActor.name}`,
      'social_propagation'
    );
    if (moodBefore !== toActor.mood) {
      stateDeltas.push({
        field: 'actor.mood',
        entityId: toActor.id,
        before: moodBefore,
        after: toActor.mood,
      });
    }
    rawSummary = `${fromActor.name} در «${locName}» به ${toActor.name} هشدار داد مراقب پرسش‌های مستقیم بازرس باشد؛ حالت ${toActor.name} محتاط‌تر شد.`;
  } else if (mode === 'collude') {
    const nextToRel = updateRelationship(
      session,
      toActor.id,
      playerActorId,
      { suspicion: 5, trust: -4 },
      `هماهنگی پشت صحنه با ${fromActor.name}`
    );
    const nextPairRel = updateRelationship(
      session,
      fromActor.id,
      toActor.id,
      { trust: 4, affinity: 4 },
      'هم‌سویی موقت'
    );
    stateDeltas.push(
      {
        field: 'relationship.trust',
        entityId: `${toActor.id}->${playerActorId}`,
        before: toPlayerRelBefore,
        after: nextToRel.trust,
      },
      {
        field: 'relationship.trust',
        entityId: `${fromActor.id}->${toActor.id}`,
        before: pairRelBefore,
        after: nextPairRel.trust,
      }
    );
    rawSummary = `در گوشه‌ای از «${locName}»، ${fromActor.name} و ${toActor.name} چند جمله آهسته ردوبدل کردند و با نزدیک شدن شما سکوت کردند.`;
  } else if (mode === 'distort' && safeFact) {
    factId = safeFact.id;
    const kn = session.knowledge.find((k) => k.id === safeFact.id);
    if (kn && kn.type === 'MISINFORMATION' && !kn.discoveredBy.includes(toActor.id)) {
      kn.discoveredBy.push(toActor.id);
    }
    rawSummary = `${fromActor.name} در «${locName}» شایعه نامطمئنی را با ${toActor.name} در میان گذاشت تا برداشت او را منحرف کند.`;
  } else {
    if (safeFact) {
      factId = safeFact.id;
      const kn = session.knowledge.find((k) => k.id === safeFact.id);
      if (
        kn &&
        kn.type === 'PUBLIC' &&
        !kn.discoveredBy.includes(toActor.id)
      ) {
        kn.discoveredBy.push(toActor.id);
      }
    }
    const nextPairRel = updateRelationship(
      session,
      fromActor.id,
      toActor.id,
      { trust: 2 },
      'تبادل برداشت کوتاه'
    );
    stateDeltas.push({
      field: 'relationship.trust',
      entityId: `${fromActor.id}->${toActor.id}`,
      before: pairRelBefore,
      after: nextPairRel.trust,
    });
    rawSummary = `${fromActor.name} و ${toActor.name} در «${locName}» درباره فضای پرتنش امشب گفت‌وگوی کوتاهی داشتند.`;
  }

  // Run Phase B Consistency Critic strictly before emitting any player-visible text!
  const critic = auditNarrationWithCritic(
    rawSummary,
    session,
    fromActor.id,
    session.activeFactionId,
    `${fromActor.name} و ${toActor.name} در «${locName}» گفت‌وگوی کوتاهی داشتند.`
  );
  const safeText = critic.sanitizedText;

  if (accepted) {
    recordShortSocialMemory(fromActor, session.turn, safeText.slice(0, 72), toActor.id);
    recordShortSocialMemory(toActor, session.turn, safeText.slice(0, 72), fromActor.id);
  }

  const gossipRecord: NpcGossipEvent = {
    id: `gossip_${session.turn}_${fromActor.id}_${toActor.id}`,
    turn: session.turn,
    fromActorId: fromActor.id,
    toActorId: toActor.id,
    factId,
    mode,
    visibility: pair.sameLocation ? 'PUBLIC' : 'TEAM_ONLY',
    summary: safeText,
  };
  session.gossipLog.push(gossipRecord);
  gossipEvents.push(gossipRecord);

  const playerActor = session.actors.find((a) => a.id === playerActorId);
  const playerSeesRoom = Boolean(
    playerActor &&
      (playerActor.locationId === fromActor.locationId ||
        playerActor.locationId === toActor.locationId)
  );

  let emittedEventId: string | undefined;
  // Only show a subtle observable scene beat when the player is nearby and both participants are already discovered
  const bothKnownToPlayer =
    fromActor.discoveredByPlayer !== false && toActor.discoveredByPlayer !== false;
  if (playerSeesRoom && accepted && bothKnownToPlayer) {
    const ev: GameEvent = {
      id: `npc_social_${session.turn}_${Date.now().toString(36)}`,
      sessionId: session.id,
      turn: session.turn,
      gameTimeMinutes: session.gameTimeMinutes,
      realTimestamp: new Date().toISOString(),
      actorId: fromActor.id,
      actorName: `${fromActor.name} (پویایی روابط)`,
      factionId: fromActor.factionId,
      targetId: toActor.id,
      eventType: 'NPC_ACTION',
      resultStatus: 'SUCCESS',
      narrativeText: safeText,
      toneAtCreation: session.tone,
      visibility: 'PUBLIC',
      allowedFactionIds: session.factions.map((f) => f.id),
      allowedActorIds: session.actors.map((a) => a.id),
      resourceChanges: [],
      knowledgeUnlockedIds: [],
      evidenceUnlockedIds: [],
      observableEffect: safeText,
      triggeredEventIds: [],
      consequences: [
        mode === 'warn' || mode === 'collude'
          ? `تغییر ظریف فضای اعتماد و احتیاط در «${locName}»`
          : `تبادل برداشت اجتماعی بین شخصیت‌ها در «${locName}»`,
      ],
      resolutionSteps: [],
      aiProviderUsed: 'social_propagation_engine',
      initiator: 'autonomous_npc',
      involvedActorIds: [fromActor.id, toActor.id],
      stateDeltas,
    };
    emittedEventId = ev.id;
    session.eventLog.push(ev);
    emittedEvents.push(ev);
  }

  if (accepted) {
    if (!session.knowledgeTransfers) session.knowledgeTransfers = [];
    const transferRecord: KnowledgeTransferRecord = {
      id: `ktr_${session.turn}_${fromActor.id}_${toActor.id}_${Date.now().toString(36).slice(-3)}`,
      turn: session.turn,
      eventId: emittedEventId ?? gossipRecord.id,
      knowledgeId: factId,
      factSummary: safeText.slice(0, 180),
      fromActorId: fromActor.id,
      fromActorName: fromActor.name,
      toActorId: toActor.id,
      toActorName: toActor.name,
      channel: 'social_propagation',
      mode,
      sourceKind: mode === 'distort' ? 'hearsay' : 'indirect_report',
      visibility: gossipRecord.visibility,
      timestamp: new Date().toISOString(),
    };
    session.knowledgeTransfers.push(transferRecord);
    if (session.knowledgeTransfers.length > 120) {
      session.knowledgeTransfers = session.knowledgeTransfers.slice(-120);
    }
  }

  return { gossipEvents, emittedEvents };
}
