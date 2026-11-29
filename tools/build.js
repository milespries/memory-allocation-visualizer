// Builds dist/memory-visualizer.html: one file with the page, the CSS and
// all the JavaScript inside it, readable and not minified.
//
//   npm run build    build once
//   npm run dev      rebuild whenever a file in src/ changes
//
// esbuild bundles the modules in src/ into one plain script. This file then
// puts that script and src/style.css into src/index.html in place of the
// <link> and <script> tags, and adds a comment at the top saying what the
// file is and where it came from.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import * as esbuild from 'esbuild';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const defaultOut = join(root, 'dist', 'memory-visualizer.html');

const esbuildOptions = {
  entryPoints: [join(root, 'src', 'main.js')],
  bundle: true,
  format: 'iife',
  // Older syntax is rewritten so browsers from about 2020 on can run it.
  target: ['es2020'],
  minify: false,
  write: false,
  logLevel: 'silent',
};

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

// Puts the bundled script and the CSS into the page and adds the header.
function assemble(js) {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const source = pkg.homepage || '';
  let html = readFileSync(join(root, 'src', 'index.html'), 'utf8');
  const css = readFileSync(join(root, 'src', 'style.css'), 'utf8').trim();

  // Replacements use functions so "$" in the code is never treated specially.
  const swap = (pattern, replacement) => {
    if (!pattern.test(html)) throw new Error(`src/index.html has no match for ${pattern}.`);
    html = html.replace(pattern, () => replacement);
  };
  swap(/<link rel="stylesheet" href="style\.css">/, `<style>\n${css}\n</style>`);
  // "</script" inside the code would end the script tag early.
  if (/<\/script/i.test(js)) throw new Error('The JavaScript contains "</script", which would break the page.');
  swap(/<script type="module" src="main\.js"><\/script>/, `<script>\n${js.trim()}\n</script>`);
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
    `  Built from ${gitDescription()} with tools/build.js.`,
    '  To change it, edit the files in src/ and rebuild instead of editing this file.',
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
  return html.replace(/^<!doctype html>\n/i, () => `<!doctype html>\n${header}\n`);
}

function write(outFile, html) {
  mkdirSync(dirname(outFile), { recursive: true });
  writeFileSync(outFile, html);
  return { outFile, bytes: Buffer.byteLength(html) };
}

export async function build({ outFile = defaultOut } = {}) {
  const result = await esbuild.build(esbuildOptions);
  return write(outFile, assemble(result.outputFiles[0].text));
}

async function watch() {
  const ctx = await esbuild.context({
    ...esbuildOptions,
    // esbuild watches the JavaScript; style.css and index.html are not
    // imported, so they are added to its watch list here.
    plugins: [{
      name: 'write-page',
      setup(b) {
        b.onLoad({ filter: /main\.js$/ }, (args) => ({
          contents: readFileSync(args.path, 'utf8'),
          loader: 'js',
          watchFiles: [join(root, 'src', 'style.css'), join(root, 'src', 'index.html')],
        }));
        b.onEnd((result) => {
          if (result.errors.length > 0) {
            console.error(result.errors.map((e) => e.text).join('\n'));
            return;
          }
          try {
            const { bytes } = write(defaultOut, assemble(result.outputFiles[0].text));
            console.log(`${new Date().toLocaleTimeString()}  built ${relative(root, defaultOut)} (${Math.round(bytes / 1024)} KB)`);
          } catch (e) {
            console.error(e.message);
          }
        });
      },
    }],
  });
  await ctx.watch();
  console.log(`Watching src/. Open ${relative(root, defaultOut)} in a browser and reload after each change. Ctrl-C stops.`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.includes('--watch')) {
      await watch();
    } else {
      const { outFile, bytes } = await build();
      console.log(`Built ${relative(root, outFile)} (${Math.round(bytes / 1024)} KB)`);
    }
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
