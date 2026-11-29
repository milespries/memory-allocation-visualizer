// Placement policies: given the holes and a job, pick where the job goes.
//
// Every policy has the same shape:
//   choose(holes, job, info) -> { at, checks, reason }
// holes  the free blocks in address order, each { start, size }
// job    { name, size }
// info   { memorySize, lastEnd, jobs } where lastEnd is the address just
//        after the job placed most recently (null before the first one), and
//        jobs lists the blocks in use as { name, start, size }
// at     the address to put the job at, or null when the policy finds no hole
// checks the holes the policy looked at, in the order it looked, each
//        { start, size, note }, so the page can show the search step by step
// reason one short sentence: the rule the policy follows

function fits(hole, job) {
  return hole.size >= job.size;
}

function noteFor(hole, job) {
  return fits(hole, job) ? `fits, ${hole.size - job.size} left over` : 'too small';
}

const FIRST_RULE = 'First fit takes the first hole that fits, from address 0.';

// First fit: look from the lowest address and take the first hole that fits.
function firstFit(holes, job) {
  const checks = [];
  for (const hole of holes) {
    checks.push({ start: hole.start, size: hole.size, note: noteFor(hole, job) });
    if (fits(hole, job)) {
      return { at: hole.start, checks, reason: FIRST_RULE };
    }
  }
  return { at: null, checks, reason: FIRST_RULE };
}

// Best fit and worst fit both look at every hole, then take the one that
// leaves the least (best) or the most (worst) left over. On a tie the lower
// address wins.
function bySize(reason, better) {
  return (holes, job) => {
    const checks = holes.map((h) => ({ start: h.start, size: h.size, note: noteFor(h, job) }));
    let pick = null;
    for (const hole of holes) {
      if (fits(hole, job) && (pick === null || better(hole.size, pick.size))) pick = hole;
    }
    return { at: pick === null ? null : pick.start, checks, reason };
  };
}

// Next fit: like first fit, but start looking where the last job was put
// instead of at address 0, and wrap around to the beginning if needed.
// The search starts with the hole that holds that address, or else the
// first hole after it.
function nextFit(holes, job, info) {
  const from = info.lastEnd ?? 0;
  let first = holes.findIndex((h) => h.start + h.size > from);
  const wrapped = first < 0;
  if (wrapped) first = 0;
  const order = [...holes.slice(first), ...holes.slice(0, first)];
  const reason = nextFitReason(info.lastEnd, holes[first], wrapped);
  const checks = [];
  for (const hole of order) {
    checks.push({ start: hole.start, size: hole.size, note: noteFor(hole, job) });
    if (fits(hole, job)) return { at: hole.start, checks, reason };
  }
  return { at: null, checks, reason };
}

function nextFitReason(lastEnd, hole, wrapped) {
  const rest = 'and takes the first hole that fits.';
  if (!hole) return `Next fit starts where the last job ended ${rest}`;
  if (lastEnd === null) return `No job has been placed yet, so next fit starts with the hole at ${hole.start} ${rest}`;
  if (wrapped) return `The last job ended at ${lastEnd - 1}, with no hole after it, so next fit wraps around to the hole at ${hole.start} ${rest}`;
  if (hole.start < lastEnd) return `The last job ended at ${lastEnd - 1}, inside the hole at ${hole.start}, so next fit starts with that hole ${rest}`;
  return `The last job ended at ${lastEnd - 1}, so next fit starts with the hole at ${hole.start} ${rest}`;
}

export const POLICIES = {
  first: { label: 'First fit', choose: firstFit },
  best: { label: 'Best fit', choose: bySize('Best fit checks every hole and takes the smallest that fits.', (a, b) => a < b) },
  worst: { label: 'Worst fit', choose: bySize('Worst fit checks every hole and takes the largest.', (a, b) => a > b) },
  next: { label: 'Next fit', choose: nextFit },
};

// A policy the user writes. The source must define a function named choose.
// It gets copies of the holes, the job and the info, and returns one of:
//   a hole from the list (the job goes at the start of that hole)
//   an address (the job goes there; it must be inside a hole with room)
//   null (no place: the job waits or the oldest job is removed)
// Returns { policy } or { error } with a message for the page to show.
export function compilePolicy(source) {
  let run;
  try {
    run = new Function(`"use strict";\n${source}\n;return typeof choose === "function" ? choose : null;`);
  } catch (e) {
    return { error: `Your policy has a syntax error: ${e.message}` };
  }
  let fn;
  try {
    fn = run();
  } catch (e) {
    return { error: `Your policy code has an error: ${e.message}` };
  }
  if (!fn) return { error: 'Your policy needs a function named choose.' };

  const choose = (holes, job, info) => {
    const checks = holes.map((h) => ({ start: h.start, size: h.size, note: noteFor(h, job) }));
    let result;
    try {
      result = fn(
        holes.map((h) => ({ start: h.start, size: h.size, end: h.start + h.size })),
        { name: job.name, size: job.size },
        { memorySize: info.memorySize, lastEnd: info.lastEnd, jobs: info.jobs.map((j) => ({ ...j })) },
      );
    } catch (e) {
      throw new Error(`Your policy stopped with an error: ${e.message}`);
    }
    if (result === null || result === undefined) {
      return { at: null, checks, reason: 'Your policy placed nothing.' };
    }
    const at = typeof result === 'number' ? result : result && typeof result.start === 'number' ? result.start : NaN;
    if (!Number.isInteger(at)) {
      throw new Error('Your policy must return a hole from the list, an address, or null.');
    }
    const hole = holes.find((h) => h.start <= at && at + job.size <= h.start + h.size);
    if (!hole) {
      throw new Error(`Your policy picked address ${at}, but job ${job.name} (${job.size}) does not fit there.`);
    }
    return { at, checks, reason: `Your policy put it at ${at}.` };
  };
  return { policy: { label: 'My policy', choose } };
}

export const POLICY_EXAMPLES = [
  {
    name: 'First fit (a starting point)',
    source: `// holes: the free blocks, lowest address first. Each has start, size and end.
// job: the job to place, with name and size.
// info: memorySize, lastEnd (the address just after the last job placed) and jobs.
// Return a hole, an address, or null to not place the job.
function choose(holes, job, info) {
  for (const hole of holes) {
    if (hole.size >= job.size) return hole;
  }
  return null;
}`,
  },
  {
    name: 'Best fit, but avoid tiny leftovers',
    source: `// Like best fit, but skip holes that would leave a sliver smaller
// than 3, since a sliver that small is unlikely to be used again.
function choose(holes, job, info) {
  const ok = holes.filter((h) => h.size === job.size || h.size - job.size >= 3);
  const pool = ok.length > 0 ? ok : holes.filter((h) => h.size >= job.size);
  let best = null;
  for (const hole of pool) {
    if (hole.size >= job.size && (best === null || hole.size < best.size)) best = hole;
  }
  return best;
}`,
  },
  {
    name: 'Small jobs low, big jobs high',
    source: `// Small jobs go at the bottom of the lowest hole that fits. Big jobs go
// at the top of the highest hole that fits. Keeping the two apart can
// leave bigger holes in the middle.
function choose(holes, job, info) {
  const fitting = holes.filter((h) => h.size >= job.size);
  if (fitting.length === 0) return null;
  if (job.size <= info.memorySize / 10) return fitting[0];
  const top = fitting[fitting.length - 1];
  return top.end - job.size;
}`,
  },
];
