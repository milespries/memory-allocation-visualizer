// Workloads: the list of things that happen, written as plain text.
//
// One event per line:
//   A 15          job A arrives and needs 15
//   A arrives 15  the same thing
//   23            a job that needs 23, with a name picked automatically
//   A done        job A finishes and its memory is freed
//                 ("completes", "finishes", "ends" and "leaves" work too)
// Anything after # is a comment. Blank lines are skipped.

const FINISH_WORDS = new Set(['done', 'completes', 'complete', 'finishes', 'finish', 'ends', 'end', 'leaves', 'exits']);
const NAME = /^[A-Za-z][A-Za-z0-9_-]*$/;
const SIZE = /^[0-9]+$/;

export function parseWorkload(text) {
  const events = [];
  const errors = [];
  const lines = text.split(/\r?\n/);
  const pendingAuto = [];

  lines.forEach((raw, i) => {
    const line = i + 1;
    const words = raw.replace(/#.*/, '').trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) return;

    if (words.length === 1 && SIZE.test(words[0])) {
      const event = { type: 'arrive', name: null, size: Number(words[0]), line };
      pendingAuto.push(event);
      events.push(event);
    } else if (words.length === 2 && NAME.test(words[0]) && SIZE.test(words[1])) {
      events.push({ type: 'arrive', name: words[0], size: Number(words[1]), line });
    } else if (words.length === 3 && NAME.test(words[0]) && /^arrives?$/i.test(words[1]) && SIZE.test(words[2])) {
      events.push({ type: 'arrive', name: words[0], size: Number(words[2]), line });
    } else if (words.length === 2 && NAME.test(words[0]) && FINISH_WORDS.has(words[1].toLowerCase())) {
      events.push({ type: 'finish', name: words[0], line });
    } else {
      errors.push({ line, message: `Line ${line} isn't an event I know: "${raw.trim()}". Try "A 15" or "A done".` });
      return;
    }
    const last = events[events.length - 1];
    if (last.type === 'arrive' && last.size < 1) {
      events.pop();
      errors.push({ line, message: `Line ${line}: a job needs a size of at least 1.` });
    }
  });

  // Give unnamed jobs letters that the text doesn't already use.
  const used = new Set(events.filter((e) => e.name !== null).map((e) => e.name));
  const names = autoNames();
  for (const event of pendingAuto) {
    let name = names.next().value;
    while (used.has(name)) name = names.next().value;
    used.add(name);
    event.name = name;
  }
  return { events, errors };
}

// A, B, ..., Z, AA, AB, ...
function* autoNames() {
  for (let n = 0; ; n++) {
    let name = '';
    let k = n;
    do {
      name = String.fromCharCode(65 + (k % 26)) + name;
      k = Math.floor(k / 26) - 1;
    } while (k >= 0);
    yield name;
  }
}

export function formatEvent(event) {
  return event.type === 'arrive' ? `${event.name} ${event.size}` : `${event.name} done`;
}

// Starting examples. Each one sets up memory and a list of events.
export const PRESETS = [
  {
    id: 'empty',
    name: 'Start empty (add jobs yourself)',
    memorySize: 200,
    reserved: 0,
    whenFull: 'wait',
    text: '',
  },
];

// A random workload that is the same every time for the same seed.
// Jobs arrive with sizes in [minSize, maxSize]; after each arrival there is a
// chance that one of the jobs still running finishes.
export function randomWorkload({ seed = 1, count = 20, minSize = 5, maxSize = 40, finishChance = 0.5 } = {}) {
  const random = mulberry32(seed);
  const names = autoNames();
  const running = [];
  const lines = [];
  for (let i = 0; i < count; i++) {
    const name = names.next().value;
    const size = minSize + Math.floor(random() * (maxSize - minSize + 1));
    lines.push(`${name} ${size}`);
    running.push(name);
    if (running.length > 1 && random() < finishChance) {
      const [done] = running.splice(Math.floor(random() * (running.length - 1)), 1);
      lines.push(`${done} done`);
    }
  }
  return lines.join('\n');
}

// Small, well-known seeded random number generator.
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
