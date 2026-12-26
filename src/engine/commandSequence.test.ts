import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BUILT_IN_SCENARIOS } from './scenarios';
import { createSessionFromScenario } from './actionResolver';
import { splitCommand, resolveSequence } from './commandSequence';

const TEN = 'راهرو را بررسی کن، دوربین‌ها را بررسی کن، از نگهبان بازجویی کن، قفل گاوصندوق را بررسی کن، کلیدداران را مشخص کن، بعد برو به اتاق گاوصندوق، مدارک را بررسی کن، با سارا مشورت کن، استراحت کن و خلاصه وضعیت را بده';
const start = () => createSessionFromScenario(BUILT_IN_SCENARIOS[0], 'detective');
const run = (rawCommand: string) => resolveSequence(start(), { rawCommand, visibility: 'ACTOR_ONLY' });

test('splits a ten part command', () => assert.equal(splitCommand(TEN).actions.length, 10));
test('negated clauses become prohibitions', () =>
  assert.equal(splitCommand('راهرو را بررسی کن ولی، وارد اتاق نشو').prohibitions.length, 1));
test('nonsense changes nothing', () => {
  const r = run('xyzzy qwerty blorb');
  assert.equal(r.result, null);
  assert.equal(r.unknown.length, 1);
});
