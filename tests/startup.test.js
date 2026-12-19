/**
 * Démarrage du serveur avec un Node qui refuse require() sur un module ES, comme
 * le Node 22.11 de Coolify. L'option --no-experimental-require-module donne le
 * même refus sur les versions plus récentes.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const OLD_NODE = '--no-experimental-require-module';

test('le serveur démarre quand require() refuse les modules ES', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cleardoc-demarrage-'));
  const server = spawn(process.execPath, [OLD_NODE, 'server.js'], {
    cwd: ROOT,
    env: { ...process.env, DATA_DIR: dataDir, PORT: '0', JWT_SECRET: 'x'.repeat(64) },
  });
  let output = '';
  const exited = new Promise((resolve) => server.on('exit', resolve));
  try {
    const started = new Promise((resolve) => {
      const read = (chunk) => { output += chunk; if (output.includes('Serveur ClearDoc démarré')) resolve(true); };
      server.stdout.on('data', read);
      server.stderr.on('data', read);
    });
    const timeout = new Promise((resolve) => { setTimeout(resolve, 20_000, false).unref(); });
    const ok = await Promise.race([started, exited.then(() => false), timeout]);
    assert.ok(ok, `le serveur n'a pas démarré :\n${output}`);
  } finally {
    server.kill();
    await exited;
    fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
  }
});

test('le HTML des descriptions est nettoyé de la même façon dans ce cas', () => {
  const script = `
    const { sanitizeRichHtml } = await import('./server/security.js');
    process.stdout.write(sanitizeRichHtml('<p onclick="x()">Bonjour <script>alert(1)</script><a href="javascript:alert(1)">ici</a> &amp; <strong>là</strong></p>'));`;
  const run = (options) => spawnSync(process.execPath, [...options, '--input-type=module', '-e', script], { cwd: ROOT, encoding: 'utf8' });
  const old = run([OLD_NODE]);
  assert.equal(old.status, 0, old.stderr);
  assert.match(old.stdout, /<strong>là<\/strong>/);
  assert.doesNotMatch(old.stdout, /onclick|<script|javascript:/);
  assert.equal(old.stdout, run([]).stdout);
});
