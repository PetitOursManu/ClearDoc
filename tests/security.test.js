/**
 * Tests des protections transverses : nettoyage du HTML riche, en-têtes de
 * sécurité, origines CORS.
 *
 * Lancer : npm test
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import Database from 'better-sqlite3';
import {
  sanitizeRichHtml, migrateSanitizeDescriptions, securityHeaders, allowedCorsOrigins,
} from '../server/security.js';

describe('HTML riche', () => {
  test('scripts, gestionnaires d\'événements et adresses javascript: retirés', () => {
    const out = sanitizeRichHtml(
      '<p onclick="steal()">Texte<script>alert(1)</script></p>'
      + '<a href="javascript:alert(1)">lien</a><img src="x" onerror="alert(1)">'
      + '<iframe src="https://evil.example"></iframe><style>body{display:none}</style>',
    );
    assert.doesNotMatch(out, /script|onclick|onerror|javascript:|iframe|<style/i);
    assert.match(out, /<p>Texte<\/p>/);
  });

  test('styles de mise en forme gardés, superposition interdite', () => {
    const out = sanitizeRichHtml(
      '<p style="color: #dc2626; text-align: center; position: fixed; inset: 0; z-index: 9999">x</p>',
    );
    assert.match(out, /color:#dc2626/);
    assert.match(out, /text-align:center/);
    assert.doesNotMatch(out, /position|inset|z-index/);
  });

  test('pas de url() ni d\'expression dans les styles', () => {
    const out = sanitizeRichHtml('<p style="background: url(https://tracker.example/p.png); color: red">x</p>');
    assert.doesNotMatch(out, /url\(/);
    assert.match(out, /color:red/);
  });

  test('sortie de l\'éditeur (TipTap) intacte : titres, tableaux, surlignage, images', () => {
    const html = '<h2 style="text-align: center">Titre</h2>'
      + '<p><mark data-color="#fef08a" style="background-color: #fef08a; color: inherit">surligné</mark>'
      + '<span style="color: #2563eb">bleu</span> <strong>gras</strong> <u>souligné</u></p>'
      + '<table style="min-width: 50px"><colgroup><col style="min-width: 25px"></colgroup><tbody>'
      + '<tr><th colspan="1" rowspan="1"><p>A</p></th><td colspan="2" rowspan="1" colwidth="120" style="background-color: #fee2e2"><p>B</p></td></tr>'
      + '</tbody></table><img src="/uploads/abc.png" alt="capture">';
    const out = sanitizeRichHtml(html);
    for (const part of ['<h2', 'data-color="#fef08a"', 'background-color:#fef08a', '<table', 'colspan="2"',
      'colwidth="120"', '<col', '<img src="/uploads/abc.png" alt="capture" />', '<strong>gras</strong>', '<u>souligné</u>']) {
      assert.ok(out.includes(part), `manque ${part} dans ${out}`);
    }
  });

  test('liens ouverts dans un nouvel onglet : rel ajouté ; images data: refusées', () => {
    const out = sanitizeRichHtml('<a href="https://exemple.fr" target="_blank">site</a><img src="data:image/png;base64,AAAA">');
    assert.match(out, /rel="noopener noreferrer"/);
    assert.doesNotMatch(out, /data:image/);
  });

  test('valeur vide ou non textuelle : chaîne vide', () => {
    assert.equal(sanitizeRichHtml(''), '');
    assert.equal(sanitizeRichHtml(null), '');
  });

  test('migration : nettoie une fois, garde l\'original', () => {
    const db = new Database(':memory:');
    db.exec(`CREATE TABLE documents (id TEXT PRIMARY KEY, description TEXT NOT NULL DEFAULT '');
             CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);
    db.prepare("INSERT INTO documents (id, description) VALUES ('d1', '<p>ok</p>'), ('d2', '<p onclick=\"x()\">bad</p>')").run();
    assert.equal(migrateSanitizeDescriptions(db), 1);
    assert.equal(db.prepare("SELECT description FROM documents WHERE id = 'd2'").get().description, '<p>bad</p>');
    assert.match(db.prepare("SELECT description FROM documents_sanitize_backup WHERE id = 'd2'").get().description, /onclick/);
    db.prepare("UPDATE documents SET description = '<p onclick=\"y()\">plus tard</p>' WHERE id = 'd1'").run();
    assert.equal(migrateSanitizeDescriptions(db), 0, 'ne repasse pas une deuxième fois');
  });
});

describe('en-têtes de sécurité', () => {
  async function headersFor(path) {
    const app = express();
    app.use(securityHeaders());
    app.get('*', (_req, res) => res.send('ok'));
    const server = await new Promise((r) => { const s = http.createServer(app).listen(0, '127.0.0.1', () => r(s)); });
    try {
      const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`);
      return res.headers;
    } finally {
      await new Promise((r) => server.close(r));
    }
  }

  test('pages : CSP stricte, anti-iframe, nosniff', async () => {
    const h = await headersFor('/');
    assert.match(h.get('content-security-policy'), /script-src 'self'/);
    assert.match(h.get('content-security-policy'), /frame-ancestors 'self'/);
    assert.equal(h.get('x-frame-options'), 'SAMEORIGIN');
    assert.equal(h.get('x-content-type-options'), 'nosniff');
    assert.equal(h.get('strict-transport-security'), null, 'pas de HSTS sans HTTPS');
  });

  test('fichiers envoyés (PDF, images, vidéos) : nosniff sans CSP', async () => {
    for (const path of ['/uploads/doc.pdf', '/data/videos/v.mp4']) {
      const h = await headersFor(path);
      assert.equal(h.get('content-security-policy'), null);
      assert.equal(h.get('x-content-type-options'), 'nosniff');
    }
  });

  test('CORS : aucune origine par défaut, liste nettoyée sinon', () => {
    assert.deepEqual(allowedCorsOrigins(''), []);
    assert.deepEqual(allowedCorsOrigins(undefined), []);
    assert.deepEqual(allowedCorsOrigins(' https://a.example/ , https://b.example'), ['https://a.example', 'https://b.example']);
  });
});
