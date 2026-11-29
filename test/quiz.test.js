import { test } from 'node:test';
import assert from 'node:assert/strict';
import { quizFor } from '../src/quiz.js';
import { simulate } from '../src/simulate.js';
import { POLICIES } from '../src/policies.js';
import { parseWorkload, PRESETS } from '../src/workload.js';

function run(presetId, policy) {
  const preset = PRESETS.find((p) => p.id === presetId);
  const { events } = parseWorkload(preset.text);
  return simulate({ ...preset, events, policy: POLICIES[policy] });
}

function quizAt(result, title) {
  const i = result.steps.findIndex((s) => s.title.startsWith(title));
  return quizFor(result.steps[i - 1], result.steps[i]);
}

test('the answer is the hole each policy puts the job in', () => {
  // Holes of 20 at 10 and 10 at 60; E needs 10.
  assert.deepEqual(quizAt(run('first-vs-best', 'first'), 'E arrives'), { job: { name: 'E', size: 10 }, answer: 10 });
  assert.equal(quizAt(run('first-vs-best', 'best'), 'E arrives').answer, 60);
});

test('a job that waits has no hole that fits', () => {
  assert.deepEqual(quizAt(run('first-vs-best', 'first'), 'F arrives'), { job: { name: 'F', size: 20 }, answer: null });
});

test('jobs finishing are not asked about', () => {
  assert.equal(quizAt(run('first-vs-best', 'first'), 'A finishes'), null);
});

test('remove the oldest: no hole fits when jobs are removed first', () => {
  const result = run('memory-full', 'first');
  assert.equal(quizAt(result, 'D arrives').answer, 85);
  assert.equal(quizAt(result, 'E arrives').answer, null);
});

test('skipped lines are not asked about', () => {
  const { events } = parseWorkload('A 5\nA 3\nB 50');
  const { steps } = simulate({ memorySize: 10, policy: POLICIES.first, events });
  assert.equal(quizFor(steps[1], steps[2]), null);
  assert.equal(quizFor(steps[2], steps[3]), null);
});
