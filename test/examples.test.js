// Each built-in example is there to show one idea. These check that it
// still does.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { simulate } from '../src/simulate.js';
import { POLICIES } from '../src/policies.js';
import { parseWorkload, PRESETS } from '../src/workload.js';

function run(presetId, policy) {
  const preset = PRESETS.find((p) => p.id === presetId);
  const { events, errors } = parseWorkload(preset.text);
  assert.deepEqual(errors, []);
  const result = simulate({ ...preset, events, policy: POLICIES[policy] });
  assert.equal(result.error, null);
  return result;
}

test('first fit vs best fit: only first fit makes a job wait', () => {
  assert.equal(run('first-vs-best', 'first').steps.at(-1).stats.waitedSoFar, 1);
  assert.equal(run('first-vs-best', 'best').steps.at(-1).stats.waitedSoFar, 0);
});

test('enough free, but no hole fits: G waits with 45 free, under every policy', () => {
  for (const policy of Object.keys(POLICIES)) {
    const { steps } = run('no-hole-fits', policy);
    const g = steps.find((s) => s.title.startsWith('G arrives'));
    assert.deepEqual(g.waiting.map((j) => j.name), ['G'], policy);
    assert.equal(g.stats.free, 45, policy);
    assert.equal(g.stats.largestHole, 15, policy);
    assert.equal(steps.at(-1).waiting.length, 0, `${policy}: G loads once C finishes`);
  }
});

test('memory full: the oldest jobs are removed, two at once for G', () => {
  const { steps } = run('memory-full', 'first');
  const removed = steps.slice(1).map((s) => s.removedNow);
  assert.deepEqual(removed, [0, 0, 0, 0, 1, 1, 2]);
  assert.match(steps[5].notes[0], /oldest job, A/);
  assert.equal(steps.at(-1).stats.waitedSoFar, 0);
});

test('the examples load with no mistakes in their job lists', () => {
  for (const preset of PRESETS) assert.deepEqual(parseWorkload(preset.text).errors, [], preset.name);
});
