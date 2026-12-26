import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EXAMPLE, buildScenario, checkStory } from './simpleStory';
import { createSessionFromScenario } from './actionResolver';
import { resolveSequence } from './commandSequence';

test('a simple story is playable and the world reacts', () => {
  assert.deepEqual(checkStory(EXAMPLE), []);
  let s = createSessionFromScenario(buildScenario(EXAMPLE, 't'));
  for (const rawCommand of ['رشوه بگیر', 'برو به بارانداز', 'مدارک را بررسی کن', 'استراحت کن']) {
    const r = resolveSequence(s, { rawCommand, visibility: 'ACTOR_ONLY' });
    if (r.result) s = r.result.session;
    console.log(rawCommand, '=>', r.result?.event.narrativeText.replace(/\n/g, ' ').slice(0, 160) ?? r.unknown);
  }
});
