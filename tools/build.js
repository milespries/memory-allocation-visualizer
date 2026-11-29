// Builds dist/memory-visualizer.html: one file with the page, the CSS and
// all the JavaScript inside it, readable and not minified.
//
//   node tools/build.js
//
// No dependencies. The JavaScript in src/ is written as ES modules, and this
// script joins them into one ordinary script: each module's imports come
// first, `import` lines are dropped and `export` words are removed. That only
// works for the simple forms used in src/, so anything else stops the build
// with a message instead of producing a broken file:
//   import { a, b } from './file.js';
//   export function / export const / export class / export function*
// Because the modules end up sharing one scope, two modules may not define
// the same top-level name; the build checks that too.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const IMPORT = /^import \{([^}]*)\} from '(\.\/[\w-]+\.js)';$/;
const DECLARATION = /^(?:export )?(?:async )?(?:function\*?|const|let|class) ([A-Za-z_$][\w$]*)/;

export function bundle(entry) {
  const order = [];
  const seen = new Set();

  const visit = (file, chain) => {
    if (chain.includes(file)) throw new Error(`Import loop: ${[...chain, file].join(' -> ')}`);
    if (seen.has(file)) return;
    const lines = readFileSync(file, 'utf8').split('\n');
    const body = [];
    lines.forEach((line, i) => {
      const where = `${file.slice(root.length + 1)}:${i + 1}`;
      const imp = line.match(IMPORT);
      if (imp) {
        if (/\bas\b/.test(imp[1])) throw new Error(`${where}: "import ... as" isn't supported by this build.`);
        visit(join(dirname(file), imp[2]), [...chain, file]);
        return;
      }
      if (/^\s*import\b|\bimport\s*\(/.test(line)) throw new Error(`${where}: this kind of import isn't supported by this build.`);
      if (/^\s*export\b/.test(line) && !/^export (?:async )?(?:function\*?|const|let|class) /.test(line)) {
        throw new Error(`${where}: this kind of export isn't supported by this build.`);
      }
      body.push(line.replace(/^export /, ''));
    });
    seen.add(file);
    order.push({ file, body });
  };
  visit(entry, []);

  const owner = new Map();
  for (const { file, body } of order) {
    for (const line of body) {
      const m = line.match(DECLARATION);
      if (!m) continue;
      if (owner.has(m[1]) && owner.get(m[1]) !== file) {
        throw new Error(`"${m[1]}" is defined in both ${owner.get(m[1])} and ${file}; rename one.`);
      }
      owner.set(m[1], file);
    }
  }

  const parts = order.map(({ file, body }) => `// ---- ${file.slice(root.length + 1)} ----\n${body.join('\n').trim()}\n`);
  return `(function () {\n"use strict";\n\n${parts.join('\n')}})();`;
}

function gitDescription() {
  try {
    const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
    const commit = git('log', '-1', '--format=%h');
    const date = git('log', '-1', '--format=%cs');
    const dirty = git('status', '--porcelain', '--', 'src', 'tools', 'package.json') !== '';
    return `commit ${commit} (${date})${dirty ? ' plus uncommitted changes' : ''}`;
  } catch {
    return 'a copy of the source that is not in git';
  }
}

export function build({ outFile = join(root, 'dist', 'memory-visualizer.html') } = {}) {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const source = pkg.homepage || '';
  let html = readFileSync(join(root, 'src', 'index.html'), 'utf8');
  const css = readFileSync(join(root, 'src', 'style.css'), 'utf8').trim();
  const js = bundle(join(root, 'src', 'main.js'));

  // String replacements use functions so "$" in the code is never special.
  const swap = (pattern, replacement) => {
    if (!pattern.test(html)) throw new Error(`Build: src/index.html has no match for ${pattern}.`);
    html = html.replace(pattern, () => replacement);
  };
  swap(/<link rel="stylesheet" href="style\.css">/, `<style>\n${css}\n</style>`);
  // "</script" inside the code would end the script tag early.
  if (/<\/script/i.test(js)) throw new Error('Build: the JavaScript contains "</script", which would break the page.');
  swap(/<script type="module" src="main\.js"><\/script>/, `<script>\n${js}\n</script>`);
  if (source) swap(/<html lang="en">/, `<html lang="en" data-source="${source}">`);

  const header = [
    '<!--',
    '  Memory Allocation Visualizer: contiguous memory allocation with first fit,',
    '  best fit, worst fit, next fit and policies you write yourself.',
    '',
    '  This one file is the whole program. Open it in any web browser; it needs',
    '  no internet connection and no install.',
    '',
    source ? `  Source: ${source}` : '  Source: the os-memory-visualizer repository.',
    `  Built from ${gitDescription()} by tools/build.js, which puts`,
    '  src/index.html, src/style.css and the JavaScript in src/ into this file.',
    '  To change it, edit src/ and rebuild instead of editing this file.',
    '',
    '  How the code is split up:',
    '    memory.js    the memory map: blocks, holes, placing and freeing jobs',
    '    policies.js  first, best, worst and next fit, and running your own policy',
    '    workload.js  reading the job list and the built-in examples',
    '    simulate.js  running the jobs one event at a time, keeping every step',
    '    view.js      drawing the memory, history, numbers and comparison table',
    '    main.js      connecting the page controls to all of the above',
    '-->',
  ].join('\n');
  html = html.replace(/^<!doctype html>\n/i, () => `<!doctype html>\n${header}\n`);

  mkdirSync(dirname(outFile), { recursive: true });
  writeFileSync(outFile, html);
  return { outFile, bytes: Buffer.byteLength(html) };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { outFile, bytes } = build();
    console.log(`Built ${outFile.slice(root.length + 1)} (${Math.round(bytes / 1024)} KB)`);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
