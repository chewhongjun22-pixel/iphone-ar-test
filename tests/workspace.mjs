import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = path => readFileSync(join(root, path), 'utf8').replaceAll('\r\n', '\n');

test('The independent web site and Skyport use the same bay and DL-01 assets', () => {
  // The site is deployed from web/ alone. Keep both trees self-contained.
  for (const path of ['data/marina.json', 'vendor/dl01-model.js', 'assets/dl01.svg']) {
    assert.ok(read('web/' + path) === read('public/' + path), 'Asset differs between builds: ' + path);
  }
});

test('Offline pilot and C3 rehearsal match their sources', t => {
  const dir = mkdtempSync(join(tmpdir(), 'skyport-preview-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  execFileSync(process.execPath, ['--experimental-vm-modules', 'scripts/preview.mjs', dir], {
    cwd: root, stdio: 'pipe', windowsHide: true,
  });
  for (const name of ['Skyport-Fly.html', 'Skyport-C3.html']) {
    const expected = readFileSync(join(dir, name), 'utf8');
    assert.ok(read('preview/' + name) === expected, name + ' is out of date. Run npm run build.');
  }
});
