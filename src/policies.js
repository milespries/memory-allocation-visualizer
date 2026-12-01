// Placement policies: given the holes and a job, pick where the job goes.
//
// Every policy has the same shape:
//   choose(holes, job, info) -> { at, checks, reason }
// holes  the free blocks in address order, each { start, size }
// job    { name, size }
// info   { lastEnd }, the address just after the job placed most recently
//        (null before the first one). Only next fit uses it.
// at     the address to put the job at, or null when no hole fits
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
