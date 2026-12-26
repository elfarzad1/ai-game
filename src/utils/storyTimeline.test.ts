import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTurnTimelineGroups } from './storyTimeline';
import type { CommandExecutionRecord, GameEvent } from '../engine/types';

function makeEvent(partial: Partial<GameEvent> & Pick<GameEvent, 'id' | 'turn'>): GameEvent {
  return {
    sessionId: 'sess_test',
    gameTimeMinutes: partial.turn * 10,
    realTimestamp: '2026-12-21T00:00:00.000Z',
    actorId: 'act_player',
    actorName: 'Arthur Finch',
    factionId: 'fac_detective',
    eventType: 'ACTION',
    rawCommand: 'بررسی اتاق',
    intent: 'INVESTIGATE',
    visibility: 'TEAM_ONLY',
    allowedFactionIds: ['fac_detective'],
    allowedActorIds: ['act_player'],
    toneAtCreation: 'detective',
    resultStatus: 'SUCCESS',
    narrativeText: 'سرنخی روی میز دیده شد.',
    knowledgeUnlockedIds: [],
    evidenceUnlockedIds: [],
    triggeredEventIds: [],
    consequences: [],
    resourceChanges: [],
    resolutionSteps: [],
    ...partial,
  };
}

function makeCommand(
  partial: Partial<CommandExecutionRecord> & Pick<CommandExecutionRecord, 'id' | 'eventId' | 'turnIssued'>
): CommandExecutionRecord {
  return {
    completesAtTurn: partial.turnIssued,
    turnsTotal: 1,
    turnsRemaining: 0,
    rawCommand: 'بررسی اتاق',
    intent: 'INVESTIGATE',
    category: 'investigation_scene',
    categoryLabel: 'تحقیق و بازرسی',
    status: 'COMPLETED',
    resultStatus: 'SUCCESS',
    preliminaryResult: 'بررسی آغاز شد.',
    locationId: 'loc_1',
    locationName: 'بایگانی',
    revealedEvidenceIds: [],
    revealedKnowledgeIds: [],
    notes: [],
    ...partial,
  };
}

test('buildTurnTimelineGroups orders turns chronologically and links command records to matching events', () => {
  const events: GameEvent[] = [
    makeEvent({ id: 'ev_2', turn: 2, gameTimeMinutes: 25, eventType: 'OPPONENT_ACTION', actorId: 'act_opp' }),
    makeEvent({ id: 'ev_0', turn: 0, gameTimeMinutes: 0, eventType: 'ACTION', rawCommand: 'آغاز' }),
    makeEvent({ id: 'ev_1', turn: 1, gameTimeMinutes: 12 }),
    makeEvent({ id: 'ev_1_opp', turn: 1, gameTimeMinutes: 14, eventType: 'OPPONENT_ACTION', actorId: 'act_opp' }),
  ];

  const commands: CommandExecutionRecord[] = [
    makeCommand({ id: 'cmd_1', eventId: 'ev_1', turnIssued: 1, turnsTotal: 2, turnsRemaining: 1, status: 'IN_PROGRESS' }),
  ];

  const groups = buildTurnTimelineGroups(events, commands);
  assert.equal(groups.length, 3);
  assert.deepEqual(
    groups.map((g) => g.turn),
    [0, 1, 2]
  );
  assert.equal(groups[1].entries.length, 2);
  assert.equal(groups[1].entries[0].commandRecord?.id, 'cmd_1');
  assert.equal(groups[1].entries[0].commandRecord?.status, 'IN_PROGRESS');
  assert.equal(groups[1].entries[1].commandRecord, undefined);
});

test('buildTurnTimelineGroups interleaves read-only and gate-blocked entries in chronological turn order', () => {
  const events: GameEvent[] = [
    makeEvent({ id: 'ev_0', turn: 0, gameTimeMinutes: 0, realTimestamp: '2026-12-21T00:00:00.000Z' }),
    makeEvent({ id: 'ev_1', turn: 1, gameTimeMinutes: 10, realTimestamp: '2026-12-21T00:02:00.000Z' }),
  ];
  const readOnlyEntries: GameEvent[] = [
    makeEvent({
      id: 'ev_ro_0',
      turn: 0,
      gameTimeMinutes: 0,
      realTimestamp: '2026-12-21T00:01:00.000Z',
      rawCommand: 'گزارش وضعیت فعلی جهان',
    }),
    makeEvent({
      id: 'ev_gate_1',
      turn: 1,
      gameTimeMinutes: 10,
      realTimestamp: '2026-12-21T00:03:00.000Z',
      resultStatus: 'NEEDS_CLARIFICATION',
      rawCommand: 'زززز قققق',
    }),
  ];

  const groups = buildTurnTimelineGroups(events, [], readOnlyEntries);
  assert.equal(groups.length, 2);
  assert.deepEqual(
    groups[0].entries.map((e) => e.event.id),
    ['ev_0', 'ev_ro_0']
  );
  assert.equal(groups[0].entries[1].isReadOnlyOrGate, true);
  assert.deepEqual(
    groups[1].entries.map((e) => e.event.id),
    ['ev_1', 'ev_gate_1']
  );
  assert.equal(groups[1].entries[1].isReadOnlyOrGate, true);
});
