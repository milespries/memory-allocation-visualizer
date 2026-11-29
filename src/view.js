// Drawing. Everything here turns simulator steps into page elements and
// knows nothing about how allocation works. Plain DOM elements are used
// (no canvas), so the page can be read by screen readers, zoomed and printed.

import { OS } from './memory.js';

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'style') Object.assign(node.style, value);
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key === 'text') node.textContent = value;
    else node.setAttribute(key, value === true ? '' : value);
  }
  for (const child of [].concat(...children)) {
    if (child === null || child === undefined || child === false) continue;
    node.append(typeof child === 'string' || typeof child === 'number' ? String(child) : child);
  }
  return node;
}

// Swaps in new children for a node, in a way older browsers support too.
export function setChildren(node, ...children) {
  node.textContent = '';
  node.append(...children);
}

// Light colors that dark text reads well on, in both themes.
const JOB_COLORS = [
  '#7fb8e6', '#f2b45a', '#9fd08a', '#ef9a9a', '#b9a6e0', '#7fd1c7',
  '#e6c86e', '#f3a6d1', '#a9bfd9', '#c9d77a', '#f0b48f', '#8fc1b5',
];

// Gives each job name a color by the order the names first appear, so a job
// keeps its color through every step.
export function colorMap(events) {
  const colors = new Map();
  for (const e of events) {
    if (!colors.has(e.name)) colors.set(e.name, JOB_COLORS[colors.size % JOB_COLORS.length]);
  }
  return colors;
}

function pct(n, total) {
  return `${(n / total) * 100}%`;
}

function range(b) {
  return b.size === 1 ? `address ${b.start}` : `addresses ${b.start} to ${b.start + b.size - 1}`;
}

function badge(n, chosen) {
  return el('span', { class: `badge${chosen ? ' chosen' : ''}`, text: String(n), 'aria-hidden': 'true' });
}

// options:
//   blocks, colors
//   checks    holes the policy looked at, numbered on the bar in order
//   placed    names of jobs loaded in this step, outlined
//   pickable  holes the user can click in "You choose" mode
//   onJob(name), onHole(start)
export function renderMemory(container, { blocks, colors, checks = [], placed = [], pickable = null, onJob, onHole }) {
  const total = blocks.reduce((sum, b) => sum + b.size, 0);
  const barWidth = container.clientWidth || 800;
  const bar = el('div', { class: 'memory-bar', role: 'group', 'aria-label': `Memory, ${total} in all` });

  blocks.forEach((b, i) => {
    const px = (b.size / total) * barWidth;
    const kind = b.owner === null ? 'hole' : b.owner === OS ? 'os' : 'job';
    const canPick = kind === 'hole' && pickable && pickable.some((h) => h.start === b.start);
    const classes = ['block', kind];
    if (i === blocks.length - 1) classes.push('last');
    if (px < 24) classes.push('tiny');
    else if (px < 46) classes.push('tight');
    if (placed.includes(b.owner)) classes.push('placed');
    if (canPick) classes.push('pickable');

    const label = kind === 'hole' ? `Free hole, ${range(b)}, size ${b.size}`
      : kind === 'os' ? `OS, ${range(b)}, size ${b.size}`
      : `Job ${b.owner}, ${range(b)}, size ${b.size}${onJob ? '. Click to finish it.' : ''}`;
    const style = { left: pct(b.start, total), width: pct(b.size, total) };
    if (kind === 'job') style.background = colors.get(b.owner) || JOB_COLORS[0];

    const clickable = (kind === 'job' && onJob) || canPick;
    const node = el(clickable ? 'button' : 'div', {
      class: classes.join(' '),
      style,
      title: canPick ? `Put the job here (hole at ${b.start}, size ${b.size})` : label,
      'aria-label': canPick ? `Put the job in the hole at ${b.start}, size ${b.size}` : label,
      role: clickable ? null : 'img',
      type: clickable ? 'button' : null,
      onclick: kind === 'job' && onJob ? () => onJob(b.owner) : canPick && onHole ? () => onHole(b.start) : null,
    },
    el('span', { class: 'name', text: kind === 'hole' ? (canPick ? 'here?' : 'free') : kind === 'os' ? 'OS' : b.owner }),
    el('span', { class: 'size', text: String(b.size) }));

    checks.forEach((c, n) => {
      if (c.start === b.start) {
        node.append(badge(n + 1, c.chosen));
      }
    });
    bar.append(node);
  });

  setChildren(container, bar, renderAddresses(blocks, total, barWidth));
}

// Start address of every block, skipping any that would overlap.
function renderAddresses(blocks, total, barWidth) {
  const marks = [...blocks.map((b) => b.start), total];
  const shown = [];
  for (const a of marks) {
    const x = (a / total) * barWidth;
    const prev = shown[shown.length - 1];
    if (prev !== undefined && x - (prev / total) * barWidth < 30) {
      if (a === total) shown[shown.length - 1] = a;
      continue;
    }
    shown.push(a);
  }
  return el('div', { class: 'addresses', 'aria-hidden': 'true' },
    shown.map((a) => el('span', {
      class: a === 0 ? 'edge-left' : a === total ? 'edge-right' : null,
      style: { left: pct(a, total) },
      text: String(a),
    })));
}

// The step's story: what happened, and for a placement, every hole the
// policy looked at, numbered like the badges on the bar. verdict is how a
// "Guess first" guess about this step went; hint is shown last.
export function renderExplanation(container, { step, pending, error, verdict, hint }) {
  const parts = [];
  if (verdict) parts.push(el('p', { class: verdict.right ? 'right' : 'wrong', text: verdict.text }));
  parts.push(el('h3', { text: step.title }));
  step.notes.forEach((n) => parts.push(el('p', { text: n })));
  if (step.trace && step.trace.checks.length > 0) {
    parts.push(el('p', { class: 'rule', text: step.trace.reason }));
    parts.push(el('ol', { class: 'checks' }, step.trace.checks.map((c, i) => el('li', {
      class: c.chosen ? 'chosen' : c.note === 'too small' ? 'too-small' : null,
    }, badge(i + 1, c.chosen), `Hole at ${c.start}, size ${c.size}: ${c.note}${c.chosen ? ', chosen' : ''}`))));
  }
  step.outcome.forEach((n) => parts.push(el('p', { class: 'outcome', text: n })));
  if (pending) {
    const { name, size } = pending.job;
    const who = step.waiting.some((j) => j.name === name) ? `${name} was waiting and needs ${size}.` : `${name} needs ${size}.`;
    parts.push(el('p', { class: 'prompt', text: `${who} Click an outlined hole to put it there.` }));
  }
  if (error) parts.push(el('p', { class: 'error', text: error.message }));
  if (hint) parts.push(el('p', { class: 'prompt', text: hint }));
  setChildren(container, ...parts);
}

export function renderQuestion(container, { job, policyLabel, whenFull, onNoHole }) {
  const removals = whenFull === 'remove-oldest' ? ' If older jobs must be removed first, pick No hole fits.' : '';
  setChildren(container,
    el('h3', { text: `${job.name} arrives (needs ${job.size})`, tabindex: '-1' }),
    el('p', { class: 'prompt', text: `Where will ${policyLabel.toLowerCase()} put it? Click a hole.${removals}` }),
    el('button', { type: 'button', onclick: onNoHole, text: 'No hole fits' }),
  );
}

export function renderStats(dl, step, whenFull) {
  const s = step.stats;
  const rows = [
    ['In use', `${s.inUse} of ${s.total}`],
    ['Free', `${s.free} in ${holes(s.holeCount)}`],
    ['Largest hole', String(s.largestHole)],
    whenFull === 'wait'
      ? ['Waiting', step.waiting.length ? step.waiting.map((j) => `${j.name} (${j.size})`).join(', ') : 'none']
      : ['Removed so far', String(s.removedSoFar)],
  ];
  setChildren(dl, ...rows.map(([k, v]) => el('div', {}, el('dt', { text: k }), el('dd', { text: v }))));
}

function shortLabel(step) {
  const e = step.event;
  if (!e) return 'start';
  return e.type === 'arrive' ? `${e.name} ${e.size}` : `${e.name} done`;
}

// One thin bar per step, up to the current one. Later steps are left out so
// they don't give away what happens next.
export function renderHistory(container, { steps, current, colors, onPick }) {
  const rows = steps.slice(0, current + 1).map((step) => {
    const total = step.stats.total;
    const mini = el('span', { class: 'mini' },
      step.blocks.filter((b) => b.owner !== null).map((b) => el('span', {
        class: b.owner === OS ? 'os' : null,
        style: {
          left: pct(b.start, total),
          width: pct(b.size, total),
          background: b.owner === OS ? null : colors.get(b.owner),
        },
      })));
    return el('button', {
      type: 'button',
      class: `history-row${step.index === current ? ' current' : ''}`,
      'aria-current': step.index === current ? 'step' : null,
      'aria-label': `Step ${step.index}: ${step.title}. ${holes(step.stats.holeCount)}.`,
      onclick: () => onPick(step.index),
    }, el('span', { class: 'label', text: `${step.index}`, 'aria-hidden': 'true' }), el('span', { class: 'event', text: shortLabel(step), 'aria-hidden': 'true' }), mini);
  });
  setChildren(container, ...rows);
  const active = rows[current];
  if (active) {
    // Keep the current row in view inside the scrolling list only.
    const top = active.offsetTop - container.offsetTop;
    if (top < container.scrollTop || top + active.offsetHeight > container.scrollTop + container.clientHeight) {
      container.scrollTop = top - container.clientHeight / 2;
    }
  }
}

// rows: [{ id, label, result }] where result is a finished simulate() run.
// Only the first column marks a best value (the lowest). Fewer holes or a
// smaller largest hole can just mean memory is full, so those aren't marked.
export function renderCompare(table, { rows, currentId, whenFull }) {
  const columns = [
    whenFull === 'wait'
      ? { head: 'Jobs that waited', value: (s) => s.waitedSoFar, lowestBest: true }
      : { head: 'Jobs removed', value: (s) => s.removedSoFar, lowestBest: true },
    { head: 'Free', value: (s) => s.free },
    { head: 'Holes', value: (s) => s.holeCount },
    // With no holes there is no largest hole, and 0 would read as the worst result.
    { head: 'Largest hole', value: (s) => (s.holeCount > 0 ? s.largestHole : '–') },
  ];
  const finals = new Map(rows.filter((r) => !r.result.error).map((r) => [r.id, lastOf(r.result.steps).stats]));
  const best = columns.map((c) => {
    if (!c.lowestBest || finals.size < 2) return null;
    return Math.min(...[...finals.values()].map(c.value));
  });

  const head = el('thead', {}, el('tr', {}, el('th', { scope: 'col', text: 'Policy' }), columns.map((c) => el('th', { scope: 'col', text: c.head }))));
  const body = el('tbody', {}, rows.map((r) => {
    const label = el('th', { scope: 'row', text: r.label });
    const rowClass = r.id === currentId ? 'current' : null;
    if (r.result.error) {
      return el('tr', { class: rowClass }, label, el('td', { class: 'message', colspan: String(columns.length), text: r.result.error.message }));
    }
    const stats = finals.get(r.id);
    return el('tr', { class: rowClass }, label, columns.map((c, i) => {
      const v = c.value(stats);
      return el('td', { class: v === best[i] ? 'best' : null, text: String(v) });
    }));
  }));
  setChildren(table, head, body);
}

function holes(n) {
  return `${n} ${n === 1 ? 'hole' : 'holes'}`;
}

function lastOf(list) {
  return list[list.length - 1];
}
