import type { CompactWorldSnapshot, GameEvent, GameSession } from './types';

export function captureCompactSnapshot(session: GameSession): CompactWorldSnapshot {
  const resourceBalances: Record<string, number> = {};
  for (const r of session.resources) {
    resourceBalances[r.id] = r.currentAmount;
  }

  const taskStatuses: Record<string, CompactWorldSnapshot['taskStatuses'][string]> = {};
  for (const t of session.tasks) {
    taskStatuses[t.id] = t.status;
  }

  const actorLocations: Record<string, string> = {};
  const actorMoods: Record<string, CompactWorldSnapshot['actorMoods'][string]> = {};
  const activeHiddenActorIds: string[] = [];
  for (const a of session.actors) {
    actorLocations[a.id] = a.locationId;
    actorMoods[a.id] = a.mood;
    if (a.isHidden && a.active) {
      activeHiddenActorIds.push(a.id);
    }
  }

  const discoveredKnowledgeCount: Record<string, number> = {};
  for (const f of session.factions) {
    discoveredKnowledgeCount[f.id] = session.knowledge.filter(
      (k) => k.type === 'PUBLIC' || k.discoveredBy.includes(f.id) || k.ownerIds.includes(f.id)
    ).length;
  }

  return {
    turn: session.turn,
    gameTimeMinutes: session.gameTimeMinutes,
    chapter: session.chapter,
    resourceBalances,
    taskStatuses,
    actorLocations,
    actorMoods,
    activeHiddenActorIds,
    discoveredKnowledgeCount,
  };
}

export interface ReconstructedState {
  eventIndex: number;
  event: GameEvent;
  snapshot: CompactWorldSnapshot;
  eventsUpToPoint: GameEvent[];
}

export function reconstructStateAtEventIndex(
  session: GameSession,
  eventIndex: number
): ReconstructedState | null {
  if (session.eventLog.length === 0) return null;
  const clamped = Math.max(0, Math.min(session.eventLog.length - 1, eventIndex));
  const event = session.eventLog[clamped];
  const snapshot =
    event.snapshotState ??
    session.eventLog
      .slice(0, clamped + 1)
      .reverse()
      .find((e) => e.snapshotState)?.snapshotState ??
    captureCompactSnapshot(session);

  return {
    eventIndex: clamped,
    event,
    snapshot,
    eventsUpToPoint: session.eventLog.slice(0, clamped + 1),
  };
}

export interface AuditReport {
  totalEvents: number;
  totalActions: number;
  rejectedCount: number;
  ledgerEntries: number;
  resourceDriftWarnings: string[];
  betrayalEvents: number;
  hintsDelivered: number;
  hiddenActorsActivated: number;
  aiCallsLogged: number;
}

export function generateAuditReport(session: GameSession): AuditReport {
  const actions = session.eventLog.filter((e) => e.eventType === 'ACTION');
  const rejectedCount = actions.filter(
    (e) => e.resultStatus === 'BLOCKED' || e.resultStatus === 'FAILURE'
  ).length;
  const betrayalEvents = session.eventLog.filter((e) => e.eventType === 'BETRAYAL').length;
  const hiddenActorsActivated = session.actors.filter((a) => a.isHidden && a.active).length;

  const resourceDriftWarnings: string[] = [];
  for (const r of session.resources) {
    if (r.currentAmount < 0 || r.currentAmount > r.maxCapacity) {
      resourceDriftWarnings.push(`مقدار غیرمجاز برای ${r.name}: ${r.currentAmount}`);
    }
    if (r.reservedAmount > r.currentAmount) {
      resourceDriftWarnings.push(`رزرو بیش از موجودی برای ${r.name}`);
    }
  }

  return {
    totalEvents: session.eventLog.length,
    totalActions: actions.length,
    rejectedCount,
    ledgerEntries: session.resourceLedger.length,
    resourceDriftWarnings,
    betrayalEvents,
    hintsDelivered: session.hintHistory.length,
    hiddenActorsActivated,
    aiCallsLogged: session.aiDecisionLog.length,
  };
}
