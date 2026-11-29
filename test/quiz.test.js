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

test('skipped lines are not asked about', () => {
  const { events } = parseWorkload('A 5\nA 3\nB 50');
  const { steps } = simulate({ memorySize: 10, policy: POLICIES.first, events });
  assert.equal(quizFor(steps[1], steps[2]), null);
  assert.equal(quizFor(steps[2], steps[3]), null);
});
