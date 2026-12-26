import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BUILT_IN_SCENARIOS } from './scenarios';
import { createSessionFromScenario } from './actionResolver';
import { resolveSequence } from './commandSequence';

test('calling an absent role adds one character, once', () => {
  let s = createSessionFromScenario(BUILT_IN_SCENARIOS[0]);
  const n = s.actors.length, clues = JSON.stringify(s.evidence);
  for (let i = 0; i < 2; i++) s = resolveSequence(s, { rawCommand: 'با نانوا صحبت کن', visibility: 'ACTOR_ONLY' }).result!.session;
  assert.equal(s.actors.length, n + 1);
  assert.ok(s.relationships.some((r) => r.fromId === s.actors[n].id));
  for (const e of s.eventLog.slice(-4)) console.log('OUT', e.intent, e.narrativeText.slice(0, 90).replace(/\n/g, ' '));
  assert.equal(JSON.stringify(s.evidence), clues);
});
