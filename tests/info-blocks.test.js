/**
 * Tests des blocs « Informations » : nettoyage du contenu et du style, droits par
 * structure, structure protégée par code.
 *
 * Lancer : npm test
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import cookieParser from 'cookie-parser';
import Database from 'better-sqlite3';
import bcrypt from 'bcryptjs';
import { createAuth } from '../server/auth.js';
import { migrateAccounts } from '../server/accounts.js';
import { migrateKosmyBoard } from '../server/kosmyBoard.js';
import { migrateStructures, createStructureAccess, ACCESS_COOKIE } from '../server/structures.js';
import { migrateInfoBlocks, createInfoBlocks, cleanContent, cleanStyle, safeUrl, BlockError } from '../server/infoBlocks.js';
import { createInfoRouter } from '../server/routes/info.js';

const SECRET = 'test-secret-for-cleardoc-info-blocks-0123456789';
const PASSWORD = 'phrase de passe solide';
let base;
let server;
let db;
let blocks;

before(async () => {
  db = new Database(':memory:');
  db.exec(`
    CREATE TABLE admin_users (id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE login_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL, success INTEGER NOT NULL DEFAULT 0,
      ip TEXT, logged_at DATETIME DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE companies (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at DATETIME);
  `);
  migrateKosmyBoard(db);
  migrateAccounts(db);
  migrateStructures(db);
  migrateInfoBlocks(db);
  migrateInfoBlocks(db);
  const hash = bcrypt.hashSync(PASSWORD, 4);
  db.prepare("INSERT INTO admin_users (id, username, password_hash, role) VALUES ('a', 'chef', ?, 'admin'), ('s', 'alice', ?, 'structure_admin')").run(hash, hash);
  db.prepare("INSERT INTO companies (id, name, visibility, access_code) VALUES ('c1', 'Lutins', 'public', NULL), ('c2', 'Tilleuls', 'code', 'Bienvenue 2027')").run();
  db.prepare("INSERT INTO admin_structures (admin_id, company_id) VALUES ('s', 'c1')").run();

  blocks = createInfoBlocks(db);
  blocks.create({ type: 'text', title: 'Bienvenue', content: { html: '<p>Pour tous</p>' } });
  blocks.create({ structureId: 'c1', type: 'contact', title: 'Paie', content: { name: 'Service paie', phone: '01 23 45 67 89', email: 'paie@lutins.fr' } });
  blocks.create({ structureId: 'c2', type: 'links', title: 'Liens', content: { items: [{ label: 'Planning', url: 'https://exemple.fr/planning' }] } });
  blocks.create({ structureId: 'c1', type: 'text', title: 'Brouillon', content: { html: '<p>pas encore</p>' }, visible: false });

  const auth = createAuth({ db, jwtSecret: SECRET, secure: false });
  const access = createStructureAccess({ db, jwtSecret: SECRET, secure: false });
  const app = express();
  app.set('trust proxy', 'loopback');
  app.use(express.json());
  app.use(cookieParser());
  app.use(auth.createAuthRouter());
  app.use(createInfoRouter({ db, blocks, sessions: auth.sessions, access, requireAuth: auth.requireAuth }));
  await new Promise((r) => { server = http.createServer(app).listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => new Promise((r) => server.close(r)));

async function login(username) {
  const res = await fetch(`${base}/api/auth/login`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password: PASSWORD }),
  });
  return res.headers.getSetCookie().find((c) => c.startsWith('authToken=')).split(';')[0];
}
const call = (path, { method = 'GET', body, cookie } = {}) => fetch(base + path, {
  method,
  headers: { ...(cookie ? { cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
  body: body ? JSON.stringify(body) : undefined,
});

describe('nettoyage', () => {
  test('texte riche nettoyé, liens dangereux refusés', () => {
    assert.equal(cleanContent('text', { html: '<p onclick="x()">a<script>1</script></p>' }).html, '<p>a</p>');
    assert.throws(() => cleanContent('links', { items: [{ label: 'x', url: 'javascript:alert(1)' }] }), BlockError);
    assert.throws(() => cleanContent('button', { label: 'x', url: 'data:text/html,1' }), BlockError);
    assert.equal(safeUrl('mailto:paie@exemple.fr'), 'mailto:paie@exemple.fr');
    assert.equal(safeUrl('/fiche-de-paie'), '/fiche-de-paie');
    assert.throws(() => safeUrl('//evil.example'), BlockError);
  });

  test('image : fichier envoyé ou https seulement', () => {
    assert.equal(cleanContent('image', { url: '/uploads/abc.png' }).url, '/uploads/abc.png');
    assert.throws(() => cleanContent('image', { url: 'http://exemple.fr/a.png' }), BlockError);
    assert.throws(() => cleanContent('image', { url: '/uploads/../../secret' }), BlockError);
  });

  test('style : valeurs connues seulement', () => {
    const s = cleanStyle({ font: 'comic', animation: 'explode', background: 'gradient', color: 'red', color2: '#000000', delay: 99999, emoji: '🎉🎉🎉', textColor: '#123456' });
    assert.equal(s.font, 'nunito');
    assert.equal(s.animation, 'fade-up');
    assert.equal(s.color, '#FFD9BF');
    assert.equal(s.color2, '#000000');
    assert.equal(s.delay, 1500);
    assert.equal(s.emoji, '🎉🎉');
    assert.equal(s.textColor, '#123456');
  });

  test('contact : téléphone et e-mail nettoyés', () => {
    const c = cleanContent('contact', { phone: '01<b>23</b>', email: 'pas un mail' });
    assert.equal(c.phone, '0123');
    assert.equal(c.email, '');
  });
});

describe('lecture publique', () => {
  test('communs + structure publique ; blocs masqués jamais publiés', async () => {
    const r = await (await call('/api/info-blocks?structure=c1')).json();
    assert.deepEqual(r.common.map((b) => b.title), ['Bienvenue']);
    assert.deepEqual(r.own.map((b) => b.title), ['Paie']);
  });

  test('bloc programmé : caché avant son heure, dates gardées pour l’admin', async () => {
    const cookie = await login('alice');
    const inOneHour = new Date(Date.now() + 3600_000).toISOString();
    const r = await call('/api/info-blocks', { method: 'POST', cookie, body: { structureId: 'c1', type: 'callout', title: 'Bientôt', subtitle: 'Petit mot', content: { html: '<p>x</p>' }, showFrom: inOneHour } });
    assert.equal(r.status, 201);
    const { id } = await r.json();
    const seen = async () => (await (await call('/api/info-blocks?structure=c1')).json());
    assert.equal((await seen()).own.some((b) => b.title === 'Bientôt'), false);
    assert.equal((await seen()).nextChange, inOneHour);
    assert.equal((await call(`/api/info-blocks/${id}`, { method: 'PATCH', cookie, body: { showUntil: new Date(Date.now()).toISOString() } })).status, 400);
    assert.equal((await call(`/api/info-blocks/${id}`, { method: 'PATCH', cookie, body: { showFrom: null, showUntil: inOneHour } })).status, 200);
    const block = (await seen()).own.find((b) => b.title === 'Bientôt');
    assert.equal(block.subtitle, 'Petit mot');
    assert.equal('showUntil' in block, false);
    const admin = (await (await call('/api/admin/info-blocks', { cookie })).json()).blocks.find((b) => b.id === id);
    assert.equal(admin.showUntil, inOneHour);
    await call(`/api/info-blocks/${id}`, { method: 'DELETE', cookie });
  });

  test('structure protégée : seulement les communs sans code', async () => {
    const locked = await (await call('/api/info-blocks?structure=c2')).json();
    assert.equal(locked.locked, true);
    assert.equal(locked.own.length, 0);
  });
});

describe('droits', () => {
  test('un admin de structure gère les siens, pas les communs ni ceux des autres', async () => {
    const cookie = await login('alice');
    const list = await (await call('/api/admin/info-blocks', { cookie })).json();
    assert.deepEqual(list.blocks.map((b) => [b.title, b.editable]).sort(), [['Bienvenue', false], ['Brouillon', true], ['Paie', true]]);
    assert.equal((await call('/api/info-blocks', { method: 'POST', cookie, body: { type: 'text', title: 'x' } })).status, 403);
    assert.equal((await call('/api/info-blocks', { method: 'POST', cookie, body: { type: 'text', structureId: 'c2' } })).status, 403);
    const created = await call('/api/info-blocks', { method: 'POST', cookie, body: { type: 'button', structureId: 'c1', content: { label: 'Planning', url: '/fiche-de-paie' } } });
    assert.equal(created.status, 201);
    const other = blocks.list(['c2'], { common: false })[0];
    assert.equal((await call(`/api/info-blocks/${other.id}`, { method: 'PATCH', cookie, body: { title: 'x' } })).status, 403);
    assert.equal((await call(`/api/info-blocks/${other.id}`, { method: 'DELETE', cookie })).status, 403);
    const bad = await call('/api/info-blocks', { method: 'POST', cookie, body: { type: 'links', structureId: 'c1', content: { items: [{ url: 'javascript:1' }] } } });
    assert.equal(bad.status, 400);
  });

  test('réordonner : liste complète des blocs de la structure', async () => {
    const cookie = await login('alice');
    const ids = blocks.list(['c1'], { common: false }).map((b) => b.id);
    assert.equal((await call('/api/info-blocks/reorder', { method: 'POST', cookie, body: { structureId: 'c1', ids: ids.slice(1) } })).status, 400);
    assert.equal((await call('/api/info-blocks/reorder', { method: 'POST', cookie, body: { structureId: 'c1', ids: [...ids].reverse() } })).status, 200);
    assert.deepEqual(blocks.list(['c1'], { common: false }).map((b) => b.id), [...ids].reverse());
  });

  test('un compte admin gère les blocs communs', async () => {
    const cookie = await login('chef');
    const common = blocks.list([], { common: true })[0];
    const r = await call(`/api/info-blocks/${common.id}`, { method: 'PATCH', cookie, body: { style: { background: 'peach', animation: 'zoom-in' } } });
    assert.equal(r.status, 200);
    assert.equal((await r.json()).style.animation, 'zoom-in');
  });
});

test('le cookie d\'accès est bien celui de la phase 2', () => {
  assert.equal(ACCESS_COOKIE, 'cdStructures');
});
