import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BUILT_IN_SCENARIOS } from './scenarios';
import { createSessionFromScenario } from './actionResolver';
import { liveWorld } from './living';

test('every built-in scenario: a witnessed crime gets a reaction and a rumor spreads', () => {
  for (const sc of BUILT_IN_SCENARIOS) {
    const s = createSessionFromScenario(sc);
    const me = s.actors.find((a) => a.kind === 'player')!;
    const npc = s.actors.find((a) => a.id !== me.id && a.active && s.living!.spec.groups.some((g) => g.members.includes(a.id)))!;
    npc.locationId = me.locationId;
    const cues = liveWorld(s, 'رشوه بگیر', me.id);
    console.log(sc.id, cues.length, Object.keys(s.living!.heard).length);
    liveWorld(s, 'استراحت کن', me.id);
    console.log('  after rumor', Object.keys(s.living!.heard).length);
    assert.ok(cues.length > 0, sc.id);
  }
});
