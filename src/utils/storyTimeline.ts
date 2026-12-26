import type { CommandExecutionRecord, GameEvent } from '../engine/types';

export interface TimelineEntry {
  event: GameEvent;
  commandRecord?: CommandExecutionRecord;
  isReadOnlyOrGate?: boolean;
}

export interface TimelineTurnGroup {
  turn: number;
  gameTimeMinutes: number;
  entries: TimelineEntry[];
}

/**
 * Groups visible GameEvents (and optional zero-mutation read-only / gate-blocked events)
 * by turn in chronological order (oldest -> newest) and links each player command's
 * CommandExecutionRecord directly to its event so the UI displays Command + Interpretation +
 * Status + Result + Narrative together in exact timeline order.
 */
export function buildTurnTimelineGroups(
  visibleEvents: GameEvent[],
  commandHistory: CommandExecutionRecord[],
  readOnlyEntries: GameEvent[] = []
): TimelineTurnGroup[] {
  const cmdByEventId = new Map<string, CommandExecutionRecord>();
  for (const rec of commandHistory) {
    if (rec.eventId) {
      cmdByEventId.set(rec.eventId, rec);
    }
  }

  const readOnlyIds = new Set(readOnlyEntries.map((ev) => ev.id));
  const combined: GameEvent[] = [...visibleEvents];
  const seenIds = new Set(visibleEvents.map((ev) => ev.id));
  for (const ev of readOnlyEntries) {
    if (!seenIds.has(ev.id)) {
      combined.push(ev);
      seenIds.add(ev.id);
    }
  }

  const orderedEvents = combined.sort((a, b) => {
    if (a.turn !== b.turn) return a.turn - b.turn;
    if (a.gameTimeMinutes !== b.gameTimeMinutes) return a.gameTimeMinutes - b.gameTimeMinutes;
    return a.realTimestamp.localeCompare(b.realTimestamp);
  });

  const groups: TimelineTurnGroup[] = [];
  const groupByTurn = new Map<number, TimelineTurnGroup>();

  for (const ev of orderedEvents) {
    const commandRecord = cmdByEventId.get(ev.id);
    const isReadOnlyOrGate = readOnlyIds.has(ev.id);
    let grp = groupByTurn.get(ev.turn);
    if (!grp) {
      grp = {
        turn: ev.turn,
        gameTimeMinutes: ev.gameTimeMinutes,
        entries: [],
      };
      groupByTurn.set(ev.turn, grp);
      groups.push(grp);
    } else if (ev.gameTimeMinutes > grp.gameTimeMinutes) {
      grp.gameTimeMinutes = ev.gameTimeMinutes;
    }
    grp.entries.push({ event: ev, commandRecord, isReadOnlyOrGate });
  }

  return groups;
}
