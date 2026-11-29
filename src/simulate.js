// Runs a workload through memory, one event at a time, and keeps a snapshot
// of every step so the page can move forward and back freely.
//
// When a job arrives and no hole fits, one of two things happens:
//   "wait"           the job waits in line. Each time a job finishes, the
//                    waiting jobs are tried again in the order they arrived,
//                    and any that fit now are loaded. A new job that fits
//                    goes in right away, even if others are waiting.
//   "remove-oldest"  the job that has been in memory longest is removed,
//                    again and again, until a hole fits the new job.

import { createMemory, holesOf, jobsOf, findJob, place, release, summarize } from './memory.js';

// "You choose" mode: the user picks each hole by clicking.
export const MANUAL = { label: 'You choose', manual: true };

export function choiceKey(eventIndex, jobName) {
  return `${eventIndex}:${jobName}`;
}

// Thrown from decide() to stop the whole run when "You choose" mode needs a
// click that hasn't happened yet.
class Pending {
  constructor(info) {
    this.info = info;
  }
}

// options:
//   memorySize, reserved  sizes for createMemory
//   policy                { label, choose } from policies.js, or MANUAL
//   whenFull              "wait" or "remove-oldest"
//   events                from parseWorkload
//   choices               for MANUAL: a Map from choiceKey() to an address
// Returns { steps, pending, error }:
//   steps    step 0 is the starting memory, then one step per event. Each
//            step has notes (what happened before the search, such as
//            removals), trace (the search), and outcome (what came of it)
//   pending  set when MANUAL needs the user to pick a hole; the run stops
//            there. The last step is then the event waiting for the pick,
//            showing memory and what happened up to that moment
//   error    set when a written policy fails; the run stops there
export function simulate({ memorySize, reserved = 0, policy, whenFull = 'wait', events, choices = new Map() }) {
  let blocks = createMemory(memorySize, reserved);
  let waiting = [];
  let loadOrder = [];
  let lastEnd = null;
  const everWaited = new Set();
  let removedTotal = 0;

  const steps = [];
  const makeStep = (event, title, notes, trace, extra = {}) => ({
    index: steps.length,
    event,
    title,
    notes,
    trace,
    blocks,
    waiting: waiting.map((j) => ({ ...j })),
    stats: {
      ...summarize(blocks),
      waitedSoFar: everWaited.size,
      removedSoFar: removedTotal,
    },
    removedNow: 0,
    placed: [],
    outcome: [],
    ...extra,
  });
  const snapshot = (...args) => steps.push(makeStep(...args));

  snapshot(null, 'Start', [startNote(memorySize, reserved)], null);

  // Asks the policy (or the user) where the job goes.
  // Returns { at, trace }, with at = null when it doesn't fit anywhere.
  // soFar is what the event has done up to now ({ title, notes, placed,
  // outcome }), for the step shown while the user picks.
  const decide = (job, eventIndex, soFar) => {
    const holes = holesOf(blocks).map((h) => ({ start: h.start, size: h.size }));
    if (policy.manual) {
      const fitting = holes.filter((h) => h.size >= job.size);
      if (fitting.length === 0) return { at: null, trace: { job, checks: [], reason: `No hole is ${job.size} or bigger.` } };
      const key = choiceKey(eventIndex, job.name);
      const at = choices.get(key);
      const ok = at !== undefined && holes.some((h) => h.start <= at && at + job.size <= h.start + h.size);
      if (!ok) {
        const { title, notes, ...extra } = soFar;
        throw new Pending({ key, job, holes: fitting, step: makeStep(events[eventIndex], title, notes, null, extra) });
      }
      return { at, trace: { job, checks: [], reason: `You put it at ${at}.` } };
    }
    const info = {
      memorySize,
      lastEnd,
      jobs: jobsOf(blocks).map((b) => ({ name: b.owner, start: b.start, size: b.size })),
    };
    const result = policy.choose(holes, job, info);
    const at = result.at;
    const checks = result.checks.map((c) => ({ ...c, chosen: at !== null && c.start <= at && at < c.start + c.size }));
    return { at, trace: { job, checks, reason: result.reason } };
  };

  const load = (job, at) => {
    blocks = place(blocks, at, job.name, job.size);
    loadOrder.push(job.name);
    lastEnd = at + job.size;
  };

  const arrive = (event, k) => {
    const job = { name: event.name, size: event.size };
    const title = `${job.name} arrives (needs ${job.size})`;
    if (findJob(blocks, job.name) || waiting.some((w) => w.name === job.name)) {
      snapshot(event, title, [`There is already a job named ${job.name}, so this line is skipped.`], null);
      return;
    }
    if (job.size > memorySize - reserved) {
      snapshot(event, title, [`${job.name} is bigger than all the memory jobs can use (${memorySize - reserved}), so it can never be loaded.`], null);
      return;
    }

    const notes = [];
    let removedNow = 0;
    let { at, trace } = decide(job, k, { title, notes });
    if (at === null && whenFull === 'remove-oldest') {
      const { free, largestHole } = summarize(blocks);
      while (at === null && loadOrder.length > 0) {
        const oldest = loadOrder.shift();
        const size = findJob(blocks, oldest).size;
        blocks = release(blocks, oldest);
        removedNow++;
        removedTotal++;
        notes.push(removedNow > 1 ? `Still no hole fits, so ${oldest} (${size}), now the oldest, is removed.`
          : largestHole >= job.size ? `Your policy placed nothing, so the oldest job, ${oldest} (${size}), is removed.`
          : free >= job.size ? `No hole fits, though ${free} is free in all, so the oldest job, ${oldest} (${size}), is removed. This is external fragmentation.`
          : `No hole fits, so the oldest job, ${oldest} (${size}), is removed.`);
        ({ at, trace } = decide(job, k, { title, notes }));
      }
    }
    if (at === null) {
      waiting.push(job);
      everWaited.add(job.name);
      const { free, largestHole } = summarize(blocks);
      const outcome = largestHole >= job.size ? `${job.name} has to wait: your policy placed nothing.`
        : free >= job.size ? `${job.name} has to wait: ${free} is free in all, but no single hole is ${job.size} or bigger. This is external fragmentation.`
        : `${job.name} has to wait: only ${free} is free.`;
      snapshot(event, title, notes, trace, { removedNow, outcome: [outcome] });
      return;
    }
    load(job, at);
    const outcome = `${job.name} goes in at ${at} to ${at + job.size - 1}.`;
    snapshot(event, title, notes, trace, { removedNow, placed: [job.name], outcome: [outcome] });
  };

  const finish = (event, k) => {
    const name = event.name;
    const title = `${name} finishes`;
    if (waiting.some((w) => w.name === name)) {
      waiting = waiting.filter((w) => w.name !== name);
      snapshot(event, title, [`${name} was still waiting, so it leaves the line without running.`], null);
      return;
    }
    const block = findJob(blocks, name);
    if (!block) {
      snapshot(event, title, [`${name} isn't in memory, so nothing changes.`], null);
      return;
    }
    blocks = release(blocks, name);
    loadOrder = loadOrder.filter((n) => n !== name);
    const hole = blocks.find((b) => b.start <= block.start && block.start < b.start + b.size);
    const freed = `${name} frees ${block.start} to ${block.start + block.size - 1}`;
    const notes = [hole.size > block.size
      ? `${freed}, and it joins the free memory next to it into one hole, ${hole.start} to ${hole.start + hole.size - 1}.`
      : `${freed}, and that block becomes a hole.`];

    // Try the waiting jobs again, in arrival order.
    const placed = [];
    const outcome = [];
    let trace = null;
    for (const job of [...waiting]) {
      const result = decide(job, k, { title, notes, placed, outcome });
      if (result.at !== null) {
        load(job, result.at);
        waiting = waiting.filter((w) => w.name !== job.name);
        placed.push(job.name);
        trace = result.trace;
        outcome.push(`${job.name} was waiting and fits now. It goes in at ${result.at} to ${result.at + job.size - 1}.`);
      }
    }
    snapshot(event, title, notes, trace, { placed, outcome });
  };

  let pending = null;
  let error = null;
  for (let k = 0; k < events.length; k++) {
    try {
      if (events[k].type === 'arrive') arrive(events[k], k);
      else finish(events[k], k);
    } catch (e) {
      if (e instanceof Pending) {
        const { step, ...info } = e.info;
        pending = { ...info, stepIndex: steps.length };
        steps.push(step);
      } else {
        error = { eventIndex: k, message: e.message };
      }
      break;
    }
  }
  return { steps, pending, error };
}

function startNote(size, reserved) {
  return reserved > 0
    ? `Memory has ${size} in all. The OS keeps ${reserved === 1 ? 'address 0' : `addresses 0 to ${reserved - 1}`}, and the rest is one free hole.`
    : `Memory has ${size} in all, and all of it is one free hole.`;
}
