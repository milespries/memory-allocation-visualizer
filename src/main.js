// Wires the page together: reads the controls, runs the simulator and
// redraws. The simulator is fast enough to rerun from the start on every
// change, which keeps this file simple: there is one state object, and
// every change ends with update().

import { OS, holesOf } from './memory.js';
import { POLICIES, POLICY_EXAMPLES, compilePolicy } from './policies.js';
import { simulate, MANUAL, choiceKey } from './simulate.js';
import { parseWorkload, PRESETS, NAME, autoNames, randomWorkload } from './workload.js';
import { quizFor } from './quiz.js';
import { setChildren, colorMap, renderMemory, renderExplanation, renderQuestion, renderStats, renderHistory, renderCompare } from './view.js';

const MAX_MEMORY = 100000;
const $ = (id) => document.getElementById(id);

const state = {
  presetId: PRESETS[0].id,
  memorySize: PRESETS[0].memorySize,
  reserved: PRESETS[0].reserved,
  whenFull: PRESETS[0].whenFull,
  text: PRESETS[0].text,
  policyId: 'first',
  // customSource is the code in the box. appliedSource is the code My policy
  // runs, set by the Use this code button.
  customSource: POLICY_EXAMPLES[0].source,
  appliedSource: POLICY_EXAMPLES[0].source,
  step: 0,
  seed: 1,
  guess: false,
};
// Hole picks made in "You choose" mode, by choiceKey().
let choices = new Map();
// Guess first: the question waiting for a click ({ job, answer }) about the
// next step, how the last guess went, and the score since the mode was
// turned on.
let question = null;
let verdict = null;
let score = { right: 0, asked: 0 };
// My policy compiled from state.appliedSource. Compiling runs the code, so it
// happens only when My policy is picked or Use this code is pressed.
let custom = null;
// Everything computed from the state; rebuilt by update().
let run = null;

function compute() {
  const { events, errors } = parseWorkload(state.text);
  const base = { memorySize: state.memorySize, reserved: state.reserved, whenFull: state.whenFull, events };

  let result;
  if (state.policyId === 'custom' && custom.error) {
    // Show the starting memory with the error, since nothing can run.
    result = { ...simulate({ ...base, events: [], policy: POLICIES.first }), error: { eventIndex: 0, message: custom.error } };
  } else {
    const policy = state.policyId === 'custom' ? custom.policy : state.policyId === 'manual' ? MANUAL : POLICIES[state.policyId];
    result = simulate({ ...base, policy, choices });
  }

  const compare = Object.entries(POLICIES).map(([id, policy]) => ({ id, label: policy.label, result: simulate({ ...base, policy }) }));
  if (state.policyId === 'custom') {
    compare.push({ id: 'custom', label: 'My policy', result });
  }

  const customError = state.policyId === 'custom' ? custom.error : null;
  return { events, errors, customError, result, compare, colors: colorMap(events) };
}

function guessing() {
  return state.guess && state.policyId in POLICIES;
}

function update() {
  run = compute();
  state.step = Math.max(0, Math.min(state.step, run.result.steps.length - 1));
  question = null;
  verdict = null;
  render();
}

function render() {
  const { result, colors } = run;
  const steps = result.steps;
  const step = steps[state.step];
  const atLast = state.step === steps.length - 1;
  const pending = atLast ? result.pending : null;
  const error = atLast ? result.error : null;
  const stuck = Boolean(pending || error);

  $('step-label').textContent = steps.length === 1 && !stuck ? 'No jobs' : `Step ${state.step} of ${steps.length - 1}`;
  $('to-start').disabled = state.step === 0;
  $('back').disabled = state.step === 0;
  $('next').disabled = atLast || Boolean(question);
  $('to-end').disabled = atLast;
  $('guess').disabled = !(state.policyId in POLICIES);
  $('score').hidden = !guessing() || score.asked === 0;
  $('score').textContent = `${score.right} of ${score.asked} right`;

  const choosing = Boolean(pending || question);
  renderMemory($('memory'), {
    blocks: step.blocks,
    colors,
    checks: choosing ? [] : step.trace ? step.trace.checks : [],
    placed: choosing ? [] : step.placed,
    pickable: pending ? pending.holes : question ? holesOf(step.blocks) : null,
    onJob: stuck || question ? null : finishJob,
    onHole: question ? guessHole : pickHole,
  });
  if (question) {
    renderQuestion($('explanation'), { job: question.job, policyLabel: POLICIES[state.policyId].label, whenFull: state.whenFull, onNoHole: () => guessHole(null) });
  } else {
    renderExplanation($('explanation'), { step, pending, error, verdict, hint: stuck ? null : hint() });
  }
  renderStats($('stats'), step, state.whenFull);
  renderHistory($('history'), { steps, current: state.step, colors, onPick: pickStep });
  renderCompare($('compare'), { rows: run.compare, currentId: state.policyId, whenFull: state.whenFull });

  setChildren($('workload-errors'), ...run.errors.map((e) => Object.assign(document.createElement('p'), { textContent: e.message })));
  $('custom-error').textContent = run.customError || '';
  for (const node of $('add-job').elements) node.disabled = stuck || Boolean(question);
}

function hint() {
  if (state.step > 0) return null;
  return run.events.length > 0 ? 'Press Next to bring in the first job.' : 'No jobs yet. Add some under Edit jobs.';
}

function goTo(index) {
  question = null;
  verdict = null;
  state.step = Math.max(0, Math.min(index, run.result.steps.length - 1));
  render();
}

function pickStep(index) {
  goTo(index);
  $('history').querySelector('[aria-current]').focus();
}

// With Guess first on, Next stops before a job is placed and asks where it
// will go. The step itself is shown once the guess is made.
function next() {
  if (question) return;
  const steps = run.result.steps;
  const quiz = guessing() && state.step + 1 < steps.length ? quizFor(steps[state.step], steps[state.step + 1]) : null;
  if (!quiz) {
    goTo(state.step + 1);
    return;
  }
  question = quiz;
  verdict = null;
  render();
  // Not the No hole fits button, where a second Enter would answer.
  $('explanation').querySelector('h3').focus();
}

// start is the hole clicked, or null for "No hole fits".
function guessHole(start) {
  const { job, answer } = question;
  const right = start === answer;
  score = { right: score.right + (right ? 1 : 0), asked: score.asked + 1 };
  const text = right ? 'Right.'
    : answer === null ? `Wrong. No hole fits ${job.name}.`
    : `Wrong. ${POLICIES[state.policyId].label} puts ${job.name} in the hole at ${answer}.`;
  verdict = { right, text };
  question = null;
  state.step += 1;
  render();
  ($('next').disabled ? $('back') : $('next')).focus();
}

// Changing the jobs from the memory view. A new event goes right after the
// step on screen, so the next step shows it.

function insertEvent(line) {
  const lines = state.text.split('\n');
  // Write out the automatic names first, so the new line can't shift them.
  for (const e of run.events) {
    if (e.auto) lines[e.line - 1] = lines[e.line - 1].replace(/^\s*\d+/, `${e.name} ${e.size}`);
  }
  const next = run.events[state.step]; // the event after the current step
  if (next && state.step < run.result.steps.length - 1) {
    lines.splice(next.line - 1, 0, line);
  } else {
    while (lines.length > 0 && lines[lines.length - 1].trim() === '') lines.pop();
    lines.push(line);
  }
  // Picks for later events move down by one.
  const inserted = state.step;
  choices = new Map([...choices].map(([key, at]) => {
    const [index, name] = key.split(':');
    return [Number(index) >= inserted ? choiceKey(Number(index) + 1, name) : key, at];
  }));
  state.text = lines.join('\n');
  $('workload').value = state.text;
  markChanged();
  state.step += 1;
  update();
}

function finishJob(name) {
  insertEvent(`${name} done`);
}

function pickHole(start) {
  const pending = run.result.pending;
  if (!pending) return;
  choices.set(pending.key, start);
  state.step = pending.stepIndex;
  update();
}

function addJob(event) {
  event.preventDefault();
  const nameInput = $('add-name');
  const used = new Set(run.events.map((e) => e.name));
  let name = nameInput.value.trim();
  if (name === '') {
    for (name of autoNames()) if (!used.has(name)) break;
  }
  const step = run.result.steps[state.step];
  const inUse = step.blocks.some((b) => b.owner === name) || step.waiting.some((j) => j.name === name);
  const later = run.events.some((e, i) => i >= state.step && e.type === 'arrive' && e.name === name);
  let problem = '';
  if (!NAME.test(name) || name === OS) problem = 'Use a name that starts with a letter, like A or J2.';
  else if (inUse) problem = `${name} is already in memory or waiting.`;
  else if (later) problem = `${name} arrives later in the job list. Pick another name.`;
  if (problem) {
    nameInput.setCustomValidity(problem);
    nameInput.reportValidity();
    return;
  }
  nameInput.value = '';
  insertEvent(`${name} ${Number($('add-size').value)}`);
}

function setSizes() {
  const size = $('memory-size');
  const reserved = $('reserved');
  const s = Number(size.value);
  const r = Number(reserved.value);
  const sizeOk = size.value !== '' && Number.isInteger(s) && s >= 1 && s <= MAX_MEMORY;
  const reservedOk = reserved.value !== '' && Number.isInteger(r) && r >= 0 && (!sizeOk || r < s);
  size.setAttribute('aria-invalid', String(!sizeOk));
  reserved.setAttribute('aria-invalid', String(!reservedOk));
  $('setup-error').textContent = !sizeOk ? `Memory size must be a whole number from 1 to ${MAX_MEMORY}.`
    : !reservedOk ? (r >= s ? 'OS reserved must be less than memory size.' : 'OS reserved must be a whole number, 0 or more.')
    : '';
  if (!sizeOk || !reservedOk) return;
  state.memorySize = s;
  state.reserved = r;
  markChanged();
  choices = new Map();
  update();
}

function setupControls() {
  const preset = $('preset');
  for (const p of PRESETS) preset.append(new Option(p.name, p.id));
  // Shown once the setup or jobs are changed; there is nothing to pick.
  const edited = new Option('(edited)', 'changed');
  edited.disabled = true;
  preset.append(edited);
  const example = $('custom-example');
  example.append(new Option('(your own code)', ''));
  POLICY_EXAMPLES.forEach((e, i) => example.append(new Option(e.name, String(i))));

  syncInputs();

  preset.addEventListener('change', () => {
    const p = PRESETS.find((x) => x.id === preset.value);
    if (!p) return;
    Object.assign(state, { presetId: p.id, memorySize: p.memorySize, reserved: p.reserved, whenFull: p.whenFull, text: p.text, step: 0 });
    choices = new Map();
    syncInputs();
    if (p.text === '') $('jobs-panel').open = true;
    update();
  });

  $('memory-size').addEventListener('input', setSizes);
  $('reserved').addEventListener('input', setSizes);

  $('policy').addEventListener('change', () => {
    state.policyId = $('policy').value;
    if (state.policyId === 'custom') {
      $('custom-panel').open = true;
      custom = compilePolicy(state.appliedSource);
    }
    update();
  });
  $('when-full').addEventListener('change', () => {
    state.whenFull = $('when-full').value;
    markChanged();
    choices = new Map();
    update();
  });

  $('workload').addEventListener('input', () => {
    state.text = $('workload').value;
    markChanged();
    choices = new Map();
    update();
  });
  $('random').addEventListener('click', () => {
    state.seed += 1;
    const size = state.memorySize - state.reserved;
    state.text = `# Random jobs (seed ${state.seed})\n` + randomWorkload({
      seed: state.seed,
      count: 24,
      minSize: Math.max(1, Math.round(size * 0.03)),
      maxSize: Math.max(1, Math.round(size * 0.22)),
    });
    $('workload').value = state.text;
    state.step = 0;
    markChanged();
    choices = new Map();
    update();
  });

  example.addEventListener('change', () => {
    if (example.value === '') return;
    const isExample = POLICY_EXAMPLES.some((e) => e.source === state.customSource);
    if (!isExample && !window.confirm('Replace your policy code with this example?')) {
      example.value = '';
      return;
    }
    state.customSource = POLICY_EXAMPLES[Number(example.value)].source;
    $('custom-source').value = state.customSource;
  });
  $('custom-source').addEventListener('input', () => {
    state.customSource = $('custom-source').value;
    syncExample();
  });
  $('use-code').addEventListener('click', () => {
    state.appliedSource = state.customSource;
    state.policyId = 'custom';
    $('policy').value = 'custom';
    custom = compilePolicy(state.appliedSource);
    update();
  });

  $('to-start').addEventListener('click', () => goTo(0));
  $('back').addEventListener('click', () => goTo(state.step - 1));
  $('next').addEventListener('click', next);
  $('to-end').addEventListener('click', () => goTo(Infinity));

  document.addEventListener('keydown', (event) => {
    if (event.target.closest('input, textarea, select')) return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const moves = { ArrowLeft: state.step - 1, Home: 0, End: Infinity };
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      next();
    } else if (event.key in moves) {
      event.preventDefault();
      goTo(moves[event.key]);
    }
  });

  $('guess').addEventListener('change', () => {
    state.guess = $('guess').checked;
    question = null;
    verdict = null;
    score = { right: 0, asked: 0 };
    render();
  });

  $('add-job').addEventListener('submit', addJob);
  // Clear the last name problem before the form checks itself, so addJob
  // checks the name again against the step on screen.
  $('add-job').querySelector('button').addEventListener('click', () => $('add-name').setCustomValidity(''));

  let pendingFrame = 0;
  window.addEventListener('resize', () => {
    cancelAnimationFrame(pendingFrame);
    pendingFrame = requestAnimationFrame(render);
  });
}

function markChanged() {
  state.presetId = 'changed';
  $('preset').value = 'changed';
}

function syncExample() {
  const i = POLICY_EXAMPLES.findIndex((e) => e.source === state.customSource);
  $('custom-example').value = i >= 0 ? String(i) : '';
}

function syncInputs() {
  $('preset').value = state.presetId;
  $('memory-size').value = String(state.memorySize);
  $('reserved').value = String(state.reserved);
  $('memory-size').removeAttribute('aria-invalid');
  $('reserved').removeAttribute('aria-invalid');
  $('setup-error').textContent = '';
  $('policy').value = state.policyId;
  $('when-full').value = state.whenFull;
  $('guess').checked = state.guess;
  $('workload').value = state.text;
  $('custom-source').value = state.customSource;
  syncExample();
}

function showSourceLink() {
  const url = document.documentElement.getAttribute('data-source');
  if (!url) return;
  const p = $('source-link');
  p.append(Object.assign(document.createElement('a'), { href: url, textContent: 'Source code' }));
  p.hidden = false;
}

showSourceLink();
setupControls();
update();
