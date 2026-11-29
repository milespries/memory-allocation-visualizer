// Drawing. Everything here turns simulator steps into page elements and
// knows nothing about how allocation works. Plain DOM elements are used
// (no canvas), so the page can be read by screen readers, zoomed and printed.

import { OS } from './memory.js';

export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'style') Object.assign(node.style, value);
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key === 'text') node.textContent = value;
    else node.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(typeof child === 'string' || typeof child === 'number' ? String(child) : child);
  }
  return node;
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
      : `Job ${b.owner}, ${range(b)}, size ${b.size}. Click to finish it.`;
    const style = { left: pct(b.start, total), width: pct(b.size, total) };
    if (kind === 'job') style.background = colors.get(b.owner) || JOB_COLORS[0];

    const clickable = kind === 'job' || canPick;
    const node = el(clickable ? 'button' : 'div', {
      class: classes.join(' '),
      style,
      title: canPick ? `Put the job here (hole at ${b.start}, size ${b.size})` : label,
      'aria-label': canPick ? `Put the job in the hole at ${b.start}, size ${b.size}` : label,
      type: clickable ? 'button' : null,
      onclick: kind === 'job' && onJob ? () => onJob(b.owner) : canPick && onHole ? () => onHole(b.start) : null,
    },
    el('span', { class: 'name', text: kind === 'hole' ? (canPick ? 'here?' : '') : kind === 'os' ? 'OS' : b.owner }),
    el('span', { class: 'size', text: String(b.size) }));

    checks.forEach((c, n) => {
      if (c.start === b.start) {
        node.append(el('span', { class: `badge${c.chosen ? ' chosen' : ''}`, text: String(n + 1), 'aria-hidden': 'true' }));
      }
    });
    bar.append(node);
  });

  container.replaceChildren(bar, renderAddresses(blocks, total, barWidth));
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

export function renderLegend(container) {
  container.replaceChildren(
    el('span', { class: 'key' }, el('span', { class: 'swatch hole' }), 'free hole'),
    el('span', { class: 'key' }, el('span', { class: 'swatch os' }), 'OS'),
    el('span', { class: 'key' }, el('span', { class: 'badge' }, '1'), 'holes checked, in order'),
    el('span', { class: 'key' }, el('span', { class: 'badge chosen' }, '2'), 'where the job went'),
  );
}

// The step's story: what happened, and for a placement, every hole the
// policy looked at.
export function renderExplanation(container, { step, pending, error, policyLabel }) {
  const parts = [el('h3', { text: step.title })];
  step.notes.forEach((n) => parts.push(el('p', { text: n })));
  if (step.trace && step.trace.checks.length > 0) {
    parts.push(el('p', { text: `${policyLabel} looks for a hole of ${step.trace.job.size} or more:` }));
    parts.push(el('ol', {}, step.trace.checks.map((c) => el('li', {
      class: c.chosen ? 'chosen' : c.note === 'too small' ? 'small-hole' : 'fits',
      text: `Hole at ${c.start}, size ${c.size}: ${c.note}${c.chosen ? ', chosen' : ''}`,
    }))));
    parts.push(el('p', { text: step.trace.reason }));
  }
  step.outcome.forEach((n) => parts.push(el('p', { text: n })));
  if (pending) {
    parts.push(el('p', { class: 'prompt', text: `Job ${pending.job.name} needs ${pending.job.size}. Click a green hole to put it there.` }));
  }
  if (error) parts.push(el('p', { class: 'error', text: error.message }));
  container.replaceChildren(...parts);
}

export function renderStats(dl, step, whenFull) {
  const s = step.stats;
  const rows = [
    ['In use', `${s.inUse} of ${s.total}`],
    ['Free', `${s.free} in ${s.holeCount} ${s.holeCount === 1 ? 'hole' : 'holes'}`],
    ['Largest hole', String(s.largestHole)],
    ['External fragmentation', `${Math.round(s.fragmentation * 100)}%`],
  ];
  if (whenFull === 'wait') {
    rows.push(['Waiting now', step.waiting.length ? step.waiting.map((j) => `${j.name} (${j.size})`).join(', ') : 'none']);
    rows.push(['Jobs that had to wait', String(s.waitedSoFar)]);
  } else {
    rows.push(['Removed this step', String(step.removedNow)]);
    rows.push(['Removed so far', String(s.removedSoFar)]);
  }
  dl.replaceChildren(...rows.flatMap(([k, v]) => [el('dt', { text: k }), el('dd', { text: v })]));
}

export function renderHistory(container, { steps, current, colors, onPick }) {
  const rows = steps.map((step) => {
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
      'aria-label': `Step ${step.index}: ${step.title}. ${step.stats.holeCount} holes.`,
      onclick: () => onPick(step.index),
    }, el('span', { class: 'label', text: `${step.index}. ${step.title}` }), mini);
  });
  container.replaceChildren(...rows);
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
export function renderCompare(table, { rows, currentId, whenFull }) {
  const columns = [
    whenFull === 'wait'
      ? { head: 'Jobs that had to wait', value: (r) => r.last.stats.waitedSoFar, better: 'low' }
      : { head: 'Jobs removed', value: (r) => r.last.stats.removedSoFar, better: 'low' },
    { head: 'Free at the end', value: (r) => r.last.stats.free },
    { head: 'Holes at the end', value: (r) => r.last.stats.holeCount, better: 'low' },
    { head: 'Largest hole at the end', value: (r) => r.last.stats.largestHole, better: 'high' },
    { head: 'Fragmentation at the end', value: (r) => r.last.stats.fragmentation, show: percent, better: 'low' },
    { head: 'Average fragmentation', value: (r) => average(r.result.steps.map((s) => s.stats.fragmentation)), show: percent, better: 'low' },
    { head: 'Most holes at once', value: (r) => Math.max(...r.result.steps.map((s) => s.stats.holeCount)), better: 'low' },
  ];
  const ok = rows.filter((r) => !r.result.error).map((r) => ({ ...r, last: lastOf(r.result.steps) }));
  const bestOf = columns.map((c) => {
    if (!c.better || ok.length < 2) return null;
    const values = ok.map((r) => round(c.value(r)));
    return c.better === 'low' ? Math.min(...values) : Math.max(...values);
  });

  const head = el('thead', {}, el('tr', {}, el('th', { scope: 'col', text: 'Policy' }), columns.map((c) => el('th', { scope: 'col', text: c.head }))));
  const body = el('tbody', {}, rows.map((r) => {
    if (r.result.error) {
      return el('tr', { class: r.id === currentId ? 'current' : null },
        el('td', { text: r.label }), el('td', { colspan: String(columns.length), text: r.result.error.message, style: { textAlign: 'left', whiteSpace: 'normal' } }));
    }
    const last = lastOf(r.result.steps);
    const row = { ...r, last };
    return el('tr', { class: r.id === currentId ? 'current' : null },
      el('th', { scope: 'row', text: r.label, style: { fontWeight: 'inherit' } }),
      columns.map((c, i) => {
        const v = c.value(row);
        return el('td', { class: bestOf[i] !== null && round(v) === bestOf[i] ? 'best' : null, text: c.show ? c.show(v) : String(v) });
      }));
  }));
  table.replaceChildren(head, body);
}

function lastOf(list) {
  return list[list.length - 1];
}

function percent(v) {
  return `${Math.round(v * 100)}%`;
}

function average(values) {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
}

function round(v) {
  return Math.round(v * 1000) / 1000;
}
