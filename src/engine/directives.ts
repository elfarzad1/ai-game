import type {
  CommandExecutionRecord,
  DirectiveItem,
  DirectiveStatus,
  DirectiveSubCheck,
  DirectiveUpdateEntry,
  GameEvent,
  GameSession,
} from './types';
import type { DecomposedSubTask } from './commandDecomposer';

function nextSeq(session: GameSession): number {
  const next = (session.directiveSeq ?? 0) + 1;
  session.directiveSeq = next;
  return next;
}

function nextDirectiveNumber(session: GameSession): number {
  if (!session.directives || session.directives.length === 0) return 1;
  return Math.max(...session.directives.map((d) => d.number)) + 1;
}

function ensureDirectives(session: GameSession): DirectiveItem[] {
  if (!session.directives) session.directives = [];
  return session.directives;
}

/**
 * Resets per-turn diff highlight markers at the start of a new player turn
 * so ONLY parts updated in the new turn render with distinct diff colors.
 */
export function beginTurnDirectiveDiff(session: GameSession): void {
  for (const d of session.directives ?? []) {
    d.updatedInCurrentTurn = false;
    d.lastProgressDelta = 0;
    for (const u of d.updates) {
      u.isUpdatedThisTurn = false;
    }
    if (d.subChecks) {
      for (const sc of d.subChecks) {
        sc.updatedThisTurn = false;
      }
    }
  }
}

function computeProgressPercentForStatus(
  status: DirectiveStatus,
  commandRecord: CommandExecutionRecord,
  prevProgress = 0
): number {
  if (status === 'COMPLETED') return 100;
  if (status === 'BLOCKED') return prevProgress;
  if (status === 'IN_PROGRESS') {
    const total = Math.max(1, commandRecord.turnsTotal || 2);
    const remaining = Math.max(0, commandRecord.turnsRemaining);
    const elapsed = Math.max(0, total - remaining);
    if (elapsed === 0) return Math.max(prevProgress, 35);
    return Math.min(90, Math.round((elapsed / total) * 100));
  }
  if (status === 'PRELIMINARY') return Math.max(prevProgress, 45);
  return Math.max(prevProgress, 15);
}

export function sortDirectivesForBoard(directives: DirectiveItem[]): DirectiveItem[] {
  const statusRank: Record<DirectiveStatus, number> = {
    IN_PROGRESS: 0,
    READY: 1,
    PRELIMINARY: 2,
    WAITING: 3,
    NEEDS_CLARIFICATION: 4,
    UNPARSED: 5,
    COMPLETED: 6,
    BLOCKED: 7,
    FAILED: 8,
  };
  return [...directives].sort((a, b) => {
    // 1. Newly updated items always float to the very top
    if (a.hasNewUpdate !== b.hasNewUpdate) return a.hasNewUpdate ? -1 : 1;
    if (a.updatedInCurrentTurn !== b.updatedInCurrentTurn) return a.updatedInCurrentTurn ? -1 : 1;
    if (a.hasNewUpdate && b.hasNewUpdate) return b.lastUpdatedSeq - a.lastUpdatedSeq;
    // 2. Active/pending items above completed/blocked
    if (statusRank[a.status] !== statusRank[b.status]) {
      return statusRank[a.status] - statusRank[b.status];
    }
    // 3. Most recently touched first
    if (a.lastUpdatedSeq !== b.lastUpdatedSeq) return b.lastUpdatedSeq - a.lastUpdatedSeq;
    return a.number - b.number;
  });
}

export function markDirectiveSeen(session: GameSession, directiveId: string): void {
  const item = session.directives?.find((d) => d.id === directiveId);
  if (item) {
    item.hasNewUpdate = false;
  }
}

export function markAllDirectivesSeen(session: GameSession): void {
  for (const item of session.directives ?? []) {
    item.hasNewUpdate = false;
  }
}

export interface SubTaskResolutionResult {
  subTask: DecomposedSubTask;
  status: DirectiveStatus;
  text: string;
  linkedEvidenceIds?: string[];
  progressPercent?: number;
  updateKind?: DirectiveItem['lastUpdateKind'];
  reliabilityPercent?: number;
}

/**
 * Registers or updates live numbered Directives for a player command.
 * Computes 0-100% progress, guarantees concrete results on completion, and marks
 * turn-level diff highlights so updated parts stand out clearly in UI.
 */
export function syncCommandToDirectives(
  session: GameSession,
  commandRecord: CommandExecutionRecord,
  event: GameEvent,
  subTaskResults: SubTaskResolutionResult[]
): GameEvent[] {
  const directives = ensureDirectives(session);
  const inlineUpdates: GameEvent[] = [];

  // دستور نامفهوم نباید به‌عنوان مأموریت انجام‌شده ثبت شود
  if (event.resultStatus === 'NEEDS_CLARIFICATION') return inlineUpdates;

  if (subTaskResults.length === 0) {
    const status: DirectiveStatus =
      commandRecord.status === 'IN_PROGRESS'
        ? 'IN_PROGRESS'
        : commandRecord.status === 'BLOCKED'
          ? 'BLOCKED'
          : commandRecord.status === 'NEEDS_APPROVAL' || commandRecord.status === 'DELAYED'
            ? 'WAITING'
            : 'COMPLETED';

    const existing = directives.find(
      (d) =>
        d.targetActorId &&
        commandRecord.targetActorId &&
        d.targetActorId === commandRecord.targetActorId &&
        d.status !== 'COMPLETED' &&
        (d.kind === 'summon_actor' || d.kind === 'interrogate' || d.kind === 'profile_lookup')
    );

    const prevProg = existing?.progressPercent ?? 0;
    const nextProg = computeProgressPercentForStatus(status, commandRecord, prevProg);
    const delta = Math.max(0, nextProg - prevProg);
    const seq = nextSeq(session);
    const guaranteedFinal =
      status === 'COMPLETED'
        ? commandRecord.finalResult || commandRecord.preliminaryResult
        : existing?.finalResult;

    const updateEntry: DirectiveUpdateEntry = {
      id: `du_${seq}_${Math.random().toString(36).slice(2, 5)}`,
      turn: session.turn,
      gameTimeMinutes: session.gameTimeMinutes,
      text: commandRecord.preliminaryResult,
      kind:
        status === 'COMPLETED'
          ? 'completed'
          : status === 'BLOCKED'
            ? 'blocked'
            : 'preliminary',
      linkedEventId: event.id,
      progressPercent: nextProg,
      progressDelta: delta,
      isUpdatedThisTurn: true,
    };

    if (existing) {
      existing.status = status;
      existing.turnsRemaining = commandRecord.turnsRemaining;
      existing.etaTurn = commandRecord.turnsTotal > 1 ? commandRecord.completesAtTurn : undefined;
      existing.finalResult = guaranteedFinal;
      existing.hasNewUpdate = true;
      existing.updatedInCurrentTurn = true;
      existing.progressPercent = nextProg;
      existing.lastProgressDelta = delta;
      existing.lastUpdateKind =
        status === 'COMPLETED' ? 'completed' : status === 'BLOCKED' ? 'blocked' : 'progress';
      existing.resolutionGuarantee = true;
      existing.lastUpdatedTurn = session.turn;
      existing.lastUpdatedSeq = seq;
      if (!existing.linkedCommandIds.includes(commandRecord.id)) {
        existing.linkedCommandIds.push(commandRecord.id);
      }
      existing.updates.push(updateEntry);
      event.linkedDirectiveId = existing.id;
    } else {
      const created: DirectiveItem = {
        id: `dir_${seq}_${Math.random().toString(36).slice(2, 5)}`,
        number: nextDirectiveNumber(session),
        parentCommandId: commandRecord.id,
        title: commandRecord.rawCommand.slice(0, 62),
        rawSnippet: commandRecord.rawCommand,
        kind:
          commandRecord.intent === 'SUMMON_ACTOR'
            ? 'summon_actor'
            : commandRecord.intent === 'NEGOTIATE'
              ? 'interrogate'
              : commandRecord.intent === 'TEAM_BRIEF'
                ? 'team_brief'
                : commandRecord.intent === 'MOVE'
                  ? 'move'
                  : commandRecord.intent === 'INVESTIGATE'
                    ? 'scene_search'
                    : 'general',
        category: commandRecord.category,
        categoryLabel: commandRecord.categoryLabel,
        status,
        turnIssued: commandRecord.turnIssued,
        etaTurn: commandRecord.turnsTotal > 1 ? commandRecord.completesAtTurn : undefined,
        turnsRemaining: commandRecord.turnsRemaining,
        targetActorId: commandRecord.targetActorId,
        targetActorName: commandRecord.targetActorName,
        targetLocationId: commandRecord.locationId,
        targetLocationName: commandRecord.locationName,
        preliminaryResult: commandRecord.preliminaryResult,
        finalResult: guaranteedFinal,
        hasNewUpdate: true,
        updatedInCurrentTurn: true,
        progressPercent: nextProg,
        lastProgressDelta: nextProg,
        lastUpdateKind: status === 'COMPLETED' ? 'completed' : 'new',
        resolutionGuarantee: true,
        lastUpdatedTurn: session.turn,
        lastUpdatedSeq: seq,
        linkedCommandIds: [commandRecord.id],
        linkedEvidenceIds: [...commandRecord.revealedEvidenceIds],
        updates: [updateEntry],
      };
      directives.push(created);
      event.linkedDirectiveId = created.id;
    }
    return inlineUpdates;
  }

  for (const res of subTaskResults) {
    const { subTask, status, text, linkedEvidenceIds } = res;
    const seq = nextSeq(session);

    const existing = directives.find(
      (d) =>
        d.kind === subTask.kind &&
        (subTask.targetActorId ? d.targetActorId === subTask.targetActorId : true) &&
        (subTask.kind !== 'scene_search' || d.targetLocationId === subTask.targetLocationId) &&
        (subTask.kind !== 'interrogate' || d.targetActorId === subTask.targetActorId) &&
        (subTask.kind !== 'summon_actor' || d.targetActorId === subTask.targetActorId) &&
        (subTask.kind !== 'psych_pressure' || d.targetActorId === subTask.targetActorId) &&
        (subTask.kind !== 'general' ||
          d.title === subTask.title ||
          (d.lastUpdatedTurn < session.turn &&
            (d.progressPercent ?? 100) < 100 &&
            d.lastUpdateKind === 'resisted' &&
            Boolean(subTask.targetActorId) &&
            d.targetActorId === subTask.targetActorId)) &&
        (d.status !== 'COMPLETED' ||
          (d.progressPercent ?? 100) < 100 ||
          subTask.kind === 'camera_map' ||
          subTask.kind === 'keyholders' ||
          subTask.kind === 'last_seen_witness' ||
          subTask.kind === 'alibi_timeline' ||
          subTask.kind === 'forensic_lock_fingerprint' ||
          subTask.kind === 'entry_routes_ducts' ||
          subTask.kind === 'document_motive')
    );

    const normalizeForDedup = (s: string) => s.replace(/\s+/g, ' ').trim();
    const isDuplicateText = existing
      ? existing.updates.some((u) => normalizeForDedup(u.text) === normalizeForDedup(text))
      : false;

    const prevProg = existing?.progressPercent ?? 0;
    const nextProg =
      typeof res.progressPercent === 'number'
        ? Math.max(0, Math.min(100, Math.round(res.progressPercent)))
        : computeProgressPercentForStatus(status, commandRecord, prevProg);
    const delta = Math.max(0, nextProg - prevProg);

    const updateEntry: DirectiveUpdateEntry = {
      id: `du_${seq}_${Math.random().toString(36).slice(2, 5)}`,
      turn: session.turn,
      gameTimeMinutes: session.gameTimeMinutes,
      text,
      kind:
        status === 'COMPLETED'
          ? 'finding'
          : status === 'BLOCKED'
            ? 'blocked'
            : status === 'IN_PROGRESS'
              ? 'progress'
              : 'preliminary',
      linkedEventId: event.id,
      progressPercent: nextProg,
      progressDelta: delta,
      isUpdatedThisTurn: true,
    };

    const subCheck: DirectiveSubCheck = {
      id: `sc_${seq}`,
      label: subTask.title,
      done: status === 'COMPLETED',
      updatedThisTurn: true,
      resultText: text,
      reliabilityPercent: res.reliabilityPercent,
    };

    if (existing) {
      if (isDuplicateText) {
        if (!existing.linkedCommandIds.includes(commandRecord.id)) {
          existing.linkedCommandIds.push(commandRecord.id);
        }
        continue;
      }

      existing.status = status;
      existing.turnsRemaining =
        status === 'IN_PROGRESS'
          ? Math.max(1, commandRecord.turnsRemaining || subTask.etaTurns)
          : 0;
      existing.etaTurn =
        status === 'IN_PROGRESS' ? commandRecord.completesAtTurn : existing.etaTurn;
      if (status === 'COMPLETED') {
        existing.finalResult = text || existing.preliminaryResult;
      } else if (!existing.preliminaryResult) {
        existing.preliminaryResult = text;
      }
      existing.hasNewUpdate = true;
      existing.updatedInCurrentTurn = true;
      existing.progressPercent = nextProg;
      existing.lastProgressDelta = delta;
      existing.lastUpdateKind =
        res.updateKind ?? (status === 'COMPLETED' ? 'completed' : 'progress');
      existing.resolutionGuarantee = true;
      existing.lastUpdatedTurn = session.turn;
      existing.lastUpdatedSeq = seq;
      if (!existing.linkedCommandIds.includes(commandRecord.id)) {
        existing.linkedCommandIds.push(commandRecord.id);
      }
      for (const eid of linkedEvidenceIds ?? []) {
        if (!existing.linkedEvidenceIds.includes(eid)) existing.linkedEvidenceIds.push(eid);
      }
      existing.updates.push(updateEntry);
      if (!existing.subChecks) existing.subChecks = [];
      existing.subChecks.push(subCheck);

      if (existing.turnIssued < session.turn) {
        const upEv: GameEvent = {
          id: `dup_${existing.id}_${seq}`,
          sessionId: session.id,
          turn: session.turn,
          gameTimeMinutes: session.gameTimeMinutes,
          realTimestamp: new Date().toISOString(),
          actorId: session.activeActorId,
          actorName: `به‌روزرسانی مأموریت #${existing.number}`,
          factionId: session.activeFactionId,
          eventType: 'DIRECTIVE_UPDATE',
          linkedDirectiveId: existing.id,
          resultStatus: status === 'BLOCKED' ? 'BLOCKED' : 'SUCCESS',
          narrativeText: `[یافته جدید · مأموریت #${existing.number} (${nextProg}%) — ${existing.title}] ${text}`,
          toneAtCreation: session.tone,
          visibility: 'TEAM_ONLY',
          allowedFactionIds: [session.activeFactionId],
          allowedActorIds: [session.activeActorId],
          resourceChanges: [],
          knowledgeUnlockedIds: [],
          evidenceUnlockedIds: linkedEvidenceIds ?? [],
          triggeredEventIds: [],
          consequences: [`پیشرفت مأموریت #${existing.number}: ${nextProg}%`],
          resolutionSteps: [],
        };
        inlineUpdates.push(upEv);
      }
    } else {
      const created: DirectiveItem = {
        id: `dir_${seq}_${Math.random().toString(36).slice(2, 5)}`,
        number: nextDirectiveNumber(session),
        parentCommandId: commandRecord.id,
        title: subTask.title,
        rawSnippet: subTask.rawSnippet,
        kind: subTask.kind,
        category: subTask.category,
        categoryLabel: subTask.categoryLabel,
        status,
        turnIssued: session.turn,
        etaTurn: status === 'IN_PROGRESS' ? session.turn + subTask.etaTurns : undefined,
        turnsRemaining: status === 'IN_PROGRESS' ? subTask.etaTurns : 0,
        targetActorId: subTask.targetActorId,
        targetActorName: subTask.targetActorName,
        targetLocationId: subTask.targetLocationId,
        targetLocationName: subTask.targetLocationName,
        preliminaryResult: text,
        finalResult: status === 'COMPLETED' ? text : undefined,
        hasNewUpdate: true,
        updatedInCurrentTurn: true,
        progressPercent: nextProg,
        lastProgressDelta: nextProg,
        lastUpdateKind:
          res.updateKind ?? (status === 'COMPLETED' ? 'completed' : 'new'),
        resolutionGuarantee: true,
        lastUpdatedTurn: session.turn,
        lastUpdatedSeq: seq,
        linkedCommandIds: [commandRecord.id],
        linkedEvidenceIds: [...(linkedEvidenceIds ?? [])],
        updates: [updateEntry],
        subChecks: [subCheck],
      };
      directives.push(created);
      if (!event.linkedDirectiveId) event.linkedDirectiveId = created.id;
    }
  }

  return inlineUpdates;
}

/**
 * Ticks IN_PROGRESS directives tied to a multi-turn CommandExecutionRecord when turns advance.
 * Updates incremental percentage (e.g. 35% -> 70% -> 100%) and guarantees finalResult at 100%.
 */
export function syncDirectiveCompletion(
  session: GameSession,
  commandRecord: CommandExecutionRecord,
  completionEvent?: GameEvent
): void {
  const directives = session.directives;
  if (!directives || directives.length === 0) return;

  for (const d of directives) {
    if (!d.linkedCommandIds.includes(commandRecord.id)) continue;
    if (d.status !== 'IN_PROGRESS' && d.status !== 'PRELIMINARY') continue;

    if (commandRecord.status === 'IN_PROGRESS') {
      const prevProg = d.progressPercent ?? 35;
      const nextProg = computeProgressPercentForStatus('IN_PROGRESS', commandRecord, prevProg);
      d.turnsRemaining = commandRecord.turnsRemaining;
      d.etaTurn = commandRecord.completesAtTurn;
      if (nextProg > prevProg) {
        const seq = nextSeq(session);
        d.progressPercent = nextProg;
        d.lastProgressDelta = nextProg - prevProg;
        d.updatedInCurrentTurn = true;
        d.lastUpdateKind = 'progress';
        d.hasNewUpdate = true;
        d.lastUpdatedTurn = session.turn;
        d.lastUpdatedSeq = seq;
        d.updates.push({
          id: `du_${seq}_${Math.random().toString(36).slice(2, 5)}`,
          turn: session.turn,
          gameTimeMinutes: session.gameTimeMinutes,
          text: `گزارش میانی: بخش اول تحلیل انجام شد و پیشرفت به ${nextProg}% رسید (${commandRecord.turnsRemaining} نوبت تا جمع‌بندی نهایی).`,
          kind: 'progress',
          progressPercent: nextProg,
          progressDelta: nextProg - prevProg,
          isUpdatedThisTurn: true,
        });
      }
      continue;
    }

    if (commandRecord.status === 'COMPLETED') {
      const seq = nextSeq(session);
      const prevProg = d.progressPercent ?? 70;
      const finalText =
        commandRecord.finalResult?.trim() ||
        commandRecord.preliminaryResult?.trim() ||
        `مأموریت «${d.title}» با موفقیت تکمیل شد.`;
      d.status = 'COMPLETED';
      d.turnsRemaining = 0;
      d.finalResult = finalText;
      d.hasNewUpdate = true;
      d.updatedInCurrentTurn = true;
      d.progressPercent = 100;
      d.lastProgressDelta = Math.max(0, 100 - prevProg);
      d.lastUpdateKind = 'completed';
      d.resolutionGuarantee = true;
      d.lastUpdatedTurn = session.turn;
      d.lastUpdatedSeq = seq;
      for (const eid of commandRecord.revealedEvidenceIds) {
        if (!d.linkedEvidenceIds.includes(eid)) d.linkedEvidenceIds.push(eid);
      }
      d.updates.push({
        id: `du_${seq}_${Math.random().toString(36).slice(2, 5)}`,
        turn: session.turn,
        gameTimeMinutes: session.gameTimeMinutes,
        text: finalText,
        kind: 'completed',
        linkedEventId: completionEvent?.id,
        progressPercent: 100,
        progressDelta: d.lastProgressDelta,
        isUpdatedThisTurn: true,
      });
      if (d.subChecks) {
        d.subChecks = d.subChecks.map((sc) => ({
          ...sc,
          done: true,
          updatedThisTurn: true,
          resultText: finalText,
        }));
      }
      if (completionEvent) completionEvent.linkedDirectiveId = d.id;
    }
  }
}

