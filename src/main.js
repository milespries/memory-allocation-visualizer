// Wires the page together: reads the controls, runs the simulator and
// redraws. The simulator is fast enough to rerun from the start on every
// change, which keeps this file simple: there is one state object, and
// every change ends with update().

import { POLICIES, POLICY_EXAMPLES, compilePolicy } from './policies.js';
import { simulate, MANUAL, choiceKey } from './simulate.js';
import { parseWorkload, PRESETS, randomWorkload } from './workload.js';
import { colorMap, renderMemory, renderLegend, renderExplanation, renderStats, renderHistory, renderCompare } from './view.js';

const SAVE_KEY = 'memory-visualizer:v1';
const MAX_MEMORY = 100000;
const $ = (id) => document.getElementById(id);

const state = loadSaved() || fromPreset(PRESETS[0]);
// Hole picks made in "You choose" mode, by choiceKey(). Not saved.
let choices = new Map();
// Everything computed from the state; rebuilt by update().
let run = null;

function fromPreset(preset) {
  return {
    presetId: preset.id,
    memorySize: preset.memorySize,
    reserved: preset.reserved,
    whenFull: preset.whenFull,
    text: preset.text,
    policyId: 'first',
    customSource: POLICY_EXAMPLES[0].source,
    step: 0,
    seed: 1,
  };
}

function compute() {
  const { events, errors } = parseWorkload(state.text);
  const custom = compilePolicy(state.customSource);
  const base = { memorySize: state.memorySize, reserved: state.reserved, whenFull: state.whenFull, events };

  let result;
  if (state.policyId === 'custom' && custom.error) {
    result = { ...simulate({ ...base, events: [], policy: POLICIES.first }), error: { eventIndex: 0, message: custom.error } };
  } else {
    const policy = state.policyId === 'custom' ? custom.policy : state.policyId === 'manual' ? MANUAL : POLICIES[state.policyId];
    result = simulate({ ...base, policy, choices });
  }

  const compare = Object.entries(POLICIES).map(([id, policy]) => ({ id, label: policy.label, result: simulate({ ...base, policy }) }));
  compare.push({
    id: 'custom',
    label: 'My policy',
    result: custom.error ? { steps: [], error: { message: custom.error } } : simulate({ ...base, policy: custom.policy }),
  });

  return { events, errors, customError: custom.error, result, compare, colors: colorMap(events) };
}

function policyLabel() {
  if (state.policyId === 'custom') return 'My policy';
  if (state.policyId === 'manual') return 'You';
  return POLICIES[state.policyId].label;
}

function update() {
  run = compute();
  const steps = run.result.steps;
  state.step = Math.max(0, Math.min(state.step, steps.length - 1));
  save();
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

  $('step-label').textContent = `Step ${state.step} of ${steps.length - 1}${pending ? ': where should the next job go?' : ''}`;
  $('to-start').disabled = state.step === 0;
  $('back').disabled = state.step === 0;
  $('next').disabled = atLast;
  $('to-end').disabled = atLast;

  renderMemory($('memory'), {
    blocks: pending ? pending.blocks : step.blocks,
    colors,
    checks: pending ? [] : step.trace ? step.trace.checks : [],
    placed: pending ? [] : step.placed,
    pickable: pending ? pending.holes : null,
    onJob: stuck ? null : finishJob,
    onHole: pickHole,
  });
  renderExplanation($('explanation'), { step, pending, error, policyLabel: policyLabel() });
  renderStats($('stats'), step, state.whenFull);
  renderHistory($('history'), { steps, current: state.step, colors, onPick: goTo });
  renderCompare($('compare'), { rows: run.compare, currentId: state.policyId, whenFull: state.whenFull });

  $('workload-errors').replaceChildren(...run.errors.map((e) => Object.assign(document.createElement('p'), { textContent: e.message })));
  $('custom-error').textContent = run.customError || '';
  $('custom-panel').classList.toggle('inactive', state.policyId !== 'custom');
  for (const node of $('add-job').elements) node.disabled = stuck;
}

// Moving between steps

function goTo(index) {
  state.step = Math.max(0, Math.min(index, run.result.steps.length - 1));
  save();
  render();
}

// Changing the jobs from the memory view. A new event goes right after the
// step on screen, so the next step shows it.

function insertEvent(line) {
  const lines = state.text.split('\n');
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

function nextFreeName() {
  const used = new Set(run.events.map((e) => e.name));
  for (let n = 0; ; n++) {
    let name = '';
    let k = n;
    do {
      name = String.fromCharCode(65 + (k % 26)) + name;
      k = Math.floor(k / 26) - 1;
    } while (k >= 0);
    if (!used.has(name)) return name;
  }
}

// Controls

function setupControls() {
  const preset = $('preset');
  for (const p of PRESETS) preset.append(new Option(p.name, p.id));
  preset.append(new Option('(changed)', 'changed'));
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
    update();
  });

  const numberInput = (id, key, check) => {
    $(id).addEventListener('input', () => {
      const value = Number($(id).value);
      const ok = $(id).value !== '' && Number.isInteger(value) && check(value);
      $(id).setAttribute('aria-invalid', ok ? 'false' : 'true');
      if (!ok) return;
      state[key] = value;
      markChanged();
      choices = new Map();
      update();
    });
  };
  numberInput('memory-size', 'memorySize', (v) => v >= 1 && v <= MAX_MEMORY && v > state.reserved);
  numberInput('reserved', 'reserved', (v) => v >= 0 && v < state.memorySize);

  $('policy').addEventListener('change', () => {
    state.policyId = $('policy').value;
    update();
  });
  $('when-full').addEventListener('change', () => {
    state.whenFull = $('when-full').value;
    markChanged();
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
    const chosen = POLICY_EXAMPLES[Number(example.value)];
    const isExample = POLICY_EXAMPLES.some((e) => e.source === state.customSource);
    if (!isExample && !window.confirm('Replace your policy code with this example?')) {
      example.value = '';
      return;
    }
    state.customSource = chosen.source;
    $('custom-source').value = state.customSource;
    update();
  });
  $('custom-source').addEventListener('input', () => {
    state.customSource = $('custom-source').value;
    update();
  });

  $('to-start').addEventListener('click', () => goTo(0));
  $('back').addEventListener('click', () => goTo(state.step - 1));
  $('next').addEventListener('click', () => goTo(state.step + 1));
  $('to-end').addEventListener('click', () => goTo(Infinity));

  document.addEventListener('keydown', (event) => {
    const t = event.target;
    if (t.closest && t.closest('input, textarea, select')) return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const moves = { ArrowRight: state.step + 1, ArrowLeft: state.step - 1, Home: 0, End: Infinity };
    if (event.key in moves) {
      event.preventDefault();
      goTo(moves[event.key]);
    }
  });

  $('add-job').addEventListener('submit', (event) => {
    event.preventDefault();
    const nameInput = $('add-name');
    const name = nameInput.value.trim() || nextFreeName();
    const size = Number($('add-size').value);
    const step = run.result.steps[state.step];
    const taken = step.blocks.some((b) => b.owner === name) || step.waiting.some((j) => j.name === name);
    if (!/^[A-Za-z][A-Za-z0-9_-]*$/.test(name) || taken || name === 'OS') {
      nameInput.setCustomValidity(taken ? `${name} is already in memory or waiting.` : 'Use a name that starts with a letter, like A or J2.');
      nameInput.reportValidity();
      return;
    }
    nameInput.setCustomValidity('');
    nameInput.value = '';
    insertEvent(`${name} ${size}`);
  });
  $('add-name').addEventListener('input', () => $('add-name').setCustomValidity(''));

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

function syncInputs() {
  $('preset').value = state.presetId;
  $('memory-size').value = String(state.memorySize);
  $('reserved').value = String(state.reserved);
  $('policy').value = state.policyId;
  $('when-full').value = state.whenFull;
  $('workload').value = state.text;
  $('custom-source').value = state.customSource;
  const i = POLICY_EXAMPLES.findIndex((e) => e.source === state.customSource);
  $('custom-example').value = i >= 0 ? String(i) : '';
}

// Saving the setup in this browser, so a reload keeps your jobs and policy.
// Storage can be missing or blocked (private windows, some file:// pages);
// the page works the same without it.

function save() {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(state));
  } catch {
    // Not saved; nothing else to do.
  }
}

function loadSaved() {
  try {
    const saved = JSON.parse(localStorage.getItem(SAVE_KEY));
    const fresh = fromPreset(PRESETS[0]);
    if (!saved || typeof saved !== 'object') return null;
    const merged = { ...fresh, ...saved };
    const okPolicy = merged.policyId in POLICIES || merged.policyId === 'custom' || merged.policyId === 'manual';
    const okSizes = Number.isInteger(merged.memorySize) && merged.memorySize >= 1 && merged.memorySize <= MAX_MEMORY
      && Number.isInteger(merged.reserved) && merged.reserved >= 0 && merged.reserved < merged.memorySize;
    const okText = typeof merged.text === 'string' && typeof merged.customSource === 'string';
    if (!okPolicy || !okSizes || !okText || !['wait', 'remove-oldest'].includes(merged.whenFull)) return null;
    return merged;
  } catch {
    return null;
  }
}

function showSourceLink() {
  const url = document.documentElement.getAttribute('data-source');
  if (!url) return;
  const p = $('source-link');
  const a = Object.assign(document.createElement('a'), { href: url, textContent: 'Source code and how it was built' });
  p.append(a);
  p.hidden = false;
}

renderLegend($('legend'));
showSourceLink();
setupControls();
update();
