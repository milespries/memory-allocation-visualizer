import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from '../tools/build.js';

test('the build is one self-contained file with a working script', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'memviz-'));
  try {
    const { outFile } = await build({ outFile: join(dir, 'out.html') });
    const html = readFileSync(outFile, 'utf8');
    assert.doesNotMatch(html, /<link\b/i, 'no linked stylesheets');
    assert.doesNotMatch(html, /<script[^>]*\bsrc=/i, 'no linked scripts');
    assert.doesNotMatch(html, /type="module"/, 'no module scripts');
    assert.doesNotMatch(html, /^\s*(import|export)\b/m, 'no import or export left');
    const scripts = [...html.matchAll(/<script>\n([\s\S]*?)\n<\/script>/g)];
    assert.equal(scripts.length, 1);
    assert.doesNotThrow(() => new Function(scripts[0][1]), 'the script parses');
    assert.match(html, /<style>[\s\S]*\.memory-bar[\s\S]*<\/style>/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
