import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemory, place, release, summarize } from '../src/memory.js';
import { POLICIES, POLICY_EXAMPLES, compilePolicy } from '../src/policies.js';
import { simulate, MANUAL, choiceKey } from '../src/simulate.js';
import { parseWorkload, randomWorkload } from '../src/workload.js';

const owners = (blocks) => blocks.map((b) => `${b.owner ?? '-'}@${b.start}+${b.size}`).join(' ');

test('placing and freeing keeps memory covered and joins free neighbors', () => {
  let m = createMemory(20, 2);
  m = place(m, 2, 'A', 5);
  m = place(m, 7, 'B', 5);
  m = place(m, 12, 'C', 5);
  assert.equal(owners(m), 'OS@0+2 A@2+5 B@7+5 C@12+5 -@17+3');
  m = release(m, 'B');
  assert.equal(owners(m), 'OS@0+2 A@2+5 -@7+5 C@12+5 -@17+3');
  m = release(m, 'C');
  assert.equal(owners(m), 'OS@0+2 A@2+5 -@7+13');
  m = place(m, 15, 'D', 5); // placed at the top of a hole
  assert.equal(owners(m), 'OS@0+2 A@2+5 -@7+8 D@15+5');
  assert.deepEqual(summarize(m), { total: 20, inUse: 12, free: 8, holeCount: 1, largestHole: 8 });
});

test('place refuses a spot without room', () => {
  const m = place(createMemory(10), 0, 'A', 6);
  assert.throws(() => place(m, 6, 'B', 5));
  assert.throws(() => place(m, 2, 'B', 1));
});

test('each policy picks the hole it should', () => {
  const holes = [
    { start: 0, size: 6 },
    { start: 10, size: 20 },
    { start: 40, size: 8 },
    { start: 60, size: 12 },
  ];
  const job = { name: 'X', size: 7 };
  const info = { memorySize: 100, lastEnd: 35, jobs: [] };
  assert.equal(POLICIES.first.choose(holes, job, info).at, 10);
  assert.equal(POLICIES.best.choose(holes, job, info).at, 40);
  assert.equal(POLICIES.worst.choose(holes, job, info).at, 10);
  assert.equal(POLICIES.next.choose(holes, job, info).at, 40);
  // Next fit wraps around to the start.
  assert.equal(POLICIES.next.choose(holes, { name: 'Y', size: 15 }, info).at, 10);
  // First fit stops looking once it finds one.
  assert.equal(POLICIES.first.choose(holes, job, info).checks.length, 2);
  for (const p of Object.values(POLICIES)) {
    assert.equal(p.choose(holes, { name: 'Z', size: 21 }, info).at, null);
  }
});

test('best fit breaks ties by lower address', () => {
  const holes = [
    { start: 0, size: 9 },
    { start: 20, size: 9 },
  ];
  assert.equal(POLICIES.best.choose(holes, { name: 'X', size: 9 }, { lastEnd: null }).at, 0);
  assert.equal(POLICIES.worst.choose(holes, { name: 'X', size: 1 }, { lastEnd: null }).at, 0);
});

test('a written policy can return a hole, an address, or null', () => {
  const holes = [{ start: 10, size: 20 }];
  const info = { memorySize: 100, lastEnd: null, jobs: [] };
  const job = { name: 'X', size: 5 };
  const top = compilePolicy('function choose(holes, job) { return holes[0].end - job.size; }');
  assert.equal(top.policy.choose(holes, job, info).at, 25);
  const none = compilePolicy('function choose() { return null; }');
  assert.equal(none.policy.choose(holes, job, info).at, null);
  const bad = compilePolicy('function choose() { return 28; }');
  assert.throws(() => bad.policy.choose(holes, job, info), /does not fit/);
  assert.match(compilePolicy('function choose( {').error, /syntax/);
  const thrown = compilePolicy('null.x; function choose() { return null; }').error;
  assert.match(thrown, /^Your policy code has an error/);
  assert.doesNotMatch(thrown, /syntax/);
  assert.match(compilePolicy('const x = 1;').error, /named choose/);
});

test('the example policies compile and run a whole workload', () => {
  const { events } = parseWorkload(randomWorkload({ seed: 7, count: 40 }));
  for (const example of POLICY_EXAMPLES) {
    const { policy, error } = compilePolicy(example.source);
    assert.equal(error, undefined, example.name);
    const result = simulate({ memorySize: 200, policy, whenFull: 'wait', events });
    assert.equal(result.error, null, example.name);
  }
});

test('the first example policy behaves exactly like first fit', () => {
  const { events } = parseWorkload(randomWorkload({ seed: 3, count: 60 }));
  const { policy } = compilePolicy(POLICY_EXAMPLES[0].source);
  const mine = simulate({ memorySize: 150, policy, events });
  const first = simulate({ memorySize: 150, policy: POLICIES.first, events });
  assert.deepEqual(
    mine.steps.map((s) => owners(s.blocks)),
    first.steps.map((s) => owners(s.blocks)),
  );
});

test('a policy error stops the run and says where', () => {
  const { policy } = compilePolicy('function choose() { throw new Error("oops"); }');
  const { events } = parseWorkload('A 5\nB 5');
  const result = simulate({ memorySize: 20, policy, events });
  assert.equal(result.steps.length, 1);
  assert.equal(result.error.eventIndex, 0);
  assert.match(result.error.message, /oops/);
});

test('waiting jobs load when room opens up, in arrival order', () => {
  const { events } = parseWorkload('A 6\nB 4\nC 5\nD 3\nA done');
  const result = simulate({ memorySize: 10, policy: POLICIES.first, whenFull: 'wait', events });
  const last = result.steps.at(-1);
  assert.equal(owners(last.blocks), 'C@0+5 -@5+1 B@6+4');
  assert.deepEqual(last.waiting.map((j) => j.name), ['D']);
  assert.equal(last.stats.waitedSoFar, 2);
});

test('remove the oldest takes out jobs until the new one fits', () => {
  const { events } = parseWorkload('A 3\nB 3\nC 3\nD 5');
  const result = simulate({ memorySize: 10, policy: POLICIES.first, whenFull: 'remove-oldest', events });
  const last = result.steps.at(-1);
  assert.equal(last.removedNow, 2);
  assert.equal(owners(last.blocks), 'D@0+5 -@5+1 C@6+3 -@9+1');
});

test('you-choose mode stops for a choice, then uses it', () => {
  const { events } = parseWorkload('A 4\nB 2');
  const first = simulate({ memorySize: 10, policy: MANUAL, events });
  assert.equal(first.steps.length, 2);
  assert.equal(first.pending.stepIndex, 1);
  assert.equal(first.pending.key, choiceKey(0, 'A'));
  const choices = new Map([[choiceKey(0, 'A'), 6]]);
  const second = simulate({ memorySize: 10, policy: MANUAL, events, choices });
  assert.equal(second.pending.key, choiceKey(1, 'B'));
  choices.set(choiceKey(1, 'B'), 0);
  const done = simulate({ memorySize: 10, policy: MANUAL, events, choices });
  assert.equal(done.pending, null);
  assert.equal(owners(done.steps.at(-1).blocks), 'B@0+2 -@2+4 A@6+4');
});

test('odd events are explained instead of breaking the run', () => {
  const { events } = parseWorkload('A 5\nA 3\nZ done\nB 50\nC 6\nC done');
  const result = simulate({ memorySize: 10, policy: POLICIES.first, events });
  assert.equal(result.error, null);
  const notes = result.steps.slice(1).map((s) => [...s.notes, ...s.outcome].join(' '));
  assert.match(notes[1], /already a job named A/);
  assert.match(notes[2], /isn't in memory/);
  assert.match(notes[3], /can never be loaded/);
  assert.match(notes[4], /has to wait/);
  assert.match(notes[5], /leaves the line/);
});

test('a finish note says the block joins a hole only when it does', () => {
  const { events } = parseWorkload('A 3\nB 3\nC 3\nB done\nA done');
  const result = simulate({ memorySize: 10, policy: POLICIES.first, events });
  const [bDone, aDone] = result.steps.slice(4).map((s) => s.notes.join(' '));
  assert.equal(bDone, 'B frees 3 to 5, and that block becomes a hole.');
  assert.equal(aDone, 'A frees 0 to 2, and it joins the free memory next to it into one hole, 0 to 5.');
});

test('workload text: names, automatic names, comments and mistakes', () => {
  const { events, errors } = parseWorkload('# hello\nB 10\n12   # a comment\nC arrives 4\nB done\nwhat is this\nD 0');
  assert.deepEqual(
    events.map((e) => [e.type, e.name, e.size ?? null]),
    [
      ['arrive', 'B', 10],
      ['arrive', 'A', 12],
      ['arrive', 'C', 4],
      ['finish', 'B', null],
    ],
  );
  assert.equal(errors.length, 2);
  assert.match(errors[0].message, /^Line 6:/);
  assert.match(errors[1].message, /at least 1/);
});

test('random workloads repeat for the same seed', () => {
  assert.equal(randomWorkload({ seed: 5 }), randomWorkload({ seed: 5 }));
  assert.notEqual(randomWorkload({ seed: 5 }), randomWorkload({ seed: 6 }));
});

test('OS is not a job name', () => {
  const { events, errors } = parseWorkload('OS 5\nOS done');
  assert.equal(events.length, 0);
  assert.equal(errors.length, 2);
});

test('finish lines do not use up automatic names', () => {
  const { events } = parseWorkload('10\n10\nA done\n10');
  assert.deepEqual(events.map((e) => e.name), ['A', 'B', 'A', 'C']);
});

test('a job that fits nowhere with enough free in all is called external fragmentation', () => {
  const wait = simulate({ memorySize: 100, reserved: 10, policy: POLICIES.first, whenFull: 'wait', events: parseWorkload('A 30\nB 30\nC 30\nA done\nC done\nD 40').events });
  assert.match(wait.steps.at(-1).outcome[0], /60 is free in all.*This is external fragmentation\.$/);
  const { events } = parseWorkload('A 20\nB 20\nC 20\nD 20\nE 10\nB done\nD done\nF 30');
  const remove = simulate({ memorySize: 100, reserved: 10, policy: POLICIES.first, whenFull: 'remove-oldest', events });
  assert.equal(remove.steps.at(-1).notes[0], 'No hole fits, though 40 is free in all, so the oldest job, A (20), is removed. This is external fragmentation.');
});

test('a written policy that places nothing is not blamed on the holes', () => {
  const { policy } = compilePolicy('function choose() { return null; }');
  const result = simulate({ memorySize: 20, policy, events: parseWorkload('A 10').events });
  assert.equal(result.steps.at(-1).outcome[0], 'A has to wait: your policy placed nothing.');
});

test('next fit says which hole its search starts with', () => {
  const { events } = parseWorkload('A 20\nB 20\nB done\nC 5');
  const { steps } = simulate({ memorySize: 100, reserved: 10, policy: POLICIES.next, events });
  const c = steps.at(-1);
  assert.match(c.trace.reason, /ended at 50, inside the hole at 30, so next fit starts with that hole/);
  assert.match(c.outcome[0], /goes in at 30/);
});
