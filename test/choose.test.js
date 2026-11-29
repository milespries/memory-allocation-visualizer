// "You choose" stops the run for a click. The step on screen while the user
// picks must match the memory shown: what led to the pick, and the numbers.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { simulate, MANUAL, choiceKey } from '../src/simulate.js';
import { parseWorkload } from '../src/workload.js';

function run(text, whenFull, picks) {
  const { events } = parseWorkload(text);
  const choices = new Map(picks.map(([k, name, at]) => [choiceKey(k, name), at]));
  return simulate({ memorySize: 100, reserved: 10, policy: MANUAL, whenFull, events, choices });
}

test('a waiting job picked after a finish: the step says the job finished', () => {
  const { steps, pending } = run('A 40\nB 40\nC 30\nA done', 'wait', [[0, 'A', 10], [1, 'B', 50]]);
  assert.equal(pending.job.name, 'C');
  assert.equal(pending.stepIndex, steps.length - 1);
  const step = steps.at(-1);
  assert.equal(step.title, 'A finishes');
  assert.match(step.notes.join(' '), /A frees 10 to 49/);
  assert.equal(step.blocks.find((b) => b.start === 10).owner, null);
  assert.equal(step.stats.free, 50);
  assert.deepEqual(step.waiting.map((j) => j.name), ['C']);
  assert.deepEqual(step.outcome, []);
});

test('a pick after removing the oldest: the step says it was removed', () => {
  const { steps, pending } = run('A 50\nB 40\nC 30', 'remove-oldest', [[0, 'A', 10], [1, 'B', 60]]);
  assert.equal(pending.job.name, 'C');
  const step = steps.at(-1);
  assert.equal(step.title, 'C arrives (needs 30)');
  assert.match(step.notes.join(' '), /oldest job, A \(50\), is removed/);
  assert.equal(step.blocks.some((b) => b.owner === 'A'), false);
  assert.equal(step.stats.free, 50);
  assert.equal(step.stats.removedSoFar, 1);
});

test('once picked, the same step is the finished event', () => {
  const { steps, pending } = run('A 40\nB 40\nC 30\nA done', 'wait', [[0, 'A', 10], [1, 'B', 50], [3, 'C', 10]]);
  assert.equal(pending, null);
  assert.equal(steps.length, 5);
  assert.deepEqual(steps.at(-1).placed, ['C']);
  assert.equal(steps.at(-1).stats.free, 20);
});
