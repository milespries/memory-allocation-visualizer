// Workloads: the list of things that happen, written as plain text.
//
// One event per line:
//   A 15          job A arrives and needs 15
//   A arrives 15  the same thing
//   23            a job that needs 23, with a name picked automatically
//   A done        job A finishes and its memory is freed
//                 (other finish words such as "completes", "ends" and
//                 "leaves" work too)
// Anything after # is a comment. Blank lines are skipped.
// Unnamed jobs get A, B, C, ... skipping names that other arrivals use.

import { OS } from './memory.js';

const FINISH_WORDS = new Set(['done', 'completes', 'complete', 'finishes', 'finish', 'ends', 'end', 'leaves', 'exits']);
export const NAME = /^[A-Za-z][A-Za-z0-9_-]*$/;
const SIZE = /^[0-9]+$/;

export function parseWorkload(text) {
  const events = [];
  const errors = [];

  text.split(/\r?\n/).forEach((raw, i) => {
    const line = i + 1;
    const words = raw.replace(/#.*/, '').trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) return;

    let event = null;
    if (words.length === 1 && SIZE.test(words[0])) {
      event = { type: 'arrive', name: null, size: Number(words[0]), line, auto: true };
    } else if (words.length === 2 && NAME.test(words[0]) && SIZE.test(words[1])) {
      event = { type: 'arrive', name: words[0], size: Number(words[1]), line };
    } else if (words.length === 3 && NAME.test(words[0]) && /^arrives?$/i.test(words[1]) && SIZE.test(words[2])) {
      event = { type: 'arrive', name: words[0], size: Number(words[2]), line };
    } else if (words.length === 2 && NAME.test(words[0]) && FINISH_WORDS.has(words[1].toLowerCase())) {
      event = { type: 'finish', name: words[0], line };
    }

    if (event === null) {
      errors.push({ line, message: `Line ${line}: "${raw.trim()}" isn't an event. Try "A 15" or "A done".` });
    } else if (event.name === OS) {
      errors.push({ line, message: `Line ${line}: "${OS}" is the name for the operating system's memory.` });
    } else if (event.type === 'arrive' && event.size < 1) {
      errors.push({ line, message: `Line ${line}: a job needs a size of at least 1.` });
    } else {
      events.push(event);
    }
  });

  const used = new Set(events.filter((e) => e.type === 'arrive' && !e.auto).map((e) => e.name));
  const names = autoNames();
  for (const event of events.filter((e) => e.auto)) {
    let name = names.next().value;
    while (used.has(name)) name = names.next().value;
    used.add(name);
    event.name = name;
  }
  return { events, errors };
}

// A, B, ..., Z, AA, AB, ...
export function* autoNames() {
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

// Starting examples. Each one is small and shows one idea, which `about`
// says in a sentence under the example picker.
export const PRESETS = [
  {
    id: 'first-vs-best',
    name: 'First fit vs best fit',
    memorySize: 100,
    reserved: 10,
    whenFull: 'wait',
    about: 'E can go in a hole of 20 or a hole of 10. Where it goes decides whether F (20) fits next. Try first fit, then best fit.',
    text: `A 20
B 30
C 10
D 30
A done
C done
E 10
F 20`,
  },
  {
    id: 'no-hole-fits',
    name: 'Enough free, but no hole fits',
    memorySize: 100,
    reserved: 10,
    whenFull: 'wait',
    about: 'When G (30) arrives, 45 is free, but in three holes of 15, so G must wait. That is external fragmentation. G loads once C finishes and the holes on each side of C join.',
    text: `A 15
B 15
C 15
D 15
E 15
F 15
B done
D done
F done
G 30
C done`,
  },
  {
    id: 'memory-full',
    name: 'Memory full: remove the oldest',
    memorySize: 100,
    reserved: 10,
    whenFull: 'remove-oldest',
    about: "Jobs never finish here. When one doesn't fit, the job in memory longest is removed, more than one if needed.",
    text: `A 30
B 20
C 25
D 15
E 25
F 20
G 40`,
  },
  {
    id: 'empty',
    name: 'Empty memory',
    memorySize: 100,
    reserved: 10,
    whenFull: 'wait',
    about: 'Add jobs with Add job, or press Random jobs, then step through them.',
    text: '',
  },
];

// A random workload that is the same every time for the same seed.
// Jobs arrive with sizes in [minSize, maxSize]; after each arrival there is a
// chance that one of the jobs still running finishes.
const FINISH_CHANCE = 0.5;

export function randomWorkload({ seed = 1, count = 20, minSize = 5, maxSize = 40 } = {}) {
  const random = mulberry32(seed);
  const names = autoNames();
  const running = [];
  const lines = [];
  for (let i = 0; i < count; i++) {
    const name = names.next().value;
    const size = minSize + Math.floor(random() * (maxSize - minSize + 1));
    lines.push(`${name} ${size}`);
    running.push(name);
    if (running.length > 1 && random() < FINISH_CHANCE) {
      // Never the job that just arrived.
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
