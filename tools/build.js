// Builds dist/memory-visualizer.html: one file with the page, the CSS and
// all the JavaScript inside it, readable and not minified.
//
//   npm run build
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

const esbuildOptions = {
  absWorkingDir: root,
  entryPoints: [join(root, 'src', 'main.js')],
  bundle: true,
  format: 'iife',
  // Newer syntax such as ?. and ?? is rewritten so browsers from about 2017
  // on can run it.
  target: ['es2017'],
  minify: false,
  write: false,
  logLevel: 'silent',
};

function gitDescription() {
  try {
    const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
    // The last commit that changed what goes into the build, so building
    // again from the same source gives the same file.
    const inputs = ['--', 'src', 'tools', 'package.json', 'package-lock.json'];
    const commit = git('log', '-1', '--format=%h', ...inputs);
    const date = git('log', '-1', '--format=%cs', ...inputs);
    const dirty = git('status', '--porcelain', ...inputs) !== '';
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
    '-->',
  ].join('\n');
  return html.replace(/^<!doctype html>\n/i, () => `<!doctype html>\n${header}\n`);
}

export async function build({ outFile = join(root, 'dist', 'memory-visualizer.html') } = {}) {
  const result = await esbuild.build(esbuildOptions);
  const html = assemble(result.outputFiles[0].text);
  mkdirSync(dirname(outFile), { recursive: true });
  writeFileSync(outFile, html);
  return { outFile, bytes: Buffer.byteLength(html) };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { outFile, bytes } = await build();
    console.log(`Built ${relative(root, outFile)} (${Math.round(bytes / 1024)} KB)`);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
