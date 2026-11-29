// "Guess first": before a job is placed, the page asks where the policy will
// put it. This works out the right answer from two steps of a run.

// prevStep is the memory before, step the one that may place a job.
// Returns null when step is not a job arriving that the policy had to place
// (jobs finishing, skipped duplicate names and jobs bigger than memory are
// never asked about). Otherwise returns { job, answer }, where answer is the
// start of the hole in prevStep that the job went into, or null when no hole
// fits: the job waited, or older jobs had to be removed first.
export function quizFor(prevStep, step) {
  if (step.event?.type !== 'arrive' || !step.trace) return null;
  const job = step.trace.job;
  if (step.placed.length === 0 || step.removedNow > 0) return { job, answer: null };
  const at = step.blocks.find((b) => b.owner === job.name).start;
  const hole = prevStep.blocks.find((b) => b.owner === null && b.start <= at && at < b.start + b.size);
  return { job, answer: hole.start };
}
